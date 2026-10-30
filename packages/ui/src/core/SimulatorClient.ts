/**
 * UI-side simulator proxy. Owns a mirror of the machine state (typed arrays + pages) that
 * panels read directly during render; React re-renders are driven by a `tick` counter that
 * advances at most once per animation frame while the program runs.
 */

import type { AssembleOptions, Diagnostic, SourceFile } from '@jupitersim/asm';
import type { LinkOptions, Program, ProgramLine } from '@jupitersim/link';
import type {
  CacheBlockView,
  CacheConfig,
  CacheStats,
  DecodedView,
  SimError,
  SimOptions,
  StepDelta,
} from '@jupitersim/sim';
import { SimClient, type Snapshot } from '@jupitersim/worker';

export type SimStatus =
  | 'empty'
  | 'ready'
  | 'running'
  | 'paused'
  | 'waiting-input'
  | 'halted'
  | 'error';

export interface CacheView {
  config: CacheConfig;
  stats: CacheStats;
  blocks: CacheBlockView[];
}

type Listener = () => void;

export class SimulatorClient {
  readonly x = new Int32Array(32);
  readonly fw = new Uint32Array(64);
  readonly f = new Float64Array(this.fw.buffer);
  pc = 0;
  fcsr = 0;
  heap = 0;
  step = 0;
  instret = 0;
  stop = 0;
  trap: SimError | null = null;
  exitCode = 0;
  halted = false;
  canStepBack = false;
  breakpoints = new Set<number>();
  cache: CacheView | null = null;
  program: Program | null = null;
  status: SimStatus = 'empty';
  /** Changed register indices since the last snapshot (for highlighting). */
  changedX = new Set<number>();
  changedF = new Set<number>();
  changedMem = new Set<number>();
  lastDelta: StepDelta | null = null;
  /** Monotonic counter bumped (at most once per frame) whenever mirrored state changes. */
  tick = 0;
  /** Console output appended since creation. */
  private readonly pages = new Map<number, Uint8Array>();
  private readonly listeners = new Set<Listener>();
  private readonly outputListeners = new Set<(text: string, stream: 'stdout' | 'stderr') => void>();
  private readonly inputListeners = new Set<(kind: 'line' | 'char') => void>();
  private frameRequested = false;
  private readonly client: SimClient;
  ipsEstimate = 0;
  private lastProgress: { t: number; instret: number } | null = null;

  constructor(private readonly worker: Worker) {
    this.client = new SimClient(worker as unknown as ConstructorParameters<typeof SimClient>[0]);
    this.client.on('stdout', (e) => this.emitOutput(e.text, 'stdout'));
    this.client.on('stderr', (e) => this.emitOutput(e.text, 'stderr'));
    this.client.on('needInput', (e) => {
      this.status = 'waiting-input';
      for (const l of this.inputListeners) l(e.kind);
      this.notify();
    });
    this.client.on('stopped', (e) => {
      this.applySnapshot(e.snapshot);
      void this.refreshDelta();
    });
    this.client.on('progress', (e) => {
      const now = performance.now();
      if (this.lastProgress) {
        const dt = (now - this.lastProgress.t) / 1000;
        if (dt > 0) this.ipsEstimate = (e.instret - this.lastProgress.instret) / dt;
      }
      this.lastProgress = { t: now, instret: e.instret };
      this.instret = e.instret;
      this.notify();
    });
  }

  dispose(): void {
    this.worker.terminate();
  }

  // ---- subscriptions -----------------------------------------------------------------------

  subscribe(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  onOutput(l: (text: string, stream: 'stdout' | 'stderr') => void): () => void {
    this.outputListeners.add(l);
    return () => this.outputListeners.delete(l);
  }

  onInputRequest(l: (kind: 'line' | 'char') => void): () => void {
    this.inputListeners.add(l);
    return () => this.inputListeners.delete(l);
  }

  private emitOutput(text: string, stream: 'stdout' | 'stderr'): void {
    for (const l of this.outputListeners) l(text, stream);
  }

  /** Coalesce notifications to one per animation frame. */
  private notify(): void {
    if (this.frameRequested) return;
    this.frameRequested = true;
    const flush = () => {
      this.frameRequested = false;
      this.tick++;
      for (const l of this.listeners) l();
    };
    if (
      typeof requestAnimationFrame === 'function' &&
      typeof document !== 'undefined' &&
      !document.hidden
    ) {
      requestAnimationFrame(flush);
    } else setTimeout(flush, 16);
  }

  // ---- state mirror --------------------------------------------------------------------------

  private applySnapshot(s: Snapshot): void {
    this.changedX.clear();
    this.changedF.clear();
    for (let i = 0; i < 32; i++) if (this.x[i] !== s.x[i]) this.changedX.add(i);
    for (let i = 0; i < 32; i++)
      if (this.fw[2 * i] !== s.fw[2 * i] || this.fw[2 * i + 1] !== s.fw[2 * i + 1])
        this.changedF.add(i);
    this.x.set(s.x);
    this.fw.set(s.fw);
    this.pc = s.pc;
    this.fcsr = s.fcsr;
    this.heap = s.heap;
    this.step = s.step;
    this.instret = s.instret;
    this.stop = s.stop;
    this.trap = s.trap;
    this.exitCode = s.exitCode;
    this.halted = s.halted;
    this.canStepBack = s.canStepBack;
    this.breakpoints = new Set(s.breakpoints);
    this.cache = s.cache;
    for (const p of s.pages) this.pages.set(p.index, p.bytes);
    if (s.halted) this.status = 'halted';
    else if (s.trap) this.status = 'error';
    else if (s.stop === 4) this.status = 'waiting-input';
    else this.status = 'paused';
    this.notify();
  }

  private async refreshDelta(): Promise<void> {
    try {
      this.lastDelta = await this.client.request('delta');
      this.changedMem = new Set(this.lastDelta?.mem.map((m) => m.addr) ?? []);
      this.notify();
    } catch {
      /* no program */
    }
  }

  /** Word at an aligned address from the mirror (0 if the page is unknown). */
  word(addr: number): number {
    const page = this.pages.get(addr >>> 16);
    if (page === undefined) return 0;
    const i = addr & 0xfffc;
    return page[i]! | (page[i + 1]! << 8) | (page[i + 2]! << 16) | (page[i + 3]! << 24) | 0;
  }

  byte(addr: number): number {
    const page = this.pages.get(addr >>> 16);
    return page === undefined ? 0 : page[addr & 0xffff]!;
  }

  hasPage(addr: number): boolean {
    return this.pages.has(addr >>> 16);
  }

  line(pc: number): ProgramLine | undefined {
    return this.program?.lines.get(pc);
  }

  // ---- commands ------------------------------------------------------------------------------

  async assemble(
    files: SourceFile[],
    asm: AssembleOptions,
    link: LinkOptions,
    sim: SimOptions,
  ): Promise<{ program: Program | null; diagnostics: Diagnostic[] }> {
    const r = await this.client.request('assemble', { files, asm, link });
    if (r.program) {
      this.program = r.program;
      const snap = await this.client.request('load', { options: sim });
      this.pages.clear();
      this.applySnapshot(snap);
      this.status = 'ready';
      this.lastDelta = null;
      this.changedX.clear();
      this.changedF.clear();
      this.changedMem.clear();
      this.notify();
    }
    return r;
  }

  async stepOnce(): Promise<void> {
    if (!this.program) return;
    const s = await this.client.request('step');
    this.applySnapshot(s);
    await this.refreshDelta();
  }

  async stepBack(): Promise<void> {
    if (!this.program) return;
    const s = await this.client.request('stepBack');
    this.applySnapshot(s);
    await this.refreshDelta();
  }

  async run(): Promise<void> {
    if (!this.program) return;
    this.status = 'running';
    this.lastProgress = null;
    this.notify();
    await this.client.request('run');
  }

  async pause(): Promise<void> {
    await this.client.request('pause');
  }

  async reset(): Promise<void> {
    if (!this.program) return;
    const s = await this.client.request('reset');
    this.pages.clear();
    this.applySnapshot(s);
    this.status = 'ready';
    this.lastDelta = null;
    this.changedX.clear();
    this.changedF.clear();
    this.changedMem.clear();
    this.notify();
  }

  async sendInput(text: string): Promise<void> {
    const wasRunning = this.status === 'waiting-input';
    void wasRunning;
    this.status = 'running';
    this.notify();
    await this.client.request('input', { text });
  }

  async toggleBreakpoint(pc: number): Promise<void> {
    if (!this.program) return;
    const s = await this.client.request('breakpoint', { op: 'toggle', pc });
    this.applySnapshot(s);
  }

  async clearBreakpoints(): Promise<void> {
    if (!this.program) return;
    const s = await this.client.request('breakpoint', { op: 'clear' });
    this.applySnapshot(s);
  }

  async decode(pc: number): Promise<DecodedView | null> {
    if (!this.program) return null;
    return this.client.request('decode', { pc });
  }

  async readMemory(addr: number, length: number): Promise<Uint8Array> {
    return this.client.request('readMemory', { addr, length });
  }

  async writeWord(addr: number, value: number): Promise<void> {
    const s = await this.client.request('writeWord', { addr, value });
    this.applySnapshot(s);
  }

  async setRegister(index: number, value: number): Promise<void> {
    const s = await this.client.request('setRegister', { index, value });
    this.applySnapshot(s);
  }

  async setFRegister(index: number, lo: number, hi: number): Promise<void> {
    const s = await this.client.request('setRegister', { index, value: 0, fp: true, lo, hi });
    this.applySnapshot(s);
  }

  async configureCache(config: Partial<CacheConfig> | null): Promise<void> {
    if (!this.program) return;
    const s = await this.client.request('cache', { config });
    this.applySnapshot(s);
  }
}

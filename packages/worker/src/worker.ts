/** Worker-side request handler. The only file that may touch the worker global scope. */
import { assemble } from '@jupitersim/asm';
import { link, type Program, programHasErrors } from '@jupitersim/link';
import {
  decodeAt,
  lastStepDelta,
  Session,
  type SimOptions,
  type SimulatorHost,
  STOP_BUDGET,
  STOP_NEED_INPUT,
  STOP_SLEEP,
} from '@jupitersim/sim';
import type {
  Event,
  PageSnapshot,
  PortLike,
  Request,
  Response,
  Snapshot,
  TransferableLike,
  WorkerMessage,
} from './protocol.ts';

export class WorkerMain {
  private program: Program | null = null;
  private session: Session | null = null;
  private running = false;
  private pendingInputKind: 'line' | 'char' | null = null;
  private lastProgress = 0;
  private sleepTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly port: PortLike,
    private readonly schedule: (fn: () => void) => void = (fn) => setTimeout(fn, 0),
  ) {
    port.onmessage = (e) => this.onMessage(e.data as Request);
  }

  private emit(event: Event, transfer?: TransferableLike[]): void {
    const msg: WorkerMessage = { kind: 'event', event };
    this.port.postMessage(msg, transfer);
  }

  private respond(r: Response, transfer?: TransferableLike[]): void {
    const msg: WorkerMessage = { kind: 'response', response: r };
    this.port.postMessage(msg, transfer);
  }

  private host(): SimulatorHost {
    return {
      stdout: (text) => this.emit({ type: 'stdout', text }),
      stderr: (text) => this.emit({ type: 'stderr', text }),
      readLine: () => undefined,
      readChar: () => undefined,
      sleep: () => false,
      now: () => Date.now(),
      cwd: () => '/',
      warn: (message) => this.emit({ type: 'warning', message }),
    };
  }

  private onMessage(req: Request): void {
    try {
      const result = this.handle(req);
      if (result instanceof Uint8Array)
        this.respond({ id: req.id, ok: true, result }, [result.buffer as ArrayBuffer]);
      else this.respond({ id: req.id, ok: true, result });
    } catch (err) {
      this.respond({
        id: req.id,
        ok: false,
        error: { message: err instanceof Error ? err.message : String(err) },
      });
    }
  }

  private need(): Session {
    if (this.session === null) throw new Error('no program loaded');
    return this.session;
  }

  private handle(req: Request): unknown {
    switch (req.type) {
      case 'assemble': {
        const objs = req.files.map((f) => assemble(f, req.asm ?? {}));
        const program = link(objs, req.link ?? {});
        if (programHasErrors(program)) return { program: null, diagnostics: program.diagnostics };
        this.program = program;
        return { program, diagnostics: program.diagnostics };
      }
      case 'load': {
        if (this.program === null) throw new Error('assemble a program first');
        this.stopRunning();
        this.session = new Session(this.program, this.host(), req.options ?? ({} as SimOptions));
        return this.snapshot(true);
      }
      case 'step': {
        const s = this.need();
        this.stopRunning();
        const r = s.step();
        this.afterStop(r);
        return this.snapshot(false);
      }
      case 'stepBack': {
        const s = this.need();
        this.stopRunning();
        s.stepBack();
        return this.snapshot(false);
      }
      case 'reset': {
        const s = this.need();
        this.stopRunning();
        s.reset();
        return this.snapshot(true);
      }
      case 'run': {
        this.need();
        if (!this.running) {
          this.running = true;
          this.lastProgress = Date.now();
          this.schedule(() => this.slice(req.sliceSize ?? 2_000_000));
        }
        return undefined;
      }
      case 'pause': {
        if (this.running) this.need().pause();
        return undefined;
      }
      case 'input': {
        const s = this.need();
        if (this.pendingInputKind === null) throw new Error('the program is not waiting for input');
        this.pendingInputKind = null;
        s.deliverInput(req.text);
        // Continue running if we were running before the input request.
        if (this.resumeAfterInput) {
          this.resumeAfterInput = false;
          this.running = true;
          this.schedule(() => this.slice(2_000_000));
        } else {
          const r = s.step();
          this.afterStop(r);
          this.emit({ type: 'stopped', snapshot: this.snapshot(false) });
        }
        return undefined;
      }
      case 'breakpoint': {
        const s = this.need();
        if (req.op === 'clear') s.breakpoints.clear();
        else if (req.pc !== undefined) {
          if (req.op === 'add') s.breakpoints.add(req.pc);
          else if (req.op === 'remove') s.breakpoints.remove(req.pc);
          else s.breakpoints.toggle(req.pc);
        }
        return this.snapshot(false);
      }
      case 'snapshot':
        return this.snapshot(req.full ?? false);
      case 'readMemory':
        return this.need().m.mem.read(req.addr, req.length);
      case 'writeWord': {
        const s = this.need();
        s.m.mem.pokeWord(req.addr, req.value);
        return this.snapshot(false);
      }
      case 'setRegister': {
        const s = this.need();
        if (req.fp) s.m.setF64Bits(req.index, req.lo ?? 0, req.hi ?? 0);
        else s.m.setX(req.index, req.value);
        return this.snapshot(false);
      }
      case 'decode': {
        const s = this.need();
        return decodeAt(s, req.pc, s.program);
      }
      case 'delta':
        return lastStepDelta(this.need());
      case 'cache': {
        const s = this.need();
        s.configureCache(req.config);
        return this.snapshot(false);
      }
      default:
        throw new Error(`unknown request ${(req as { type: string }).type}`);
    }
  }

  private resumeAfterInput = false;

  private stopRunning(): void {
    this.running = false;
    if (this.sleepTimer !== null) {
      clearTimeout(this.sleepTimer);
      this.sleepTimer = null;
    }
  }

  private afterStop(r: number): void {
    const s = this.need();
    if (r === STOP_NEED_INPUT) {
      this.pendingInputKind = s.ecalls.pendingInput ?? 'line';
      this.emit({ type: 'needInput', kind: this.pendingInputKind });
    }
  }

  private slice(size: number): void {
    if (!this.running || this.session === null) return;
    const s = this.session;
    const r = s.run(size);
    const now = Date.now();
    if (r === STOP_BUDGET) {
      if (now - this.lastProgress > 100) {
        this.emit({ type: 'progress', instret: s.m.instret, ips: 0 });
        this.lastProgress = now;
      }
      this.schedule(() => this.slice(size));
      return;
    }
    if (r === STOP_SLEEP) {
      const ms = Math.max(0, s.m.x[11]!);
      this.sleepTimer = setTimeout(() => {
        this.sleepTimer = null;
        s.m.stop = 0;
        s.step(); // retire the sleep ecall
        if (this.running) this.schedule(() => this.slice(size));
      }, ms);
      return;
    }
    this.running = false;
    if (r === STOP_NEED_INPUT) {
      this.resumeAfterInput = true;
      this.afterStop(r);
    }
    this.emit({ type: 'stopped', snapshot: this.snapshot(false) });
  }

  private snapshot(full: boolean): Snapshot {
    const s = this.need();
    const m = s.m;
    const pages: PageSnapshot[] = [];
    for (const pi of m.mem.allocatedPages()) {
      if (full || m.mem.dirty[pi]) {
        pages.push({ index: pi, bytes: m.mem.pages[pi]!.slice() });
        m.mem.dirty[pi] = 0;
      }
    }
    return {
      step: s.steps,
      pc: m.pc,
      x: Int32Array.from(m.x),
      fw: Uint32Array.from(m.fw),
      fcsr: m.csrRead(3),
      heap: s.ecalls.heap,
      pages,
      cache: s.cache
        ? { config: s.cache.config, stats: s.cache.stats(), blocks: s.cache.blocks() }
        : null,
      stop: m.stop,
      trap: s.trap,
      exitCode: s.exitCode,
      halted: s.halted,
      canStepBack: s.canStepBack,
      breakpoints: s.breakpoints.list(),
      instret: m.instret,
    };
  }
}

/** Entry point for a real Web Worker: `createWorkerMain(self)`. */
export function createWorkerMain(port: PortLike): WorkerMain {
  return new WorkerMain(port);
}

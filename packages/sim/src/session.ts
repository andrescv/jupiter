/** Session: loads a Program into a Machine and drives execution (step, run, back-step). */

import {
  BY_MNEMONIC,
  DISPATCH,
  type Dispatch,
  dispatchFor,
  EXEC,
  type Ext,
  F_WRITES_FD,
  F_WRITES_RD,
  INSTRUCTIONS,
  OP_BREAK,
  OP_CONT,
  OP_INVALID,
  RD,
  TEXT_START,
} from '@jupitersim/isa';
import type { Program } from '@jupitersim/link';
import { type CacheConfig, CacheSim } from './cache.ts';
import { EcallHandler } from './ecall.ts';
import type { SimulatorHost } from './host.ts';
import {
  J_CACHE_BLOCK,
  J_CACHE_STATS,
  J_CSR,
  J_FREG,
  J_HEAP,
  J_MEM,
  J_PAGE_ALLOC,
  J_PC,
  J_RESV,
  J_XREG,
  Journal,
} from './journal.ts';
import { Machine } from './machine.ts';
import { Predecoded } from './predecode.ts';
import {
  type SimError,
  STOP_BREAKPOINT,
  STOP_BUDGET,
  STOP_EBREAK,
  STOP_HALT,
  STOP_NONE,
  STOP_PAUSE,
  STOP_TRAP,
  type StopReason,
} from './traps.ts';

export interface SimOptions {
  /** Back-step history depth (0 disables journaling). Default 2000. */
  historySize?: number;
  /** Allow stores into the text segment (`--self`). */
  selfModifying?: boolean;
  /** Trap on misaligned loads/stores (teaching mode). */
  trapMisaligned?: boolean;
  /** Enabled extensions (default: all). */
  extensions?: readonly Ext[];
  /** Cache simulation (disabled when undefined). */
  cache?: Partial<CacheConfig> | null;
  /** Arm breakpoints at `ebreak` instructions like Jupiter 3 (default true). */
  ebreakBreakpoints?: boolean;
}

const FLAGS = new Int32Array(INSTRUCTIONS.length);
for (const i of INSTRUCTIONS) FLAGS[i.id] = i.flags;

export class Session {
  readonly m = new Machine();
  readonly ecalls: EcallHandler;
  readonly journal: Journal | null;
  readonly cache: CacheSim | null;
  readonly dispatch: Dispatch;
  text: Predecoded;
  /** Number of executed steps since reset. */
  steps = 0;
  /** True once a breakpoint at the current pc was already reported (so resume runs past it). */
  private resumeFromBreakpoint = false;
  private pauseRequested = false;
  readonly program: Program;

  constructor(program: Program, host: SimulatorHost, options: SimOptions = {}) {
    this.program = program;
    const hist = options.historySize ?? 2000;
    this.journal = hist > 0 ? new Journal(hist) : null;
    this.cache = options.cache ? new CacheSim(options.cache) : null;
    this.dispatch = options.extensions ? dispatchFor(options.extensions) : DISPATCH;
    this.ecalls = new EcallHandler(this.m, host);
    this.text = new Predecoded(TEXT_START, program.text.bytes.length, this.dispatch, BY_MNEMONIC);
    this.m.mem.selfModifying = options.selfModifying ?? false;
    this.m.mem.trapMisaligned = options.trapMisaligned ?? false;
    this.m.onEcall = () => this.ecalls.handle();
    this.m.onEbreak = () => {
      this.m.stop = STOP_EBREAK;
    };
    this.m.mem.fault = (kind, addr) => this.m.trap(kind, addr);
    this.m.mem.onTextStore = (addr) => this.text.invalidate(this.m.mem, addr);
    this.ebreakBreakpoints = options.ebreakBreakpoints ?? true;
    this.reset();
  }

  private readonly ebreakBreakpoints: boolean;

  get host(): SimulatorHost {
    return this.ecalls.host;
  }

  set host(h: SimulatorHost) {
    this.ecalls.host = h;
  }

  /** Reload the program and reset every register, memory page and the journal. */
  reset(): void {
    const m = this.m;
    const p = this.program;
    const bps = this.text.breakpoints();
    m.mem.journal = null;
    m.journal = null;
    m.mem.reset();
    m.resetRegisters();
    for (const s of p.segments) m.mem.write(s.start, s.bytes);
    m.mem.textStart = p.text.start;
    m.mem.textEnd = p.text.start + p.text.bytes.length;
    const ro = p.segments.find((s) => s.name === 'rodata');
    m.mem.rodataStart = ro?.start ?? 0;
    m.mem.rodataEnd = ro ? ro.start + ro.bytes.length : 0;
    m.pc = p.entry;
    m.nextPc = p.entry;
    this.ecalls.reset(p.heapStart);
    this.text = new Predecoded(p.text.start, p.text.bytes.length, this.dispatch, BY_MNEMONIC);
    this.text.decodeAll(m.mem);
    for (const b of bps) this.text.setBreakpoint(b);
    if (this.ebreakBreakpoints && this.steps === 0 && bps.length === 0) {
      for (const b of p.breakpointsFromEbreak) this.text.setBreakpoint(b);
    }
    if (this.journal !== null) {
      this.journal.reset();
      m.journal = this.journal;
      m.mem.journal = this.journal;
    }
    if (this.cache !== null) {
      this.cache.reset();
      this.cache.journal = this.journal;
      m.mem.cache = this.cache;
    }
    m.mem.dirty.fill(1);
    this.steps = 0;
    this.resumeFromBreakpoint = false;
    this.pauseRequested = false;
  }

  // ---- execution -----------------------------------------------------------------------------

  /** Execute one instruction. Returns the stop reason (STOP_NONE when it advanced). */
  step(): StopReason {
    this.resumeFromBreakpoint = true;
    const r = this.run(1);
    return r === STOP_BUDGET ? STOP_NONE : r;
  }

  /** Ask a running loop to stop at the next instruction boundary. */
  pause(): void {
    this.pauseRequested = true;
  }

  /**
   * Run up to `budget` instructions. Returns STOP_BUDGET when the budget was exhausted and the
   * program can continue, or the reason execution stopped.
   */
  run(budget: number): StopReason {
    const m = this.m;
    const x = m.x;
    const text = this.text;
    const op = text.op;
    const len = text.len;
    const aa = text.a;
    const imms = text.imm;
    const start = text.start;
    const slots = text.slots;
    const journal = this.journal;
    const exec = EXEC;
    let pc = m.pc;
    let n = 0;
    m.stop = STOP_NONE;
    this.pauseRequested = false;

    while (n < budget) {
      const slot = (pc - start) >>> 1;
      if (slot >= slots) {
        m.pc = pc;
        m.trap('non-instruction');
        return this.finish(n);
      }
      let id = op[slot]!;
      if (id >= OP_BREAK) {
        if (id === OP_BREAK) {
          if (!this.resumeFromBreakpoint) {
            m.pc = pc;
            this.resumeFromBreakpoint = true;
            m.stop = STOP_BREAKPOINT;
            return this.finish(n);
          }
          id = text.realOp(slot);
        }
        if (id === OP_INVALID || id === OP_CONT) {
          m.pc = pc;
          m.trap('illegal-instruction');
          return this.finish(n);
        }
      }
      this.resumeFromBreakpoint = false;
      const a = aa[slot]!;
      const l = len[slot]!;
      if (journal !== null) {
        journal.beginStep(pc);
        const fl = FLAGS[id]!;
        if (fl & F_WRITES_RD) journal.xreg(RD(a), x[RD(a)]!);
        if (fl & F_WRITES_FD) journal.freg(RD(a), m.fw[2 * RD(a)]!, m.fw[2 * RD(a) + 1]!);
      }
      m.pc = pc;
      m.nextPc = pc + l;
      exec[id]!(m, a, imms[slot]!);
      x[0] = 0;
      n++;
      if (m.stop !== STOP_NONE) {
        if (m.stop === STOP_TRAP || m.stop === STOP_EBREAK) {
          // Faulting/ebreak instruction does not retire: roll back its partial effects.
          if (journal !== null) this.undoLastFrame();
          m.pc = pc;
          if (m.stop === STOP_TRAP) return this.finish(n - 1);
          // On ebreak, stay at the ebreak instruction. Resuming continues past it.
          this.resumeFromBreakpoint = true;
          return this.finish(n - 1);
        }
        if (m.stop === 4 /* NEED_INPUT */ || m.stop === 8 /* SLEEP */) {
          if (journal !== null) this.undoLastFrame();
          m.pc = pc; // re-execute the ecall after input arrives
          return this.finish(n - 1);
        }
        // The exit ecall retired, so halt.
        pc = m.nextPc;
        m.pc = pc;
        return this.finish(n);
      }
      pc = m.nextPc;
      if (this.pauseRequested) {
        m.pc = pc;
        m.stop = STOP_PAUSE;
        return this.finish(n);
      }
    }
    m.pc = pc;
    m.stop = STOP_BUDGET;
    return this.finish(n);
  }

  private finish(n: number): StopReason {
    this.steps += n;
    this.m.instret += n;
    this.m.cycle += n;
    return this.m.stop as StopReason;
  }

  /** Current trap, if the last run stopped on one. */
  get trap(): SimError | null {
    return this.m.trapInfo;
  }

  get halted(): boolean {
    return this.m.stop === STOP_HALT;
  }

  get exitCode(): number {
    return this.ecalls.exitCode;
  }

  deliverInput(text: string): void {
    this.ecalls.deliverInput(text);
    this.m.stop = STOP_NONE;
  }

  // ---- back-step -----------------------------------------------------------------------------

  private undoLastFrame(): boolean {
    const j = this.journal;
    if (j === null) return false;
    const m = this.m;
    return j.popFrame((tag, a, b, c) => {
      switch (tag) {
        case J_XREG:
          m.x[a] = b;
          break;
        case J_FREG:
          m.fw[2 * a] = b;
          m.fw[2 * a + 1] = c;
          break;
        case J_CSR:
          m.csrWriteRaw(a, b);
          break;
        case J_MEM: {
          const pi = a >>> 16;
          const p = m.mem.pages32[pi]!;
          if (p !== null) {
            p[(a & 0xffff) >>> 2] = b;
            m.mem.dirty[pi] = 1;
            if (a >>> 0 >= m.mem.textStart && a >>> 0 < m.mem.textEnd)
              this.text.invalidate(m.mem, a);
          }
          break;
        }
        case J_HEAP:
          this.ecalls.heap = b;
          break;
        case J_PC:
          m.pc = b;
          m.nextPc = b;
          break;
        case J_RESV:
          m.setReservationRaw(b);
          break;
        case J_CACHE_BLOCK:
          this.cache?.undoBlock(a, b, c);
          break;
        case J_CACHE_STATS:
          this.cache?.undoStats(a, b);
          break;
        case J_PAGE_ALLOC:
          m.mem.freePage(a);
          break;
        default:
          break;
      }
    });
  }

  /** Undo the last executed instruction. Returns false when there is no history. */
  stepBack(): boolean {
    if (this.journal === null || this.journal.frames === 0) return false;
    const ok = this.undoLastFrame();
    if (ok) {
      this.steps--;
      this.m.instret--;
      this.m.cycle--;
      this.m.stop = STOP_NONE;
      this.m.trapInfo = null;
      this.resumeFromBreakpoint = true;
    }
    return ok;
  }

  get canStepBack(): boolean {
    return this.journal !== null && this.journal.frames > 0;
  }

  // ---- breakpoints ---------------------------------------------------------------------------

  readonly breakpoints = {
    add: (pc: number): boolean => this.text.setBreakpoint(pc),
    remove: (pc: number): void => this.text.clearBreakpoint(pc),
    toggle: (pc: number): boolean => {
      if (this.text.hasBreakpoint(pc)) {
        this.text.clearBreakpoint(pc);
        return false;
      }
      return this.text.setBreakpoint(pc);
    },
    has: (pc: number): boolean => this.text.hasBreakpoint(pc),
    list: (): number[] => this.text.breakpoints(),
    clear: (): void => {
      for (const b of this.text.breakpoints()) this.text.clearBreakpoint(b);
    },
  };

  // ---- cache ---------------------------------------------------------------------------------

  configureCache(config: Partial<CacheConfig> | null): void {
    if (config === null) {
      this.m.mem.cache = null;
      (this as { cache: CacheSim | null }).cache = null;
      return;
    }
    let c = this.cache;
    if (c === null) {
      c = new CacheSim(config);
      (this as { cache: CacheSim | null }).cache = c;
    } else {
      c.configure(config);
    }
    c.journal = this.journal;
    this.m.mem.cache = c;
  }
}

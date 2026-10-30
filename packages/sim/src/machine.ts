/** Machine state: registers, CSRs, memory and the services exec functions call. */
import {
  CSR_CYCLE,
  CSR_CYCLEH,
  CSR_FCSR,
  CSR_FFLAGS,
  CSR_FRM,
  CSR_INSTRET,
  CSR_INSTRETH,
  CSR_TIME,
  CSR_TIMEH,
  GLOBAL_POINTER,
  type Machine as IMachine,
  STACK_POINTER,
  type TrapKind,
} from '@jupitersim/isa';
import type { Journal } from './journal.ts';
import { Memory } from './memory.ts';
import { type SimError, STOP_EBREAK, STOP_NONE, STOP_TRAP } from './traps.ts';

const f32buf = new Float32Array(1);
const u32buf = new Uint32Array(f32buf.buffer);
export const CANONICAL_NAN_F32 = 0x7fc00000;

export function bitsToF32(bits: number): number {
  u32buf[0] = bits;
  return f32buf[0]!;
}

export function f32ToBits(v: number): number {
  f32buf[0] = v;
  return u32buf[0]!;
}

export class Machine implements IMachine {
  readonly x = new Int32Array(32);
  readonly fbuf = new ArrayBuffer(32 * 8);
  readonly f = new Float64Array(this.fbuf);
  readonly fw = new Uint32Array(this.fbuf);
  pc = 0;
  nextPc = 0;
  readonly mem = new Memory();
  stop = STOP_NONE;
  /** Set when stop === STOP_TRAP. */
  trapInfo: SimError | null = null;
  /** Generic CSR storage (Jupiter 3 let programs use any CSR number). */
  private readonly csrs = new Int32Array(4096);
  /** Retired instructions and cycles (doubles, exact to 2^53). */
  instret = 0;
  cycle = 0;
  private reservation = -1;
  journal: Journal | null = null;
  /** Hook for ecall/ebreak (installed by the Session). */
  onEcall: () => void = () => {};
  onEbreak: () => void = () => {
    this.stop = STOP_EBREAK;
  };
  onFenceI: () => void = () => {};
  startTime = Date.now();

  resetRegisters(): void {
    this.x.fill(0);
    this.fw.fill(0);
    this.x[2] = STACK_POINTER;
    this.x[3] = GLOBAL_POINTER;
    this.csrs.fill(0);
    this.instret = 0;
    this.cycle = 0;
    this.reservation = -1;
    this.stop = STOP_NONE;
    this.trapInfo = null;
    this.startTime = Date.now();
  }

  // ---- journaled register writes used outside exec (ecalls, UI edits) ----------------------

  setX(i: number, v: number): void {
    if (i === 0) return;
    if (this.journal !== null) this.journal.xreg(i, this.x[i]!);
    this.x[i] = v;
  }

  // ---- CSRs --------------------------------------------------------------------------------

  csrRead(csr: number): number {
    switch (csr) {
      case CSR_FFLAGS:
        return this.csrs[CSR_FCSR]! & 0x1f;
      case CSR_FRM:
        return (this.csrs[CSR_FCSR]! >> 5) & 7;
      case CSR_FCSR:
        return this.csrs[CSR_FCSR]! & 0xff;
      case CSR_CYCLE:
        return this.cycle | 0;
      case CSR_CYCLEH:
        return Math.floor(this.cycle / 4294967296) | 0;
      case CSR_INSTRET:
        return this.instret | 0;
      case CSR_INSTRETH:
        return Math.floor(this.instret / 4294967296) | 0;
      case CSR_TIME:
        return (Date.now() - this.startTime) | 0;
      case CSR_TIMEH:
        return Math.floor((Date.now() - this.startTime) / 4294967296) | 0;
      default:
        return this.csrs[csr & 0xfff]!;
    }
  }

  csrWrite(csr: number, value: number): void {
    switch (csr) {
      case CSR_FFLAGS:
        this.writeFcsr((this.csrs[CSR_FCSR]! & ~0x1f) | (value & 0x1f));
        return;
      case CSR_FRM:
        this.writeFcsr((this.csrs[CSR_FCSR]! & ~0xe0) | ((value & 7) << 5));
        return;
      case CSR_FCSR:
        this.writeFcsr(value & 0xff);
        return;
      case CSR_CYCLE:
      case CSR_CYCLEH:
      case CSR_INSTRET:
      case CSR_INSTRETH:
      case CSR_TIME:
      case CSR_TIMEH:
        // Read-only counters: writes are ignored (no trap, Jupiter 3 behaviour).
        return;
      default: {
        const i = csr & 0xfff;
        if (this.journal !== null) this.journal.csr(i, this.csrs[i]!);
        this.csrs[i] = value;
      }
    }
  }

  /** Unjournaled CSR write used when undoing a step. */
  csrWriteRaw(i: number, v: number): void {
    this.csrs[i & 0xfff] = v;
  }

  setReservationRaw(v: number): void {
    this.reservation = v;
  }

  private writeFcsr(v: number): void {
    if (this.journal !== null) this.journal.csr(CSR_FCSR, this.csrs[CSR_FCSR]!);
    this.csrs[CSR_FCSR] = v;
  }

  setFflags(mask: number): void {
    if (mask === 0) return;
    const cur = this.csrs[CSR_FCSR]!;
    if ((cur & mask) === mask) return;
    this.writeFcsr(cur | mask);
  }

  roundingMode(rm: number): number {
    if (rm === 7) rm = (this.csrs[CSR_FCSR]! >> 5) & 7;
    if (rm > 4) {
      this.trap('illegal-instruction');
      return 0;
    }
    return rm;
  }

  // ---- floating-point register access ------------------------------------------------------

  getF32Bits(i: number): number {
    return this.fw[2 * i + 1] === 0xffffffff ? this.fw[2 * i]! : CANONICAL_NAN_F32;
  }

  setF32Bits(i: number, bits: number): void {
    if (this.journal !== null) this.journal.freg(i, this.fw[2 * i]!, this.fw[2 * i + 1]!);
    this.fw[2 * i] = bits;
    this.fw[2 * i + 1] = 0xffffffff;
  }

  getF32(i: number): number {
    return bitsToF32(this.getF32Bits(i));
  }

  setF32(i: number, value: number): void {
    this.setF32Bits(i, Number.isNaN(value) ? CANONICAL_NAN_F32 : f32ToBits(value));
  }

  /** Journaled double write (exec functions for D must call this instead of writing `f` directly). */
  setF64(i: number, value: number): void {
    if (this.journal !== null) this.journal.freg(i, this.fw[2 * i]!, this.fw[2 * i + 1]!);
    this.f[i] = value;
  }

  setF64Bits(i: number, lo: number, hi: number): void {
    if (this.journal !== null) this.journal.freg(i, this.fw[2 * i]!, this.fw[2 * i + 1]!);
    this.fw[2 * i] = lo;
    this.fw[2 * i + 1] = hi;
  }

  // ---- system ------------------------------------------------------------------------------

  ecall(): void {
    this.onEcall();
  }

  ebreak(): void {
    this.onEbreak();
  }

  fence(): void {}

  fenceI(): void {
    this.onFenceI();
  }

  reserve(addr: number): void {
    if (this.journal !== null) this.journal.resv(this.reservation);
    this.reservation = addr;
  }

  checkReservation(addr: number): boolean {
    const ok = this.reservation === addr;
    if (this.journal !== null) this.journal.resv(this.reservation);
    this.reservation = -1;
    return ok;
  }

  trap(kind: TrapKind, addr?: number): void {
    if (this.stop === STOP_TRAP) return; // keep the first trap
    const messages: Record<TrapKind, string> = {
      'invalid-address': `invalid memory address ${hex(addr ?? 0)}`,
      misaligned: `misaligned memory access at ${hex(addr ?? 0)}`,
      'illegal-instruction': 'illegal instruction',
      'non-instruction': `attempt to execute non-instruction at ${hex(this.pc)}`,
      'reserved-csr': 'access to a reserved CSR',
    };
    const info: SimError = { kind, message: messages[kind], pc: this.pc };
    if (addr !== undefined) info.addr = addr;
    this.trapInfo = info;
    this.stop = STOP_TRAP;
  }

  runtimeError(message: string): void {
    this.trapInfo = { kind: 'runtime', message, pc: this.pc };
    this.stop = STOP_TRAP;
  }
}

export function hex(v: number): string {
  return '0x' + (v >>> 0).toString(16).padStart(8, '0');
}

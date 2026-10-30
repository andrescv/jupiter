/** Predecoded text segment: parallel typed arrays indexed by 2-byte slot. */

import type { Instr } from '@jupitersim/isa';
import { type Dispatch, decodeWith, OP_BREAK, OP_CONT, OP_INVALID } from '@jupitersim/isa';
import type { Memory } from './memory.ts';

export class Predecoded {
  op: Uint16Array;
  len: Uint8Array;
  a: Int32Array;
  imm: Int32Array;
  /** Entry id of the matched table entry (differs from op for compressed instructions). */
  entry: Uint16Array;
  readonly start: number;
  readonly slots: number;
  /** Original op saved while a breakpoint is armed. */
  private readonly saved = new Map<number, number>();

  constructor(
    start: number,
    byteLength: number,
    private readonly dispatch: Dispatch,
    private readonly byMnemonic: ReadonlyMap<string, Instr>,
  ) {
    this.start = start;
    this.slots = byteLength >>> 1;
    this.op = new Uint16Array(this.slots);
    this.len = new Uint8Array(this.slots);
    this.a = new Int32Array(this.slots);
    this.imm = new Int32Array(this.slots);
    this.entry = new Uint16Array(this.slots);
  }

  slotOf(pc: number): number {
    return (pc - this.start) >>> 1;
  }

  /** Decode every slot from memory. */
  decodeAll(mem: Memory): void {
    this.saved.clear();
    let s = 0;
    while (s < this.slots) {
      s += this.decodeSlot(mem, s);
    }
  }

  /** Decode the instruction at slot `s`; returns the number of slots consumed (1 or 2). */
  decodeSlot(mem: Memory, s: number): number {
    const addr = this.start + s * 2;
    const hw = mem.peekByte(addr) | (mem.peekByte(addr + 1) << 8);
    let word = hw;
    if ((hw & 3) === 3) word = hw | (mem.peekByte(addr + 2) << 16) | (mem.peekByte(addr + 3) << 24);
    const d = decodeWith(this.dispatch, this.byMnemonic, word);
    if (d === null) {
      this.op[s] = OP_INVALID;
      this.len[s] = (hw & 3) === 3 ? 4 : 2;
      this.a[s] = 0;
      this.imm[s] = word;
      this.entry[s] = OP_INVALID;
      return 1;
    }
    this.op[s] = d.id;
    this.len[s] = d.len;
    this.a[s] = d.a;
    this.imm[s] = d.imm;
    this.entry[s] = d.entryId;
    if (d.len === 4 && s + 1 < this.slots) {
      this.op[s + 1] = OP_CONT;
      this.len[s + 1] = 2;
      this.entry[s + 1] = OP_CONT;
      return 2;
    }
    return 1;
  }

  /** Re-decode after a store into the text range. */
  invalidate(mem: Memory, addr: number): void {
    // The store may affect the instruction starting at this slot or the previous one (a 4-byte
    // instruction whose second half was written).
    const s = this.slotOf(addr & ~1);
    const from = Math.max(0, s - 1);
    const to = Math.min(this.slots - 1, s + 1);
    for (let i = from; i <= to; i++) {
      if (this.saved.has(i)) this.saved.delete(i);
    }
    let i = from;
    while (i <= to) i += this.decodeSlot(mem, i);
  }

  setBreakpoint(pc: number): boolean {
    const s = this.slotOf(pc);
    if (s >= this.slots || this.op[s] === OP_CONT) return false;
    if (this.saved.has(s)) return true;
    this.saved.set(s, this.op[s]!);
    this.op[s] = OP_BREAK;
    return true;
  }

  clearBreakpoint(pc: number): void {
    const s = this.slotOf(pc);
    const orig = this.saved.get(s);
    if (orig === undefined) return;
    this.op[s] = orig;
    this.saved.delete(s);
  }

  /** The real op id at a slot (ignoring an armed breakpoint). */
  realOp(s: number): number {
    return this.saved.get(s) ?? this.op[s]!;
  }

  hasBreakpoint(pc: number): boolean {
    return this.saved.has(this.slotOf(pc));
  }

  breakpoints(): number[] {
    return [...this.saved.keys()].map((s) => this.start + s * 2).sort((a, b) => a - b);
  }
}

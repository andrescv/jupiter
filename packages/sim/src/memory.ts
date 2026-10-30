/** Sparse paged memory with Jupiter 3 permission ranges, journaling and cache observation. */
import {
  type MachineMemory,
  RESERVED_HIGH_START,
  RESERVED_LOW_END,
  type TrapKind,
} from '@jupitersim/isa';
import type { CacheSim } from './cache.ts';
import type { Journal } from './journal.ts';

const PAGE_BITS = 16;
const PAGE_SIZE = 1 << PAGE_BITS;
const PAGE_MASK = PAGE_SIZE - 1;
const NUM_PAGES = 1 << (32 - PAGE_BITS);

export type MemoryFaultHandler = (kind: TrapKind, addr: number) => void;

export class Memory implements MachineMemory {
  readonly pages: (Uint8Array | null)[] = new Array(NUM_PAGES).fill(null);
  readonly pages32: (Int32Array | null)[] = new Array(NUM_PAGES).fill(null);
  readonly dirty = new Uint8Array(NUM_PAGES);

  /** Readable window [readLo, readHi). */
  private readLo = RESERVED_LOW_END + 1;
  private readHi = RESERVED_HIGH_START;
  textStart = 0;
  textEnd = 0;
  rodataStart = 0;
  rodataEnd = 0;
  selfModifying = false;
  trapMisaligned = false;

  journal: Journal | null = null;
  cache: CacheSim | null = null;
  /** Invoked for stores into the text range when self-modifying code is allowed. */
  onTextStore: ((addr: number) => void) | null = null;
  fault: MemoryFaultHandler = () => {};

  reset(): void {
    this.pages.fill(null);
    this.pages32.fill(null);
    this.dirty.fill(0);
  }

  /** Allocate (if needed) and return the page holding `addr`. */
  page(addr: number): Uint8Array {
    const pi = addr >>> PAGE_BITS;
    let p = this.pages[pi]!;
    if (p === null) {
      p = new Uint8Array(PAGE_SIZE);
      this.pages[pi] = p;
      this.pages32[pi] = new Int32Array(p.buffer);
      if (this.journal !== null) this.journal.pageAlloc(pi);
    }
    return p;
  }

  /** Drop a page (used when undoing a step that allocated it). */
  freePage(pi: number): void {
    this.pages[pi] = null;
    this.pages32[pi] = null;
    this.dirty[pi] = 0;
  }

  /** Copy bytes in without permission checks or journaling (program loading). */
  write(addr: number, bytes: Uint8Array): void {
    let off = 0;
    while (off < bytes.length) {
      const a = (addr + off) >>> 0;
      const p = this.page(a);
      const start = a & PAGE_MASK;
      const n = Math.min(PAGE_SIZE - start, bytes.length - off);
      p.set(bytes.subarray(off, off + n), start);
      this.dirty[a >>> PAGE_BITS] = 1;
      off += n;
    }
  }

  /** Read bytes without permission checks (UI/introspection). Unallocated memory reads as 0. */
  read(addr: number, length: number): Uint8Array {
    const out = new Uint8Array(length);
    let off = 0;
    while (off < length) {
      const a = (addr + off) >>> 0;
      const p = this.pages[a >>> PAGE_BITS]!;
      const start = a & PAGE_MASK;
      const n = Math.min(PAGE_SIZE - start, length - off);
      if (p !== null) out.set(p.subarray(start, start + n), off);
      off += n;
    }
    return out;
  }

  /** Word at an aligned address without checks (UI). */
  peekWord(addr: number): number {
    const p = this.pages32[addr >>> PAGE_BITS]!;
    if (p === null) return 0;
    return p[(addr & PAGE_MASK) >>> 2]!;
  }

  peekByte(addr: number): number {
    const p = this.pages[addr >>> PAGE_BITS]!;
    return p === null ? 0 : p[addr & PAGE_MASK]!;
  }

  /** Write without checks (UI edits), journaled. */
  pokeWord(addr: number, value: number): void {
    const p = this.page(addr);
    const i = addr & PAGE_MASK & ~3;
    if (this.journal !== null)
      this.journal.mem(addr & ~3, this.pages32[addr >>> PAGE_BITS]![i >>> 2]!);
    this.pages32[addr >>> PAGE_BITS]![i >>> 2] = value;
    this.dirty[addr >>> PAGE_BITS] = 1;
    void p;
  }

  private canRead(addr: number): boolean {
    const u = addr >>> 0;
    return u >= this.readLo && u < this.readHi;
  }

  private canWrite(addr: number): boolean {
    const u = addr >>> 0;
    if (u < this.readLo || u >= this.readHi) return false;
    if (u >= this.rodataStart && u < this.rodataEnd) return false;
    if (u >= this.textStart && u < this.textEnd) return this.selfModifying;
    return true;
  }

  // ---- loads ------------------------------------------------------------------------------

  loadWord(addr: number): number {
    if ((addr & 3) === 0) {
      const p = this.pages32[addr >>> PAGE_BITS]!;
      if (p !== null && addr >>> 0 >= this.readLo && addr >>> 0 < this.readHi) {
        if (this.cache !== null) this.cache.access(addr, 4, false);
        return p[(addr & PAGE_MASK) >>> 2]!;
      }
    }
    return this.loadSlow(addr, 4, true);
  }

  loadHalf(addr: number): number {
    return (this.loadSlow(addr, 2, true) << 16) >> 16;
  }

  loadHalfU(addr: number): number {
    return this.loadSlow(addr, 2, true) & 0xffff;
  }

  loadByte(addr: number): number {
    return (this.loadSlow(addr, 1, true) << 24) >> 24;
  }

  loadByteU(addr: number): number {
    return this.loadSlow(addr, 1, true) & 0xff;
  }

  private loadSlow(addr: number, size: number, signed: boolean): number {
    void signed;
    if (!this.canRead(addr) || !this.canRead((addr + size - 1) | 0)) {
      this.fault('invalid-address', addr);
      return 0;
    }
    if (this.trapMisaligned && (addr & (size - 1)) !== 0) {
      this.fault('misaligned', addr);
      return 0;
    }
    if (this.cache !== null) this.cache.access(addr, size, false);
    let v = 0;
    for (let i = size - 1; i >= 0; i--) {
      const a = (addr + i) >>> 0;
      const p = this.pages[a >>> PAGE_BITS]!;
      v = (v << 8) | (p === null ? 0 : p[a & PAGE_MASK]!);
    }
    return v;
  }

  // ---- stores -----------------------------------------------------------------------------

  storeWord(addr: number, value: number): void {
    if ((addr & 3) === 0) {
      const pi = addr >>> PAGE_BITS;
      const p = this.pages32[pi]!;
      if (p !== null && this.canWrite(addr)) {
        const i = (addr & PAGE_MASK) >>> 2;
        if (this.journal !== null) this.journal.mem(addr, p[i]!);
        if (this.cache !== null) this.cache.access(addr, 4, true);
        p[i] = value;
        this.dirty[pi] = 1;
        if (
          this.onTextStore !== null &&
          addr >>> 0 >= this.textStart &&
          addr >>> 0 < this.textEnd
        ) {
          this.onTextStore(addr);
        }
        return;
      }
    }
    this.storeSlow(addr, 4, value);
  }

  storeHalf(addr: number, value: number): void {
    this.storeSlow(addr, 2, value);
  }

  storeByte(addr: number, value: number): void {
    this.storeSlow(addr, 1, value);
  }

  private storeSlow(addr: number, size: number, value: number): void {
    if (!this.canWrite(addr) || !this.canWrite((addr + size - 1) | 0)) {
      this.fault('invalid-address', addr);
      return;
    }
    if (this.trapMisaligned && (addr & (size - 1)) !== 0) {
      this.fault('misaligned', addr);
      return;
    }
    if (this.cache !== null) this.cache.access(addr, size, true);
    // Journal the containing word(s) before modifying.
    if (this.journal !== null) {
      const first = addr & ~3;
      const last = (addr + size - 1) & ~3;
      this.journal.mem(first, this.peekWord(first));
      if (last !== first) this.journal.mem(last, this.peekWord(last));
    }
    for (let i = 0; i < size; i++) {
      const a = (addr + i) >>> 0;
      const p = this.page(a);
      p[a & PAGE_MASK] = (value >> (i * 8)) & 0xff;
      this.dirty[a >>> PAGE_BITS] = 1;
    }
    if (this.onTextStore !== null && addr >>> 0 >= this.textStart && addr >>> 0 < this.textEnd) {
      this.onTextStore(addr);
    }
  }

  /** Pages currently allocated (indices). */
  allocatedPages(): number[] {
    const out: number[] = [];
    for (let i = 0; i < NUM_PAGES; i++) if (this.pages[i] !== null) out.push(i);
    return out;
  }
}

export { PAGE_BITS, PAGE_MASK, PAGE_SIZE };

/**
 * Undo journal: a ring of fixed-size records grouped into step frames.
 * Powers back-stepping, "what changed" views and cache-state restore.
 */

export const J_XREG = 1; // a = index, b = old value
export const J_FREG = 2; // a = index, b = old lo, c = old hi
export const J_CSR = 3; // a = csr, b = old
export const J_MEM = 4; // a = word address, b = old word
export const J_HEAP = 5; // b = old break
export const J_PC = 6; // b = pc at frame start (always first record of a frame)
export const J_RESV = 7; // b = old reservation (or -1)
export const J_CACHE_BLOCK = 8; // a = packed set/way, b = old tag/valid, c = old meta
export const J_CACHE_STATS = 9; // a = old accesses, b = old hits
export const J_PAGE_ALLOC = 10; // a = page index (page was created in this step)

const REC = 4; // ints per record

export interface FrameRecord {
  tag: number;
  a: number;
  b: number;
  c: number;
}

export class Journal {
  private buf: Int32Array;
  /** Record indices (not int indices). */
  private head = 0; // next write position
  private count = 0; // records stored
  /** Frame start record index per frame, ring. */
  private frameStarts: Int32Array;
  private frameHead = 0;
  private frameCount = 0;
  /** Total steps recorded since reset (monotonic). */
  stepIndex = 0;
  enabled = true;

  constructor(
    readonly maxFrames = 2000,
    initialRecords = 1 << 16,
  ) {
    this.buf = new Int32Array(initialRecords * REC);
    this.frameStarts = new Int32Array(maxFrames + 1);
  }

  get frames(): number {
    return this.frameCount;
  }

  private get capacity(): number {
    return this.buf.length / REC;
  }

  reset(): void {
    this.head = 0;
    this.count = 0;
    this.frameHead = 0;
    this.frameCount = 0;
    this.stepIndex = 0;
  }

  /** Start a new frame. Drops the oldest frame when the frame ring is full. */
  beginStep(pc: number): void {
    if (this.frameCount === this.maxFrames) this.dropOldestFrame();
    this.frameStarts[this.frameHead] = this.head;
    this.frameHead = (this.frameHead + 1) % this.frameStarts.length;
    this.frameCount++;
    this.stepIndex++;
    this.push(J_PC, 0, pc, 0);
  }

  private dropOldestFrame(): void {
    if (this.frameCount === 0) return;
    const oldestIdx =
      (this.frameHead - this.frameCount + this.frameStarts.length) % this.frameStarts.length;
    const nextIdx = (oldestIdx + 1) % this.frameStarts.length;
    const start = this.frameStarts[oldestIdx]!;
    const end = this.frameCount > 1 ? this.frameStarts[nextIdx]! : this.head;
    const removed = (end - start + this.capacity) % this.capacity;
    this.count -= this.frameCount > 1 ? removed : this.count;
    this.frameCount--;
  }

  private push(tag: number, a: number, b: number, c: number): void {
    if (this.count === this.capacity) {
      // Try to free space by dropping old frames; if only the current frame remains, grow.
      if (this.frameCount > 1) this.dropOldestFrame();
      if (this.count === this.capacity) this.grow();
    }
    const i = this.head * REC;
    this.buf[i] = tag;
    this.buf[i + 1] = a;
    this.buf[i + 2] = b;
    this.buf[i + 3] = c;
    this.head = (this.head + 1) % this.capacity;
    this.count++;
  }

  private grow(): void {
    const oldCap = this.capacity;
    const nb = new Int32Array(oldCap * 2 * REC);
    // Linearize: oldest record first.
    const tail = (this.head - this.count + oldCap) % oldCap;
    for (let i = 0; i < this.count; i++) {
      const src = ((tail + i) % oldCap) * REC;
      nb.set(this.buf.subarray(src, src + REC), i * REC);
    }
    // Rebase frame starts.
    for (let f = 0; f < this.frameCount; f++) {
      const fi =
        (this.frameHead - this.frameCount + f + this.frameStarts.length) % this.frameStarts.length;
      this.frameStarts[fi] = (this.frameStarts[fi]! - tail + oldCap) % oldCap;
    }
    this.buf = nb;
    this.head = this.count;
  }

  xreg(idx: number, old: number): void {
    this.push(J_XREG, idx, old, 0);
  }
  freg(idx: number, lo: number, hi: number): void {
    this.push(J_FREG, idx, lo, hi);
  }
  csr(num: number, old: number): void {
    this.push(J_CSR, num, old, 0);
  }
  mem(wordAddr: number, old: number): void {
    this.push(J_MEM, wordAddr, old, 0);
  }
  heap(old: number): void {
    this.push(J_HEAP, 0, old, 0);
  }
  resv(old: number): void {
    this.push(J_RESV, 0, old, 0);
  }
  cacheBlock(packed: number, oldTag: number, oldMeta: number): void {
    this.push(J_CACHE_BLOCK, packed, oldTag, oldMeta);
  }
  cacheStats(accesses: number, hits: number): void {
    this.push(J_CACHE_STATS, accesses, hits, 0);
  }
  pageAlloc(page: number): void {
    this.push(J_PAGE_ALLOC, page, 0, 0);
  }

  /** Records of the most recent frame, oldest first. */
  lastFrame(): FrameRecord[] {
    return this.frame(this.frameCount - 1);
  }

  /** Records of frame `k` (0 = oldest kept), oldest first. */
  frame(k: number): FrameRecord[] {
    if (k < 0 || k >= this.frameCount) return [];
    const cap = this.capacity;
    const fi =
      (this.frameHead - this.frameCount + k + this.frameStarts.length) % this.frameStarts.length;
    const start = this.frameStarts[fi]!;
    const end =
      k === this.frameCount - 1 ? this.head : this.frameStarts[(fi + 1) % this.frameStarts.length]!;
    const n = (end - start + cap) % cap;
    const out: FrameRecord[] = [];
    for (let i = 0; i < n; i++) {
      const r = ((start + i) % cap) * REC;
      out.push({
        tag: this.buf[r]!,
        a: this.buf[r + 1]!,
        b: this.buf[r + 2]!,
        c: this.buf[r + 3]!,
      });
    }
    return out;
  }

  /**
   * Pop the most recent frame, invoking `undo` for each record from newest to oldest.
   * Returns false when there is no frame to pop.
   */
  popFrame(undo: (tag: number, a: number, b: number, c: number) => void): boolean {
    if (this.frameCount === 0) return false;
    const cap = this.capacity;
    const fi = (this.frameHead - 1 + this.frameStarts.length) % this.frameStarts.length;
    const start = this.frameStarts[fi]!;
    const n = (this.head - start + cap) % cap;
    for (let i = n - 1; i >= 0; i--) {
      const r = ((start + i) % cap) * REC;
      undo(this.buf[r]!, this.buf[r + 1]!, this.buf[r + 2]!, this.buf[r + 3]!);
    }
    this.head = start;
    this.count -= n;
    this.frameHead = fi;
    this.frameCount--;
    this.stepIndex--;
    return true;
  }
}

/**
 * Cache simulator with Jupiter 3 semantics: one access per load/store, an access hits only if
 * every byte hits, write misses do not allocate, policies LRU (age counter), FIFO and RAND.
 */
import type { Journal } from './journal.ts';

export type ReplacePolicy = 'LRU' | 'FIFO' | 'RAND';

export interface CacheConfig {
  associativity: number;
  blockSize: number;
  numBlocks: number;
  policy: ReplacePolicy;
}

export const DEFAULT_CACHE: CacheConfig = {
  associativity: 1,
  blockSize: 16,
  numBlocks: 4,
  policy: 'LRU',
};

export interface CacheBlockView {
  set: number;
  way: number;
  valid: boolean;
  tag: number;
  age: number;
  state: 'empty' | 'hit' | 'miss';
}

export interface CacheStats {
  accesses: number;
  hits: number;
  misses: number;
  hitRate: number;
}

function isPow2(n: number): boolean {
  return n > 0 && (n & (n - 1)) === 0;
}

function log2(n: number): number {
  return 31 - Math.clz32(n);
}

export class CacheSim {
  config: CacheConfig = { ...DEFAULT_CACHE };
  private numSets = 4;
  private indexShift = 4;
  private indexMask = 3;
  /** Per block: tag (-1 = invalid). */
  private tags = new Int32Array(4);
  /** Per block: age (LRU) */
  private ages = new Int32Array(4);
  /** Per set FIFO/RAND queue: next victim way. */
  private fifoNext = new Int32Array(4);
  /** Last access result per block (for the UI). */
  private state = new Uint8Array(4); // 0 empty, 1 hit, 2 miss
  accesses = 0;
  hits = 0;
  journal: Journal | null = null;
  random: () => number = Math.random;

  constructor(config?: Partial<CacheConfig>) {
    this.configure(config ?? {});
  }

  /** Validate and apply a configuration; resets contents. */
  configure(c: Partial<CacheConfig>): void {
    const next = { ...this.config, ...c };
    if (!isPow2(next.blockSize))
      throw new Error(`block size must be a power of two (got ${next.blockSize})`);
    if (!isPow2(next.numBlocks))
      throw new Error(`number of blocks must be a power of two (got ${next.numBlocks})`);
    if (!isPow2(next.associativity) || next.associativity > next.numBlocks) {
      throw new Error(
        `associativity must be a power of two not greater than the number of blocks (got ${next.associativity})`,
      );
    }
    this.config = next;
    this.numSets = next.numBlocks / next.associativity;
    this.indexShift = log2(next.blockSize);
    this.indexMask = this.numSets - 1;
    this.tags = new Int32Array(next.numBlocks).fill(-1);
    this.ages = new Int32Array(next.numBlocks);
    this.fifoNext = new Int32Array(this.numSets);
    this.state = new Uint8Array(next.numBlocks);
    this.accesses = 0;
    this.hits = 0;
  }

  reset(): void {
    this.configure({});
  }

  get cacheSize(): number {
    return this.config.blockSize * this.config.numBlocks;
  }

  stats(): CacheStats {
    return {
      accesses: this.accesses,
      hits: this.hits,
      misses: this.accesses - this.hits,
      hitRate: this.accesses === 0 ? 0 : this.hits / this.accesses,
    };
  }

  blocks(): CacheBlockView[] {
    const out: CacheBlockView[] = [];
    const ways = this.config.associativity;
    for (let b = 0; b < this.config.numBlocks; b++) {
      out.push({
        set: Math.floor(b / ways),
        way: b % ways,
        valid: this.tags[b]! !== -1,
        tag: this.tags[b]!,
        age: this.ages[b]!,
        state: this.state[b] === 1 ? 'hit' : this.state[b] === 2 ? 'miss' : 'empty',
      });
    }
    return out;
  }

  /** Record one access of `size` bytes at `addr`. */
  access(addr: number, size: number, isStore: boolean): void {
    if (this.journal !== null) this.journal.cacheStats(this.accesses, this.hits);
    let all = true;
    for (let i = 0; i < size; i++) {
      const a = (addr + i) >>> 0;
      const tag = a >>> (this.indexShift + log2(this.numSets));
      const set = (a >>> this.indexShift) & this.indexMask;
      const hit = isStore ? this.writeByte(set, tag) : this.readByte(set, tag);
      if (!hit) all = false;
    }
    this.accesses++;
    if (all) this.hits++;
  }

  private setBlock(b: number, tag: number, age: number, st: number): void {
    if (this.journal !== null)
      this.journal.cacheBlock(b, this.tags[b]!, (this.ages[b]! << 2) | this.state[b]!);
    this.tags[b] = tag;
    this.ages[b] = age;
    this.state[b] = st;
  }

  private readByte(set: number, tag: number): boolean {
    const ways = this.config.associativity;
    const base = set * ways;
    for (let w = 0; w < ways; w++) {
      const b = base + w;
      if (this.tags[b] === tag) {
        this.setBlock(b, tag, this.config.policy === 'LRU' ? this.ages[b]! + 1 : this.ages[b]!, 1);
        return true;
      }
    }
    const victim = this.evict(set, true);
    this.setBlock(base + victim, tag, 1, 2);
    return false;
  }

  private writeByte(set: number, tag: number): boolean {
    const ways = this.config.associativity;
    const base = set * ways;
    for (let w = 0; w < ways; w++) {
      const b = base + w;
      if (this.tags[b] === tag) {
        this.setBlock(b, tag, this.config.policy === 'LRU' ? this.ages[b]! + 1 : this.ages[b]!, 1);
        return true;
      }
    }
    // Write miss: no allocation (Jupiter 3), but mark the would-be victim as missed.
    const victim = this.evict(set, false);
    const b = base + victim;
    this.setBlock(b, this.tags[b]!, this.ages[b]!, 2);
    return false;
  }

  private evict(set: number, read: boolean): number {
    const ways = this.config.associativity;
    const base = set * ways;
    for (let w = 0; w < ways; w++) if (this.tags[base + w] === -1) return w;
    switch (this.config.policy) {
      case 'LRU': {
        let min = 0;
        for (let w = 1; w < ways; w++) if (this.ages[base + w]! < this.ages[base + min]!) min = w;
        return min;
      }
      case 'FIFO': {
        const w = this.fifoNext[set]!;
        if (read) {
          if (this.journal !== null) this.journal.cacheBlock(-1 - set, w, 0);
          this.fifoNext[set] = (w + 1) % ways;
        }
        return w;
      }
      default: {
        return Math.floor(this.random() * ways) % ways;
      }
    }
  }

  /** Undo a journal record written by this cache. */
  undoBlock(packed: number, oldTag: number, oldMeta: number): void {
    if (packed < 0) {
      this.fifoNext[-1 - packed] = oldTag;
      return;
    }
    this.tags[packed] = oldTag;
    this.ages[packed] = oldMeta >> 2;
    this.state[packed] = oldMeta & 3;
  }

  undoStats(accesses: number, hits: number): void {
    this.accesses = accesses;
    this.hits = hits;
  }
}

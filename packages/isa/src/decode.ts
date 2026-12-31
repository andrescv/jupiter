/** Generic operand extraction for 32-bit instructions and the decode dispatch tables. */
import { popcount } from './bits.ts';
import type { Decoded, ImmKind, Instr } from './types.ts';

/** I-type: sign-extended 12-bit immediate from bits 31..20. */
export function decImmI(w: number): number {
  return w >> 20;
}

/** S-type: sign-extended 12-bit immediate from bits 31..25 and 11..7. */
export function decImmS(w: number): number {
  return ((w >> 25) << 5) | ((w >>> 7) & 0x1f);
}

/** B-type: sign-extended 13-bit branch offset (always even) from bits 31, 7, 30..25 and 11..8. */
export function decImmB(w: number): number {
  return (
    ((w >> 31) << 12) |
    (((w >>> 7) & 1) << 11) |
    (((w >>> 25) & 0x3f) << 5) |
    (((w >>> 8) & 0xf) << 1)
  );
}

/** U-type: the upper 20 bits, already shifted into place (low 12 bits are zero). */
export function decImmU(w: number): number {
  return w & 0xfffff000;
}

/** J-type: sign-extended 21-bit jump offset (always even) from bits 31, 19..12, 20 and 30..21. */
export function decImmJ(w: number): number {
  return ((w >> 31) << 20) | (w & 0xff000) | (((w >>> 20) & 1) << 11) | (((w >>> 21) & 0x3ff) << 1);
}

/** Extract the immediate of the given kind from a 32-bit word; 0 for kinds with no immediate. */
export function decImm(kind: ImmKind, w: number): number {
  switch (kind) {
    case 'I':
      return decImmI(w);
    case 'S':
      return decImmS(w);
    case 'B':
      return decImmB(w);
    case 'U':
      return decImmU(w);
    case 'J':
      return decImmJ(w);
    case 'shamt':
      return (w >>> 20) & 0x1f;
    case 'csr':
      return w >>> 20;
    case 'fence':
      return (w >>> 20) & 0xff;
    default:
      return 0;
  }
}

/** Packed register fields of a 32-bit word: rd | rs1<<5 | rs2<<10 | rs3<<15 | rm<<20 | aq<<23 | rl<<24. */
export function decA(w: number): number {
  return (
    ((w >>> 7) & 31) |
    (((w >>> 15) & 31) << 5) |
    (((w >>> 20) & 31) << 10) |
    (((w >>> 27) & 31) << 15) |
    (((w >>> 12) & 7) << 20) |
    (((w >>> 26) & 1) << 23) |
    (((w >>> 25) & 1) << 24)
  );
}

/** Lookup tables that narrow a word to a handful of candidate entries before matching. */
export interface Dispatch {
  /** 128 buckets by opcode (bits 6:0), entries sorted by specificity. */
  by32: Instr[][];
  /** 32 buckets by (op[1:0] | funct3<<2) for 16-bit instructions. */
  by16: Instr[][];
}

/** Bucket instruction entries by opcode (32-bit) or by op and funct3 (16-bit), most specific first. */
export function buildDispatch(instrs: readonly Instr[]): Dispatch {
  const by32: Instr[][] = Array.from({ length: 128 }, () => []);
  const by16: Instr[][] = Array.from({ length: 32 }, () => []);
  for (const ins of instrs) {
    if (ins.len === 4) {
      // The opcode must be fully specified by the mask (always true for the base ISA).
      by32[ins.match & 0x7f]!.push(ins);
    } else {
      const op = ins.match & 3;
      if ((ins.mask & 0xe000) === 0xe000) {
        by16[op | (((ins.match >>> 13) & 7) << 2)]!.push(ins);
      } else {
        for (let f3 = 0; f3 < 8; f3++) by16[op | (f3 << 2)]!.push(ins);
      }
    }
  }
  const bySpecificity = (a: Instr, b: Instr) => popcount(b.mask) - popcount(a.mask);
  for (const b of by32) b.sort(bySpecificity);
  for (const b of by16) b.sort(bySpecificity);
  return { by32, by16 };
}

/** First entry whose mask, match and optional extra check accept the 32-bit word, or null. */
export function findEntry32(d: Dispatch, w: number): Instr | null {
  const bucket = d.by32[w & 0x7f]!;
  for (let i = 0; i < bucket.length; i++) {
    const ins = bucket[i]!;
    if ((w & ins.mask) === ins.match && (ins.extraMatch === undefined || ins.extraMatch(w))) {
      return ins;
    }
  }
  return null;
}

/** First entry whose mask, match and optional extra check accept the 16-bit halfword, or null. */
export function findEntry16(d: Dispatch, hw: number): Instr | null {
  const bucket = d.by16[(hw & 3) | (((hw >>> 13) & 7) << 2)]!;
  for (let i = 0; i < bucket.length; i++) {
    const ins = bucket[i]!;
    if ((hw & ins.mask) === ins.match && (ins.extraMatch === undefined || ins.extraMatch(hw))) {
      return ins;
    }
  }
  return null;
}

/**
 * Decode one instruction at the start of `word`. For a 16-bit instruction only the low
 * halfword is examined. Returns null for an invalid encoding.
 */
export function decodeWith(
  d: Dispatch,
  byMnemonic: ReadonlyMap<string, Instr>,
  word: number,
): Decoded | null {
  if ((word & 3) !== 3) {
    const hw = word & 0xffff;
    const ins = findEntry16(d, hw);
    if (ins === null || ins.cdecode === undefined) return null;
    const r = ins.cdecode(hw);
    if (r === null) return null;
    const target = ins.expandsTo === undefined ? ins : byMnemonic.get(ins.expandsTo);
    if (target === undefined) return null;
    return { id: target.id, entryId: ins.id, len: 2, a: r.a, imm: r.imm };
  }
  const ins = findEntry32(d, word);
  if (ins === null) return null;
  return {
    id: ins.id,
    entryId: ins.id,
    len: 4,
    a: decA(word),
    imm: decImm(ins.imm, word),
  };
}

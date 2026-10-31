/** Immediate packers and the generic 32-bit encoder. */
import { bits as bf } from './bits.ts';
import type { ImmKind, Instr, OperandValues } from './types.ts';

/** I-type: 12-bit signed immediate in bits 31..20. */
export function encImmI(imm: number): number {
  return (imm & 0xfff) << 20;
}

/** S-type: 12-bit immediate split as imm[11:5] in 31..25 and imm[4:0] in 11..7. */
export function encImmS(imm: number): number {
  return (((imm >> 5) & 0x7f) << 25) | ((imm & 0x1f) << 7);
}

/** B-type: 13-bit even branch offset scattered over bits 31, 30..25, 11..8 and 7. */
export function encImmB(imm: number): number {
  return (
    (((imm >> 12) & 1) << 31) |
    (((imm >> 5) & 0x3f) << 25) |
    (((imm >> 1) & 0xf) << 8) |
    (((imm >> 11) & 1) << 7)
  );
}

/** `imm` is the full 32-bit value whose low 12 bits are ignored (i.e. already shifted). */
export function encImmU(imm: number): number {
  return imm & 0xfffff000;
}

/** J-type: 21-bit even jump offset scattered over bits 31, 30..21, 20 and 19..12. */
export function encImmJ(imm: number): number {
  return (
    (((imm >> 20) & 1) << 31) |
    (((imm >> 1) & 0x3ff) << 21) |
    (((imm >> 11) & 1) << 20) |
    (imm & 0xff000)
  );
}

/** Pack `imm` into its field(s) for the given immediate kind; 0 for kinds with no immediate. */
export function encImm(kind: ImmKind, imm: number): number {
  switch (kind) {
    case 'I':
      return encImmI(imm);
    case 'S':
      return encImmS(imm);
    case 'B':
      return encImmB(imm);
    case 'U':
      return encImmU(imm);
    case 'J':
      return encImmJ(imm);
    case 'shamt':
      return (imm & 0x1f) << 20;
    case 'csr':
      return (imm & 0xfff) << 20;
    case 'fence':
      return (imm & 0xff) << 20;
    default:
      return 0;
  }
}

/**
 * Encode a 32-bit instruction from operand values. Register fields that the instruction
 * does not use are left as in `match`. For compressed entries use `instr.cencode`.
 */
export function encode(instr: Instr, v: OperandValues): number {
  if (instr.len === 2) {
    throw new Error(`encode: ${instr.mnemonic} is a compressed instruction, use cencode`);
  }
  let w = instr.match;
  const ops = instr.operands;
  for (const op of ops) {
    switch (op) {
      case 'rd':
      case 'fd':
        w |= ((v.rd ?? 0) & 31) << 7;
        break;
      case 'rs1':
      case 'fs1':
        w |= ((v.rs1 ?? 0) & 31) << 15;
        break;
      case 'rs2':
      case 'fs2':
        w |= ((v.rs2 ?? 0) & 31) << 20;
        break;
      case 'rs3':
      case 'fs3':
        w |= ((v.rs3 ?? 0) & 31) << 27;
        break;
      case 'zimm5':
        w |= ((v.rs1 ?? 0) & 31) << 15;
        break;
      case 'rm':
        w |= ((v.rm ?? 7) & 7) << 12;
        break;
      case 'mem':
      case 'amem':
        w |= ((v.rs1 ?? 0) & 31) << 15;
        break;
      default:
        break;
    }
  }
  if (instr.flags & 0x1000 /* F_ATOMIC */) {
    w |= ((v.aq ?? 0) & 1) << 26;
    w |= ((v.rl ?? 0) & 1) << 25;
  }
  w |= encImm(instr.imm, v.imm ?? 0);
  return w | 0;
}

/** Field helpers for C encoders. */
export const cbits = bf;

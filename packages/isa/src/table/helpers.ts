/** Small helpers shared by table files. */
import type { Doc, Ext, Fmt, ImmKind, InstrDef, Operand } from '../types.ts';

export const RD = (a: number): number => a & 31;
export const RS1 = (a: number): number => (a >>> 5) & 31;
export const RS2 = (a: number): number => (a >>> 10) & 31;
export const RS3 = (a: number): number => (a >>> 15) & 31;
export const RM = (a: number): number => (a >>> 20) & 7;
export const AQ = (a: number): number => (a >>> 23) & 1;
export const RL = (a: number): number => (a >>> 24) & 1;

export interface DefInput {
  mnemonic: string;
  ext: Ext;
  fmt: Fmt;
  mask: number;
  match: number;
  operands: readonly Operand[];
  imm?: ImmKind;
  flags: number;
  exec: InstrDef['exec'];
  doc: Doc;
  extraMatch?: InstrDef['extraMatch'];
}

const DEFAULT_IMM: Record<Fmt, ImmKind> = {
  R: 'none',
  R4: 'none',
  I: 'I',
  S: 'S',
  B: 'B',
  U: 'U',
  J: 'J',
  CR: 'none',
  CI: 'none',
  CSS: 'none',
  CIW: 'none',
  CL: 'none',
  CS: 'none',
  CA: 'none',
  CB: 'none',
  CJ: 'none',
};

/** Define a 32-bit instruction. */
export function def(d: DefInput): InstrDef {
  const out: InstrDef = {
    mnemonic: d.mnemonic,
    ext: d.ext,
    fmt: d.fmt,
    len: 4,
    mask: d.mask | 0,
    match: d.match | 0,
    operands: d.operands,
    imm: d.imm ?? DEFAULT_IMM[d.fmt],
    flags: d.flags,
    exec: d.exec,
    doc: d.doc,
  };
  if (d.extraMatch) out.extraMatch = d.extraMatch;
  return out;
}

/** Common masks. */
export const MASK_R = 0xfe00707f; // funct7 | funct3 | opcode
export const MASK_I = 0x0000707f; // funct3 | opcode
export const MASK_U = 0x0000007f; // opcode
export const MASK_SHIFT = 0xfe00707f; // funct7 | funct3 | opcode (shamt in rs2)
export const MASK_R4 = 0x0600707f; // funct2 | funct3(rm) | opcode  -> rm not fixed
export const MASK_R4_RM = 0x0600007f; // funct2 | opcode (rm is an operand)
export const MASK_FP_RM = 0xfe00007f; // funct7 | opcode (rm operand)
export const MASK_FP_RS2 = 0xfff0007f; // funct7 | rs2 | opcode (rm operand)
export const MASK_FP_RS2_RM = 0xfff0707f; // funct7 | rs2 | funct3 | opcode

/** Build an R-type match from opcode/funct3/funct7. */
export function matchR(opcode: number, funct3: number, funct7: number): number {
  return (funct7 << 25) | (funct3 << 12) | opcode;
}

/** Build an I/S/B-type match from opcode/funct3 (also used by loads, stores and branches). */
export function matchI(opcode: number, funct3: number): number {
  return (funct3 << 12) | opcode;
}

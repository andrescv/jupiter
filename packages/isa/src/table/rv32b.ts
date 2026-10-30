/** Bit-manipulation extensions Zba (address generation), Zbb (basic) and Zbs (single-bit), RV32 subset. */
import { ctz32, popcount } from '../bits.ts';
import {
  type Doc,
  type Ext,
  F_READS_RS1,
  F_READS_RS2,
  F_WRITES_RD,
  type InstrDef,
} from '../types.ts';
import { def, MASK_R, MASK_SHIFT, matchR, RD, RS1, RS2 } from './helpers.ts';

const OP_OP = 0x33;
const OP_IMM = 0x13;
const RRR = F_WRITES_RD | F_READS_RS1 | F_READS_RS2;
const RRI = F_WRITES_RD | F_READS_RS1;
const SPEC = 'B §29';

/** funct7 | rs2 | funct3 | opcode: unary OP-IMM forms with the function selector in rs2. */
const MASK_UNARY = 0xfff0707f;

type Exec = InstrDef['exec'];

function docOf(name: string, summary: string, pseudocode: string, notes?: string): Doc {
  const doc: Doc = { name, summary, pseudocode, spec: SPEC };
  if (notes) doc.notes = notes;
  return doc;
}

/** R-type `mnemonic rd, rs1, rs2` on opcode OP. */
function rrr(
  ext: Ext,
  mnemonic: string,
  funct3: number,
  funct7: number,
  doc: Doc,
  exec: Exec,
): InstrDef {
  return def({
    mnemonic,
    ext,
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_OP, funct3, funct7),
    operands: ['rd', 'rs1', 'rs2'],
    flags: RRR,
    exec,
    doc,
  });
}

/** `mnemonic rd, rs1, shamt` on OP-IMM with the 5-bit shift amount in the rs2 field. */
function rri(
  ext: Ext,
  mnemonic: string,
  funct3: number,
  funct7: number,
  doc: Doc,
  exec: Exec,
): InstrDef {
  return def({
    mnemonic,
    ext,
    fmt: 'I',
    mask: MASK_SHIFT,
    match: matchR(OP_IMM, funct3, funct7),
    operands: ['rd', 'rs1', 'shamt'],
    imm: 'shamt',
    flags: RRI,
    exec,
    doc,
  });
}

/** Unary `mnemonic rd, rs1` where the full 12-bit immediate field selects the function. */
function unary(
  ext: Ext,
  mnemonic: string,
  opcode: number,
  funct3: number,
  imm12: number,
  doc: Doc,
  exec: Exec,
): InstrDef {
  return def({
    mnemonic,
    ext,
    fmt: 'I',
    mask: MASK_UNARY,
    match: (imm12 << 20) | (funct3 << 12) | opcode,
    operands: ['rd', 'rs1'],
    imm: 'none',
    flags: RRI,
    exec,
    doc,
  });
}

// ---------------------------------------------------------------------------
// Reference helpers (exported so the simulator and tests can share them).
// ---------------------------------------------------------------------------

/** Rotate the 32-bit value left by `n` (0..31). */
export function rol32(v: number, n: number): number {
  n &= 31;
  return n === 0 ? v | 0 : (v << n) | (v >>> (32 - n));
}

/** Rotate the 32-bit value right by `n` (0..31). */
export function ror32(v: number, n: number): number {
  n &= 31;
  return n === 0 ? v | 0 : (v >>> n) | (v << (32 - n));
}

/** Byte-wise OR-combine: each byte becomes 0xff if any of its bits is set, else 0x00. */
export function orcb32(v: number): number {
  let out = 0;
  for (let i = 0; i < 32; i += 8) {
    if ((v >>> i) & 0xff) out |= 0xff << i;
  }
  return out | 0;
}

/** Reverse the byte order of the 32-bit value. */
export function rev8_32(v: number): number {
  return (v >>> 24) | ((v >>> 8) & 0xff00) | ((v & 0xff00) << 8) | (v << 24) | 0;
}

// ---------------------------------------------------------------------------
// Zba: address generation
// ---------------------------------------------------------------------------

function shadd(n: number): InstrDef {
  return rrr(
    'Zba',
    `sh${n}add`,
    n * 2,
    0x10,
    docOf(
      `Shift Left by ${n} and Add`,
      `Adds rs2 to rs1 shifted left by ${n}; used to index arrays of ${1 << n}-byte elements.`,
      `x[rd] = (x[rs1] << ${n}) + x[rs2]`,
    ),
    (m, a) => {
      m.x[RD(a)] = ((m.x[RS1(a)]! << n) + m.x[RS2(a)]!) | 0;
    },
  );
}

export const ZBA: readonly InstrDef[] = [shadd(1), shadd(2), shadd(3)];

// ---------------------------------------------------------------------------
// Zbb: basic bit manipulation
// ---------------------------------------------------------------------------

export const ZBB: readonly InstrDef[] = [
  rrr(
    'Zbb',
    'andn',
    7,
    0x20,
    docOf(
      'AND with Inverted Operand',
      'Bitwise AND of rs1 and the complement of rs2.',
      'x[rd] = x[rs1] & ~x[rs2]',
    ),
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! & ~m.x[RS2(a)]!;
    },
  ),
  rrr(
    'Zbb',
    'orn',
    6,
    0x20,
    docOf(
      'OR with Inverted Operand',
      'Bitwise OR of rs1 and the complement of rs2.',
      'x[rd] = x[rs1] | ~x[rs2]',
    ),
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! | ~m.x[RS2(a)]!;
    },
  ),
  rrr(
    'Zbb',
    'xnor',
    4,
    0x20,
    docOf('Exclusive NOR', 'Bitwise exclusive NOR of rs1 and rs2.', 'x[rd] = ~(x[rs1] ^ x[rs2])'),
    (m, a) => {
      m.x[RD(a)] = ~(m.x[RS1(a)]! ^ m.x[RS2(a)]!);
    },
  ),
  unary(
    'Zbb',
    'clz',
    OP_IMM,
    1,
    0x600,
    docOf(
      'Count Leading Zeros',
      'Number of zero bits before the most-significant set bit; 32 when rs1 is zero.',
      'x[rd] = clz(x[rs1])',
    ),
    (m, a) => {
      m.x[RD(a)] = Math.clz32(m.x[RS1(a)]!);
    },
  ),
  unary(
    'Zbb',
    'ctz',
    OP_IMM,
    1,
    0x601,
    docOf(
      'Count Trailing Zeros',
      'Number of zero bits after the least-significant set bit; 32 when rs1 is zero.',
      'x[rd] = ctz(x[rs1])',
    ),
    (m, a) => {
      m.x[RD(a)] = ctz32(m.x[RS1(a)]!);
    },
  ),
  unary(
    'Zbb',
    'cpop',
    OP_IMM,
    1,
    0x602,
    docOf('Count Population', 'Number of set bits in rs1.', 'x[rd] = popcount(x[rs1])'),
    (m, a) => {
      m.x[RD(a)] = popcount(m.x[RS1(a)]!);
    },
  ),
  rrr(
    'Zbb',
    'max',
    6,
    0x05,
    docOf(
      'Maximum',
      'Signed maximum of rs1 and rs2.',
      'x[rd] = (x[rs1] <s x[rs2]) ? x[rs2] : x[rs1]',
    ),
    (m, a) => {
      m.x[RD(a)] = Math.max(m.x[RS1(a)]!, m.x[RS2(a)]!);
    },
  ),
  rrr(
    'Zbb',
    'maxu',
    7,
    0x05,
    docOf(
      'Maximum Unsigned',
      'Unsigned maximum of rs1 and rs2.',
      'x[rd] = (x[rs1] <u x[rs2]) ? x[rs2] : x[rs1]',
    ),
    (m, a) => {
      const x = m.x[RS1(a)]!;
      const y = m.x[RS2(a)]!;
      m.x[RD(a)] = x >>> 0 < y >>> 0 ? y : x;
    },
  ),
  rrr(
    'Zbb',
    'min',
    4,
    0x05,
    docOf(
      'Minimum',
      'Signed minimum of rs1 and rs2.',
      'x[rd] = (x[rs1] <s x[rs2]) ? x[rs1] : x[rs2]',
    ),
    (m, a) => {
      m.x[RD(a)] = Math.min(m.x[RS1(a)]!, m.x[RS2(a)]!);
    },
  ),
  rrr(
    'Zbb',
    'minu',
    5,
    0x05,
    docOf(
      'Minimum Unsigned',
      'Unsigned minimum of rs1 and rs2.',
      'x[rd] = (x[rs1] <u x[rs2]) ? x[rs1] : x[rs2]',
    ),
    (m, a) => {
      const x = m.x[RS1(a)]!;
      const y = m.x[RS2(a)]!;
      m.x[RD(a)] = x >>> 0 < y >>> 0 ? x : y;
    },
  ),
  unary(
    'Zbb',
    'sext.b',
    OP_IMM,
    1,
    0x604,
    docOf(
      'Sign-extend Byte',
      'Sign-extends the least-significant byte of rs1.',
      'x[rd] = sext(x[rs1][7:0])',
    ),
    (m, a) => {
      m.x[RD(a)] = (m.x[RS1(a)]! << 24) >> 24;
    },
  ),
  unary(
    'Zbb',
    'sext.h',
    OP_IMM,
    1,
    0x605,
    docOf(
      'Sign-extend Halfword',
      'Sign-extends the least-significant halfword of rs1.',
      'x[rd] = sext(x[rs1][15:0])',
    ),
    (m, a) => {
      m.x[RD(a)] = (m.x[RS1(a)]! << 16) >> 16;
    },
  ),
  unary(
    'Zbb',
    'zext.h',
    OP_OP,
    4,
    0x080,
    docOf(
      'Zero-extend Halfword',
      'Zero-extends the least-significant halfword of rs1.',
      'x[rd] = zext(x[rs1][15:0])',
      'On RV32 this is encoded as pack rd, rs1, zero (opcode OP, funct7 0x04).',
    ),
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! & 0xffff;
    },
  ),
  rrr(
    'Zbb',
    'rol',
    1,
    0x30,
    docOf(
      'Rotate Left',
      'Rotates rs1 left by the amount in the low 5 bits of rs2.',
      'x[rd] = x[rs1] <<< x[rs2][4:0]',
    ),
    (m, a) => {
      m.x[RD(a)] = rol32(m.x[RS1(a)]!, m.x[RS2(a)]!);
    },
  ),
  rrr(
    'Zbb',
    'ror',
    5,
    0x30,
    docOf(
      'Rotate Right',
      'Rotates rs1 right by the amount in the low 5 bits of rs2.',
      'x[rd] = x[rs1] >>> x[rs2][4:0]',
    ),
    (m, a) => {
      m.x[RD(a)] = ror32(m.x[RS1(a)]!, m.x[RS2(a)]!);
    },
  ),
  rri(
    'Zbb',
    'rori',
    5,
    0x30,
    docOf(
      'Rotate Right Immediate',
      'Rotates rs1 right by the 5-bit shift amount.',
      'x[rd] = x[rs1] >>> shamt',
    ),
    (m, a, imm) => {
      m.x[RD(a)] = ror32(m.x[RS1(a)]!, imm);
    },
  ),
  unary(
    'Zbb',
    'orc.b',
    OP_IMM,
    5,
    0x287,
    docOf(
      'Bitwise OR-Combine, Byte Granule',
      'Sets every bit of each byte to 1 if any bit of that byte in rs1 is set, else to 0.',
      'x[rd][i*8+7:i*8] = (x[rs1][i*8+7:i*8] != 0) ? 0xff : 0x00',
    ),
    (m, a) => {
      m.x[RD(a)] = orcb32(m.x[RS1(a)]!);
    },
  ),
  unary(
    'Zbb',
    'rev8',
    OP_IMM,
    5,
    0x698,
    docOf(
      'Byte-reverse Register',
      'Reverses the order of the bytes in rs1.',
      'x[rd] = x[rs1] with bytes reversed',
    ),
    (m, a) => {
      m.x[RD(a)] = rev8_32(m.x[RS1(a)]!);
    },
  ),
];

// ---------------------------------------------------------------------------
// Zbs: single-bit instructions
// ---------------------------------------------------------------------------

export const ZBS: readonly InstrDef[] = [
  rrr(
    'Zbs',
    'bclr',
    1,
    0x24,
    docOf(
      'Single-Bit Clear',
      'Clears the bit of rs1 indexed by the low 5 bits of rs2.',
      'x[rd] = x[rs1] & ~(1 << x[rs2][4:0])',
    ),
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! & ~(1 << (m.x[RS2(a)]! & 31));
    },
  ),
  rrr(
    'Zbs',
    'bext',
    5,
    0x24,
    docOf(
      'Single-Bit Extract',
      'Extracts the bit of rs1 indexed by the low 5 bits of rs2 into bit 0.',
      'x[rd] = (x[rs1] >> x[rs2][4:0]) & 1',
    ),
    (m, a) => {
      m.x[RD(a)] = (m.x[RS1(a)]! >>> (m.x[RS2(a)]! & 31)) & 1;
    },
  ),
  rrr(
    'Zbs',
    'binv',
    1,
    0x34,
    docOf(
      'Single-Bit Invert',
      'Inverts the bit of rs1 indexed by the low 5 bits of rs2.',
      'x[rd] = x[rs1] ^ (1 << x[rs2][4:0])',
    ),
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! ^ (1 << (m.x[RS2(a)]! & 31));
    },
  ),
  rrr(
    'Zbs',
    'bset',
    1,
    0x14,
    docOf(
      'Single-Bit Set',
      'Sets the bit of rs1 indexed by the low 5 bits of rs2.',
      'x[rd] = x[rs1] | (1 << x[rs2][4:0])',
    ),
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! | (1 << (m.x[RS2(a)]! & 31));
    },
  ),
  rri(
    'Zbs',
    'bclri',
    1,
    0x24,
    docOf(
      'Single-Bit Clear Immediate',
      'Clears the bit of rs1 indexed by the shift amount.',
      'x[rd] = x[rs1] & ~(1 << shamt)',
    ),
    (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! & ~(1 << imm);
    },
  ),
  rri(
    'Zbs',
    'bexti',
    5,
    0x24,
    docOf(
      'Single-Bit Extract Immediate',
      'Extracts the bit of rs1 indexed by the shift amount into bit 0.',
      'x[rd] = (x[rs1] >> shamt) & 1',
    ),
    (m, a, imm) => {
      m.x[RD(a)] = (m.x[RS1(a)]! >>> imm) & 1;
    },
  ),
  rri(
    'Zbs',
    'binvi',
    1,
    0x34,
    docOf(
      'Single-Bit Invert Immediate',
      'Inverts the bit of rs1 indexed by the shift amount.',
      'x[rd] = x[rs1] ^ (1 << shamt)',
    ),
    (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! ^ (1 << imm);
    },
  ),
  rri(
    'Zbs',
    'bseti',
    1,
    0x14,
    docOf(
      'Single-Bit Set Immediate',
      'Sets the bit of rs1 indexed by the shift amount.',
      'x[rd] = x[rs1] | (1 << shamt)',
    ),
    (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! | (1 << imm);
    },
  ),
];

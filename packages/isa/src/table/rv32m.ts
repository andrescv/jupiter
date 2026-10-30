/** RV32M integer multiplication and division. */
import { F_READS_RS1, F_READS_RS2, F_WRITES_RD, type InstrDef } from '../types.ts';
import { def, MASK_R, matchR, RD, RS1, RS2 } from './helpers.ts';

const OP_OP = 0x33;
const RRR = F_WRITES_RD | F_READS_RS1 | F_READS_RS2;
const SPEC = 'RV32M §12';

/** High 32 bits of the unsigned 64-bit product of two unsigned 32-bit values. */
export function mulhu(a: number, b: number): number {
  const a0 = a & 0xffff;
  const a1 = a >>> 16;
  const b0 = b & 0xffff;
  const b1 = b >>> 16;
  const t = a1 * b0 + Math.floor((a0 * b0) / 65536);
  const lo = (t % 65536) + a0 * b1;
  return (a1 * b1 + Math.floor(t / 65536) + Math.floor(lo / 65536)) >>> 0;
}

/** High 32 bits of the signed 64-bit product. */
export function mulh(a: number, b: number): number {
  const au = a >>> 0;
  const bu = b >>> 0;
  return (mulhu(au, bu) - (a < 0 ? bu : 0) - (b < 0 ? au : 0)) | 0;
}

/** High 32 bits of signed a times unsigned b. */
export function mulhsu(a: number, b: number): number {
  const au = a >>> 0;
  const bu = b >>> 0;
  return (mulhu(au, bu) - (a < 0 ? bu : 0)) | 0;
}

function r(
  mnemonic: string,
  funct3: number,
  name: string,
  pseudocode: string,
  summary: string,
  exec: InstrDef['exec'],
  notes?: string,
): InstrDef {
  const doc: InstrDef['doc'] = { name, summary, pseudocode, spec: SPEC };
  if (notes) doc.notes = notes;
  return def({
    mnemonic,
    ext: 'M',
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_OP, funct3, 1),
    operands: ['rd', 'rs1', 'rs2'],
    flags: RRR,
    exec,
    doc,
  });
}

export const RV32M: readonly InstrDef[] = [
  r(
    'mul',
    0,
    'Multiply',
    'x[rd] = (x[rs1] * x[rs2])[31:0]',
    'Low 32 bits of the product of rs1 and rs2.',
    (m, a) => {
      m.x[RD(a)] = Math.imul(m.x[RS1(a)]!, m.x[RS2(a)]!);
    },
  ),
  r(
    'mulh',
    1,
    'Multiply High',
    'x[rd] = (x[rs1] *s x[rs2])[63:32]',
    'High 32 bits of the signed product of rs1 and rs2.',
    (m, a) => {
      m.x[RD(a)] = mulh(m.x[RS1(a)]!, m.x[RS2(a)]!);
    },
  ),
  r(
    'mulhsu',
    2,
    'Multiply High Signed-Unsigned',
    'x[rd] = (x[rs1] *s/u x[rs2])[63:32]',
    'High 32 bits of signed rs1 times unsigned rs2.',
    (m, a) => {
      m.x[RD(a)] = mulhsu(m.x[RS1(a)]!, m.x[RS2(a)]!);
    },
  ),
  r(
    'mulhu',
    3,
    'Multiply High Unsigned',
    'x[rd] = (x[rs1] *u x[rs2])[63:32]',
    'High 32 bits of the unsigned product of rs1 and rs2.',
    (m, a) => {
      m.x[RD(a)] = mulhu(m.x[RS1(a)]! >>> 0, m.x[RS2(a)]! >>> 0) | 0;
    },
  ),
  r(
    'div',
    4,
    'Divide',
    'x[rd] = x[rs1] /s x[rs2]',
    'Signed division rounding toward zero.',
    (m, a) => {
      const d = m.x[RS2(a)]!;
      m.x[RD(a)] = d === 0 ? -1 : (m.x[RS1(a)]! / d) | 0;
    },
    'Division by zero yields -1; overflow (-2^31 / -1) yields -2^31.',
  ),
  r(
    'divu',
    5,
    'Divide Unsigned',
    'x[rd] = x[rs1] /u x[rs2]',
    'Unsigned division rounding toward zero.',
    (m, a) => {
      const d = m.x[RS2(a)]! >>> 0;
      m.x[RD(a)] = d === 0 ? -1 : ((m.x[RS1(a)]! >>> 0) / d) >>> 0;
    },
    'Division by zero yields 2^32 - 1.',
  ),
  r(
    'rem',
    6,
    'Remainder',
    'x[rd] = x[rs1] %s x[rs2]',
    'Signed remainder; the sign follows the dividend.',
    (m, a) => {
      const d = m.x[RS2(a)]!;
      const n = m.x[RS1(a)]!;
      m.x[RD(a)] = d === 0 ? n : (n % d) | 0;
    },
    'Remainder by zero yields the dividend; overflow yields 0.',
  ),
  r(
    'remu',
    7,
    'Remainder Unsigned',
    'x[rd] = x[rs1] %u x[rs2]',
    'Unsigned remainder.',
    (m, a) => {
      const d = m.x[RS2(a)]! >>> 0;
      const n = m.x[RS1(a)]! >>> 0;
      m.x[RD(a)] = d === 0 ? n | 0 : (n % d) | 0;
    },
    'Remainder by zero yields the dividend.',
  ),
];

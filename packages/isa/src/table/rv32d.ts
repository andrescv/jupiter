/** RV32D double-precision floating-point instructions. */
import {
  addF64,
  CANONICAL_NAN_F64_HI,
  CANONICAL_NAN_F64_LO,
  classifyF64,
  compareEq,
  compareLe,
  compareLt,
  cvtF64ToF32,
  cvtF64ToInt,
  cvtIntToF64,
  divF64,
  type FpResult,
  fmaF64,
  fmaxF64,
  fminF64,
  fsgnj32,
  isSignalingNaNF32Bits,
  isSignalingNaNF64Bits,
  mulF64,
  sqrtF64,
  subF64,
} from '../float.ts';
import { FF_NV } from '../registers.ts';
import {
  F_FP,
  F_FREG_DST,
  F_FREGS_SRC,
  F_LOAD,
  F_READS_RS1,
  F_READS_RS2,
  F_READS_RS3,
  F_STORE,
  F_WRITES_FD,
  F_WRITES_RD,
  type InstrDef,
  type Machine,
} from '../types.ts';
import {
  def,
  MASK_FP_RM,
  MASK_FP_RS2,
  MASK_FP_RS2_RM,
  MASK_R,
  MASK_R4_RM,
  matchI,
  matchR,
  RD,
  RM,
  RS1,
  RS2,
  RS3,
} from './helpers.ts';
import { writeF32 } from './rv32f.ts';

const OP_LOAD_FP = 0x07;
const OP_STORE_FP = 0x27;
const OP_FMADD = 0x43;
const OP_FMSUB = 0x47;
const OP_FNMSUB = 0x4b;
const OP_FNMADD = 0x4f;
const OP_FP = 0x53;
/** funct2 = 1 selects double precision in the R4 formats. */
const FUNCT2_D = 1 << 25;

const SPEC = 'RV32D §21';

const FFF = F_FP | F_WRITES_FD | F_FREG_DST | F_FREGS_SRC | F_READS_RS1 | F_READS_RS2;
const FFFF = FFF | F_READS_RS3;
const FF = F_FP | F_WRITES_FD | F_FREG_DST | F_FREGS_SRC | F_READS_RS1;
const XF = F_FP | F_WRITES_RD | F_FREGS_SRC | F_READS_RS1;
const XFF = XF | F_READS_RS2;
const FX = F_FP | F_WRITES_FD | F_FREG_DST | F_READS_RS1;

/** Write a double, forcing NaN results to the canonical NaN pattern. */
export function writeF64(m: Machine, rd: number, v: number): void {
  if (Number.isNaN(v)) {
    m.fw[2 * rd] = CANONICAL_NAN_F64_LO;
    m.fw[2 * rd + 1] = CANONICAL_NAN_F64_HI;
  } else {
    m.f[rd] = v;
  }
}

/** NV if the double in register i (already known to be NaN) is a signalling NaN. */
function snan(m: Machine, i: number, v: number): number {
  return Number.isNaN(v) && isSignalingNaNF64Bits(m.fw[2 * i]!, m.fw[2 * i + 1]!) ? FF_NV : 0;
}

function commit(m: Machine, rd: number, r: FpResult, extra: number): void {
  writeF64(m, rd, r.value);
  const flags = r.flags | extra;
  if (flags) m.setFflags(flags);
}

function fpBinary(
  mnemonic: string,
  funct7: number,
  name: string,
  pseudocode: string,
  summary: string,
  op: (a: number, b: number, rm: number) => FpResult,
  notes?: string,
): InstrDef {
  const doc: InstrDef['doc'] = { name, summary, pseudocode, spec: `${SPEC}.4` };
  if (notes) doc.notes = notes;
  return def({
    mnemonic,
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RM,
    match: matchR(OP_FP, 0, funct7),
    operands: ['fd', 'fs1', 'fs2', 'rm'],
    flags: FFF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const x = m.f[RS1(a)]!;
      const y = m.f[RS2(a)]!;
      commit(m, RD(a), op(x, y, rm), snan(m, RS1(a), x) | snan(m, RS2(a), y));
    },
    doc,
  });
}

function fpFma(
  mnemonic: string,
  opcode: number,
  name: string,
  pseudocode: string,
  summary: string,
  negProduct: boolean,
  negAddend: boolean,
): InstrDef {
  return def({
    mnemonic,
    ext: 'D',
    fmt: 'R4',
    mask: MASK_R4_RM,
    match: opcode | FUNCT2_D,
    operands: ['fd', 'fs1', 'fs2', 'fs3', 'rm'],
    flags: FFFF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const x = m.f[RS1(a)]!;
      const y = m.f[RS2(a)]!;
      const z = m.f[RS3(a)]!;
      const r = fmaF64(negProduct ? -x : x, y, negAddend ? -z : z, rm);
      commit(m, RD(a), r, snan(m, RS1(a), x) | snan(m, RS2(a), y) | snan(m, RS3(a), z));
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.4`,
      notes: 'Fused: the product is not rounded before the addition.',
    },
  });
}

function fpSgnj(
  mnemonic: string,
  funct3: number,
  name: string,
  pseudocode: string,
  summary: string,
): InstrDef {
  return def({
    mnemonic,
    ext: 'D',
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_FP, funct3, 0x11),
    operands: ['fd', 'fs1', 'fs2'],
    flags: FFF,
    exec: (m, a) => {
      const rd = RD(a);
      const rs1 = RS1(a);
      const hi = fsgnj32(m.fw[2 * rs1 + 1]!, m.fw[2 * RS2(a) + 1]!, funct3);
      const lo = m.fw[2 * rs1]!;
      m.fw[2 * rd] = lo;
      m.fw[2 * rd + 1] = hi;
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.4`,
      notes: 'Pure bit manipulation: no flags are raised and NaNs pass through unchanged.',
    },
  });
}

function fpMinMax(
  mnemonic: string,
  funct3: number,
  name: string,
  pseudocode: string,
  summary: string,
  op: (a: number, b: number) => number,
): InstrDef {
  return def({
    mnemonic,
    ext: 'D',
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_FP, funct3, 0x15),
    operands: ['fd', 'fs1', 'fs2'],
    flags: FFF,
    exec: (m, a) => {
      const x = m.f[RS1(a)]!;
      const y = m.f[RS2(a)]!;
      commit(m, RD(a), { value: op(x, y), flags: 0 }, snan(m, RS1(a), x) | snan(m, RS2(a), y));
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.4`,
      notes:
        'If one operand is NaN the other is returned; if both are NaN the result is the canonical NaN. -0.0 is smaller than +0.0. A signalling NaN raises NV.',
    },
  });
}

function fpCompare(
  mnemonic: string,
  funct3: number,
  name: string,
  pseudocode: string,
  summary: string,
  op: (a: number, b: number) => FpResult,
  quiet: boolean,
): InstrDef {
  return def({
    mnemonic,
    ext: 'D',
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_FP, funct3, 0x51),
    operands: ['rd', 'fs1', 'fs2'],
    flags: XFF,
    exec: (m, a) => {
      const x = m.f[RS1(a)]!;
      const y = m.f[RS2(a)]!;
      const r = op(x, y);
      m.x[RD(a)] = r.value;
      const flags = r.flags | snan(m, RS1(a), x) | snan(m, RS2(a), y);
      if (flags) m.setFflags(flags);
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.6`,
      notes: quiet
        ? 'Quiet comparison: only a signalling NaN raises NV. The result is 0 if either operand is NaN.'
        : 'Signalling comparison: any NaN operand raises NV and yields 0.',
    },
  });
}

export const RV32D: readonly InstrDef[] = [
  def({
    mnemonic: 'fld',
    ext: 'D',
    fmt: 'I',
    mask: 0x0000707f,
    match: matchI(OP_LOAD_FP, 3),
    operands: ['fd', 'mem'],
    flags: F_FP | F_LOAD | F_WRITES_FD | F_FREG_DST | F_READS_RS1,
    exec: (m, a, imm) => {
      const addr = (m.x[RS1(a)]! + imm) | 0;
      const rd = RD(a);
      const lo = m.mem.loadWord(addr) >>> 0;
      const hi = m.mem.loadWord((addr + 4) | 0) >>> 0;
      m.fw[2 * rd] = lo;
      m.fw[2 * rd + 1] = hi;
    },
    doc: {
      name: 'Load Floating-Point Doubleword',
      summary: 'Loads a double-precision value from memory at rs1 + offset into fd.',
      pseudocode: 'f[fd] = M[x[rs1] + sext(offset)][63:0]',
      spec: `${SPEC}.3`,
      notes: 'Little-endian: the low word is at the lower address.',
    },
  }),
  def({
    mnemonic: 'fsd',
    ext: 'D',
    fmt: 'S',
    mask: 0x0000707f,
    match: matchI(OP_STORE_FP, 3),
    operands: ['fs2', 'mem'],
    flags: F_FP | F_STORE | F_FREGS_SRC | F_READS_RS1 | F_READS_RS2,
    exec: (m, a, imm) => {
      const addr = (m.x[RS1(a)]! + imm) | 0;
      const rs2 = RS2(a);
      m.mem.storeWord(addr, m.fw[2 * rs2]! | 0);
      m.mem.storeWord((addr + 4) | 0, m.fw[2 * rs2 + 1]! | 0);
    },
    doc: {
      name: 'Store Floating-Point Doubleword',
      summary: 'Stores the double-precision value in fs2 to memory at rs1 + offset.',
      pseudocode: 'M[x[rs1] + sext(offset)][63:0] = f[fs2]',
      spec: `${SPEC}.3`,
    },
  }),
  fpFma(
    'fmadd.d',
    OP_FMADD,
    'Fused Multiply-Add Double',
    'f[fd] = f[fs1] * f[fs2] + f[fs3]',
    'Multiplies fs1 by fs2, adds fs3 and rounds once.',
    false,
    false,
  ),
  fpFma(
    'fmsub.d',
    OP_FMSUB,
    'Fused Multiply-Subtract Double',
    'f[fd] = f[fs1] * f[fs2] - f[fs3]',
    'Multiplies fs1 by fs2, subtracts fs3 and rounds once.',
    false,
    true,
  ),
  fpFma(
    'fnmsub.d',
    OP_FNMSUB,
    'Fused Negative Multiply-Subtract Double',
    'f[fd] = -(f[fs1] * f[fs2]) + f[fs3]',
    'Negates the product of fs1 and fs2, adds fs3 and rounds once.',
    true,
    false,
  ),
  fpFma(
    'fnmadd.d',
    OP_FNMADD,
    'Fused Negative Multiply-Add Double',
    'f[fd] = -(f[fs1] * f[fs2]) - f[fs3]',
    'Negates the product of fs1 and fs2, subtracts fs3 and rounds once.',
    true,
    true,
  ),
  fpBinary(
    'fadd.d',
    0x01,
    'Add Double',
    'f[fd] = f[fs1] + f[fs2]',
    'Double-precision addition.',
    addF64,
  ),
  fpBinary(
    'fsub.d',
    0x05,
    'Subtract Double',
    'f[fd] = f[fs1] - f[fs2]',
    'Double-precision subtraction.',
    subF64,
  ),
  fpBinary(
    'fmul.d',
    0x09,
    'Multiply Double',
    'f[fd] = f[fs1] * f[fs2]',
    'Double-precision multiplication.',
    mulF64,
  ),
  fpBinary(
    'fdiv.d',
    0x0d,
    'Divide Double',
    'f[fd] = f[fs1] / f[fs2]',
    'Double-precision division.',
    divF64,
    'Division of a finite non-zero value by zero yields infinity and raises DZ.',
  ),
  def({
    mnemonic: 'fsqrt.d',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x2d),
    operands: ['fd', 'fs1', 'rm'],
    flags: FF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const x = m.f[RS1(a)]!;
      commit(m, RD(a), sqrtF64(x, rm), snan(m, RS1(a), x));
    },
    doc: {
      name: 'Square Root Double',
      summary: 'Double-precision square root.',
      pseudocode: 'f[fd] = sqrt(f[fs1])',
      spec: `${SPEC}.4`,
      notes: 'A negative operand yields the canonical NaN and raises NV.',
    },
  }),
  fpSgnj(
    'fsgnj.d',
    0,
    'Sign Inject Double',
    'f[fd] = {f[fs2][63], f[fs1][62:0]}',
    'Copies fs1 with the sign of fs2 (fmv.d when fs1 = fs2).',
  ),
  fpSgnj(
    'fsgnjn.d',
    1,
    'Sign Inject Negated Double',
    'f[fd] = {~f[fs2][63], f[fs1][62:0]}',
    'Copies fs1 with the opposite sign of fs2 (fneg.d when fs1 = fs2).',
  ),
  fpSgnj(
    'fsgnjx.d',
    2,
    'Sign Inject XOR Double',
    'f[fd] = {f[fs1][63] ^ f[fs2][63], f[fs1][62:0]}',
    'Copies fs1 with its sign XORed with the sign of fs2 (fabs.d when fs1 = fs2).',
  ),
  fpMinMax(
    'fmin.d',
    0,
    'Minimum Double',
    'f[fd] = min(f[fs1], f[fs2])',
    'Writes the smaller of fs1 and fs2 to fd.',
    fminF64,
  ),
  fpMinMax(
    'fmax.d',
    1,
    'Maximum Double',
    'f[fd] = max(f[fs1], f[fs2])',
    'Writes the larger of fs1 and fs2 to fd.',
    fmaxF64,
  ),
  def({
    mnemonic: 'fcvt.s.d',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x20) | (1 << 20),
    operands: ['fd', 'fs1', 'rm'],
    flags: FF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const x = m.f[RS1(a)]!;
      const r = cvtF64ToF32(x, rm);
      writeF32(m, RD(a), r.value);
      const flags = r.flags | snan(m, RS1(a), x);
      if (flags) m.setFflags(flags);
    },
    doc: {
      name: 'Convert Double to Single',
      summary: 'Rounds the double in fs1 to single precision.',
      pseudocode: 'f[fd] = f32(f[fs1])',
      spec: `${SPEC}.5`,
      notes: 'May raise NX, OF or UF. NaN inputs give the canonical single NaN.',
    },
  }),
  def({
    mnemonic: 'fcvt.d.s',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x21),
    operands: ['fd', 'fs1', 'rm'],
    flags: FF,
    exec: (m, a) => {
      m.roundingMode(RM(a));
      const rs1 = RS1(a);
      const x = m.getF32(rs1);
      writeF64(m, RD(a), x);
      if (Number.isNaN(x) && isSignalingNaNF32Bits(m.getF32Bits(rs1))) m.setFflags(FF_NV);
    },
    doc: {
      name: 'Convert Single to Double',
      summary: 'Widens the single in fs1 to double precision.',
      pseudocode: 'f[fd] = f64(f[fs1])',
      spec: `${SPEC}.5`,
      notes: 'Always exact; only a signalling NaN raises NV.',
    },
  }),
  fpCompare(
    'feq.d',
    2,
    'Equal Double',
    'x[rd] = f[fs1] == f[fs2]',
    'Sets rd to 1 if fs1 equals fs2, else 0.',
    compareEq,
    true,
  ),
  fpCompare(
    'flt.d',
    1,
    'Less Than Double',
    'x[rd] = f[fs1] < f[fs2]',
    'Sets rd to 1 if fs1 is less than fs2, else 0.',
    compareLt,
    false,
  ),
  fpCompare(
    'fle.d',
    0,
    'Less Than or Equal Double',
    'x[rd] = f[fs1] <= f[fs2]',
    'Sets rd to 1 if fs1 is less than or equal to fs2, else 0.',
    compareLe,
    false,
  ),
  def({
    mnemonic: 'fclass.d',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2_RM,
    match: matchR(OP_FP, 1, 0x71),
    operands: ['rd', 'fs1'],
    flags: XF,
    exec: (m, a) => {
      const rs1 = RS1(a);
      m.x[RD(a)] = classifyF64(m.fw[2 * rs1]!, m.fw[2 * rs1 + 1]!);
    },
    doc: {
      name: 'Classify Double',
      summary: 'Writes a 10-bit mask describing the class of fs1 to rd.',
      pseudocode: 'x[rd] = classify(f[fs1])',
      spec: `${SPEC}.7`,
      notes:
        'Bits: 0 -inf, 1 -normal, 2 -subnormal, 3 -0, 4 +0, 5 +subnormal, 6 +normal, 7 +inf, 8 sNaN, 9 qNaN. Exactly one bit is set.',
    },
  }),
  def({
    mnemonic: 'fcvt.w.d',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x61),
    operands: ['rd', 'fs1', 'rm'],
    flags: XF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const r = cvtF64ToInt(m.f[RS1(a)]!, rm, true);
      m.x[RD(a)] = r.value;
      if (r.flags) m.setFflags(r.flags);
    },
    doc: {
      name: 'Convert Double to Signed Word',
      summary: 'Converts fs1 to a signed 32-bit integer using the rounding mode.',
      pseudocode: 'x[rd] = s32(f[fs1])',
      spec: `${SPEC}.5`,
      notes:
        'NaN gives 2^31 - 1; out-of-range values saturate. Both raise NV. Inexact results raise NX.',
    },
  }),
  def({
    mnemonic: 'fcvt.wu.d',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x61) | (1 << 20),
    operands: ['rd', 'fs1', 'rm'],
    flags: XF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const r = cvtF64ToInt(m.f[RS1(a)]!, rm, false);
      m.x[RD(a)] = r.value;
      if (r.flags) m.setFflags(r.flags);
    },
    doc: {
      name: 'Convert Double to Unsigned Word',
      summary: 'Converts fs1 to an unsigned 32-bit integer using the rounding mode.',
      pseudocode: 'x[rd] = u32(f[fs1])',
      spec: `${SPEC}.5`,
      notes: 'NaN gives 2^32 - 1; negative or too-large values saturate. Both raise NV.',
    },
  }),
  def({
    mnemonic: 'fcvt.d.w',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x69),
    operands: ['fd', 'rs1', 'rm'],
    flags: FX,
    exec: (m, a) => {
      m.roundingMode(RM(a));
      m.f[RD(a)] = cvtIntToF64(m.x[RS1(a)]!, true).value;
    },
    doc: {
      name: 'Convert Signed Word to Double',
      summary: 'Converts the signed 32-bit integer in rs1 to double precision.',
      pseudocode: 'f[fd] = f64(s32(x[rs1]))',
      spec: `${SPEC}.5`,
      notes: 'Always exact.',
    },
  }),
  def({
    mnemonic: 'fcvt.d.wu',
    ext: 'D',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x69) | (1 << 20),
    operands: ['fd', 'rs1', 'rm'],
    flags: FX,
    exec: (m, a) => {
      m.roundingMode(RM(a));
      m.f[RD(a)] = cvtIntToF64(m.x[RS1(a)]!, false).value;
    },
    doc: {
      name: 'Convert Unsigned Word to Double',
      summary: 'Converts the unsigned 32-bit integer in rs1 to double precision.',
      pseudocode: 'f[fd] = f64(u32(x[rs1]))',
      spec: `${SPEC}.5`,
      notes: 'Always exact.',
    },
  }),
];

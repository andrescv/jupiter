/** RV32F single-precision floating-point instructions. */
import {
  addF32,
  CANONICAL_NAN_F32,
  classifyF32,
  compareEq,
  compareLe,
  compareLt,
  cvtF32ToInt,
  cvtIntToF32,
  divF32,
  type FpResult,
  fmaF32,
  fmaxF32,
  fminF32,
  fsgnj32,
  isSignalingNaNF32Bits,
  mulF32,
  sqrtF32,
  subF32,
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

const OP_LOAD_FP = 0x07;
const OP_STORE_FP = 0x27;
const OP_FMADD = 0x43;
const OP_FMSUB = 0x47;
const OP_FNMSUB = 0x4b;
const OP_FNMADD = 0x4f;
const OP_FP = 0x53;

const SPEC = 'RV32F §20';

/** f <- f op f */
const FFF = F_FP | F_WRITES_FD | F_FREG_DST | F_FREGS_SRC | F_READS_RS1 | F_READS_RS2;
/** f <- f op f op f */
const FFFF = FFF | F_READS_RS3;
/** f <- f */
const FF = F_FP | F_WRITES_FD | F_FREG_DST | F_FREGS_SRC | F_READS_RS1;
/** x <- f */
const XF = F_FP | F_WRITES_RD | F_FREGS_SRC | F_READS_RS1;
/** x <- f op f */
const XFF = XF | F_READS_RS2;
/** f <- x */
const FX = F_FP | F_WRITES_FD | F_FREG_DST | F_READS_RS1;

/** Write a single, forcing NaN results to the canonical NaN pattern. */
export function writeF32(m: Machine, rd: number, v: number): void {
  if (Number.isNaN(v)) m.setF32Bits(rd, CANONICAL_NAN_F32);
  else m.setF32(rd, v);
}

/** NV if the single in register i (already known to be NaN) is a signalling NaN. */
function snan(m: Machine, i: number, v: number): number {
  return Number.isNaN(v) && isSignalingNaNF32Bits(m.getF32Bits(i)) ? FF_NV : 0;
}

function commit(m: Machine, rd: number, r: FpResult, extra: number): void {
  writeF32(m, rd, r.value);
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
  const doc: InstrDef['doc'] = { name, summary, pseudocode, spec: `${SPEC}.5` };
  if (notes) doc.notes = notes;
  return def({
    mnemonic,
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RM,
    match: matchR(OP_FP, 0, funct7),
    operands: ['fd', 'fs1', 'fs2', 'rm'],
    flags: FFF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const x = m.getF32(RS1(a));
      const y = m.getF32(RS2(a));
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
    ext: 'F',
    fmt: 'R4',
    mask: MASK_R4_RM,
    match: opcode, // funct2 = 0 (single)
    operands: ['fd', 'fs1', 'fs2', 'fs3', 'rm'],
    flags: FFFF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const x = m.getF32(RS1(a));
      const y = m.getF32(RS2(a));
      const z = m.getF32(RS3(a));
      const r = fmaF32(negProduct ? -x : x, y, negAddend ? -z : z, rm);
      commit(m, RD(a), r, snan(m, RS1(a), x) | snan(m, RS2(a), y) | snan(m, RS3(a), z));
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.5`,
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
    ext: 'F',
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_FP, funct3, 0x10),
    operands: ['fd', 'fs1', 'fs2'],
    flags: FFF,
    exec: (m, a) => {
      m.setF32Bits(RD(a), fsgnj32(m.getF32Bits(RS1(a)), m.getF32Bits(RS2(a)), funct3));
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.5`,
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
    ext: 'F',
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_FP, funct3, 0x14),
    operands: ['fd', 'fs1', 'fs2'],
    flags: FFF,
    exec: (m, a) => {
      const x = m.getF32(RS1(a));
      const y = m.getF32(RS2(a));
      commit(m, RD(a), { value: op(x, y), flags: 0 }, snan(m, RS1(a), x) | snan(m, RS2(a), y));
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.6`,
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
    ext: 'F',
    fmt: 'R',
    mask: MASK_R,
    match: matchR(OP_FP, funct3, 0x50),
    operands: ['rd', 'fs1', 'fs2'],
    flags: XFF,
    exec: (m, a) => {
      const x = m.getF32(RS1(a));
      const y = m.getF32(RS2(a));
      const r = op(x, y);
      m.x[RD(a)] = r.value;
      const flags = r.flags | snan(m, RS1(a), x) | snan(m, RS2(a), y);
      if (flags) m.setFflags(flags);
    },
    doc: {
      name,
      summary,
      pseudocode,
      spec: `${SPEC}.8`,
      notes: quiet
        ? 'Quiet comparison: only a signalling NaN raises NV. The result is 0 if either operand is NaN.'
        : 'Signalling comparison: any NaN operand raises NV and yields 0.',
    },
  });
}

export const RV32F: readonly InstrDef[] = [
  def({
    mnemonic: 'flw',
    ext: 'F',
    fmt: 'I',
    mask: 0x0000707f,
    match: matchI(OP_LOAD_FP, 2),
    operands: ['fd', 'mem'],
    flags: F_FP | F_LOAD | F_WRITES_FD | F_FREG_DST | F_READS_RS1,
    exec: (m, a, imm) => {
      m.setF32Bits(RD(a), m.mem.loadWord((m.x[RS1(a)]! + imm) | 0) >>> 0);
    },
    doc: {
      name: 'Load Floating-Point Word',
      summary: 'Loads a single-precision value from memory at rs1 + offset into fd.',
      pseudocode: 'f[fd] = M[x[rs1] + sext(offset)][31:0]',
      spec: `${SPEC}.3`,
      notes: 'The upper 32 bits of fd are set to all ones (NaN boxing).',
    },
  }),
  def({
    mnemonic: 'fsw',
    ext: 'F',
    fmt: 'S',
    mask: 0x0000707f,
    match: matchI(OP_STORE_FP, 2),
    operands: ['fs2', 'mem'],
    flags: F_FP | F_STORE | F_FREGS_SRC | F_READS_RS1 | F_READS_RS2,
    exec: (m, a, imm) => {
      m.mem.storeWord((m.x[RS1(a)]! + imm) | 0, m.getF32Bits(RS2(a)) | 0);
    },
    doc: {
      name: 'Store Floating-Point Word',
      summary: 'Stores the single-precision value in fs2 to memory at rs1 + offset.',
      pseudocode: 'M[x[rs1] + sext(offset)][31:0] = f[fs2][31:0]',
      spec: `${SPEC}.3`,
    },
  }),
  fpFma(
    'fmadd.s',
    OP_FMADD,
    'Fused Multiply-Add Single',
    'f[fd] = f[fs1] * f[fs2] + f[fs3]',
    'Multiplies fs1 by fs2, adds fs3 and rounds once.',
    false,
    false,
  ),
  fpFma(
    'fmsub.s',
    OP_FMSUB,
    'Fused Multiply-Subtract Single',
    'f[fd] = f[fs1] * f[fs2] - f[fs3]',
    'Multiplies fs1 by fs2, subtracts fs3 and rounds once.',
    false,
    true,
  ),
  fpFma(
    'fnmsub.s',
    OP_FNMSUB,
    'Fused Negative Multiply-Subtract Single',
    'f[fd] = -(f[fs1] * f[fs2]) + f[fs3]',
    'Negates the product of fs1 and fs2, adds fs3 and rounds once.',
    true,
    false,
  ),
  fpFma(
    'fnmadd.s',
    OP_FNMADD,
    'Fused Negative Multiply-Add Single',
    'f[fd] = -(f[fs1] * f[fs2]) - f[fs3]',
    'Negates the product of fs1 and fs2, subtracts fs3 and rounds once.',
    true,
    true,
  ),
  fpBinary(
    'fadd.s',
    0x00,
    'Add Single',
    'f[fd] = f[fs1] + f[fs2]',
    'Single-precision addition.',
    addF32,
  ),
  fpBinary(
    'fsub.s',
    0x04,
    'Subtract Single',
    'f[fd] = f[fs1] - f[fs2]',
    'Single-precision subtraction.',
    subF32,
  ),
  fpBinary(
    'fmul.s',
    0x08,
    'Multiply Single',
    'f[fd] = f[fs1] * f[fs2]',
    'Single-precision multiplication.',
    mulF32,
  ),
  fpBinary(
    'fdiv.s',
    0x0c,
    'Divide Single',
    'f[fd] = f[fs1] / f[fs2]',
    'Single-precision division.',
    divF32,
    'Division of a finite non-zero value by zero yields infinity and raises DZ.',
  ),
  def({
    mnemonic: 'fsqrt.s',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x2c),
    operands: ['fd', 'fs1', 'rm'],
    flags: FF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const x = m.getF32(RS1(a));
      commit(m, RD(a), sqrtF32(x, rm), snan(m, RS1(a), x));
    },
    doc: {
      name: 'Square Root Single',
      summary: 'Single-precision square root.',
      pseudocode: 'f[fd] = sqrt(f[fs1])',
      spec: `${SPEC}.5`,
      notes: 'A negative operand yields the canonical NaN and raises NV.',
    },
  }),
  fpSgnj(
    'fsgnj.s',
    0,
    'Sign Inject Single',
    'f[fd] = {f[fs2][31], f[fs1][30:0]}',
    'Copies fs1 with the sign of fs2 (fmv.s when fs1 = fs2).',
  ),
  fpSgnj(
    'fsgnjn.s',
    1,
    'Sign Inject Negated Single',
    'f[fd] = {~f[fs2][31], f[fs1][30:0]}',
    'Copies fs1 with the opposite sign of fs2 (fneg.s when fs1 = fs2).',
  ),
  fpSgnj(
    'fsgnjx.s',
    2,
    'Sign Inject XOR Single',
    'f[fd] = {f[fs1][31] ^ f[fs2][31], f[fs1][30:0]}',
    'Copies fs1 with its sign XORed with the sign of fs2 (fabs.s when fs1 = fs2).',
  ),
  fpMinMax(
    'fmin.s',
    0,
    'Minimum Single',
    'f[fd] = min(f[fs1], f[fs2])',
    'Writes the smaller of fs1 and fs2 to fd.',
    fminF32,
  ),
  fpMinMax(
    'fmax.s',
    1,
    'Maximum Single',
    'f[fd] = max(f[fs1], f[fs2])',
    'Writes the larger of fs1 and fs2 to fd.',
    fmaxF32,
  ),
  def({
    mnemonic: 'fcvt.w.s',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x60),
    operands: ['rd', 'fs1', 'rm'],
    flags: XF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const r = cvtF32ToInt(m.getF32(RS1(a)), rm, true);
      m.x[RD(a)] = r.value;
      if (r.flags) m.setFflags(r.flags);
    },
    doc: {
      name: 'Convert Single to Signed Word',
      summary: 'Converts fs1 to a signed 32-bit integer using the rounding mode.',
      pseudocode: 'x[rd] = s32(f[fs1])',
      spec: `${SPEC}.7`,
      notes:
        'NaN gives 2^31 - 1; out-of-range values saturate. Both raise NV. Inexact results raise NX.',
    },
  }),
  def({
    mnemonic: 'fcvt.wu.s',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x60) | (1 << 20),
    operands: ['rd', 'fs1', 'rm'],
    flags: XF,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      const r = cvtF32ToInt(m.getF32(RS1(a)), rm, false);
      m.x[RD(a)] = r.value;
      if (r.flags) m.setFflags(r.flags);
    },
    doc: {
      name: 'Convert Single to Unsigned Word',
      summary: 'Converts fs1 to an unsigned 32-bit integer using the rounding mode.',
      pseudocode: 'x[rd] = u32(f[fs1])',
      spec: `${SPEC}.7`,
      notes: 'NaN gives 2^32 - 1; negative or too-large values saturate. Both raise NV.',
    },
  }),
  def({
    mnemonic: 'fmv.x.w',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2_RM,
    match: matchR(OP_FP, 0, 0x70),
    operands: ['rd', 'fs1'],
    flags: XF,
    exec: (m, a) => {
      m.x[RD(a)] = m.getF32Bits(RS1(a)) | 0;
    },
    doc: {
      name: 'Move Single to Integer',
      summary: 'Copies the raw bit pattern of the single in fs1 to rd.',
      pseudocode: 'x[rd] = f[fs1][31:0]',
      spec: `${SPEC}.7`,
      notes: 'No conversion is performed. Also known as fmv.x.s in older toolchains.',
    },
  }),
  fpCompare(
    'feq.s',
    2,
    'Equal Single',
    'x[rd] = f[fs1] == f[fs2]',
    'Sets rd to 1 if fs1 equals fs2, else 0.',
    compareEq,
    true,
  ),
  fpCompare(
    'flt.s',
    1,
    'Less Than Single',
    'x[rd] = f[fs1] < f[fs2]',
    'Sets rd to 1 if fs1 is less than fs2, else 0.',
    compareLt,
    false,
  ),
  fpCompare(
    'fle.s',
    0,
    'Less Than or Equal Single',
    'x[rd] = f[fs1] <= f[fs2]',
    'Sets rd to 1 if fs1 is less than or equal to fs2, else 0.',
    compareLe,
    false,
  ),
  def({
    mnemonic: 'fclass.s',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2_RM,
    match: matchR(OP_FP, 1, 0x70),
    operands: ['rd', 'fs1'],
    flags: XF,
    exec: (m, a) => {
      m.x[RD(a)] = classifyF32(m.getF32Bits(RS1(a)));
    },
    doc: {
      name: 'Classify Single',
      summary: 'Writes a 10-bit mask describing the class of fs1 to rd.',
      pseudocode: 'x[rd] = classify(f[fs1])',
      spec: `${SPEC}.9`,
      notes:
        'Bits: 0 -inf, 1 -normal, 2 -subnormal, 3 -0, 4 +0, 5 +subnormal, 6 +normal, 7 +inf, 8 sNaN, 9 qNaN. Exactly one bit is set.',
    },
  }),
  def({
    mnemonic: 'fcvt.s.w',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x68),
    operands: ['fd', 'rs1', 'rm'],
    flags: FX,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      commit(m, RD(a), cvtIntToF32(m.x[RS1(a)]!, true, rm), 0);
    },
    doc: {
      name: 'Convert Signed Word to Single',
      summary: 'Converts the signed 32-bit integer in rs1 to single precision.',
      pseudocode: 'f[fd] = f32(s32(x[rs1]))',
      spec: `${SPEC}.7`,
      notes: 'Integers with more than 24 significant bits are rounded and raise NX.',
    },
  }),
  def({
    mnemonic: 'fcvt.s.wu',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2,
    match: matchR(OP_FP, 0, 0x68) | (1 << 20),
    operands: ['fd', 'rs1', 'rm'],
    flags: FX,
    exec: (m, a) => {
      const rm = m.roundingMode(RM(a));
      commit(m, RD(a), cvtIntToF32(m.x[RS1(a)]!, false, rm), 0);
    },
    doc: {
      name: 'Convert Unsigned Word to Single',
      summary: 'Converts the unsigned 32-bit integer in rs1 to single precision.',
      pseudocode: 'f[fd] = f32(u32(x[rs1]))',
      spec: `${SPEC}.7`,
      notes: 'Integers with more than 24 significant bits are rounded and raise NX.',
    },
  }),
  def({
    mnemonic: 'fmv.w.x',
    ext: 'F',
    fmt: 'R',
    mask: MASK_FP_RS2_RM,
    match: matchR(OP_FP, 0, 0x78),
    operands: ['fd', 'rs1'],
    flags: FX,
    exec: (m, a) => {
      m.setF32Bits(RD(a), m.x[RS1(a)]! >>> 0);
    },
    doc: {
      name: 'Move Integer to Single',
      summary: 'Copies the raw bit pattern in rs1 to the single in fd.',
      pseudocode: 'f[fd][31:0] = x[rs1]',
      spec: `${SPEC}.7`,
      notes: 'No conversion is performed. Also known as fmv.s.x in older toolchains.',
    },
  }),
];

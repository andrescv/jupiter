/**
 * RV32C compressed instructions (RV32 subset, including the F/D load/store forms).
 *
 * Every entry decodes straight into the (a, imm) layout of the 32-bit instruction it
 * expands to, so the target's `exec` runs unchanged. `cencode` is strict: it returns null
 * for anything the spec marks reserved or as a HINT, so the assembler never emits those.
 *
 * HINT/reserved code points that decode as invalid (null):
 * - c.nop with nzimm != 0, c.addi with nzimm == 0, c.li/c.lui/c.slli/c.mv/c.add with rd == 0
 * - c.srli/c.srai/c.slli with shamt == 0 or shamt[5] set (RV32)
 * - c.addi4spn nzuimm == 0, c.addi16sp nzimm == 0, c.lui nzimm == 0, c.lwsp rd == 0, c.jr/c.jalr rs1 == 0
 */
import { bit, bits, sext } from '../bits.ts';
import {
  F_BRANCH,
  F_FP,
  F_FREG_DST,
  F_FREGS_SRC,
  F_JUMP,
  F_LOAD,
  F_READS_RS1,
  F_READS_RS2,
  F_STORE,
  F_SYSTEM,
  F_WRITES_FD,
  F_WRITES_RD,
  type Fmt,
  type InstrDef,
  type Operand,
  packA,
} from '../types.ts';
import { RD, RS1, RS2 } from './helpers.ts';

const SPEC = 'C §27';

const RRI = F_WRITES_RD | F_READS_RS1;
const RRR = F_WRITES_RD | F_READS_RS1 | F_READS_RS2;
const LD = F_LOAD | F_WRITES_RD | F_READS_RS1;
const ST = F_STORE | F_READS_RS1 | F_READS_RS2;
const FLD = F_LOAD | F_FP | F_WRITES_FD | F_FREG_DST | F_READS_RS1;
const FST = F_STORE | F_FP | F_READS_RS1 | F_READS_RS2 | F_FREGS_SRC;
const BR = F_BRANCH | F_READS_RS1 | F_READS_RS2;

type CResult = { a: number; imm: number } | null;

interface CDefInput {
  mnemonic: string;
  fmt: Fmt;
  mask: number;
  match: number;
  operands: readonly Operand[];
  flags: number;
  expandsTo: string;
  extraMatch?: (hw: number) => boolean;
  cdecode: (hw: number) => CResult;
  cencode: (a: number, imm: number) => number | null;
  name: string;
  summary: string;
  pseudocode: string;
  notes?: string;
}

function cdef(d: CDefInput): InstrDef {
  const out: InstrDef = {
    mnemonic: d.mnemonic,
    ext: 'C',
    fmt: d.fmt,
    len: 2,
    mask: d.mask & 0xffff,
    match: d.match & 0xffff,
    operands: d.operands,
    imm: 'none',
    flags: d.flags,
    exec: () => {
      throw new Error('compressed entries execute through expandsTo');
    },
    doc: { name: d.name, summary: d.summary, pseudocode: d.pseudocode, spec: SPEC },
    expandsTo: d.expandsTo,
    cdecode: d.cdecode,
    cencode: d.cencode,
  };
  if (d.notes !== undefined) out.doc.notes = d.notes;
  if (d.extraMatch !== undefined) out.extraMatch = d.extraMatch;
  return out;
}

// ---------------------------------------------------------------------------------------
// Field helpers
// ---------------------------------------------------------------------------------------

/** rd'/rs1'/rs2' (3-bit) fields address x8..x15. */
const isC = (r: number): boolean => r >= 8 && r <= 15;
const c3 = (r: number): number => r & 7;

const rdField = (hw: number): number => bits(hw, 11, 7);
const rs2Field = (hw: number): number => bits(hw, 6, 2);
const rdC = (hw: number): number => 8 + bits(hw, 4, 2);
const rs1C = (hw: number): number => 8 + bits(hw, 9, 7);

/** 6-bit CI immediate: [5] in bit 12, [4:0] in bits 6:2 (unsigned field). */
const ci6 = (hw: number): number => (bit(hw, 12) << 5) | bits(hw, 6, 2);
const encCi6 = (v: number): number => (((v >> 5) & 1) << 12) | ((v & 0x1f) << 2);

/** c.lw/c.sw: offset[5:3] bits 12:10, offset[2] bit 6, offset[6] bit 5. */
const decOffW = (hw: number): number =>
  (bits(hw, 12, 10) << 3) | (bit(hw, 6) << 2) | (bit(hw, 5) << 6);
const encOffW = (o: number): number =>
  (((o >> 3) & 7) << 10) | (((o >> 2) & 1) << 6) | (((o >> 6) & 1) << 5);

/** c.fld/c.fsd: offset[5:3] bits 12:10, offset[7:6] bits 6:5. */
const decOffD = (hw: number): number => (bits(hw, 12, 10) << 3) | (bits(hw, 6, 5) << 6);
const encOffD = (o: number): number => (((o >> 3) & 7) << 10) | (((o >> 6) & 3) << 5);

/** c.lwsp/c.flwsp: offset[5] bit 12, offset[4:2] bits 6:4, offset[7:6] bits 3:2. */
const decOffWsp = (hw: number): number =>
  (bit(hw, 12) << 5) | (bits(hw, 6, 4) << 2) | (bits(hw, 3, 2) << 6);
const encOffWsp = (o: number): number =>
  (((o >> 5) & 1) << 12) | (((o >> 2) & 7) << 4) | (((o >> 6) & 3) << 2);

/** c.fldsp: offset[5] bit 12, offset[4:3] bits 6:5, offset[8:6] bits 4:2. */
const decOffDsp = (hw: number): number =>
  (bit(hw, 12) << 5) | (bits(hw, 6, 5) << 3) | (bits(hw, 4, 2) << 6);
const encOffDsp = (o: number): number =>
  (((o >> 5) & 1) << 12) | (((o >> 3) & 3) << 5) | (((o >> 6) & 7) << 2);

/** c.swsp/c.fswsp: offset[5:2] bits 12:9, offset[7:6] bits 8:7. */
const decOffWss = (hw: number): number => (bits(hw, 12, 9) << 2) | (bits(hw, 8, 7) << 6);
const encOffWss = (o: number): number => (((o >> 2) & 0xf) << 9) | (((o >> 6) & 3) << 7);

/** c.fsdsp: offset[5:3] bits 12:10, offset[8:6] bits 9:7. */
const decOffDss = (hw: number): number => (bits(hw, 12, 10) << 3) | (bits(hw, 9, 7) << 6);
const encOffDss = (o: number): number => (((o >> 3) & 7) << 10) | (((o >> 6) & 7) << 7);

/** CJ: offset[11|4|9:8|10|6|7|3:1|5] in bits 12:2, sign-extended from bit 11. */
function decCJ(hw: number): number {
  const v =
    (bit(hw, 12) << 11) |
    (bit(hw, 11) << 4) |
    (bits(hw, 10, 9) << 8) |
    (bit(hw, 8) << 10) |
    (bit(hw, 7) << 6) |
    (bit(hw, 6) << 7) |
    (bits(hw, 5, 3) << 1) |
    (bit(hw, 2) << 5);
  return sext(v, 12);
}
function encCJ(o: number): number {
  return (
    (((o >> 11) & 1) << 12) |
    (((o >> 4) & 1) << 11) |
    (((o >> 8) & 3) << 9) |
    (((o >> 10) & 1) << 8) |
    (((o >> 6) & 1) << 7) |
    (((o >> 7) & 1) << 6) |
    (((o >> 1) & 7) << 3) |
    (((o >> 5) & 1) << 2)
  );
}

/** CB: offset[8|4:3] bits 12:10, offset[7:6|2:1|5] bits 6:2, sign-extended from bit 8. */
function decCB(hw: number): number {
  const v =
    (bit(hw, 12) << 8) |
    (bits(hw, 11, 10) << 3) |
    (bits(hw, 6, 5) << 6) |
    (bits(hw, 4, 3) << 1) |
    (bit(hw, 2) << 5);
  return sext(v, 9);
}
function encCB(o: number): number {
  return (
    (((o >> 8) & 1) << 12) |
    (((o >> 3) & 3) << 10) |
    (((o >> 6) & 3) << 5) |
    (((o >> 1) & 3) << 3) |
    (((o >> 5) & 1) << 2)
  );
}

/** c.addi4spn: nzuimm[5:4] bits 12:11, [9:6] bits 10:7, [2] bit 6, [3] bit 5. */
const decCIW = (hw: number): number =>
  (bits(hw, 12, 11) << 4) | (bits(hw, 10, 7) << 6) | (bit(hw, 6) << 2) | (bit(hw, 5) << 3);
const encCIW = (v: number): number =>
  (((v >> 4) & 3) << 11) | (((v >> 6) & 0xf) << 7) | (((v >> 2) & 1) << 6) | (((v >> 3) & 1) << 5);

/** c.addi16sp: nzimm[9] bit 12, [4] bit 6, [6] bit 5, [8:7] bits 4:3, [5] bit 2. */
function decAddi16sp(hw: number): number {
  const v =
    (bit(hw, 12) << 9) |
    (bit(hw, 6) << 4) |
    (bit(hw, 5) << 6) |
    (bits(hw, 4, 3) << 7) |
    (bit(hw, 2) << 5);
  return sext(v, 10);
}
function encAddi16sp(v: number): number {
  return (
    (((v >> 9) & 1) << 12) |
    (((v >> 4) & 1) << 6) |
    (((v >> 6) & 1) << 5) |
    (((v >> 7) & 3) << 3) |
    (((v >> 5) & 1) << 2)
  );
}

const fitsS = (v: number, n: number): boolean => v >= -(2 ** (n - 1)) && v <= 2 ** (n - 1) - 1;
const fitsU = (v: number, n: number): boolean => v >= 0 && v <= 2 ** n - 1;
const aligned = (v: number, n: number): boolean => (v & (n - 1)) === 0;

// ---------------------------------------------------------------------------------------
// Entry factories for the repetitive load/store forms
// ---------------------------------------------------------------------------------------

type Width = { dec: (hw: number) => number; enc: (o: number) => number; max: number; al: number };
const W = { dec: decOffW, enc: encOffW, max: 124, al: 4 };
const D = { dec: decOffD, enc: encOffD, max: 248, al: 8 };
const WSP = { dec: decOffWsp, enc: encOffWsp, max: 252, al: 4 };
const DSP = { dec: decOffDsp, enc: encOffDsp, max: 504, al: 8 };
const WSS = { dec: decOffWss, enc: encOffWss, max: 252, al: 4 };
const DSS = { dec: decOffDss, enc: encOffDss, max: 504, al: 8 };

/** CL load: rd' bits 4:2, rs1' bits 9:7. */
function clLoad(
  mnemonic: string,
  funct3: number,
  w: Width,
  fp: boolean,
  target: string,
  name: string,
): InstrDef {
  return cdef({
    mnemonic,
    fmt: 'CL',
    mask: 0xe003,
    match: funct3 << 13,
    operands: [fp ? 'fd' : 'rd', 'mem'],
    flags: fp ? FLD : LD,
    expandsTo: target,
    cdecode: (hw) => ({ a: packA(rdC(hw), rs1C(hw), 0), imm: w.dec(hw) }),
    cencode: (a, imm) => {
      const rd = RD(a);
      const rs1 = RS1(a);
      if (!isC(rd) || !isC(rs1)) return null;
      if (!fitsU(imm, 8) || imm > w.max || !aligned(imm, w.al)) return null;
      return (funct3 << 13) | w.enc(imm) | (c3(rs1) << 7) | (c3(rd) << 2);
    },
    name,
    summary: `Compressed ${target}: ${w.al}-byte load from rs1' plus a zero-extended scaled offset.`,
    pseudocode: `${target} rd', offset[${w.al === 8 ? '7' : '6'}:${w.al === 8 ? '3' : '2'}](rs1')`,
  });
}

/** CS store: rs2' bits 4:2, rs1' bits 9:7. */
function csStore(
  mnemonic: string,
  funct3: number,
  w: Width,
  fp: boolean,
  target: string,
  name: string,
): InstrDef {
  return cdef({
    mnemonic,
    fmt: 'CS',
    mask: 0xe003,
    match: funct3 << 13,
    operands: [fp ? 'fs2' : 'rs2', 'mem'],
    flags: fp ? FST : ST,
    expandsTo: target,
    cdecode: (hw) => ({ a: packA(0, rs1C(hw), rdC(hw)), imm: w.dec(hw) }),
    cencode: (a, imm) => {
      const rs1 = RS1(a);
      const rs2 = RS2(a);
      if (!isC(rs1) || !isC(rs2)) return null;
      if (!fitsU(imm, 8) || imm > w.max || !aligned(imm, w.al)) return null;
      return (funct3 << 13) | w.enc(imm) | (c3(rs1) << 7) | (c3(rs2) << 2);
    },
    name,
    summary: `Compressed ${target}: ${w.al}-byte store to rs1' plus a zero-extended scaled offset.`,
    pseudocode: `${target} rs2', offset[${w.al === 8 ? '7' : '6'}:${w.al === 8 ? '3' : '2'}](rs1')`,
  });
}

/** CI stack-pointer load: rd bits 11:7, base x2. */
function ciLoadSp(
  mnemonic: string,
  funct3: number,
  w: Width,
  fp: boolean,
  target: string,
  name: string,
): InstrDef {
  const match = (funct3 << 13) | 2;
  const d: CDefInput = {
    mnemonic,
    fmt: 'CI',
    mask: 0xe003,
    match,
    operands: [fp ? 'fd' : 'rd', 'mem'],
    flags: fp ? FLD : LD,
    expandsTo: target,
    cdecode: (hw) => {
      const rd = rdField(hw);
      if (!fp && rd === 0) return null;
      return { a: packA(rd, 2, 0), imm: w.dec(hw) };
    },
    cencode: (a, imm) => {
      const rd = RD(a);
      if (RS1(a) !== 2) return null;
      if (!fp && rd === 0) return null;
      if (!fitsU(imm, 9) || imm > w.max || !aligned(imm, w.al)) return null;
      return match | w.enc(imm) | (rd << 7);
    },
    name,
    summary: `Compressed ${target} from the stack: ${w.al}-byte load from sp plus a zero-extended scaled offset.`,
    pseudocode: `${target} rd, offset[${w.al === 8 ? '8' : '7'}:${w.al === 8 ? '3' : '2'}](x2)`,
  };
  if (!fp) {
    d.extraMatch = (hw) => rdField(hw) !== 0;
    d.notes = 'rd = x0 is reserved.';
  }
  return cdef(d);
}

/** CSS stack-pointer store: rs2 bits 6:2, base x2. */
function cssStoreSp(
  mnemonic: string,
  funct3: number,
  w: Width,
  fp: boolean,
  target: string,
  name: string,
): InstrDef {
  const match = (funct3 << 13) | 2;
  return cdef({
    mnemonic,
    fmt: 'CSS',
    mask: 0xe003,
    match,
    operands: [fp ? 'fs2' : 'rs2', 'mem'],
    flags: fp ? FST : ST,
    expandsTo: target,
    cdecode: (hw) => ({ a: packA(0, 2, rs2Field(hw)), imm: w.dec(hw) }),
    cencode: (a, imm) => {
      if (RS1(a) !== 2) return null;
      if (!fitsU(imm, 9) || imm > w.max || !aligned(imm, w.al)) return null;
      return match | w.enc(imm) | (RS2(a) << 2);
    },
    name,
    summary: `Compressed ${target} to the stack: ${w.al}-byte store to sp plus a zero-extended scaled offset.`,
    pseudocode: `${target} rs2, offset[${w.al === 8 ? '8' : '7'}:${w.al === 8 ? '3' : '2'}](x2)`,
  });
}

/** CA register-register op: rd'/rs1' bits 9:7, rs2' bits 4:2. */
function caOp(mnemonic: string, funct2: number, target: string, name: string): InstrDef {
  const match = 0x8c01 | (funct2 << 5);
  return cdef({
    mnemonic,
    fmt: 'CA',
    mask: 0xfc63,
    match,
    operands: ['rd', 'rs2'],
    flags: RRR,
    expandsTo: target,
    cdecode: (hw) => ({ a: packA(rs1C(hw), rs1C(hw), rdC(hw)), imm: 0 }),
    cencode: (a) => {
      const rd = RD(a);
      const rs2 = RS2(a);
      if (rd !== RS1(a) || !isC(rd) || !isC(rs2)) return null;
      return match | (c3(rd) << 7) | (c3(rs2) << 2);
    },
    name,
    summary: `Compressed ${target}: rd' = rd' ${target} rs2'.`,
    pseudocode: `${target} rd', rd', rs2'`,
  });
}

/** CB shift on rd' (c.srli / c.srai). */
function cbShift(mnemonic: string, funct2: number, target: string, name: string): InstrDef {
  const match = 0x8001 | (funct2 << 10);
  return cdef({
    mnemonic,
    fmt: 'CB',
    mask: 0xec03,
    match,
    operands: ['rd', 'shamt'],
    flags: RRI,
    expandsTo: target,
    // shamt[5] must be zero on RV32 (reserved) and shamt = 0 is a HINT.
    extraMatch: (hw) => bit(hw, 12) === 0 && bits(hw, 6, 2) !== 0,
    cdecode: (hw) => {
      const shamt = ci6(hw);
      if (shamt === 0 || shamt > 31) return null;
      return { a: packA(rs1C(hw), rs1C(hw), 0), imm: shamt };
    },
    cencode: (a, imm) => {
      const rd = RD(a);
      if (rd !== RS1(a) || !isC(rd) || imm < 1 || imm > 31) return null;
      return match | (c3(rd) << 7) | encCi6(imm);
    },
    name,
    summary: `Compressed ${target}: shifts rd' right by a non-zero 5-bit amount.`,
    pseudocode: `${target} rd', rd', shamt[4:0]`,
    notes: 'shamt[5] = 1 is reserved on RV32; shamt = 0 is a HINT.',
  });
}

/** CB conditional branch against x0. */
function cbBranch(mnemonic: string, funct3: number, target: string, name: string): InstrDef {
  const match = (funct3 << 13) | 1;
  return cdef({
    mnemonic,
    fmt: 'CB',
    mask: 0xe003,
    match,
    operands: ['rs1', 'boff'],
    flags: BR,
    expandsTo: target,
    cdecode: (hw) => ({ a: packA(0, rs1C(hw), 0), imm: decCB(hw) }),
    cencode: (a, imm) => {
      const rs1 = RS1(a);
      if (RS2(a) !== 0 || !isC(rs1) || !fitsS(imm, 9) || !aligned(imm, 2)) return null;
      return match | (c3(rs1) << 7) | encCB(imm);
    },
    name,
    summary: `Compressed ${target} against zero: branches to pc + offset when rs1' ${
      target === 'beq' ? '==' : '!='
    } 0.`,
    pseudocode: `${target} rs1', x0, offset[8:1]`,
  });
}

// ---------------------------------------------------------------------------------------
// The table
// ---------------------------------------------------------------------------------------

export const RV32C: readonly InstrDef[] = [
  // ----- Quadrant 0 -----
  cdef({
    mnemonic: 'c.addi4spn',
    fmt: 'CIW',
    mask: 0xe003,
    match: 0x0000,
    operands: ['rd', 'simm12'],
    flags: RRI,
    expandsTo: 'addi',
    extraMatch: (hw) => bits(hw, 12, 5) !== 0,
    cdecode: (hw) => {
      const imm = decCIW(hw);
      if (imm === 0) return null;
      return { a: packA(rdC(hw), 2, 0), imm };
    },
    cencode: (a, imm) => {
      const rd = RD(a);
      if (RS1(a) !== 2 || !isC(rd)) return null;
      if (imm === 0 || !fitsU(imm, 10) || !aligned(imm, 4)) return null;
      return encCIW(imm) | (c3(rd) << 2);
    },
    name: 'Add Immediate to SP (scaled by 4)',
    summary:
      "Adds a non-zero zero-extended immediate scaled by 4 to sp and writes the result to rd'.",
    pseudocode: "addi rd', x2, nzuimm[9:2]",
    notes: 'nzuimm = 0 is reserved (the all-zero halfword is an illegal instruction).',
  }),
  clLoad('c.fld', 1, D, true, 'fld', 'Compressed Load Double'),
  clLoad('c.lw', 2, W, false, 'lw', 'Compressed Load Word'),
  clLoad('c.flw', 3, W, true, 'flw', 'Compressed Load Float'),
  csStore('c.fsd', 5, D, true, 'fsd', 'Compressed Store Double'),
  csStore('c.sw', 6, W, false, 'sw', 'Compressed Store Word'),
  csStore('c.fsw', 7, W, true, 'fsw', 'Compressed Store Float'),

  // ----- Quadrant 1 -----
  cdef({
    mnemonic: 'c.nop',
    fmt: 'CI',
    mask: 0xffff,
    match: 0x0001,
    operands: [],
    flags: 0,
    expandsTo: 'addi',
    cdecode: () => ({ a: packA(0, 0, 0), imm: 0 }),
    cencode: (a, imm) => (RD(a) === 0 && RS1(a) === 0 && imm === 0 ? 0x0001 : null),
    name: 'Compressed No Operation',
    summary: 'Does nothing (expands to addi x0, x0, 0).',
    pseudocode: 'addi x0, x0, 0',
    notes: 'c.nop with nzimm != 0 is a HINT and is treated as invalid.',
  }),
  cdef({
    mnemonic: 'c.addi',
    fmt: 'CI',
    mask: 0xe003,
    match: 0x0001,
    operands: ['rd', 'simm12'],
    flags: RRI,
    expandsTo: 'addi',
    extraMatch: (hw) => rdField(hw) !== 0 && ci6(hw) !== 0,
    cdecode: (hw) => {
      const rd = rdField(hw);
      const imm = sext(ci6(hw), 6);
      if (rd === 0 || imm === 0) return null;
      return { a: packA(rd, rd, 0), imm };
    },
    cencode: (a, imm) => {
      const rd = RD(a);
      if (rd === 0 || rd !== RS1(a) || imm === 0 || !fitsS(imm, 6)) return null;
      return 0x0001 | (rd << 7) | encCi6(imm);
    },
    name: 'Compressed Add Immediate',
    summary: 'Adds a non-zero sign-extended 6-bit immediate to rd.',
    pseudocode: 'addi rd, rd, nzimm[5:0]',
    notes: 'nzimm = 0 is a HINT (except rd = x0, which is c.nop).',
  }),
  cdef({
    mnemonic: 'c.jal',
    fmt: 'CJ',
    mask: 0xe003,
    match: 0x2001,
    operands: ['joff'],
    flags: F_JUMP | F_WRITES_RD,
    expandsTo: 'jal',
    cdecode: (hw) => ({ a: packA(1, 0, 0), imm: decCJ(hw) }),
    cencode: (a, imm) => {
      if (RD(a) !== 1 || !fitsS(imm, 12) || !aligned(imm, 2)) return null;
      return 0x2001 | encCJ(imm);
    },
    name: 'Compressed Jump and Link',
    summary: 'Jumps to pc + offset and writes the return address to ra (RV32 only).',
    pseudocode: 'jal x1, offset[11:1]',
  }),
  cdef({
    mnemonic: 'c.li',
    fmt: 'CI',
    mask: 0xe003,
    match: 0x4001,
    operands: ['rd', 'simm12'],
    flags: F_WRITES_RD,
    expandsTo: 'addi',
    extraMatch: (hw) => rdField(hw) !== 0,
    cdecode: (hw) => {
      const rd = rdField(hw);
      if (rd === 0) return null;
      return { a: packA(rd, 0, 0), imm: sext(ci6(hw), 6) };
    },
    cencode: (a, imm) => {
      const rd = RD(a);
      if (rd === 0 || RS1(a) !== 0 || !fitsS(imm, 6)) return null;
      return 0x4001 | (rd << 7) | encCi6(imm);
    },
    name: 'Compressed Load Immediate',
    summary: 'Writes a sign-extended 6-bit immediate to rd.',
    pseudocode: 'addi rd, x0, imm[5:0]',
    notes: 'rd = x0 is a HINT and is treated as invalid.',
  }),
  cdef({
    mnemonic: 'c.addi16sp',
    fmt: 'CI',
    mask: 0xef83,
    match: 0x6101,
    operands: ['simm12'],
    flags: RRI,
    expandsTo: 'addi',
    extraMatch: (hw) => ci6(hw) !== 0,
    cdecode: (hw) => {
      const imm = decAddi16sp(hw);
      if (imm === 0) return null;
      return { a: packA(2, 2, 0), imm };
    },
    cencode: (a, imm) => {
      if (RD(a) !== 2 || RS1(a) !== 2 || imm === 0 || !fitsS(imm, 10) || !aligned(imm, 16)) {
        return null;
      }
      return 0x6101 | encAddi16sp(imm);
    },
    name: 'Add Immediate to SP (scaled by 16)',
    summary: 'Adds a non-zero sign-extended immediate scaled by 16 to sp.',
    pseudocode: 'addi x2, x2, nzimm[9:4]',
    notes: 'nzimm = 0 is reserved.',
  }),
  cdef({
    mnemonic: 'c.lui',
    fmt: 'CI',
    mask: 0xe003,
    match: 0x6001,
    operands: ['rd', 'uimm20'],
    flags: F_WRITES_RD,
    expandsTo: 'lui',
    extraMatch: (hw) => {
      const rd = rdField(hw);
      return rd !== 0 && rd !== 2 && ci6(hw) !== 0;
    },
    cdecode: (hw) => {
      const rd = rdField(hw);
      const nz = ci6(hw);
      if (rd === 0 || rd === 2 || nz === 0) return null;
      return { a: packA(rd, 0, 0), imm: sext(nz, 6) << 12 };
    },
    cencode: (a, imm) => {
      const rd = RD(a);
      if (rd === 0 || rd === 2) return null;
      if (imm === 0 || !aligned(imm, 1 << 12) || !fitsS(imm >> 12, 6)) return null;
      return 0x6001 | (rd << 7) | encCi6(imm >> 12);
    },
    name: 'Compressed Load Upper Immediate',
    summary: 'Writes a non-zero sign-extended 6-bit immediate shifted left by 12 to rd.',
    pseudocode: 'lui rd, nzimm[17:12]',
    notes: 'rd = x2 is c.addi16sp; rd = x0 is a HINT; nzimm = 0 is reserved.',
  }),
  cbShift('c.srli', 0, 'srli', 'Compressed Shift Right Logical Immediate'),
  cbShift('c.srai', 1, 'srai', 'Compressed Shift Right Arithmetic Immediate'),
  cdef({
    mnemonic: 'c.andi',
    fmt: 'CB',
    mask: 0xec03,
    match: 0x8801,
    operands: ['rd', 'simm12'],
    flags: RRI,
    expandsTo: 'andi',
    cdecode: (hw) => ({ a: packA(rs1C(hw), rs1C(hw), 0), imm: sext(ci6(hw), 6) }),
    cencode: (a, imm) => {
      const rd = RD(a);
      if (rd !== RS1(a) || !isC(rd) || !fitsS(imm, 6)) return null;
      return 0x8801 | (c3(rd) << 7) | encCi6(imm);
    },
    name: 'Compressed AND Immediate',
    summary: "ANDs rd' with a sign-extended 6-bit immediate.",
    pseudocode: "andi rd', rd', imm[5:0]",
  }),
  caOp('c.sub', 0, 'sub', 'Compressed Subtract'),
  caOp('c.xor', 1, 'xor', 'Compressed XOR'),
  caOp('c.or', 2, 'or', 'Compressed OR'),
  caOp('c.and', 3, 'and', 'Compressed AND'),
  cdef({
    mnemonic: 'c.j',
    fmt: 'CJ',
    mask: 0xe003,
    match: 0xa001,
    operands: ['joff'],
    flags: F_JUMP,
    expandsTo: 'jal',
    cdecode: (hw) => ({ a: packA(0, 0, 0), imm: decCJ(hw) }),
    cencode: (a, imm) => {
      if (RD(a) !== 0 || !fitsS(imm, 12) || !aligned(imm, 2)) return null;
      return 0xa001 | encCJ(imm);
    },
    name: 'Compressed Jump',
    summary: 'Jumps to pc + offset without saving a return address.',
    pseudocode: 'jal x0, offset[11:1]',
  }),
  cbBranch('c.beqz', 6, 'beq', 'Compressed Branch if Equal to Zero'),
  cbBranch('c.bnez', 7, 'bne', 'Compressed Branch if Not Equal to Zero'),

  // ----- Quadrant 2 -----
  cdef({
    mnemonic: 'c.slli',
    fmt: 'CI',
    mask: 0xe003,
    match: 0x0002,
    operands: ['rd', 'shamt'],
    flags: RRI,
    expandsTo: 'slli',
    extraMatch: (hw) => rdField(hw) !== 0 && bit(hw, 12) === 0 && bits(hw, 6, 2) !== 0,
    cdecode: (hw) => {
      const rd = rdField(hw);
      const shamt = ci6(hw);
      if (rd === 0 || shamt === 0 || shamt > 31) return null;
      return { a: packA(rd, rd, 0), imm: shamt };
    },
    cencode: (a, imm) => {
      const rd = RD(a);
      if (rd === 0 || rd !== RS1(a) || imm < 1 || imm > 31) return null;
      return 0x0002 | (rd << 7) | encCi6(imm);
    },
    name: 'Compressed Shift Left Logical Immediate',
    summary: 'Shifts rd left by a non-zero 5-bit amount.',
    pseudocode: 'slli rd, rd, shamt[4:0]',
    notes: 'shamt[5] = 1 is reserved on RV32; shamt = 0 and rd = x0 are HINTs.',
  }),
  ciLoadSp('c.fldsp', 1, DSP, true, 'fld', 'Compressed Load Double from SP'),
  ciLoadSp('c.lwsp', 2, WSP, false, 'lw', 'Compressed Load Word from SP'),
  ciLoadSp('c.flwsp', 3, WSP, true, 'flw', 'Compressed Load Float from SP'),
  cdef({
    mnemonic: 'c.jr',
    fmt: 'CR',
    mask: 0xf07f,
    match: 0x8002,
    operands: ['rs1'],
    flags: F_JUMP | F_READS_RS1,
    expandsTo: 'jalr',
    extraMatch: (hw) => rdField(hw) !== 0,
    cdecode: (hw) => {
      const rs1 = rdField(hw);
      if (rs1 === 0) return null;
      return { a: packA(0, rs1, 0), imm: 0 };
    },
    cencode: (a, imm) => {
      const rs1 = RS1(a);
      if (imm !== 0 || RD(a) !== 0 || rs1 === 0) return null;
      return 0x8002 | (rs1 << 7);
    },
    name: 'Compressed Jump Register',
    summary: 'Jumps to the address in rs1.',
    pseudocode: 'jalr x0, 0(rs1)',
    notes: 'rs1 = x0 is reserved.',
  }),
  cdef({
    mnemonic: 'c.mv',
    fmt: 'CR',
    mask: 0xf003,
    match: 0x8002,
    operands: ['rd', 'rs2'],
    flags: F_WRITES_RD | F_READS_RS2,
    expandsTo: 'add',
    extraMatch: (hw) => rdField(hw) !== 0 && rs2Field(hw) !== 0,
    cdecode: (hw) => {
      const rd = rdField(hw);
      const rs2 = rs2Field(hw);
      if (rd === 0 || rs2 === 0) return null;
      return { a: packA(rd, 0, rs2), imm: 0 };
    },
    cencode: (a) => {
      const rd = RD(a);
      const rs2 = RS2(a);
      if (rd === 0 || rs2 === 0 || RS1(a) !== 0) return null;
      return 0x8002 | (rd << 7) | (rs2 << 2);
    },
    name: 'Compressed Move',
    summary: 'Copies rs2 to rd.',
    pseudocode: 'add rd, x0, rs2',
    notes: 'rd = x0 is a HINT; rs2 = x0 is c.jr.',
  }),
  cdef({
    mnemonic: 'c.ebreak',
    fmt: 'CR',
    mask: 0xffff,
    match: 0x9002,
    operands: [],
    flags: F_SYSTEM,
    expandsTo: 'ebreak',
    cdecode: () => ({ a: 0, imm: 0 }),
    cencode: () => 0x9002,
    name: 'Compressed Breakpoint',
    summary: 'Raises a breakpoint exception.',
    pseudocode: 'ebreak',
  }),
  cdef({
    mnemonic: 'c.jalr',
    fmt: 'CR',
    mask: 0xf07f,
    match: 0x9002,
    operands: ['rs1'],
    flags: F_JUMP | F_WRITES_RD | F_READS_RS1,
    expandsTo: 'jalr',
    extraMatch: (hw) => rdField(hw) !== 0,
    cdecode: (hw) => {
      const rs1 = rdField(hw);
      if (rs1 === 0) return null;
      return { a: packA(1, rs1, 0), imm: 0 };
    },
    cencode: (a, imm) => {
      const rs1 = RS1(a);
      if (imm !== 0 || RD(a) !== 1 || rs1 === 0) return null;
      return 0x9002 | (rs1 << 7);
    },
    name: 'Compressed Jump and Link Register',
    summary: 'Jumps to the address in rs1 and writes the return address to ra.',
    pseudocode: 'jalr x1, 0(rs1)',
    notes: 'rs1 = x0 is c.ebreak.',
  }),
  cdef({
    mnemonic: 'c.add',
    fmt: 'CR',
    mask: 0xf003,
    match: 0x9002,
    operands: ['rd', 'rs2'],
    flags: RRR,
    expandsTo: 'add',
    extraMatch: (hw) => rdField(hw) !== 0 && rs2Field(hw) !== 0,
    cdecode: (hw) => {
      const rd = rdField(hw);
      const rs2 = rs2Field(hw);
      if (rd === 0 || rs2 === 0) return null;
      return { a: packA(rd, rd, rs2), imm: 0 };
    },
    cencode: (a) => {
      const rd = RD(a);
      const rs2 = RS2(a);
      if (rd === 0 || rs2 === 0 || rd !== RS1(a)) return null;
      return 0x9002 | (rd << 7) | (rs2 << 2);
    },
    name: 'Compressed Add',
    summary: 'Adds rs2 to rd.',
    pseudocode: 'add rd, rd, rs2',
    notes: 'rd = x0 is a HINT; rs2 = x0 is c.jalr/c.ebreak.',
  }),
  cssStoreSp('c.fsdsp', 5, DSS, true, 'fsd', 'Compressed Store Double to SP'),
  cssStoreSp('c.swsp', 6, WSS, false, 'sw', 'Compressed Store Word to SP'),
  cssStoreSp('c.fswsp', 7, WSS, true, 'fsw', 'Compressed Store Float to SP'),
];

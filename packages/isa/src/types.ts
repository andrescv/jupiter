/**
 * Shared types for the data-driven instruction table.
 *
 * One `InstrDef` per instruction feeds the assembler (operand syntax + encoder),
 * the disassembler, the simulator (`exec`) and the UI (docs + field diagrams).
 */

export type Ext = 'I' | 'M' | 'A' | 'F' | 'D' | 'Zicsr' | 'Zifencei' | 'C' | 'Zba' | 'Zbb' | 'Zbs';

export const ALL_EXTENSIONS: readonly Ext[] = [
  'I',
  'M',
  'A',
  'F',
  'D',
  'Zicsr',
  'Zifencei',
  'C',
  'Zba',
  'Zbb',
  'Zbs',
];

/** 32-bit base formats plus the 16-bit compressed formats. */
export type Fmt =
  | 'R'
  | 'R4'
  | 'I'
  | 'S'
  | 'B'
  | 'U'
  | 'J'
  | 'CR'
  | 'CI'
  | 'CSS'
  | 'CIW'
  | 'CL'
  | 'CS'
  | 'CA'
  | 'CB'
  | 'CJ';

/**
 * Operand kinds as the assembler sees them (in source order).
 *
 * - `rd rs1 rs2 rs3`: integer registers
 * - `fd fs1 fs2 fs3`: floating-point registers
 * - `simm12`: signed 12-bit immediate (I-type arithmetic)
 * - `shamt`: 5-bit shift amount
 * - `uimm20`: 20-bit immediate for lui/auipc (already shifted by 12 in `imm`)
 * - `boff`: branch offset (B-type), `joff`: jump offset (J-type)
 * - `mem`: `imm(rs1)` or `imm, rs1` memory operand (I-type or S-type)
 * - `csr`: CSR by name or number, `zimm5`: 5-bit unsigned immediate stored in rs1
 * - `rm`: optional rounding-mode operand
 * - `pred succ`: fence sets
 */
export type Operand =
  | 'rd'
  | 'rs1'
  | 'rs2'
  | 'rs3'
  | 'fd'
  | 'fs1'
  | 'fs2'
  | 'fs3'
  | 'simm12'
  | 'shamt'
  | 'uimm20'
  | 'boff'
  | 'joff'
  | 'mem'
  | 'amem'
  | 'csr'
  | 'zimm5'
  | 'rm'
  | 'pred'
  | 'succ';

/** Which immediate the generic decoder extracts for a 32-bit instruction. */
export type ImmKind = 'none' | 'I' | 'S' | 'B' | 'U' | 'J' | 'shamt' | 'csr' | 'fence';

/** Flag bits describing instruction behaviour (used by the UI and the journal). */
export const F_BRANCH = 1 << 0;
export const F_JUMP = 1 << 1;
export const F_LOAD = 1 << 2;
export const F_STORE = 1 << 3;
export const F_FP = 1 << 4;
export const F_WRITES_RD = 1 << 5;
export const F_WRITES_FD = 1 << 6;
export const F_READS_RS1 = 1 << 7;
export const F_READS_RS2 = 1 << 8;
export const F_READS_RS3 = 1 << 9;
export const F_SYSTEM = 1 << 10;
export const F_CSR = 1 << 11;
export const F_ATOMIC = 1 << 12;
export const F_FREGS_SRC = 1 << 13; // rs1/rs2/rs3 are f registers
export const F_FREG_DST = 1 << 14; // rd is an f register

/** Packed register operand layout shared by predecode and exec. */
export const A_RD = 0;
export const A_RS1 = 5;
export const A_RS2 = 10;
export const A_RS3 = 15;
export const A_RM = 20;
export const A_AQ = 23;
export const A_RL = 24;

export function packA(
  rd: number,
  rs1: number,
  rs2: number,
  rs3 = 0,
  rm = 0,
  aq = 0,
  rl = 0,
): number {
  return (
    (rd & 31) |
    ((rs1 & 31) << A_RS1) |
    ((rs2 & 31) << A_RS2) |
    ((rs3 & 31) << A_RS3) |
    ((rm & 7) << A_RM) |
    ((aq & 1) << A_AQ) |
    ((rl & 1) << A_RL)
  );
}

/**
 * The machine surface that `exec` functions may touch. Implemented by `@jupitersim/sim`.
 * Kept here so the table stays independent from the simulator package.
 */
export interface MachineMemory {
  loadByte(addr: number): number;
  loadByteU(addr: number): number;
  loadHalf(addr: number): number;
  loadHalfU(addr: number): number;
  loadWord(addr: number): number;
  storeByte(addr: number, value: number): void;
  storeHalf(addr: number, value: number): void;
  storeWord(addr: number, value: number): void;
}

export interface Machine {
  x: Int32Array;
  /** Float64 view of the 32 f registers. */
  f: Float64Array;
  /** Uint32 view of the same buffer: fw[2i] low word, fw[2i+1] high word. */
  fw: Uint32Array;
  pc: number;
  nextPc: number;
  mem: MachineMemory;
  /** Non-zero when the loop must stop after the current instruction. */
  stop: number;
  csrRead(csr: number): number;
  csrWrite(csr: number, value: number): void;
  /** Set fflags bits (mask of NV|DZ|OF|UF|NX). */
  setFflags(mask: number): void;
  /** Resolve a static rounding mode (7 = dynamic -> frm). Returns 0..4 or traps on invalid. */
  roundingMode(rm: number): number;
  ecall(): void;
  ebreak(): void;
  fence(): void;
  fenceI(): void;
  reserve(addr: number): void;
  /** Returns true when a valid reservation for addr exists, and clears it. */
  checkReservation(addr: number): boolean;
  trap(kind: TrapKind, addr?: number): void;
  /** Read f register i as a single (NaN-boxing aware). */
  getF32(i: number): number;
  /** Write a single into f register i with NaN boxing. */
  setF32(i: number, value: number): void;
  /** Raw 32-bit pattern of a single in f register i (canonical NaN if not boxed). */
  getF32Bits(i: number): number;
  setF32Bits(i: number, bits: number): void;
}

export type TrapKind =
  | 'invalid-address'
  | 'misaligned'
  | 'illegal-instruction'
  | 'non-instruction'
  | 'reserved-csr';

export type ExecFn = (m: Machine, a: number, imm: number) => void;

export interface Doc {
  /** Human name, e.g. "Add Immediate". */
  name: string;
  /** One-line description for hover tooltips. */
  summary: string;
  /** Pseudocode, e.g. "x[rd] = x[rs1] + sext(imm)". */
  pseudocode: string;
  /** Spec chapter/section label, e.g. "RV32I 2.4". */
  spec: string;
  notes?: string;
}

export interface InstrDef {
  mnemonic: string;
  ext: Ext;
  fmt: Fmt;
  len: 2 | 4;
  mask: number;
  match: number;
  operands: readonly Operand[];
  /** Immediate extraction kind (32-bit only). */
  imm: ImmKind;
  flags: number;
  exec: ExecFn;
  doc: Doc;
  /** C extries: the 32-bit mnemonic the instruction expands to. */
  expandsTo?: string;
  /** C entries: custom extraction of (a, imm) from the 16-bit halfword. */
  cdecode?: (hw: number) => { a: number; imm: number } | null;
  /** C entries: custom encoder from (a, imm) to a halfword, or null if not encodable. */
  cencode?: (a: number, imm: number) => number | null;
  /**
   * Optional condition on raw fields that must also hold for a match
   * (used for e.g. `c.addi16sp` vs `c.lui` where mask/match alone is not enough).
   */
  extraMatch?: (w: number) => boolean;
}

/** An `InstrDef` with its dense id, as stored in the table. */
export interface Instr extends InstrDef {
  id: number;
}

/** A decoded instruction (32-bit or expanded 16-bit). */
export interface Decoded {
  /** Id of the instruction whose `exec` runs (the 32-bit equivalent for C). */
  id: number;
  /** Id of the matched table entry (differs from `id` for C). */
  entryId: number;
  len: 2 | 4;
  a: number;
  imm: number;
}

export interface OperandValues {
  rd?: number;
  rs1?: number;
  rs2?: number;
  rs3?: number;
  rm?: number;
  aq?: number;
  rl?: number;
  imm?: number;
}

/** Instruction bit fields of the 32-bit base formats, for encode/decode and UI diagrams. */

export interface Field {
  name: string;
  hi: number;
  lo: number;
  role: 'opcode' | 'reg' | 'imm' | 'funct' | 'other';
}

export const OPCODE: Field = { name: 'opcode', hi: 6, lo: 0, role: 'opcode' };
export const RD: Field = { name: 'rd', hi: 11, lo: 7, role: 'reg' };
export const FUNCT3: Field = { name: 'funct3', hi: 14, lo: 12, role: 'funct' };
export const RS1: Field = { name: 'rs1', hi: 19, lo: 15, role: 'reg' };
export const RS2: Field = { name: 'rs2', hi: 24, lo: 20, role: 'reg' };
export const RS3: Field = { name: 'rs3', hi: 31, lo: 27, role: 'reg' };
export const FUNCT7: Field = { name: 'funct7', hi: 31, lo: 25, role: 'funct' };
export const FUNCT5: Field = { name: 'funct5', hi: 31, lo: 27, role: 'funct' };
export const FUNCT2: Field = { name: 'funct2', hi: 26, lo: 25, role: 'funct' };
export const RM: Field = { name: 'rm', hi: 14, lo: 12, role: 'other' };
export const AQ: Field = { name: 'aq', hi: 26, lo: 26, role: 'other' };
export const RL: Field = { name: 'rl', hi: 25, lo: 25, role: 'other' };
export const SHAMT: Field = { name: 'shamt', hi: 24, lo: 20, role: 'imm' };
export const IMM_I: Field = { name: 'imm[11:0]', hi: 31, lo: 20, role: 'imm' };
export const CSR: Field = { name: 'csr', hi: 31, lo: 20, role: 'imm' };
export const ZIMM: Field = { name: 'uimm', hi: 19, lo: 15, role: 'imm' };
export const IMM_S_HI: Field = { name: 'imm[11:5]', hi: 31, lo: 25, role: 'imm' };
export const IMM_S_LO: Field = { name: 'imm[4:0]', hi: 11, lo: 7, role: 'imm' };
export const IMM_B_12: Field = { name: 'imm[12]', hi: 31, lo: 31, role: 'imm' };
export const IMM_B_10_5: Field = { name: 'imm[10:5]', hi: 30, lo: 25, role: 'imm' };
export const IMM_B_4_1: Field = { name: 'imm[4:1]', hi: 11, lo: 8, role: 'imm' };
export const IMM_B_11: Field = { name: 'imm[11]', hi: 7, lo: 7, role: 'imm' };
export const IMM_U: Field = { name: 'imm[31:12]', hi: 31, lo: 12, role: 'imm' };
export const IMM_J_20: Field = { name: 'imm[20]', hi: 31, lo: 31, role: 'imm' };
export const IMM_J_10_1: Field = { name: 'imm[10:1]', hi: 30, lo: 21, role: 'imm' };
export const IMM_J_11: Field = { name: 'imm[11]', hi: 20, lo: 20, role: 'imm' };
export const IMM_J_19_12: Field = { name: 'imm[19:12]', hi: 19, lo: 12, role: 'imm' };
export const FM: Field = { name: 'fm', hi: 31, lo: 28, role: 'other' };
export const PRED: Field = { name: 'pred', hi: 27, lo: 24, role: 'imm' };
export const SUCC: Field = { name: 'succ', hi: 23, lo: 20, role: 'imm' };

/** Field layout per 32-bit format, most-significant first (for drawing diagrams). */
export const FORMAT_FIELDS: Record<string, readonly Field[]> = {
  R: [FUNCT7, RS2, RS1, FUNCT3, RD, OPCODE],
  R4: [RS3, FUNCT2, RS2, RS1, RM, RD, OPCODE],
  I: [IMM_I, RS1, FUNCT3, RD, OPCODE],
  S: [IMM_S_HI, RS2, RS1, FUNCT3, IMM_S_LO, OPCODE],
  B: [IMM_B_12, IMM_B_10_5, RS2, RS1, FUNCT3, IMM_B_4_1, IMM_B_11, OPCODE],
  U: [IMM_U, RD, OPCODE],
  J: [IMM_J_20, IMM_J_10_1, IMM_J_11, IMM_J_19_12, RD, OPCODE],
};

/** Field layouts for the compressed formats (16-bit). */
export const CFORMAT_FIELDS: Record<string, readonly Field[]> = {
  CR: [
    { name: 'funct4', hi: 15, lo: 12, role: 'funct' },
    { name: 'rd/rs1', hi: 11, lo: 7, role: 'reg' },
    { name: 'rs2', hi: 6, lo: 2, role: 'reg' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CI: [
    { name: 'funct3', hi: 15, lo: 13, role: 'funct' },
    { name: 'imm', hi: 12, lo: 12, role: 'imm' },
    { name: 'rd/rs1', hi: 11, lo: 7, role: 'reg' },
    { name: 'imm', hi: 6, lo: 2, role: 'imm' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CSS: [
    { name: 'funct3', hi: 15, lo: 13, role: 'funct' },
    { name: 'imm', hi: 12, lo: 7, role: 'imm' },
    { name: 'rs2', hi: 6, lo: 2, role: 'reg' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CIW: [
    { name: 'funct3', hi: 15, lo: 13, role: 'funct' },
    { name: 'imm', hi: 12, lo: 5, role: 'imm' },
    { name: "rd'", hi: 4, lo: 2, role: 'reg' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CL: [
    { name: 'funct3', hi: 15, lo: 13, role: 'funct' },
    { name: 'imm', hi: 12, lo: 10, role: 'imm' },
    { name: "rs1'", hi: 9, lo: 7, role: 'reg' },
    { name: 'imm', hi: 6, lo: 5, role: 'imm' },
    { name: "rd'", hi: 4, lo: 2, role: 'reg' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CS: [
    { name: 'funct3', hi: 15, lo: 13, role: 'funct' },
    { name: 'imm', hi: 12, lo: 10, role: 'imm' },
    { name: "rs1'", hi: 9, lo: 7, role: 'reg' },
    { name: 'imm', hi: 6, lo: 5, role: 'imm' },
    { name: "rs2'", hi: 4, lo: 2, role: 'reg' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CA: [
    { name: 'funct6', hi: 15, lo: 10, role: 'funct' },
    { name: "rd'/rs1'", hi: 9, lo: 7, role: 'reg' },
    { name: 'funct2', hi: 6, lo: 5, role: 'funct' },
    { name: "rs2'", hi: 4, lo: 2, role: 'reg' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CB: [
    { name: 'funct3', hi: 15, lo: 13, role: 'funct' },
    { name: 'offset', hi: 12, lo: 10, role: 'imm' },
    { name: "rs1'", hi: 9, lo: 7, role: 'reg' },
    { name: 'offset', hi: 6, lo: 2, role: 'imm' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
  CJ: [
    { name: 'funct3', hi: 15, lo: 13, role: 'funct' },
    { name: 'jump target', hi: 12, lo: 2, role: 'imm' },
    { name: 'op', hi: 1, lo: 0, role: 'opcode' },
  ],
};

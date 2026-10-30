/** RV32A atomic instructions: load-reserved/store-conditional and the AMOs. */
import {
  F_ATOMIC,
  F_LOAD,
  F_READS_RS1,
  F_READS_RS2,
  F_STORE,
  F_WRITES_RD,
  type InstrDef,
} from '../types.ts';
import { def, RD, RS1, RS2 } from './helpers.ts';

const OP_AMO = 0x2f;
const FUNCT3_W = 2;
/** funct5 | funct3 | opcode; aq/rl (bits 26:25) are operand bits. */
const MASK_AMO = 0xf800707f;
/** As above plus rs2 (must be zero for lr.w). */
const MASK_LR = 0xf9f0707f;

const SPEC = 'RV32A §12';

function matchAmo(funct5: number): number {
  return (funct5 << 27) | (FUNCT3_W << 12) | OP_AMO;
}

/**
 * Define an AMO: `t = M[x[rs1]]; M[x[rs1]] = op(t, x[rs2]); x[rd] = t`.
 * rs2 is read before rd is written so `amoadd.w a0, a0, (a1)` behaves.
 */
function amo(
  mnemonic: string,
  funct5: number,
  name: string,
  opText: string,
  summary: string,
  op: (t: number, v: number) => number,
): InstrDef {
  return def({
    mnemonic,
    ext: 'A',
    fmt: 'R',
    mask: MASK_AMO,
    match: matchAmo(funct5),
    operands: ['rd', 'rs2', 'amem'],
    flags: F_ATOMIC | F_LOAD | F_STORE | F_WRITES_RD | F_READS_RS1 | F_READS_RS2,
    exec: (m, a) => {
      const addr = m.x[RS1(a)]!;
      const t = m.mem.loadWord(addr);
      const v = m.x[RS2(a)]!;
      m.mem.storeWord(addr, op(t, v) | 0);
      m.x[RD(a)] = t;
    },
    doc: {
      name,
      summary,
      pseudocode: `x[rd] = M[x[rs1]]; M[x[rs1]] = ${opText}`,
      spec: `${SPEC}.4`,
      notes:
        'The read-modify-write is atomic. Optional .aq/.rl suffixes order the access against other memory operations.',
    },
  });
}

export const RV32A: readonly InstrDef[] = [
  def({
    mnemonic: 'lr.w',
    ext: 'A',
    fmt: 'R',
    mask: MASK_LR,
    match: matchAmo(0x02),
    operands: ['rd', 'amem'],
    flags: F_ATOMIC | F_LOAD | F_WRITES_RD | F_READS_RS1,
    exec: (m, a) => {
      const addr = m.x[RS1(a)]!;
      m.x[RD(a)] = m.mem.loadWord(addr);
      m.reserve(addr);
    },
    doc: {
      name: 'Load Reserved Word',
      summary: 'Loads a word from the address in rs1 and registers a reservation on it.',
      pseudocode: 'x[rd] = M[x[rs1]]; reserve(x[rs1])',
      spec: `${SPEC}.3`,
      notes: 'Pair with sc.w to build atomic read-modify-write sequences.',
    },
  }),
  def({
    mnemonic: 'sc.w',
    ext: 'A',
    fmt: 'R',
    mask: MASK_AMO,
    match: matchAmo(0x03),
    operands: ['rd', 'rs2', 'amem'],
    flags: F_ATOMIC | F_STORE | F_WRITES_RD | F_READS_RS1 | F_READS_RS2,
    exec: (m, a) => {
      const addr = m.x[RS1(a)]!;
      if (m.checkReservation(addr)) {
        m.mem.storeWord(addr, m.x[RS2(a)]!);
        m.x[RD(a)] = 0;
      } else {
        m.x[RD(a)] = 1;
      }
    },
    doc: {
      name: 'Store Conditional Word',
      summary:
        'Stores rs2 to the address in rs1 only if a reservation from lr.w is still valid; rd receives 0 on success, 1 on failure.',
      pseudocode: 'if reserved(x[rs1]) { M[x[rs1]] = x[rs2]; x[rd] = 0 } else x[rd] = 1',
      spec: `${SPEC}.3`,
      notes: 'The reservation is cleared whether or not the store succeeds.',
    },
  }),
  amo(
    'amoswap.w',
    0x01,
    'Atomic Swap Word',
    'x[rs2]',
    'Atomically swaps the word at the address in rs1 with rs2; rd receives the old value.',
    (_t, v) => v,
  ),
  amo(
    'amoadd.w',
    0x00,
    'Atomic Add Word',
    'x[rd] + x[rs2]',
    'Atomically adds rs2 to the word at the address in rs1; rd receives the old value.',
    (t, v) => t + v,
  ),
  amo(
    'amoxor.w',
    0x04,
    'Atomic XOR Word',
    'x[rd] ^ x[rs2]',
    'Atomically XORs rs2 into the word at the address in rs1; rd receives the old value.',
    (t, v) => t ^ v,
  ),
  amo(
    'amoand.w',
    0x0c,
    'Atomic AND Word',
    'x[rd] & x[rs2]',
    'Atomically ANDs rs2 into the word at the address in rs1; rd receives the old value.',
    (t, v) => t & v,
  ),
  amo(
    'amoor.w',
    0x08,
    'Atomic OR Word',
    'x[rd] | x[rs2]',
    'Atomically ORs rs2 into the word at the address in rs1; rd receives the old value.',
    (t, v) => t | v,
  ),
  amo(
    'amomin.w',
    0x10,
    'Atomic Minimum Word',
    'min(x[rd], x[rs2])',
    'Atomically stores the signed minimum of the word at rs1 and rs2; rd receives the old value.',
    (t, v) => Math.min(t, v),
  ),
  amo(
    'amomax.w',
    0x14,
    'Atomic Maximum Word',
    'max(x[rd], x[rs2])',
    'Atomically stores the signed maximum of the word at rs1 and rs2; rd receives the old value.',
    (t, v) => Math.max(t, v),
  ),
  amo(
    'amominu.w',
    0x18,
    'Atomic Minimum Unsigned Word',
    'minu(x[rd], x[rs2])',
    'Atomically stores the unsigned minimum of the word at rs1 and rs2; rd receives the old value.',
    (t, v) => (t >>> 0 < v >>> 0 ? t : v),
  ),
  amo(
    'amomaxu.w',
    0x1c,
    'Atomic Maximum Unsigned Word',
    'maxu(x[rd], x[rs2])',
    'Atomically stores the unsigned maximum of the word at rs1 and rs2; rd receives the old value.',
    (t, v) => (t >>> 0 > v >>> 0 ? t : v),
  ),
];

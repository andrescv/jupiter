/** RV32I base integer instruction set. */
import {
  F_BRANCH,
  F_JUMP,
  F_LOAD,
  F_READS_RS1,
  F_READS_RS2,
  F_STORE,
  F_SYSTEM,
  F_WRITES_RD,
  type InstrDef,
} from '../types.ts';
import { def, MASK_I, MASK_R, MASK_U, matchI, matchR, RD, RS1, RS2 } from './helpers.ts';

const OP_LUI = 0x37;
const OP_AUIPC = 0x17;
const OP_JAL = 0x6f;
const OP_JALR = 0x67;
const OP_BRANCH = 0x63;
const OP_LOAD = 0x03;
const OP_STORE = 0x23;
const OP_IMM = 0x13;
const OP_OP = 0x33;
const OP_SYSTEM = 0x73;

const RRR = F_WRITES_RD | F_READS_RS1 | F_READS_RS2;
const RRI = F_WRITES_RD | F_READS_RS1;
const LD = F_LOAD | F_WRITES_RD | F_READS_RS1;
const ST = F_STORE | F_READS_RS1 | F_READS_RS2;
const BR = F_BRANCH | F_READS_RS1 | F_READS_RS2;

const SPEC = 'RV32I §2';

export const RV32I: readonly InstrDef[] = [
  def({
    mnemonic: 'lui',
    ext: 'I',
    fmt: 'U',
    mask: MASK_U,
    match: OP_LUI,
    operands: ['rd', 'uimm20'],
    flags: F_WRITES_RD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = imm;
    },
    doc: {
      name: 'Load Upper Immediate',
      summary: 'Places the 20-bit immediate in the upper 20 bits of rd and zeroes the lower 12.',
      pseudocode: 'x[rd] = sext(imm[31:12] << 12)',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'auipc',
    ext: 'I',
    fmt: 'U',
    mask: MASK_U,
    match: OP_AUIPC,
    operands: ['rd', 'uimm20'],
    flags: F_WRITES_RD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = (m.pc + imm) | 0;
    },
    doc: {
      name: 'Add Upper Immediate to PC',
      summary: 'Adds the 20-bit immediate shifted left 12 to the PC and writes the result to rd.',
      pseudocode: 'x[rd] = pc + sext(imm[31:12] << 12)',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'jal',
    ext: 'I',
    fmt: 'J',
    mask: MASK_U,
    match: OP_JAL,
    operands: ['rd', 'joff'],
    flags: F_JUMP | F_WRITES_RD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.nextPc;
      m.nextPc = (m.pc + imm) | 0;
    },
    doc: {
      name: 'Jump and Link',
      summary: 'Jumps to pc + offset and stores the return address (pc + 4) in rd.',
      pseudocode: 'x[rd] = pc + 4; pc += sext(offset)',
      spec: `${SPEC}.5`,
    },
  }),
  def({
    mnemonic: 'jalr',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_JALR, 0),
    operands: ['rd', 'mem'],
    flags: F_JUMP | F_WRITES_RD | F_READS_RS1,
    exec: (m, a, imm) => {
      const t = m.nextPc;
      m.nextPc = (m.x[RS1(a)]! + imm) & ~1;
      m.x[RD(a)] = t;
    },
    doc: {
      name: 'Jump and Link Register',
      summary: 'Jumps to rs1 + offset (lowest bit cleared) and stores pc + 4 in rd.',
      pseudocode: 't = pc + 4; pc = (x[rs1] + sext(offset)) & ~1; x[rd] = t',
      spec: `${SPEC}.5`,
    },
  }),
  ...branch('beq', 0, 'Branch if Equal', '==', (m, a) => m.x[RS1(a)] === m.x[RS2(a)]),
  ...branch('bne', 1, 'Branch if Not Equal', '!=', (m, a) => m.x[RS1(a)] !== m.x[RS2(a)]),
  ...branch('blt', 4, 'Branch if Less Than', '<', (m, a) => m.x[RS1(a)]! < m.x[RS2(a)]!),
  ...branch('bge', 5, 'Branch if Greater or Equal', '>=', (m, a) => m.x[RS1(a)]! >= m.x[RS2(a)]!),
  ...branch(
    'bltu',
    6,
    'Branch if Less Than Unsigned',
    '<u',
    (m, a) => m.x[RS1(a)]! >>> 0 < m.x[RS2(a)]! >>> 0,
  ),
  ...branch(
    'bgeu',
    7,
    'Branch if Greater or Equal Unsigned',
    '>=u',
    (m, a) => m.x[RS1(a)]! >>> 0 >= m.x[RS2(a)]! >>> 0,
  ),
  def({
    mnemonic: 'lb',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_LOAD, 0),
    operands: ['rd', 'mem'],
    flags: LD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.mem.loadByte((m.x[RS1(a)]! + imm) | 0);
    },
    doc: {
      name: 'Load Byte',
      summary: 'Loads a sign-extended byte from memory at rs1 + offset.',
      pseudocode: 'x[rd] = sext(M[x[rs1] + sext(offset)][7:0])',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'lh',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_LOAD, 1),
    operands: ['rd', 'mem'],
    flags: LD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.mem.loadHalf((m.x[RS1(a)]! + imm) | 0);
    },
    doc: {
      name: 'Load Halfword',
      summary: 'Loads a sign-extended 16-bit halfword from memory at rs1 + offset.',
      pseudocode: 'x[rd] = sext(M[x[rs1] + sext(offset)][15:0])',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'lw',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_LOAD, 2),
    operands: ['rd', 'mem'],
    flags: LD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.mem.loadWord((m.x[RS1(a)]! + imm) | 0);
    },
    doc: {
      name: 'Load Word',
      summary: 'Loads a 32-bit word from memory at rs1 + offset.',
      pseudocode: 'x[rd] = M[x[rs1] + sext(offset)][31:0]',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'lbu',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_LOAD, 4),
    operands: ['rd', 'mem'],
    flags: LD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.mem.loadByteU((m.x[RS1(a)]! + imm) | 0);
    },
    doc: {
      name: 'Load Byte Unsigned',
      summary: 'Loads a zero-extended byte from memory at rs1 + offset.',
      pseudocode: 'x[rd] = zext(M[x[rs1] + sext(offset)][7:0])',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'lhu',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_LOAD, 5),
    operands: ['rd', 'mem'],
    flags: LD,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.mem.loadHalfU((m.x[RS1(a)]! + imm) | 0);
    },
    doc: {
      name: 'Load Halfword Unsigned',
      summary: 'Loads a zero-extended 16-bit halfword from memory at rs1 + offset.',
      pseudocode: 'x[rd] = zext(M[x[rs1] + sext(offset)][15:0])',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'sb',
    ext: 'I',
    fmt: 'S',
    mask: MASK_I,
    match: matchI(OP_STORE, 0),
    operands: ['rs2', 'mem'],
    flags: ST,
    exec: (m, a, imm) => {
      m.mem.storeByte((m.x[RS1(a)]! + imm) | 0, m.x[RS2(a)]!);
    },
    doc: {
      name: 'Store Byte',
      summary: 'Stores the low byte of rs2 to memory at rs1 + offset.',
      pseudocode: 'M[x[rs1] + sext(offset)] = x[rs2][7:0]',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'sh',
    ext: 'I',
    fmt: 'S',
    mask: MASK_I,
    match: matchI(OP_STORE, 1),
    operands: ['rs2', 'mem'],
    flags: ST,
    exec: (m, a, imm) => {
      m.mem.storeHalf((m.x[RS1(a)]! + imm) | 0, m.x[RS2(a)]!);
    },
    doc: {
      name: 'Store Halfword',
      summary: 'Stores the low 16 bits of rs2 to memory at rs1 + offset.',
      pseudocode: 'M[x[rs1] + sext(offset)] = x[rs2][15:0]',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'sw',
    ext: 'I',
    fmt: 'S',
    mask: MASK_I,
    match: matchI(OP_STORE, 2),
    operands: ['rs2', 'mem'],
    flags: ST,
    exec: (m, a, imm) => {
      m.mem.storeWord((m.x[RS1(a)]! + imm) | 0, m.x[RS2(a)]!);
    },
    doc: {
      name: 'Store Word',
      summary: 'Stores the 32-bit value of rs2 to memory at rs1 + offset.',
      pseudocode: 'M[x[rs1] + sext(offset)] = x[rs2][31:0]',
      spec: `${SPEC}.6`,
    },
  }),
  def({
    mnemonic: 'addi',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_IMM, 0),
    operands: ['rd', 'rs1', 'simm12'],
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = (m.x[RS1(a)]! + imm) | 0;
    },
    doc: {
      name: 'Add Immediate',
      summary: 'Adds the sign-extended 12-bit immediate to rs1. Overflow is ignored.',
      pseudocode: 'x[rd] = x[rs1] + sext(imm)',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'slti',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_IMM, 2),
    operands: ['rd', 'rs1', 'simm12'],
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! < imm ? 1 : 0;
    },
    doc: {
      name: 'Set Less Than Immediate',
      summary: 'Writes 1 to rd if rs1 is less than the immediate (signed), else 0.',
      pseudocode: 'x[rd] = x[rs1] <s sext(imm)',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'sltiu',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_IMM, 3),
    operands: ['rd', 'rs1', 'simm12'],
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! >>> 0 < imm >>> 0 ? 1 : 0;
    },
    doc: {
      name: 'Set Less Than Immediate Unsigned',
      summary:
        'Writes 1 to rd if rs1 is less than the sign-extended immediate compared as unsigned.',
      pseudocode: 'x[rd] = x[rs1] <u sext(imm)',
      spec: `${SPEC}.4`,
      notes: 'sltiu rd, rs1, 1 sets rd to 1 only if rs1 == 0 (the seqz pseudo-instruction).',
    },
  }),
  def({
    mnemonic: 'xori',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_IMM, 4),
    operands: ['rd', 'rs1', 'simm12'],
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! ^ imm;
    },
    doc: {
      name: 'XOR Immediate',
      summary: 'Bitwise exclusive-or of rs1 and the sign-extended immediate.',
      pseudocode: 'x[rd] = x[rs1] ^ sext(imm)',
      spec: `${SPEC}.4`,
      notes: 'xori rd, rs1, -1 inverts every bit (the not pseudo-instruction).',
    },
  }),
  def({
    mnemonic: 'ori',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_IMM, 6),
    operands: ['rd', 'rs1', 'simm12'],
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! | imm;
    },
    doc: {
      name: 'OR Immediate',
      summary: 'Bitwise or of rs1 and the sign-extended immediate.',
      pseudocode: 'x[rd] = x[rs1] | sext(imm)',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'andi',
    ext: 'I',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_IMM, 7),
    operands: ['rd', 'rs1', 'simm12'],
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! & imm;
    },
    doc: {
      name: 'AND Immediate',
      summary: 'Bitwise and of rs1 and the sign-extended immediate.',
      pseudocode: 'x[rd] = x[rs1] & sext(imm)',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'slli',
    ext: 'I',
    fmt: 'I',
    mask: MASK_R,
    match: matchR(OP_IMM, 1, 0),
    operands: ['rd', 'rs1', 'shamt'],
    imm: 'shamt',
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! << imm;
    },
    doc: {
      name: 'Shift Left Logical Immediate',
      summary: 'Shifts rs1 left by the 5-bit shift amount, filling with zeros.',
      pseudocode: 'x[rd] = x[rs1] << shamt',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'srli',
    ext: 'I',
    fmt: 'I',
    mask: MASK_R,
    match: matchR(OP_IMM, 5, 0),
    operands: ['rd', 'rs1', 'shamt'],
    imm: 'shamt',
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! >>> imm;
    },
    doc: {
      name: 'Shift Right Logical Immediate',
      summary: 'Shifts rs1 right by the shift amount, filling with zeros.',
      pseudocode: 'x[rd] = x[rs1] >>u shamt',
      spec: `${SPEC}.4`,
    },
  }),
  def({
    mnemonic: 'srai',
    ext: 'I',
    fmt: 'I',
    mask: MASK_R,
    match: matchR(OP_IMM, 5, 0x20),
    operands: ['rd', 'rs1', 'shamt'],
    imm: 'shamt',
    flags: RRI,
    exec: (m, a, imm) => {
      m.x[RD(a)] = m.x[RS1(a)]! >> imm;
    },
    doc: {
      name: 'Shift Right Arithmetic Immediate',
      summary: 'Shifts rs1 right by the shift amount, replicating the sign bit.',
      pseudocode: 'x[rd] = x[rs1] >>s shamt',
      spec: `${SPEC}.4`,
    },
  }),
  ...rtype(
    'add',
    0,
    0,
    'Add',
    'x[rd] = x[rs1] + x[rs2]',
    'Adds rs1 and rs2. Overflow is ignored.',
    (m, a) => {
      m.x[RD(a)] = (m.x[RS1(a)]! + m.x[RS2(a)]!) | 0;
    },
  ),
  ...rtype(
    'sub',
    0,
    0x20,
    'Subtract',
    'x[rd] = x[rs1] - x[rs2]',
    'Subtracts rs2 from rs1. Overflow is ignored.',
    (m, a) => {
      m.x[RD(a)] = (m.x[RS1(a)]! - m.x[RS2(a)]!) | 0;
    },
  ),
  ...rtype(
    'sll',
    1,
    0,
    'Shift Left Logical',
    'x[rd] = x[rs1] << x[rs2][4:0]',
    'Shifts rs1 left by the low 5 bits of rs2.',
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! << (m.x[RS2(a)]! & 31);
    },
  ),
  ...rtype(
    'slt',
    2,
    0,
    'Set Less Than',
    'x[rd] = x[rs1] <s x[rs2]',
    'Writes 1 if rs1 < rs2 as signed numbers, else 0.',
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! < m.x[RS2(a)]! ? 1 : 0;
    },
  ),
  ...rtype(
    'sltu',
    3,
    0,
    'Set Less Than Unsigned',
    'x[rd] = x[rs1] <u x[rs2]',
    'Writes 1 if rs1 < rs2 as unsigned numbers, else 0.',
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! >>> 0 < m.x[RS2(a)]! >>> 0 ? 1 : 0;
    },
  ),
  ...rtype(
    'xor',
    4,
    0,
    'XOR',
    'x[rd] = x[rs1] ^ x[rs2]',
    'Bitwise exclusive-or of rs1 and rs2.',
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! ^ m.x[RS2(a)]!;
    },
  ),
  ...rtype(
    'srl',
    5,
    0,
    'Shift Right Logical',
    'x[rd] = x[rs1] >>u x[rs2][4:0]',
    'Shifts rs1 right by the low 5 bits of rs2, filling with zeros.',
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! >>> (m.x[RS2(a)]! & 31);
    },
  ),
  ...rtype(
    'sra',
    5,
    0x20,
    'Shift Right Arithmetic',
    'x[rd] = x[rs1] >>s x[rs2][4:0]',
    'Shifts rs1 right by the low 5 bits of rs2, replicating the sign bit.',
    (m, a) => {
      m.x[RD(a)] = m.x[RS1(a)]! >> (m.x[RS2(a)]! & 31);
    },
  ),
  ...rtype('or', 6, 0, 'OR', 'x[rd] = x[rs1] | x[rs2]', 'Bitwise or of rs1 and rs2.', (m, a) => {
    m.x[RD(a)] = m.x[RS1(a)]! | m.x[RS2(a)]!;
  }),
  ...rtype('and', 7, 0, 'AND', 'x[rd] = x[rs1] & x[rs2]', 'Bitwise and of rs1 and rs2.', (m, a) => {
    m.x[RD(a)] = m.x[RS1(a)]! & m.x[RS2(a)]!;
  }),
  def({
    mnemonic: 'fence',
    ext: 'I',
    fmt: 'I',
    mask: 0xf00fffff, // fm | rs1 | funct3 | rd | opcode  (pred/succ free)
    match: 0x0000000f,
    operands: ['pred', 'succ'],
    imm: 'fence',
    flags: F_SYSTEM,
    exec: (m) => {
      m.fence();
    },
    doc: {
      name: 'Fence',
      summary: 'Orders memory and I/O accesses between harts. A no-op in this simulator.',
      pseudocode: 'fence(pred, succ)',
      spec: `${SPEC}.7`,
    },
  }),
  def({
    mnemonic: 'fence.tso',
    ext: 'I',
    fmt: 'I',
    mask: 0xffffffff,
    match: 0x8330000f,
    operands: [],
    imm: 'none',
    flags: F_SYSTEM,
    exec: (m) => {
      m.fence();
    },
    doc: {
      name: 'Fence TSO',
      summary: 'Total-store-ordering fence. A no-op in this simulator.',
      pseudocode: 'fence rw,rw (TSO)',
      spec: `${SPEC}.7`,
    },
  }),
  def({
    mnemonic: 'ecall',
    ext: 'I',
    fmt: 'I',
    mask: 0xffffffff,
    match: 0x00000073,
    operands: [],
    imm: 'none',
    flags: F_SYSTEM,
    exec: (m) => {
      m.ecall();
    },
    doc: {
      name: 'Environment Call',
      summary:
        'Requests a service from the execution environment. Jupiter uses a0 as the call number.',
      pseudocode: 'syscall(x[a0])',
      spec: `${SPEC}.8`,
      notes: 'Call numbers: 1 print_int, 4 print_string, 5 read_int, 10 exit, 11 print_char…',
    },
  }),
  def({
    mnemonic: 'ebreak',
    ext: 'I',
    fmt: 'I',
    mask: 0xffffffff,
    match: 0x00100073,
    operands: [],
    imm: 'none',
    flags: F_SYSTEM,
    exec: (m) => {
      m.ebreak();
    },
    doc: {
      name: 'Environment Breakpoint',
      summary: 'Transfers control to the debugger. Jupiter pauses the simulation here.',
      pseudocode: 'breakpoint()',
      spec: `${SPEC}.8`,
    },
  }),
];

function branch(
  mnemonic: string,
  funct3: number,
  name: string,
  op: string,
  cond: (m: Parameters<InstrDef['exec']>[0], a: number) => boolean,
): InstrDef[] {
  return [
    def({
      mnemonic,
      ext: 'I',
      fmt: 'B',
      mask: MASK_I,
      match: matchI(OP_BRANCH, funct3),
      operands: ['rs1', 'rs2', 'boff'],
      flags: BR,
      exec: (m, a, imm) => {
        if (cond(m, a)) m.nextPc = (m.pc + imm) | 0;
      },
      doc: {
        name,
        summary: `Branches to pc + offset when rs1 ${op} rs2.`,
        pseudocode: `if (x[rs1] ${op} x[rs2]) pc += sext(offset)`,
        spec: `${SPEC}.5`,
      },
    }),
  ];
}

function rtype(
  mnemonic: string,
  funct3: number,
  funct7: number,
  name: string,
  pseudocode: string,
  summary: string,
  exec: InstrDef['exec'],
): InstrDef[] {
  return [
    def({
      mnemonic,
      ext: 'I',
      fmt: 'R',
      mask: MASK_R,
      match: matchR(OP_OP, funct3, funct7),
      operands: ['rd', 'rs1', 'rs2'],
      flags: RRR,
      exec,
      doc: { name, summary, pseudocode, spec: `${SPEC}.4` },
    }),
  ];
}

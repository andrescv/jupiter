/** Zicsr control and status register instructions. */
import { F_CSR, F_READS_RS1, F_SYSTEM, F_WRITES_RD, type InstrDef } from '../types.ts';
import { def, MASK_I, matchI, RD, RS1 } from './helpers.ts';

const OP_SYSTEM = 0x73;
const SPEC = 'Zicsr §5';

function csr(
  mnemonic: string,
  funct3: number,
  name: string,
  pseudocode: string,
  summary: string,
  immediate: boolean,
  exec: InstrDef['exec'],
): InstrDef {
  return def({
    mnemonic,
    ext: 'Zicsr',
    fmt: 'I',
    mask: MASK_I,
    match: matchI(OP_SYSTEM, funct3),
    operands: immediate ? ['rd', 'csr', 'zimm5'] : ['rd', 'csr', 'rs1'],
    imm: 'csr',
    flags: F_SYSTEM | F_CSR | F_WRITES_RD | (immediate ? 0 : F_READS_RS1),
    exec,
    doc: { name, summary, pseudocode, spec: SPEC },
  });
}

export const ZICSR: readonly InstrDef[] = [
  csr(
    'csrrw',
    1,
    'CSR Read/Write',
    't = CSRs[csr]; CSRs[csr] = x[rs1]; x[rd] = t',
    'Atomically swaps rs1 into the CSR and writes the old value to rd.',
    false,
    (m, a, imm) => {
      const t = m.csrRead(imm);
      m.csrWrite(imm, m.x[RS1(a)]!);
      m.x[RD(a)] = t;
    },
  ),
  csr(
    'csrrs',
    2,
    'CSR Read and Set',
    't = CSRs[csr]; CSRs[csr] = t | x[rs1]; x[rd] = t',
    'Sets the CSR bits that are set in rs1 and writes the old value to rd.',
    false,
    (m, a, imm) => {
      const t = m.csrRead(imm);
      const rs1 = RS1(a);
      if (rs1 !== 0) m.csrWrite(imm, t | m.x[rs1]!);
      m.x[RD(a)] = t;
    },
  ),
  csr(
    'csrrc',
    3,
    'CSR Read and Clear',
    't = CSRs[csr]; CSRs[csr] = t & ~x[rs1]; x[rd] = t',
    'Clears the CSR bits that are set in rs1 and writes the old value to rd.',
    false,
    (m, a, imm) => {
      const t = m.csrRead(imm);
      const rs1 = RS1(a);
      if (rs1 !== 0) m.csrWrite(imm, t & ~m.x[rs1]!);
      m.x[RD(a)] = t;
    },
  ),
  csr(
    'csrrwi',
    5,
    'CSR Read/Write Immediate',
    'x[rd] = CSRs[csr]; CSRs[csr] = zimm',
    'Writes the 5-bit immediate to the CSR and the old value to rd.',
    true,
    (m, a, imm) => {
      const t = m.csrRead(imm);
      m.csrWrite(imm, RS1(a));
      m.x[RD(a)] = t;
    },
  ),
  csr(
    'csrrsi',
    6,
    'CSR Read and Set Immediate',
    't = CSRs[csr]; CSRs[csr] = t | zimm; x[rd] = t',
    'Sets the CSR bits given by the immediate and writes the old value to rd.',
    true,
    (m, a, imm) => {
      const t = m.csrRead(imm);
      const z = RS1(a);
      if (z !== 0) m.csrWrite(imm, t | z);
      m.x[RD(a)] = t;
    },
  ),
  csr(
    'csrrci',
    7,
    'CSR Read and Clear Immediate',
    't = CSRs[csr]; CSRs[csr] = t & ~zimm; x[rd] = t',
    'Clears the CSR bits given by the immediate and writes the old value to rd.',
    true,
    (m, a, imm) => {
      const t = m.csrRead(imm);
      const z = RS1(a);
      if (z !== 0) m.csrWrite(imm, t & ~z);
      m.x[RD(a)] = t;
    },
  ),
];

/** Chooses a compressed (16-bit) encoding for an instruction when one exists. */
import { compressedFor, packA } from '@jupitersim/isa';
import type { InstrStmt } from './ast.ts';

/** Returns the halfword and entry id, or null when the instruction cannot be compressed. */
export function tryCompress(st: InstrStmt, imm: number): { hw: number; cid: number } | null {
  const ops = st.instr.operands;
  if (ops.includes('boff') || ops.includes('joff')) return null;
  const a = packA(st.ops.rd, st.ops.rs1, st.ops.rs2, st.ops.rs3, st.ops.rm, st.ops.aq, st.ops.rl);
  const execImm = ops.includes('uimm20') ? imm << 12 : imm;
  for (const c of compressedFor(st.instr.mnemonic)) {
    const hw = c.cencode?.(a, execImm);
    if (hw !== null && hw !== undefined) return { hw, cid: c.id };
  }
  // `addi rd, rs, 0` is `mv`, which compresses as c.mv (add rd, x0, rs).
  if (st.instr.mnemonic === 'addi' && imm === 0 && st.ops.rs1 !== 0) {
    const a2 = packA(st.ops.rd, 0, st.ops.rs1);
    for (const c of compressedFor('add')) {
      const hw = c.cencode?.(a2, 0);
      if (hw !== null && hw !== undefined) return { hw, cid: c.id };
    }
  }
  return null;
}

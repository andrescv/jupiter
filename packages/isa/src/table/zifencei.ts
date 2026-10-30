/** Zifencei instruction-fetch fence. */
import { F_SYSTEM, type InstrDef } from '../types.ts';
import { def } from './helpers.ts';

export const ZIFENCEI: readonly InstrDef[] = [
  def({
    mnemonic: 'fence.i',
    ext: 'Zifencei',
    fmt: 'I',
    mask: 0xffffffff,
    match: 0x0000100f,
    operands: [],
    imm: 'none',
    flags: F_SYSTEM,
    exec: (m) => {
      m.fenceI();
    },
    doc: {
      name: 'Instruction Fence',
      summary:
        'Synchronizes instruction fetch with prior stores (needed after self-modifying code).',
      pseudocode: 'fence.i',
      spec: 'Zifencei §4',
    },
  }),
];

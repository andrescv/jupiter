/** Turn a StepDelta into human-readable change lines (pure; used by the panel and its tests). */

import { CSR_FCSR, CSR_FFLAGS, CSR_FRM, csrName, F_ABI, RM_NAMES, X_ABI } from '@jupitersim/isa';
import type { StepDelta } from '@jupitersim/sim';
import { bitsToF32 } from '@jupitersim/sim';
import { formatDouble, formatSingle, hex32, isBoxedSingle } from '../panels/format.ts';

export interface ChangeLine {
  kind: 'x' | 'f' | 'mem' | 'csr' | 'pc' | 'heap';
  text: string;
}

const FFLAG_NAMES = ['NX', 'UF', 'OF', 'DZ', 'NV'];

export function fflagNames(bits: number): string[] {
  const out: string[] = [];
  for (let i = 0; i < 5; i++) if (bits & (1 << i)) out.push(FFLAG_NAMES[i]!);
  return out;
}

function fValue(lo: number, hi: number): string {
  if (isBoxedSingle(hi)) return `${formatSingle(bitsToF32(lo))} (${hex32(lo)})`;
  const buf = new DataView(new ArrayBuffer(8));
  buf.setUint32(0, lo >>> 0, true);
  buf.setUint32(4, hi >>> 0, true);
  return `${formatDouble(buf.getFloat64(0, true))} (${hex32(hi)}${hex32(lo).slice(2)})`;
}

/**
 * @param len Length of the executed instruction (2 or 4) used to detect taken branches.
 */
export function describeDelta(delta: StepDelta, len: 2 | 4 = 4): ChangeLine[] {
  const lines: ChangeLine[] = [];
  for (const c of delta.x)
    lines.push({
      kind: 'x',
      text: `${X_ABI[c.index] ?? `x${c.index}`} ← ${hex32(c.new)} (was ${hex32(c.old)})`,
    });
  for (const c of delta.f)
    lines.push({
      kind: 'f',
      text: `${F_ABI[c.index] ?? `f${c.index}`} ← ${fValue(c.newLo, c.newHi)} (was ${fValue(c.oldLo, c.oldHi)})`,
    });
  for (const m of delta.mem)
    lines.push({
      kind: 'mem',
      text: `mem[${hex32(m.addr)}] ← ${hex32(m.new)} (was ${hex32(m.old)})`,
    });
  for (const c of delta.csr) {
    if (c.index === CSR_FFLAGS || c.index === CSR_FCSR) {
      const oldFlags = c.index === CSR_FCSR ? c.old & 0x1f : c.old;
      const newFlags = c.index === CSR_FCSR ? c.new & 0x1f : c.new;
      const set = fflagNames(newFlags & ~oldFlags);
      const cleared = fflagNames(oldFlags & ~newFlags);
      if (set.length) lines.push({ kind: 'csr', text: `fflags set: ${set.join(' ')}` });
      if (cleared.length) lines.push({ kind: 'csr', text: `fflags cleared: ${cleared.join(' ')}` });
      if (c.index === CSR_FCSR && c.old >>> 5 !== c.new >>> 5)
        lines.push({ kind: 'csr', text: `frm ← ${RM_NAMES[(c.new >>> 5) & 7] || c.new >>> 5}` });
      if (!set.length && !cleared.length && c.index === CSR_FFLAGS)
        lines.push({ kind: 'csr', text: `fflags ← ${hex32(c.new)}` });
    } else if (c.index === CSR_FRM) {
      lines.push({ kind: 'csr', text: `frm ← ${RM_NAMES[c.new & 7] || c.new}` });
    } else {
      lines.push({
        kind: 'csr',
        text: `${csrName(c.index)} ← ${hex32(c.new)} (was ${hex32(c.old)})`,
      });
    }
  }
  if (delta.heap)
    lines.push({
      kind: 'heap',
      text: `heap: ${hex32(delta.heap.new)} (was ${hex32(delta.heap.old)})`,
    });
  const taken = delta.nextPc !== (delta.pc + len) >>> 0;
  lines.push({
    kind: 'pc',
    text: `pc → ${hex32(delta.nextPc)}${taken ? ' (branch taken)' : ''}`,
  });
  return lines;
}

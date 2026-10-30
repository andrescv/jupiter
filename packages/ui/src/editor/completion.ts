/** Autocompletion for RISC-V assembly: mnemonics, pseudos, registers, directives and labels. */
import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete';
import type { Text } from '@codemirror/state';
import { PSEUDOS } from '@jupitersim/asm';
import { F_ABI, INSTRUCTIONS, X_ABI } from '@jupitersim/isa';

export const DIRECTIVES: readonly string[] = [
  '.text',
  '.data',
  '.rodata',
  '.bss',
  '.section',
  '.globl',
  '.global',
  '.align',
  '.p2align',
  '.balign',
  '.byte',
  '.half',
  '.short',
  '.2byte',
  '.word',
  '.long',
  '.4byte',
  '.dword',
  '.8byte',
  '.float',
  '.double',
  '.ascii',
  '.asciz',
  '.asciiz',
  '.string',
  '.zero',
  '.space',
  '.skip',
  '.equ',
  '.equiv',
  '.set',
  '.option',
  '.include',
  '.macro',
  '.endm',
  '.rept',
  '.endr',
  '.extern',
];

const LABEL_RE = /^\s*([A-Za-z_.$][\w.$]*)\s*:/gm;

/** Labels defined in `doc` (`name:` at the start of a line). */
export function scanLabels(doc: Text | string): string[] {
  const text = typeof doc === 'string' ? doc : doc.toString();
  const out = new Set<string>();
  for (const m of text.matchAll(LABEL_RE)) out.add(m[1]!);
  return [...out];
}

function staticCompletions(): Completion[] {
  const out: Completion[] = [];
  for (const ins of INSTRUCTIONS) {
    out.push({
      label: ins.mnemonic,
      type: 'keyword',
      detail: ins.doc.name,
      info: ins.doc.summary,
      boost: 2,
    });
  }
  for (const [name, def] of PSEUDOS) {
    out.push({ label: name, type: 'keyword', detail: 'pseudo', info: def.doc, boost: 2 });
  }
  for (let i = 0; i < 32; i++) {
    const abi = X_ABI[i]!;
    out.push({ label: abi, type: 'variable', detail: `x${i} · ${abi}`, boost: 1 });
    out.push({ label: `x${i}`, type: 'variable', detail: `x${i} · ${abi}` });
    const fabi = F_ABI[i]!;
    out.push({ label: fabi, type: 'variable', detail: `f${i} · ${fabi}` });
    out.push({ label: `f${i}`, type: 'variable', detail: `f${i} · ${fabi}` });
  }
  out.push({ label: 'fp', type: 'variable', detail: 'x8 · s0 (frame pointer)' });
  for (const d of DIRECTIVES) out.push({ label: d, type: 'property', detail: 'directive' });
  return out;
}

let cached: Completion[] | null = null;

export function riscvCompletions(context: CompletionContext): CompletionResult | null {
  const word = context.matchBefore(/[\w.$]*/);
  if (word === null) return null;
  if (word.from === word.to && !context.explicit) return null;
  cached ??= staticCompletions();
  const labels: Completion[] = scanLabels(context.state.doc).map((l) => ({
    label: l,
    type: 'text',
    detail: 'label',
  }));
  return {
    from: word.from,
    options: cached.concat(labels),
    validFor: /^[\w.$]*$/,
  };
}

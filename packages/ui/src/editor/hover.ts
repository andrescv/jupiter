/** Hover cards for mnemonics, pseudo-instructions and registers. */

import { hoverTooltip, type Tooltip } from '@codemirror/view';
import { PSEUDOS } from '@jupitersim/asm';
import { byMnemonic, F_ABI, fRegister, X_ABI, xRegister } from '@jupitersim/isa';
import { baseMnemonic } from './riscv-language.ts';

export const X_DESCRIPTIONS: Record<string, string> = {
  zero: 'hard-wired zero',
  ra: 'return address',
  sp: 'stack pointer',
  gp: 'global pointer',
  tp: 'thread pointer',
  t0: 'temporary',
  t1: 'temporary',
  t2: 'temporary',
  s0: 'saved register / frame pointer',
  s1: 'saved register',
  a0: 'argument / return value',
  a1: 'argument / return value',
  a2: 'argument',
  a3: 'argument',
  a4: 'argument',
  a5: 'argument',
  a6: 'argument',
  a7: 'argument',
  s2: 'saved register',
  s3: 'saved register',
  s4: 'saved register',
  s5: 'saved register',
  s6: 'saved register',
  s7: 'saved register',
  s8: 'saved register',
  s9: 'saved register',
  s10: 'saved register',
  s11: 'saved register',
  t3: 'temporary',
  t4: 'temporary',
  t5: 'temporary',
  t6: 'temporary',
};

function fDescription(abi: string): string {
  if (abi.startsWith('ft')) return 'FP temporary';
  if (abi.startsWith('fs')) return 'FP saved register';
  return abi === 'fa0' || abi === 'fa1' ? 'FP argument / return value' : 'FP argument';
}

export const X_CALLER_SAVED = new Set([
  'ra',
  't0',
  't1',
  't2',
  'a0',
  'a1',
  'a2',
  'a3',
  'a4',
  'a5',
  'a6',
  'a7',
  't3',
  't4',
  't5',
  't6',
]);

function el(tag: string, className: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  if (text !== undefined) e.textContent = text;
  return e;
}

function card(): HTMLElement {
  return el(
    'div',
    'bg-popover text-popover-foreground border rounded-md shadow-md p-2 text-xs max-w-sm space-y-1',
  );
}

function badge(text: string): HTMLElement {
  return el(
    'span',
    'inline-flex items-center rounded border px-1 py-0 font-mono text-[10px] text-muted-foreground',
    text,
  );
}

/** Build the hover card DOM for a word, or null if nothing is known about it. */
export function hoverCard(word: string): HTMLElement | null {
  const lower = word.toLowerCase();
  const x = xRegister(lower);
  if (x !== -1) {
    const abi = X_ABI[x]!;
    const c = card();
    c.appendChild(el('div', 'font-mono font-semibold', `x${x} · ${abi}`));
    const saved =
      abi === 'zero' || abi === 'sp' || abi === 'gp' || abi === 'tp'
        ? ''
        : X_CALLER_SAVED.has(abi)
          ? ' (caller-saved)'
          : ' (callee-saved)';
    c.appendChild(el('div', 'text-muted-foreground', `${X_DESCRIPTIONS[abi] ?? ''}${saved}`));
    return c;
  }
  const f = fRegister(lower);
  if (f !== -1) {
    const abi = F_ABI[f]!;
    const c = card();
    c.appendChild(el('div', 'font-mono font-semibold', `f${f} · ${abi}`));
    c.appendChild(el('div', 'text-muted-foreground', fDescription(abi)));
    return c;
  }
  const pseudo = PSEUDOS.get(lower);
  if (pseudo !== undefined) {
    const c = card();
    const head = el('div', 'flex items-center gap-2');
    head.appendChild(el('span', 'font-mono font-semibold', lower));
    head.appendChild(badge('pseudo'));
    c.appendChild(head);
    c.appendChild(el('div', '', pseudo.doc));
    return c;
  }
  const ins = byMnemonic(baseMnemonic(lower));
  if (ins !== undefined) {
    const c = card();
    const head = el('div', 'flex items-center gap-2');
    head.appendChild(el('span', 'font-mono font-semibold', ins.mnemonic));
    head.appendChild(el('span', 'text-muted-foreground', ins.doc.name));
    c.appendChild(head);
    c.appendChild(el('div', '', ins.doc.summary));
    c.appendChild(el('div', 'font-mono text-muted-foreground', ins.doc.pseudocode));
    if (ins.doc.notes) c.appendChild(el('div', 'text-muted-foreground', ins.doc.notes));
    const foot = el('div', 'flex items-center gap-1 pt-0.5');
    foot.appendChild(badge(`RV32${ins.ext}`));
    foot.appendChild(el('span', 'text-muted-foreground', ins.doc.spec));
    c.appendChild(foot);
    return c;
  }
  return null;
}

const WORD_RE = /[\w.$]/;

export const riscvHover = hoverTooltip((view, pos, side): Tooltip | null => {
  const line = view.state.doc.lineAt(pos);
  const text = line.text;
  let start = pos - line.from;
  let end = start;
  while (start > 0 && WORD_RE.test(text[start - 1]!)) start--;
  while (end < text.length && WORD_RE.test(text[end]!)) end++;
  if (start === end || (start === pos - line.from && side < 0)) return null;
  const word = text.slice(start, end);
  const dom = hoverCard(word);
  if (dom === null) return null;
  return {
    pos: line.from + start,
    end: line.from + end,
    above: true,
    create: () => ({ dom }),
  };
});

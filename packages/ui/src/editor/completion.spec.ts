import { CompletionContext } from '@codemirror/autocomplete';
import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vitest';
import { riscvCompletions, scanLabels } from './completion.ts';

function complete(doc: string, pos = doc.length, explicit = false) {
  const state = EditorState.create({ doc });
  return riscvCompletions(new CompletionContext(state, pos, explicit));
}

describe('riscvCompletions', () => {
  it('offers mnemonics, registers, directives and labels', () => {
    const r = complete('main:\n  ad');
    expect(r).not.toBeNull();
    const labels = r!.options.map((o) => o.label);
    expect(labels).toContain('addi');
    expect(labels).toContain('a0');
    expect(labels).toContain('.word');
    expect(labels).toContain('main');
    expect(r!.from).toBe('main:\n  '.length);
  });

  it('describes registers with their alias', () => {
    const r = complete('mv x');
    const x10 = r!.options.find((o) => o.label === 'x10');
    expect(x10?.detail).toBe('x10 · a0');
    const addi = r!.options.find((o) => o.label === 'addi');
    expect(addi?.detail).toBeTruthy();
    expect(addi?.info).toBeTruthy();
  });

  it('does not activate on an empty prefix unless explicit', () => {
    expect(complete('  ')).toBeNull();
    expect(complete('  ', 2, true)).not.toBeNull();
  });

  it('scans labels at the start of lines only', () => {
    expect(scanLabels('a:\n  b: nop\nnot a label: x\n.L2:\n')).toEqual(['a', 'b', '.L2']);
  });
});

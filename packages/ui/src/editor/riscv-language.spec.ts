import { describe, expect, it } from 'vitest';
import { initialState, type TokenType, tokenizeLine } from './riscv-language.ts';

const types = (line: string): [string, TokenType][] =>
  tokenizeLine(line)
    .filter((t) => t.type !== 'whitespace')
    .map((t) => [t.text, t.type]);

describe('tokenizeLine', () => {
  it('classifies a basic instruction', () => {
    expect(types('  addi a0, zero, 5  # five')).toEqual([
      ['addi', 'mnemonic'],
      ['a0', 'register'],
      [',', 'punctuation'],
      ['zero', 'register'],
      [',', 'punctuation'],
      ['5', 'number'],
      ['# five', 'comment'],
    ]);
  });

  it('separates pseudo-instructions, labels and directives', () => {
    expect(types('loop: li t0, 0x1F')).toEqual([
      ['loop', 'label'],
      [':', 'punctuation'],
      ['li', 'pseudo'],
      ['t0', 'register'],
      [',', 'punctuation'],
      ['0x1F', 'number'],
    ]);
    expect(types('.data')).toEqual([['.data', 'directive']]);
    expect(types('msg: .asciz "hi\\n"')).toEqual([
      ['msg', 'label'],
      [':', 'punctuation'],
      ['.asciz', 'directive'],
      ['"hi\\n"', 'string'],
    ]);
    expect(types('.L1:')).toEqual([
      ['.L1', 'label'],
      [':', 'punctuation'],
    ]);
  });

  it('handles relocations, memory operands, chars and atomics suffixes', () => {
    expect(types('lui a0, %hi(sym)')).toEqual([
      ['lui', 'mnemonic'],
      ['a0', 'register'],
      [',', 'punctuation'],
      ['%hi', 'reloc'],
      ['(', 'punctuation'],
      ['sym', 'identifier'],
      [')', 'punctuation'],
    ]);
    expect(types("lw x5, -4(sp) ; 'a'")).toEqual([
      ['lw', 'mnemonic'],
      ['x5', 'register'],
      [',', 'punctuation'],
      ['-', 'punctuation'],
      ['4', 'number'],
      ['(', 'punctuation'],
      ['sp', 'register'],
      [')', 'punctuation'],
      ["; 'a'", 'comment'],
    ]);
    expect(types('amoadd.w.aq t0, t1, (t2)')[0]).toEqual(['amoadd.w.aq', 'mnemonic']);
    expect(types('fadd.s ft0, ft1, fa0')).toEqual([
      ['fadd.s', 'mnemonic'],
      ['ft0', 'register'],
      [',', 'punctuation'],
      ['ft1', 'register'],
      [',', 'punctuation'],
      ['fa0', 'register'],
    ]);
  });

  it('is case-insensitive for mnemonics and marks unknown words as identifiers', () => {
    expect(types('ADDI A0, A0, 1')[0]).toEqual(['ADDI', 'mnemonic']);
    expect(types('frob a0')[0]).toEqual(['frob', 'identifier']);
  });

  it('tracks block comments across lines', () => {
    const state = initialState();
    expect(tokenizeLine('add a0, a1, a2 /* start', state).at(-1)?.type).toBe('comment');
    expect(state.inComment).toBe(true);
    const next = tokenizeLine('still */ sub a0, a0, a1', state);
    expect(next[0]).toMatchObject({ text: 'still */', type: 'comment' });
    expect(next.find((t) => t.text === 'sub')?.type).toBe('mnemonic');
    expect(state.inComment).toBe(false);
  });
});

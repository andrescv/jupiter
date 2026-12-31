import { describe, expect, test } from 'vitest';
import { isSourceFile, parseExtensions } from './source-files.ts';

describe('source files', () => {
  test('matches extensions case-insensitively', () => {
    const exts = ['.s', '.asm'];
    expect(['a.s', 'a.S', 'a.asm'].every((n) => isSourceFile(n, exts))).toBe(true);
    expect(['a.txt', 'notes', 's', 'a.s.bak'].some((n) => isSourceFile(n, exts))).toBe(false);
  });

  test('normalizes user input', () => {
    expect(parseExtensions('s, .ASM *.inc;.s')).toEqual(['.s', '.asm', '.inc']);
    expect(parseExtensions(' , . ')).toEqual([]);
  });
});

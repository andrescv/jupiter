/**
 * RISC-V assembly language support for CodeMirror: a hand-written stream tokenizer (shared with
 * tests through `tokenizeLine`), a highlight style backed by the app's `--syntax-*` variables,
 * and the `LanguageSupport` bundle the editor installs.
 */
import {
  HighlightStyle,
  indentOnInput,
  LanguageSupport,
  StreamLanguage,
  syntaxHighlighting,
} from '@codemirror/language';
import { PSEUDOS } from '@jupitersim/asm';
import { CSR_NAMES, fRegister, INSTRUCTIONS, xRegister } from '@jupitersim/isa';
import { type Tag, tags as t } from '@lezer/highlight';

export type TokenType =
  | 'mnemonic'
  | 'pseudo'
  | 'register'
  | 'directive'
  | 'label'
  | 'number'
  | 'string'
  | 'comment'
  | 'reloc'
  | 'punctuation'
  | 'identifier'
  | 'whitespace';

export interface Token {
  text: string;
  type: TokenType;
  /** Offset of the token in the line. */
  from: number;
  to: number;
}

export interface TokenizerState {
  /** Inside a `/* ... *\/` comment that started on a previous line. */
  inComment: boolean;
  /** The next identifier is in operation position (line start or right after a label). */
  expectOp: boolean;
}

export const MNEMONICS: ReadonlySet<string> = new Set(INSTRUCTIONS.map((i) => i.mnemonic));
export const PSEUDO_NAMES: ReadonlySet<string> = new Set(PSEUDOS.keys());

/** Mnemonic with any `.aq`/`.rl`/`.aqrl` ordering suffix removed. */
export function baseMnemonic(name: string): string {
  return name.replace(/\.(aqrl|aq|rl)$/, '');
}

export function isMnemonic(name: string): boolean {
  return MNEMONICS.has(baseMnemonic(name.toLowerCase()));
}

export function isPseudoMnemonic(name: string): boolean {
  return PSEUDO_NAMES.has(name.toLowerCase());
}

export function isRegisterName(name: string): boolean {
  return xRegister(name) !== -1 || fRegister(name) !== -1 || CSR_NAMES.has(name.toLowerCase());
}

function isIdentStart(c: number): boolean {
  return (
    (c >= 65 && c <= 90) ||
    (c >= 97 && c <= 122) ||
    c === 95 ||
    c === 36 /* $ */ ||
    c === 46 /* . */
  );
}

function isIdentChar(c: number): boolean {
  return isIdentStart(c) || (c >= 48 && c <= 57);
}

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isHex(c: number): boolean {
  return isDigit(c) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

function skipQuoted(s: string, pos: number, quote: number): number {
  let p = pos + 1;
  while (p < s.length) {
    const c = s.charCodeAt(p);
    if (c === 92 /* \ */) p += 2;
    else if (c === quote) return p + 1;
    else p++;
  }
  return s.length;
}

function skipNumber(s: string, pos: number): number {
  let p = pos;
  const c1 = s.charCodeAt(p + 1);
  if (s.charCodeAt(p) === 48 && (c1 === 120 || c1 === 88)) {
    p += 2;
    while (p < s.length && isHex(s.charCodeAt(p))) p++;
    return p;
  }
  if (s.charCodeAt(p) === 48 && (c1 === 98 || c1 === 66)) {
    p += 2;
    while (p < s.length && (s.charCodeAt(p) === 48 || s.charCodeAt(p) === 49)) p++;
    return p;
  }
  while (p < s.length && isDigit(s.charCodeAt(p))) p++;
  if (s.charCodeAt(p) === 46 && isDigit(s.charCodeAt(p + 1))) {
    p++;
    while (p < s.length && isDigit(s.charCodeAt(p))) p++;
  }
  if (s.charCodeAt(p) === 101 || s.charCodeAt(p) === 69) {
    let q = p + 1;
    if (s.charCodeAt(q) === 43 || s.charCodeAt(q) === 45) q++;
    if (isDigit(s.charCodeAt(q))) {
      while (q < s.length && isDigit(s.charCodeAt(q))) q++;
      p = q;
    }
  }
  return p;
}

/**
 * Scan one token of `s` starting at `pos`, mutating `state`. Returns the token end and type.
 * `pos` must be < `s.length`.
 */
export function scanToken(
  s: string,
  pos: number,
  state: TokenizerState,
): { end: number; type: TokenType } {
  if (state.inComment) {
    const close = s.indexOf('*/', pos);
    if (close === -1) return { end: s.length, type: 'comment' };
    state.inComment = false;
    return { end: close + 2, type: 'comment' };
  }
  const c = s.charCodeAt(pos);
  if (c === 32 || c === 9 || c === 13) {
    let p = pos;
    while (
      p < s.length &&
      (s.charCodeAt(p) === 32 || s.charCodeAt(p) === 9 || s.charCodeAt(p) === 13)
    )
      p++;
    return { end: p, type: 'whitespace' };
  }
  const c1 = s.charCodeAt(pos + 1);
  if (c === 35 /* # */ || c === 59 /* ; */ || (c === 47 && c1 === 47)) {
    return { end: s.length, type: 'comment' };
  }
  if (c === 47 && c1 === 42) {
    const close = s.indexOf('*/', pos + 2);
    if (close === -1) {
      state.inComment = true;
      return { end: s.length, type: 'comment' };
    }
    return { end: close + 2, type: 'comment' };
  }
  if (c === 34 /* " */) return { end: skipQuoted(s, pos, 34), type: 'string' };
  if (c === 39 /* ' */) return { end: skipQuoted(s, pos, 39), type: 'number' };
  if (isDigit(c) || (c === 46 && isDigit(c1))) {
    return { end: skipNumber(s, pos), type: 'number' };
  }
  if (c === 37 /* % */ && isIdentStart(c1)) {
    let p = pos + 1;
    while (p < s.length && isIdentChar(s.charCodeAt(p))) p++;
    return { end: p, type: 'reloc' };
  }
  if (isIdentStart(c)) {
    let p = pos + 1;
    while (p < s.length && isIdentChar(s.charCodeAt(p))) p++;
    const word = s.slice(pos, p);
    // label: identifier followed by ':' (optionally separated by blanks)
    let q = p;
    while (q < s.length && (s.charCodeAt(q) === 32 || s.charCodeAt(q) === 9)) q++;
    if (s.charCodeAt(q) === 58 /* : */ && word !== '.') {
      state.expectOp = true;
      return { end: p, type: 'label' };
    }
    if (c === 46) {
      state.expectOp = false;
      return { end: p, type: 'directive' };
    }
    if (state.expectOp) {
      state.expectOp = false;
      if (isPseudoMnemonic(word)) return { end: p, type: 'pseudo' };
      if (isMnemonic(word)) return { end: p, type: 'mnemonic' };
      return { end: p, type: 'identifier' };
    }
    if (isRegisterName(word)) return { end: p, type: 'register' };
    return { end: p, type: 'identifier' };
  }
  return { end: pos + 1, type: 'punctuation' };
}

export function initialState(): TokenizerState {
  return { inComment: false, expectOp: true };
}

/** Tokenize a single line from a fresh state (whitespace tokens are included). */
export function tokenizeLine(line: string, state: TokenizerState = initialState()): Token[] {
  const out: Token[] = [];
  state.expectOp = true;
  let pos = 0;
  while (pos < line.length) {
    const { end, type } = scanToken(line, pos, state);
    out.push({ text: line.slice(pos, end), type, from: pos, to: end });
    pos = end;
  }
  return out;
}

const TOKEN_TAGS: Record<Exclude<TokenType, 'whitespace'>, Tag> = {
  mnemonic: t.keyword,
  pseudo: t.special(t.keyword),
  register: t.variableName,
  directive: t.meta,
  label: t.labelName,
  number: t.number,
  string: t.string,
  comment: t.comment,
  reloc: t.operator,
  punctuation: t.punctuation,
  identifier: t.name,
};

export const riscvStreamLanguage = StreamLanguage.define<TokenizerState>({
  name: 'riscv',
  startState: initialState,
  copyState: (s) => ({ ...s }),
  token(stream, state) {
    if (stream.sol()) state.expectOp = true;
    const { end, type } = scanToken(stream.string, stream.pos, state);
    stream.pos = end;
    return type === 'whitespace' ? null : type;
  },
  blankLine(state) {
    state.expectOp = true;
  },
  languageData: {
    commentTokens: { line: '#', block: { open: '/*', close: '*/' } },
    closeBrackets: { brackets: ['(', '[', '"', "'"] },
    wordChars: '.$',
  },
  tokenTable: TOKEN_TAGS,
});

export const riscvHighlightStyle = HighlightStyle.define([
  { tag: t.special(t.keyword), color: 'var(--syntax-pseudo)' },
  { tag: t.keyword, color: 'var(--syntax-mnemonic)' },
  { tag: t.variableName, color: 'var(--syntax-register)' },
  { tag: t.meta, color: 'var(--syntax-directive)' },
  { tag: t.labelName, color: 'var(--syntax-label)' },
  { tag: t.number, color: 'var(--syntax-number)' },
  { tag: t.string, color: 'var(--syntax-string)' },
  { tag: t.comment, color: 'var(--syntax-comment)', fontStyle: 'italic' },
  { tag: t.operator, color: 'var(--syntax-directive)' },
  { tag: t.punctuation, color: 'var(--muted-foreground)' },
]);

export function riscvLanguage(): LanguageSupport {
  return new LanguageSupport(riscvStreamLanguage, [
    syntaxHighlighting(riscvHighlightStyle),
    indentOnInput(),
  ]);
}

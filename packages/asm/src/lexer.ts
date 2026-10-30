/** Hand-written lexer for RISC-V assembly (GNU-style syntax, Jupiter extensions). */
import type { DiagnosticSink, Span } from './diagnostics.ts';

export type TokenKind =
  | 'ident' // mnemonics, registers, symbols, directives (start with '.')
  | 'int' // integer or character literal; `value` holds the number (may exceed 32 bits)
  | 'float' // floating literal; `value`
  | 'string' // string literal; `text` holds the decoded value
  | 'punct' // one of , ( ) + - * / % << >> & | ^ ~ ! : =
  | 'reloc' // %hi %lo %pcrel_hi %pcrel_lo
  | 'newline'
  | 'eof';

export interface Token {
  kind: TokenKind;
  /** Raw text for idents/punct/reloc; decoded text for strings. */
  text: string;
  value: number;
  /** For int tokens: the literal's radix (16 and 2 mean "raw bit pattern" in .float/.double). */
  radix?: number;
  line: number;
  col: number;
  endCol: number;
}

const RELOCS = new Set(['%hi', '%lo', '%pcrel_hi', '%pcrel_lo']);

function isIdentStart(c: number): boolean {
  return (
    (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 46 || c === 36 || c === 92 // A-Z a-z _ . $ \\
  );
}

function isIdentChar(c: number): boolean {
  return isIdentStart(c) || (c >= 48 && c <= 57);
}

function isDigit(c: number): boolean {
  return c >= 48 && c <= 57;
}

function isHexDigit(c: number): boolean {
  return isDigit(c) || (c >= 65 && c <= 70) || (c >= 97 && c <= 102);
}

export class Lexer {
  private pos = 0;
  private line = 1;
  private lineStart = 0;

  constructor(
    private readonly src: string,
    private readonly file: string,
    private readonly diags: DiagnosticSink,
  ) {}

  /** Tokenize the whole source. Always ends with `eof`; each line ends with `newline`. */
  tokenize(): Token[] {
    const out: Token[] = [];
    for (;;) {
      const t = this.next();
      out.push(t);
      if (t.kind === 'eof') break;
    }
    return out;
  }

  private span(col: number, endCol: number): Span {
    return { file: this.file, line: this.line, col, endCol };
  }

  private tok(kind: TokenKind, text: string, startPos: number, value = 0): Token {
    return {
      kind,
      text,
      value,
      line: this.line,
      col: startPos - this.lineStart + 1,
      endCol: this.pos - this.lineStart + 1,
    };
  }

  private next(): Token {
    const s = this.src;
    // skip whitespace and comments
    for (;;) {
      const c = s.charCodeAt(this.pos);
      if (c === 32 || c === 9 || c === 13) {
        this.pos++;
      } else if (c === 35 || c === 59) {
        // # or ; comment to end of line
        while (this.pos < s.length && s.charCodeAt(this.pos) !== 10) this.pos++;
      } else if (c === 47 && s.charCodeAt(this.pos + 1) === 47) {
        while (this.pos < s.length && s.charCodeAt(this.pos) !== 10) this.pos++;
      } else if (c === 47 && s.charCodeAt(this.pos + 1) === 42) {
        // block comment
        const start = this.pos;
        const end = s.indexOf('*/', this.pos + 2);
        const stop = end === -1 ? s.length : end + 2;
        for (let i = start; i < stop; i++) {
          if (s.charCodeAt(i) === 10) {
            this.line++;
            this.lineStart = i + 1;
          }
        }
        this.pos = stop;
      } else {
        break;
      }
    }
    const start = this.pos;
    if (this.pos >= s.length) return this.tok('eof', '', start);
    const c = s.charCodeAt(this.pos);
    if (c === 10) {
      this.pos++;
      const t = this.tok('newline', '\n', start);
      this.line++;
      this.lineStart = this.pos;
      return t;
    }
    if (isIdentStart(c)) {
      // A lone '.' is the current-address operator, handled as punct.
      if (c === 46 && !isIdentChar(s.charCodeAt(this.pos + 1))) {
        this.pos++;
        return this.tok('punct', '.', start);
      }
      while (this.pos < s.length && isIdentChar(s.charCodeAt(this.pos))) this.pos++;
      return this.tok('ident', s.slice(start, this.pos), start);
    }
    if (isDigit(c)) return this.number(start);
    if (c === 39) return this.char(start);
    if (c === 34) return this.string(start);
    if (c === 37) {
      // % : relocation function or modulo
      let p = this.pos + 1;
      while (p < s.length && isIdentChar(s.charCodeAt(p))) p++;
      const word = s.slice(this.pos, p).toLowerCase();
      if (RELOCS.has(word)) {
        this.pos = p;
        return this.tok('reloc', word, start);
      }
      this.pos++;
      return this.tok('punct', '%', start);
    }
    const two = s.slice(this.pos, this.pos + 2);
    if (two === '<<' || two === '>>') {
      this.pos += 2;
      return this.tok('punct', two, start);
    }
    if (',()+-*/&|^~!:='.includes(s[this.pos]!)) {
      this.pos++;
      return this.tok('punct', s[start]!, start);
    }
    this.pos++;
    this.diags.error(
      this.span(start - this.lineStart + 1, this.pos - this.lineStart + 1),
      `unexpected character '${s[start]}'`,
    );
    return this.next();
  }

  private number(start: number): Token {
    const s = this.src;
    let p = this.pos;
    const c1 = s.charCodeAt(p + 1);
    if (s.charCodeAt(p) === 48 && (c1 === 120 || c1 === 88)) {
      p += 2;
      const ds = p;
      while (p < s.length && isHexDigit(s.charCodeAt(p))) p++;
      if (p === ds) {
        this.pos = p;
        this.diags.error(
          this.span(start - this.lineStart + 1, p - this.lineStart + 1),
          'malformed hexadecimal literal',
        );
        return this.tok('int', s.slice(start, p), start, 0);
      }
      this.pos = p;
      const t = this.tok('int', s.slice(start, p), start, Number.parseInt(s.slice(ds, p), 16));
      t.radix = 16;
      return t;
    }
    if (s.charCodeAt(p) === 48 && (c1 === 98 || c1 === 66)) {
      p += 2;
      const ds = p;
      while (p < s.length && (s.charCodeAt(p) === 48 || s.charCodeAt(p) === 49)) p++;
      this.pos = p;
      const t = this.tok(
        'int',
        s.slice(start, p),
        start,
        Number.parseInt(s.slice(ds, p) || '0', 2),
      );
      t.radix = 2;
      return t;
    }
    while (p < s.length && isDigit(s.charCodeAt(p))) p++;
    let isFloat = false;
    if (s.charCodeAt(p) === 46 && isDigit(s.charCodeAt(p + 1))) {
      isFloat = true;
      p++;
      while (p < s.length && isDigit(s.charCodeAt(p))) p++;
    }
    if (s.charCodeAt(p) === 101 || s.charCodeAt(p) === 69) {
      let q = p + 1;
      if (s.charCodeAt(q) === 43 || s.charCodeAt(q) === 45) q++;
      if (isDigit(s.charCodeAt(q))) {
        isFloat = true;
        while (q < s.length && isDigit(s.charCodeAt(q))) q++;
        p = q;
      }
    }
    this.pos = p;
    const text = s.slice(start, p);
    if (isFloat) return this.tok('float', text, start, Number.parseFloat(text));
    // Octal with a leading zero (GNU); plain decimal otherwise.
    if (text.length > 1 && text[0] === '0' && /^[0-7]+$/.test(text)) {
      return this.tok('int', text, start, Number.parseInt(text, 8));
    }
    return this.tok('int', text, start, Number.parseInt(text, 10));
  }

  private escape(): number {
    const s = this.src;
    const c = s[this.pos]!;
    this.pos++;
    switch (c) {
      case 'n':
        return 10;
      case 't':
        return 9;
      case 'r':
        return 13;
      case '0':
      case '1':
      case '2':
      case '3':
      case '4':
      case '5':
      case '6':
      case '7': {
        let v = c.charCodeAt(0) - 48;
        let n = 1;
        while (n < 3 && s.charCodeAt(this.pos) >= 48 && s.charCodeAt(this.pos) <= 55) {
          v = v * 8 + (s.charCodeAt(this.pos) - 48);
          this.pos++;
          n++;
        }
        return v & 0xff;
      }
      case 'x': {
        let v = 0;
        let n = 0;
        while (n < 2 && isHexDigit(s.charCodeAt(this.pos))) {
          v = v * 16 + Number.parseInt(s[this.pos]!, 16);
          this.pos++;
          n++;
        }
        return v;
      }
      case 'a':
        return 7;
      case 'b':
        return 8;
      case 'f':
        return 12;
      case 'v':
        return 11;
      case 'e':
        return 27;
      case '\\':
        return 92;
      case "'":
        return 39;
      case '"':
        return 34;
      default:
        return c.charCodeAt(0);
    }
  }

  private char(start: number): Token {
    const s = this.src;
    this.pos++; // opening quote
    let value: number;
    if (s[this.pos] === '\\') {
      this.pos++;
      value = this.escape();
    } else {
      value = s.codePointAt(this.pos) ?? 0;
      this.pos += value > 0xffff ? 2 : 1;
    }
    if (s[this.pos] === "'") this.pos++;
    else
      this.diags.error(
        this.span(start - this.lineStart + 1, this.pos - this.lineStart + 1),
        "unterminated character literal (expected closing ')",
      );
    return this.tok('int', s.slice(start, this.pos), start, value);
  }

  private string(start: number): Token {
    const s = this.src;
    this.pos++;
    const bytes: number[] = [];
    while (this.pos < s.length) {
      const c = s[this.pos]!;
      if (c === '"') {
        this.pos++;
        const t = this.tok('string', '', start);
        t.text = String.fromCharCode(...bytes);
        return t;
      }
      if (c === '\n') break;
      if (c === '\\') {
        this.pos++;
        bytes.push(this.escape());
      } else {
        // UTF-8 encode non-ASCII characters
        const cp = s.codePointAt(this.pos)!;
        this.pos += cp > 0xffff ? 2 : 1;
        if (cp < 0x80) bytes.push(cp);
        else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
        else if (cp < 0x10000)
          bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
        else
          bytes.push(
            0xf0 | (cp >> 18),
            0x80 | ((cp >> 12) & 63),
            0x80 | ((cp >> 6) & 63),
            0x80 | (cp & 63),
          );
      }
    }
    this.diags.error(
      this.span(start - this.lineStart + 1, this.pos - this.lineStart + 1),
      'unterminated string literal',
    );
    const t = this.tok('string', '', start);
    t.text = String.fromCharCode(...bytes);
    return t;
  }
}

export function spanOf(file: string, t: Token): Span {
  return { file, line: t.line, col: t.col, endCol: t.endCol };
}

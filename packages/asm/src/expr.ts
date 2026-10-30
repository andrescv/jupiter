/** Expression AST, parser and evaluator with symbolic (relocatable) values. */
import type { Span } from './diagnostics.ts';
import type { Token } from './lexer.ts';
import type { SectionName } from './object.ts';

export type RelocFn = '%hi' | '%lo' | '%pcrel_hi' | '%pcrel_lo';

export type Expr =
  | { k: 'int'; v: number; span: Span; raw?: string }
  | { k: 'float'; v: number; span: Span }
  | { k: 'sym'; name: string; span: Span }
  | { k: 'here'; span: Span }
  | { k: 'un'; op: string; e: Expr; span: Span }
  | { k: 'bin'; op: string; l: Expr; r: Expr; span: Span }
  | { k: 'reloc'; fn: RelocFn; e: Expr; span: Span };

export class ExprParser {
  constructor(
    private readonly toks: Token[],
    private pos: number,
    private readonly file: string,
  ) {}

  get index(): number {
    return this.pos;
  }

  private peek(): Token {
    return this.toks[this.pos]!;
  }

  private span(t: Token): Span {
    return { file: this.file, line: t.line, col: t.col, endCol: t.endCol };
  }

  private isPunct(text: string): boolean {
    const t = this.peek();
    return t.kind === 'punct' && t.text === text;
  }

  /** Parse an expression starting at the current position. Throws `ExprSyntaxError`. */
  parse(): Expr {
    return this.or();
  }

  private or(): Expr {
    let l = this.xor();
    while (this.isPunct('|')) {
      const t = this.toks[this.pos++]!;
      l = { k: 'bin', op: '|', l, r: this.xor(), span: this.span(t) };
    }
    return l;
  }

  private xor(): Expr {
    let l = this.and();
    while (this.isPunct('^')) {
      const t = this.toks[this.pos++]!;
      l = { k: 'bin', op: '^', l, r: this.and(), span: this.span(t) };
    }
    return l;
  }

  private and(): Expr {
    let l = this.shift();
    while (this.isPunct('&')) {
      const t = this.toks[this.pos++]!;
      l = { k: 'bin', op: '&', l, r: this.shift(), span: this.span(t) };
    }
    return l;
  }

  private shift(): Expr {
    let l = this.add();
    while (this.isPunct('<<') || this.isPunct('>>')) {
      const t = this.toks[this.pos++]!;
      l = { k: 'bin', op: t.text, l, r: this.add(), span: this.span(t) };
    }
    return l;
  }

  private add(): Expr {
    let l = this.mul();
    while (this.isPunct('+') || this.isPunct('-')) {
      const t = this.toks[this.pos++]!;
      l = { k: 'bin', op: t.text, l, r: this.mul(), span: this.span(t) };
    }
    return l;
  }

  private mul(): Expr {
    let l = this.unary();
    while (this.isPunct('*') || this.isPunct('/') || this.isPunct('%')) {
      const t = this.toks[this.pos++]!;
      l = { k: 'bin', op: t.text, l, r: this.unary(), span: this.span(t) };
    }
    return l;
  }

  private unary(): Expr {
    const t = this.peek();
    if (
      t.kind === 'punct' &&
      (t.text === '-' || t.text === '+' || t.text === '~' || t.text === '!')
    ) {
      this.pos++;
      return { k: 'un', op: t.text, e: this.unary(), span: this.span(t) };
    }
    return this.primary();
  }

  private primary(): Expr {
    const t = this.peek();
    switch (t.kind) {
      case 'int': {
        this.pos++;
        const node: Expr = { k: 'int', v: t.value, span: this.span(t) };
        if (t.radix === 16 || t.radix === 2) node.raw = t.text;
        return node;
      }
      case 'float':
        this.pos++;
        return { k: 'float', v: t.value, span: this.span(t) };
      case 'ident':
        this.pos++;
        return { k: 'sym', name: t.text, span: this.span(t) };
      case 'reloc': {
        this.pos++;
        if (!this.isPunct('('))
          throw new ExprSyntaxError(this.span(this.peek()), `expected '(' after ${t.text}`);
        this.pos++;
        const e = this.parse();
        if (!this.isPunct(')'))
          throw new ExprSyntaxError(this.span(this.peek()), `expected ')' to close ${t.text}(`);
        this.pos++;
        return { k: 'reloc', fn: t.text as RelocFn, e, span: this.span(t) };
      }
      case 'punct':
        if (t.text === '(') {
          this.pos++;
          const e = this.parse();
          if (!this.isPunct(')')) throw new ExprSyntaxError(this.span(this.peek()), "expected ')'");
          this.pos++;
          return e;
        }
        if (t.text === '.') {
          this.pos++;
          return { k: 'here', span: this.span(t) };
        }
        break;
      default:
        break;
    }
    throw new ExprSyntaxError(this.span(t), expectedMessage(t));
  }
}

function expectedMessage(t: Token): string {
  if (t.kind === 'newline' || t.kind === 'eof') return 'expected an expression but the line ended';
  return `expected an expression, found '${t.text}'`;
}

export class ExprSyntaxError extends Error {
  constructor(
    readonly span: Span,
    message: string,
  ) {
    super(message);
    this.name = 'ExprSyntaxError';
  }
}

/** A symbol-relative value: `symbol + addend`, or a plain constant when `symbol` is null. */
export interface SymValue {
  symbol: string | null;
  value: number;
  /** Section of a local symbol (undefined for absolute values and external symbols). */
  section?: SectionName;
  /** Set when the value came from a float literal (only valid for .float/.double). */
  float?: boolean;
  /** Relocation function wrapped around the value, if any. */
  reloc?: RelocFn;
}

export interface EvalEnv {
  /**
   * Resolve a symbol. Returns a constant (`{symbol:null,value}`), a section-relative
   * value (`{symbol: name, value: 0}`), or undefined when unknown.
   */
  lookup(name: string): SymValue | undefined;
  /** Current location counter as a symbolic value (for `.`). */
  here(): SymValue;
  /** Called for symbols that are unknown; may return a value for forward references. */
  unknown?(name: string, span: Span): SymValue;
}

export class ExprEvalError extends Error {
  constructor(
    readonly span: Span,
    message: string,
  ) {
    super(message);
    this.name = 'ExprEvalError';
  }
}

export function hasSymbols(e: Expr): boolean {
  switch (e.k) {
    case 'sym':
    case 'here':
      return true;
    case 'un':
    case 'reloc':
      return hasSymbols(e.e);
    case 'bin':
      return hasSymbols(e.l) || hasSymbols(e.r);
    default:
      return false;
  }
}

/** Does the expression contain a relocation function? */
export function relocOf(e: Expr): RelocFn | null {
  switch (e.k) {
    case 'reloc':
      return e.fn;
    case 'un':
      return relocOf(e.e);
    case 'bin':
      return relocOf(e.l) ?? relocOf(e.r);
    default:
      return null;
  }
}

/** Evaluate an expression. Integer arithmetic is 32-bit two's complement unless `float`. */
export function evalExpr(e: Expr, env: EvalEnv): SymValue {
  switch (e.k) {
    case 'int':
      return { symbol: null, value: e.v | 0 };
    case 'float':
      return { symbol: null, value: e.v, float: true };
    case 'here':
      return env.here();
    case 'sym': {
      const v = env.lookup(e.name);
      if (v !== undefined) return v;
      if (env.unknown) return env.unknown(e.name, e.span);
      throw new ExprEvalError(e.span, `undefined symbol '${e.name}'`);
    }
    case 'reloc': {
      const inner = evalExpr(e.e, env);
      if (inner.reloc !== undefined)
        throw new ExprEvalError(e.span, 'nested relocation functions are not allowed');
      if (inner.float)
        throw new ExprEvalError(e.span, `${e.fn} cannot be applied to a floating-point value`);
      return { ...inner, reloc: e.fn };
    }
    case 'un': {
      const v = evalExpr(e.e, env);
      if (v.reloc !== undefined)
        throw new ExprEvalError(e.span, 'cannot apply an operator to a relocation');
      if (v.float) {
        if (e.op === '-') return { symbol: null, value: -v.value, float: true };
        if (e.op === '+') return v;
        throw new ExprEvalError(
          e.span,
          `operator '${e.op}' is not valid for floating-point values`,
        );
      }
      if (v.symbol !== null) {
        if (e.op === '+') return v;
        throw new ExprEvalError(
          e.span,
          `operator '${e.op}' cannot be applied to the symbol '${v.symbol}'`,
        );
      }
      switch (e.op) {
        case '-':
          return { symbol: null, value: -v.value | 0 };
        case '+':
          return v;
        case '~':
          return { symbol: null, value: ~v.value };
        case '!':
          return { symbol: null, value: v.value === 0 ? 1 : 0 };
        default:
          throw new ExprEvalError(e.span, `unknown operator '${e.op}'`);
      }
    }
    case 'bin': {
      const l = evalExpr(e.l, env);
      const r = evalExpr(e.r, env);
      if (l.reloc !== undefined || r.reloc !== undefined) {
        throw new ExprEvalError(
          e.span,
          'relocation functions must wrap the whole operand, e.g. %lo(sym + 4)',
        );
      }
      if (l.float || r.float) {
        if (l.symbol !== null || r.symbol !== null)
          throw new ExprEvalError(e.span, 'cannot mix symbols and floating-point values');
        const a = l.value;
        const b = r.value;
        switch (e.op) {
          case '+':
            return { symbol: null, value: a + b, float: true };
          case '-':
            return { symbol: null, value: a - b, float: true };
          case '*':
            return { symbol: null, value: a * b, float: true };
          case '/':
            return { symbol: null, value: a / b, float: true };
          default:
            throw new ExprEvalError(
              e.span,
              `operator '${e.op}' is not valid for floating-point values`,
            );
        }
      }
      if (l.symbol !== null || r.symbol !== null) {
        if (e.op === '+') {
          if (l.symbol !== null && r.symbol !== null)
            throw new ExprEvalError(e.span, 'cannot add two symbols');
          const base = l.symbol !== null ? l : r;
          return { ...base, value: (l.value + r.value) | 0 };
        }
        if (e.op === '-') {
          if (l.symbol !== null && r.symbol !== null) {
            if (l.section !== undefined && l.section === r.section) {
              return { symbol: null, value: (l.value - r.value) | 0 };
            }
            throw new ExprEvalError(
              e.span,
              `cannot subtract symbols from different sections ('${l.symbol}' - '${r.symbol}')`,
            );
          }
          if (r.symbol !== null)
            throw new ExprEvalError(e.span, `cannot negate the symbol '${r.symbol}'`);
          return { ...l, value: (l.value - r.value) | 0 };
        }
        throw new ExprEvalError(e.span, `operator '${e.op}' cannot be applied to a symbol`);
      }
      const a = l.value | 0;
      const b = r.value | 0;
      switch (e.op) {
        case '+':
          return { symbol: null, value: (a + b) | 0 };
        case '-':
          return { symbol: null, value: (a - b) | 0 };
        case '*':
          return { symbol: null, value: Math.imul(a, b) };
        case '/':
          if (b === 0) throw new ExprEvalError(e.span, 'division by zero');
          return { symbol: null, value: (a / b) | 0 };
        case '%':
          if (b === 0) throw new ExprEvalError(e.span, 'division by zero');
          return { symbol: null, value: (a % b) | 0 };
        case '<<':
          return { symbol: null, value: a << (b & 31) };
        case '>>':
          return { symbol: null, value: a >>> (b & 31) };
        case '&':
          return { symbol: null, value: a & b };
        case '|':
          return { symbol: null, value: a | b };
        case '^':
          return { symbol: null, value: a ^ b };
        default:
          throw new ExprEvalError(e.span, `unknown operator '${e.op}'`);
      }
    }
  }
}

/** Render an expression back to source-like text (for the "basic" column). */
export function exprToString(e: Expr): string {
  switch (e.k) {
    case 'int':
      return String(e.v);
    case 'float':
      return String(e.v);
    case 'sym':
      return e.name;
    case 'here':
      return '.';
    case 'un':
      return `${e.op}${exprToString(e.e)}`;
    case 'bin':
      return `${exprToString(e.l)} ${e.op} ${exprToString(e.r)}`;
    case 'reloc':
      return `${e.fn}(${exprToString(e.e)})`;
  }
}

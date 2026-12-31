/** Statement parser: tokens -> statements, including pseudo expansion and macros. */
import {
  byMnemonic,
  csrNumber,
  type Ext,
  fName,
  fRegister,
  type Instr,
  type Operand,
  roundingModeNumber,
  xName,
  xRegister,
} from '@jupitersim/isa';
import type { DataSize, InstrOperands, InstrStmt, Stmt } from './ast.ts';
import { type DiagnosticSink, type Span, StatementError } from './diagnostics.ts';
import {
  type Expr,
  ExprParser,
  ExprSyntaxError,
  exprToString,
  hasSymbols,
  type RelocFn,
  relocOf,
} from './expr.ts';
import { Lexer, type Token } from './lexer.ts';
import type { SectionName } from './object.ts';
import type { ResolvedOptions } from './options.ts';
import {
  isPseudo,
  type PatKind,
  PSEUDOS,
  type PseudoArgs,
  type PseudoDef,
  ZBB_FALLBACKS,
} from './pseudo.ts';

interface Macro {
  params: string[];
  body: Token[];
}

const SECTION_ALIASES: Record<string, SectionName> = {
  '.text': 'text',
  '.data': 'data',
  '.rodata': 'rodata',
  '.bss': 'bss',
  '.sdata': 'data',
  '.sbss': 'bss',
};

const IGNORED_DIRECTIVES = new Set([
  '.file',
  '.ident',
  '.size',
  '.type',
  '.local',
  '.attribute',
  '.cfi_startproc',
  '.cfi_endproc',
  '.loc',
  '.weak',
  '.hidden',
  '.protected',
  '.addrsig',
  '.addrsig_sym',
]);

const FENCE_LETTERS: Record<string, number> = { i: 8, o: 4, r: 2, w: 1 };

/** Turns one file's tokens into statements: labels, directives, instructions and data. */
export class Parser {
  private toks: Token[] = [];
  private pos = 0;
  private readonly lines: string[];
  private readonly macros = new Map<string, Macro>();
  private readonly stmts: Stmt[] = [];
  private includeDepth = 0;

  constructor(
    private readonly file: string,
    source: string,
    private readonly diags: DiagnosticSink,
    private readonly opts: ResolvedOptions,
  ) {
    this.lines = source.split('\n');
    this.toks = new Lexer(source, file, diags).tokenize();
  }

  /** Parse the whole file. Errors are reported to the sink and skip to the next line. */
  parse(): Stmt[] {
    while (this.peek().kind !== 'eof') {
      try {
        this.parseLine();
      } catch (e) {
        if (e instanceof ExprSyntaxError) this.diags.error(e.span, e.message);
        else if (!(e instanceof StatementError)) throw e;
        this.skipLine();
      }
    }
    return this.stmts;
  }

  // ---- token helpers -------------------------------------------------------------------

  /** Token `n` positions ahead without consuming it (clamped to eof). */
  private peek(n = 0): Token {
    return this.toks[Math.min(this.pos + n, this.toks.length - 1)]!;
  }

  /** Consume and return the current token; eof is never consumed. */
  private advance(): Token {
    const t = this.toks[this.pos]!;
    if (t.kind !== 'eof') this.pos++;
    return t;
  }

  /** Source span of a token in this file. */
  private span(t: Token): Span {
    return { file: this.file, line: t.line, col: t.col, endCol: t.endCol };
  }

  /** Is the token `n` ahead the punctuation `text`? */
  private isPunct(text: string, n = 0): boolean {
    const t = this.peek(n);
    return t.kind === 'punct' && t.text === text;
  }

  /** At a newline or the end of the file? */
  private atEol(): boolean {
    const k = this.peek().kind;
    return k === 'newline' || k === 'eof';
  }

  /** Discard the rest of the current line, including its newline. */
  private skipLine(): void {
    while (!this.atEol()) this.advance();
    if (this.peek().kind === 'newline') this.advance();
  }

  /** Report an error at `t` and abandon the current statement. */
  private fail(t: Token, message: string, hint?: string): never {
    this.diags.error(this.span(t), message, hint);
    throw new StatementError();
  }

  /** Consume a comma if one is next. */
  private skipComma(): void {
    if (this.isPunct(',')) this.advance();
  }

  /** Require the line to end here and consume the newline. */
  private expectEol(): void {
    if (!this.atEol()) {
      const t = this.peek();
      this.fail(t, `unexpected '${t.text}' after the operands`);
    }
    if (this.peek().kind === 'newline') this.advance();
  }

  /** Raw text of a 1-based source line. */
  private sourceLine(line: number): string {
    return this.lines[line - 1] ?? '';
  }

  // ---- statements ----------------------------------------------------------------------

  /** Parse one line: leading labels, then a `sym = expr`, directive, macro call or instruction. */
  private parseLine(): void {
    // labels
    while (this.peek().kind === 'ident' && this.isPunct(':', 1)) {
      const t = this.advance();
      this.advance();
      this.stmts.push({ kind: 'label', name: t.text, span: this.span(t) });
    }
    // Numeric labels like `1:` are not supported. Fail with a message that says so.
    if (this.peek().kind === 'int' && this.isPunct(':', 1)) {
      this.fail(this.peek(), 'numeric local labels are not supported; use a named label');
    }
    if (this.atEol()) {
      if (this.peek().kind === 'newline') this.advance();
      return;
    }
    const t = this.peek();
    if (t.kind !== 'ident')
      this.fail(t, `expected an instruction, label or directive, found '${t.text}'`);
    // `sym = expr`
    if (this.isPunct('=', 1)) {
      this.advance();
      this.advance();
      const e = this.parseExpr();
      this.stmts.push({ kind: 'equ', name: t.text, expr: e, span: this.span(t) });
      this.expectEol();
      return;
    }
    if (t.text.startsWith('.')) {
      this.parseDirective();
      return;
    }
    const lower = t.text.toLowerCase();
    const macro = this.macros.get(lower);
    if (macro !== undefined) {
      this.advance();
      this.expandMacro(macro, t);
      return;
    }
    this.parseInstruction();
  }

  // ---- directives ----------------------------------------------------------------------

  /** Parse a `.directive` and its operands. Unknown directives are an error. */
  private parseDirective(): void {
    const t = this.advance();
    const name = t.text.toLowerCase();
    const span = this.span(t);
    const alias = SECTION_ALIASES[name];
    if (alias !== undefined) {
      this.stmts.push({ kind: 'section', name: alias, span });
      this.expectEol();
      return;
    }
    switch (name) {
      case '.section': {
        const s = this.peek();
        if (s.kind !== 'ident') this.fail(s, 'expected a section name after .section');
        this.advance();
        let sec: SectionName | undefined = SECTION_ALIASES[s.text.toLowerCase()];
        if (sec === undefined) {
          const n = s.text.toLowerCase();
          if (n.startsWith('.text')) sec = 'text';
          else if (n.startsWith('.rodata')) sec = 'rodata';
          else if (n.startsWith('.data') || n.startsWith('.sdata')) sec = 'data';
          else if (n.startsWith('.bss') || n.startsWith('.sbss')) sec = 'bss';
        }
        if (sec === undefined)
          this.fail(s, `unknown section '${s.text}' (expected .text, .data, .rodata or .bss)`);
        this.stmts.push({ kind: 'section', name: sec, span });
        this.skipLine(); // ignore flags/type
        return;
      }
      case '.globl':
      case '.global':
      case '.extern': {
        const names = this.parseNameList(t);
        this.stmts.push({ kind: name === '.extern' ? 'extern' : 'globl', names, span });
        this.expectEol();
        return;
      }
      case '.align':
      case '.p2align': {
        const e = this.parseExpr();
        this.stmts.push({ kind: 'align', expr: e, power: true, span });
        this.skipLine(); // optional fill/max args ignored
        return;
      }
      case '.balign': {
        const e = this.parseExpr();
        this.stmts.push({ kind: 'align', expr: e, power: false, span });
        this.skipLine();
        return;
      }
      case '.byte':
        this.pushData(1, span);
        return;
      case '.half':
      case '.short':
      case '.2byte':
      case '.hword':
        this.pushData(2, span);
        return;
      case '.word':
      case '.long':
      case '.4byte':
        this.pushData(4, span);
        return;
      case '.dword':
      case '.8byte':
      case '.quad':
        this.pushData(8, span);
        return;
      case '.float':
        this.pushData('float', span);
        return;
      case '.double':
        this.pushData('double', span);
        return;
      case '.ascii':
      case '.asciz':
      case '.asciiz':
      case '.string': {
        const strings: string[] = [];
        for (;;) {
          const s = this.peek();
          if (s.kind !== 'string') this.fail(s, `expected a string literal after ${name}`);
          this.advance();
          strings.push(s.text);
          if (this.isPunct(',')) {
            this.advance();
            continue;
          }
          if (this.peek().kind === 'string') continue;
          break;
        }
        this.stmts.push({ kind: 'ascii', strings, nul: name !== '.ascii', span });
        this.expectEol();
        return;
      }
      case '.zero':
      case '.space':
      case '.skip': {
        const e = this.parseExpr();
        this.stmts.push({ kind: 'zero', expr: e, span });
        this.skipLine(); // optional fill ignored
        return;
      }
      case '.equ':
      case '.equiv':
      case '.set': {
        const n = this.peek();
        if (n.kind !== 'ident') this.fail(n, `expected a symbol name after ${name}`);
        this.advance();
        this.skipComma();
        const e = this.parseExpr();
        this.stmts.push({ kind: 'equ', name: n.text, expr: e, span });
        this.expectEol();
        return;
      }
      case '.option': {
        const o = this.peek();
        if (o.kind !== 'ident') this.fail(o, 'expected an option name after .option');
        this.advance();
        this.stmts.push({ kind: 'option', name: o.text.toLowerCase(), span });
        this.expectEol();
        return;
      }
      case '.include': {
        const s = this.peek();
        if (s.kind !== 'string') this.fail(s, 'expected a quoted file name after .include');
        this.advance();
        this.expectEol();
        this.include(s.text, s);
        return;
      }
      case '.macro':
        this.parseMacroDef(t);
        return;
      case '.endm':
        this.fail(t, '.endm without a matching .macro');
        return;
      case '.rept':
        this.parseRept(t);
        return;
      case '.endr':
        this.fail(t, '.endr without a matching .rept');
        return;
      default:
        if (IGNORED_DIRECTIVES.has(name)) {
          this.skipLine();
          return;
        }
        this.fail(t, `unknown directive '${t.text}'`);
    }
  }

  private parseNameList(t: Token): { name: string; span: Span }[] {
    const names: { name: string; span: Span }[] = [];
    for (;;) {
      const n = this.peek();
      if (n.kind !== 'ident') {
        if (names.length === 0) this.fail(n, `expected a symbol name after ${t.text}`);
        break;
      }
      this.advance();
      names.push({ name: n.text, span: this.span(n) });
      if (this.isPunct(',')) this.advance();
      else break;
    }
    return names;
  }

  /** Parse a comma-separated expression list into a data statement of the given element size. */
  private pushData(size: DataSize, span: Span): void {
    const exprs: Expr[] = [];
    if (!this.atEol()) {
      for (;;) {
        exprs.push(this.parseExpr());
        if (this.isPunct(',')) {
          this.advance();
          continue;
        }
        break;
      }
    }
    this.stmts.push({ kind: 'data', size, exprs, span });
    this.expectEol();
  }

  /** Parse an expression starting at the current token. */
  private parseExpr(): Expr {
    const p = new ExprParser(this.toks, this.pos, this.file);
    const e = p.parse();
    this.pos = p.index;
    return e;
  }

  /** Splice the tokens of an included file in place of the `.include` line. */
  private include(name: string, at: Token): void {
    if (this.includeDepth > 16) this.fail(at, 'too many nested .include directives');
    const text = this.opts.resolveInclude?.(name, this.file);
    if (text === undefined)
      this.fail(at, `cannot include '${name}' (file not found or includes not supported here)`);
    const toks = new Lexer(text, name, this.diags).tokenize();
    toks.pop(); // eof
    this.toks.splice(this.pos, 0, ...toks);
    this.includeDepth++;
  }

  // ---- macros ---------------------------------------------------------------------------

  /** Parse `.macro name params...` up to `.endm` and store its body unexpanded. */
  private parseMacroDef(t: Token): void {
    const n = this.peek();
    if (n.kind !== 'ident') this.fail(n, 'expected a macro name after .macro');
    this.advance();
    const params: string[] = [];
    while (!this.atEol()) {
      const p = this.peek();
      if (p.kind !== 'ident') this.fail(p, 'expected a parameter name in .macro');
      this.advance();
      params.push(p.text.replace(/=.*$/, ''));
      this.skipComma();
    }
    this.advance(); // newline
    const body: Token[] = [];
    let depth = 0;
    for (;;) {
      const k = this.peek();
      if (k.kind === 'eof') this.fail(t, `.macro ${n.text} has no matching .endm`);
      if (k.kind === 'ident' && k.text.toLowerCase() === '.macro') depth++;
      if (k.kind === 'ident' && k.text.toLowerCase() === '.endm') {
        if (depth === 0) {
          this.advance();
          this.expectEol();
          break;
        }
        depth--;
      }
      body.push(this.advance());
    }
    this.macros.set(n.text.toLowerCase(), { params, body });
  }

  /** Parse the call arguments, substitute `\param` in the body and splice the result in. */
  private expandMacro(macro: Macro, at: Token): void {
    const args: Token[][] = [];
    while (!this.atEol()) {
      const arg: Token[] = [];
      let depth = 0;
      while (!this.atEol() && !(depth === 0 && this.isPunct(','))) {
        const k = this.advance();
        if (k.kind === 'punct' && k.text === '(') depth++;
        if (k.kind === 'punct' && k.text === ')') depth--;
        arg.push(k);
      }
      args.push(arg);
      this.skipComma();
    }
    if (this.peek().kind === 'newline') this.advance();
    const subst = new Map<string, Token[]>();
    macro.params.forEach((p, i) => {
      subst.set(`\\${p.toLowerCase()}`, args[i] ?? []);
    });
    const out: Token[] = [];
    for (const k of macro.body) {
      const rep = k.kind === 'ident' ? subst.get(k.text.toLowerCase()) : undefined;
      if (rep !== undefined) {
        for (const r of rep) out.push({ ...r, line: at.line, col: at.col, endCol: at.endCol });
      } else {
        out.push({ ...k, line: at.line, col: at.col, endCol: at.endCol });
      }
    }
    out.push({
      kind: 'newline',
      text: '\n',
      value: 0,
      line: at.line,
      col: at.col,
      endCol: at.endCol,
    });
    this.toks.splice(this.pos, 0, ...out);
  }

  /** Parse `.rept n` up to `.endr` and splice `n` copies of the body in. */
  private parseRept(t: Token): void {
    const e = this.parseExpr();
    let n: number;
    if (e.k === 'int') n = e.v;
    else this.fail(t, '.rept needs a constant count');
    this.expectEol();
    const body: Token[] = [];
    for (;;) {
      const k = this.peek();
      if (k.kind === 'eof') this.fail(t, '.rept has no matching .endr');
      if (k.kind === 'ident' && k.text.toLowerCase() === '.endr') {
        this.advance();
        this.expectEol();
        break;
      }
      body.push(this.advance());
    }
    const out: Token[] = [];
    for (let i = 0; i < n; i++) {
      for (const k of body) out.push(k);
      out.push({
        kind: 'newline',
        text: '\n',
        value: 0,
        line: t.line,
        col: t.col,
        endCol: t.endCol,
      });
    }
    this.toks.splice(this.pos, 0, ...out);
  }

  // ---- instructions --------------------------------------------------------------------

  /** Is the extension enabled in the assembler options? */
  private extEnabled(ext: Ext): boolean {
    return this.opts.extensions.has(ext);
  }

  /** Parse an instruction or pseudo-instruction line, including `.aq`/`.rl` suffixes and `jal`/`jalr` shorthands. */
  private parseInstruction(): void {
    const t = this.advance();
    const span = this.span(t);
    const source = this.sourceLine(t.line).trim();
    let name = t.text.toLowerCase();
    let aq = 0;
    let rl = 0;
    const m = /\.(aq|rl|aqrl)$/.exec(name);
    if (m !== null) {
      const base = name.slice(0, -m[0].length);
      if (byMnemonic(base)?.ext === 'A') {
        name = base;
        aq = m[1] === 'aq' || m[1] === 'aqrl' ? 1 : 0;
        rl = m[1] === 'rl' || m[1] === 'aqrl' ? 1 : 0;
      }
    }

    let instr = byMnemonic(name);
    if (instr !== undefined && instr.len === 2) {
      this.fail(
        t,
        `'${t.text}' is a compressed instruction; write the base instruction and enable rvc`,
      );
    }
    if (instr !== undefined && !this.extEnabled(instr.ext)) {
      const fallback = ZBB_FALLBACKS.get(name);
      if (fallback !== undefined) {
        this.expandPseudo(name, fallback, t, source);
        return;
      }
      this.fail(t, `'${t.text}' requires the ${instr.ext} extension, which is disabled`);
    }
    if (instr === undefined) {
      const pseudo = PSEUDOS.get(name) ?? ZBB_FALLBACKS.get(name);
      if (pseudo !== undefined) {
        this.expandPseudo(name, pseudo, t, source);
        return;
      }
      this.fail(t, `unknown instruction '${t.text}'`, this.suggest(name));
    }
    instr = instr as Instr;
    if (name === 'jal' && !this.startsWithXReg()) {
      // `jal offset` == `jal ra, offset`
      const ops = this.emptyOps();
      ops.rd = 1;
      ops.imm = this.parseExpr();
      this.expectEol();
      this.pushInstr(instr, ops, span, source, 'jal', 'jal offset', 0);
      return;
    }
    if (name === 'jalr' && this.startsWithXReg() && !this.isPunct('(', 1)) {
      const first = this.expectXReg();
      if (this.atEol()) {
        // `jalr rs` == `jalr ra, 0(rs)`
        const ops = this.emptyOps();
        ops.rd = 1;
        ops.rs1 = first;
        ops.imm = { k: 'int', v: 0, span };
        this.pushInstr(instr, ops, span, source, 'jalr', 'jalr rs', 0);
        this.advance();
        return;
      }
      this.skipComma();
      if (this.startsWithXReg() && !this.isPunct('(', 1)) {
        const rs = this.expectXReg();
        const ops = this.emptyOps();
        ops.rd = first;
        ops.rs1 = rs;
        if (this.atEol()) {
          // `jalr rd, rs` == `jalr rd, 0(rs)`
          ops.imm = { k: 'int', v: 0, span };
          this.pushInstr(instr, ops, span, source, 'jalr', 'jalr rd, rs', 0);
          if (this.peek().kind === 'newline') this.advance();
          return;
        }
        this.skipComma();
        ops.imm = this.parseExpr(); // Jupiter 3 form: jalr rd, rs1, imm
        this.expectEol();
        this.pushInstr(instr, ops, span, source, 'jalr');
        return;
      }
      // `jalr rd, imm(rs)`
      const m = this.parseMem();
      if (m.reg < 0) this.fail(t, 'jalr needs a base register');
      const ops = this.emptyOps();
      ops.rd = first;
      ops.rs1 = m.reg;
      ops.imm = m.imm;
      this.expectEol();
      this.pushInstr(instr, ops, span, source, 'jalr');
      return;
    }
    const ops = this.parseOperands(instr, t);
    if (ops === null) return; // load/store pseudo form handled inside
    ops.aq = aq;
    ops.rl = rl;
    this.expectEol();
    this.pushInstr(
      instr,
      ops,
      span,
      source,
      aq || rl ? `${name}${aq && rl ? '.aqrl' : aq ? '.aq' : '.rl'}` : name,
    );
  }

  /** Is the next token an integer register name? */
  private startsWithXReg(): boolean {
    const t = this.peek();
    return t.kind === 'ident' && xRegister(t.text) >= 0;
  }

  /** Hint for an unknown mnemonic: pseudo-instructions sharing its first two letters. */
  private suggest(name: string): string | undefined {
    if (isPseudo(name)) return undefined;
    // very small typo helper: same first two letters
    const cands = [...PSEUDOS.keys()].filter((p) => p.startsWith(name.slice(0, 2)));
    return cands.length > 0 && cands.length < 4 ? `did you mean ${cands.join(', ')}?` : undefined;
  }

  /** Append an instruction statement, recording which pseudo it came from if any. */
  private pushInstr(
    instr: Instr,
    ops: InstrOperands,
    span: Span,
    source: string,
    mnemonic: string,
    pseudoOf?: string,
    pseudoIndex?: number,
    pairHi?: number,
  ): void {
    const st: InstrStmt = {
      kind: 'instr',
      instr,
      ops,
      span,
      source,
      basic: this.basicText(instr, ops, mnemonic),
      offset: 0,
      len: 4,
    };
    if (pseudoOf !== undefined) {
      st.pseudoOf = pseudoOf;
      st.pseudoIndex = pseudoIndex ?? 0;
    }
    if (pairHi !== undefined) st.pairHi = pairHi;
    this.stmts.push(st);
  }

  /** Canonical text of a base instruction, as shown in the listing. */
  private basicText(instr: Instr, ops: InstrOperands, mnemonic: string): string {
    const parts: string[] = [];
    const imm = ops.imm === undefined ? '' : exprToString(ops.imm);
    for (const op of instr.operands) {
      switch (op) {
        case 'rd':
          parts.push(xName(ops.rd));
          break;
        case 'rs1':
          parts.push(xName(ops.rs1));
          break;
        case 'rs2':
          parts.push(xName(ops.rs2));
          break;
        case 'rs3':
          parts.push(xName(ops.rs3));
          break;
        case 'fd':
          parts.push(fName(ops.rd));
          break;
        case 'fs1':
          parts.push(fName(ops.rs1));
          break;
        case 'fs2':
          parts.push(fName(ops.rs2));
          break;
        case 'fs3':
          parts.push(fName(ops.rs3));
          break;
        case 'mem':
          parts.push(`${imm}(${xName(ops.rs1)})`);
          break;
        case 'amem':
          parts.push(`(${xName(ops.rs1)})`);
          break;
        case 'zimm5':
          parts.push(String(ops.rs1));
          break;
        case 'rm':
          if (ops.rm !== 7)
            parts.push(['rne', 'rtz', 'rdn', 'rup', 'rmm'][ops.rm] ?? String(ops.rm));
          break;
        case 'pred':
        case 'succ':
          break;
        default:
          parts.push(imm);
      }
    }
    if (instr.mnemonic === 'fence' && ops.imm !== undefined && ops.imm.k === 'int') {
      const f = (v: number) => ['i', 'o', 'r', 'w'].filter((_, i) => v & (8 >> i)).join('') || '0';
      parts.push(f((ops.imm.v >> 4) & 15), f(ops.imm.v & 15));
    }
    return parts.length === 0 ? mnemonic : `${mnemonic} ${parts.join(', ')}`;
  }

  /** Operands with every register zero and the dynamic rounding mode. */
  private emptyOps(): InstrOperands {
    return { rd: 0, rs1: 0, rs2: 0, rs3: 0, rm: 7, aq: 0, rl: 0 };
  }

  /** Consume an integer register name, or fail with a hint. */
  private expectXReg(): number {
    const t = this.peek();
    if (t.kind === 'ident') {
      const r = xRegister(t.text);
      if (r >= 0) {
        this.advance();
        return r;
      }
      if (fRegister(t.text) >= 0)
        this.fail(t, `expected an integer register, found floating-point register '${t.text}'`);
      this.fail(
        t,
        `expected a register, found '${t.text}'`,
        'integer registers are x0-x31 or ABI names like a0, t0, s0',
      );
    }
    if (this.atEol()) this.fail(t, 'expected a register but the line ended');
    this.fail(t, `expected a register, found '${t.text}'`);
  }

  /** Consume a floating-point register name, or fail with a hint. */
  private expectFReg(): number {
    const t = this.peek();
    if (t.kind === 'ident') {
      const r = fRegister(t.text);
      if (r >= 0) {
        this.advance();
        return r;
      }
      if (xRegister(t.text) >= 0)
        this.fail(t, `expected a floating-point register, found integer register '${t.text}'`);
      this.fail(
        t,
        `expected a floating-point register, found '${t.text}'`,
        'floating-point registers are f0-f31 or ABI names like fa0, ft0, fs0',
      );
    }
    if (this.atEol()) this.fail(t, 'expected a floating-point register but the line ended');
    this.fail(t, `expected a floating-point register, found '${t.text}'`);
  }

  /** Parse a CSR operand: a known name or a numeric expression. */
  private parseCsr(): Expr {
    const t = this.peek();
    if (t.kind === 'ident' && csrNumber(t.text) >= 0) {
      this.advance();
      return { k: 'int', v: csrNumber(t.text), span: this.span(t) };
    }
    if (t.kind === 'ident' && xRegister(t.text) >= 0) {
      this.fail(t, `expected a CSR name or number, found register '${t.text}'`);
    }
    return this.parseExpr();
  }

  /**
   * Parse a memory operand. Returns {imm, reg} for `imm(reg)`, `(reg)`, `imm, reg`;
   * or {imm, reg: -1} when only an expression (symbol) was given (load/store pseudo forms).
   */
  private parseMem(): { imm: Expr; reg: number } {
    const t = this.peek();
    if (this.isPunct('(')) {
      this.advance();
      const reg = this.expectXReg();
      this.expectClose();
      return { imm: { k: 'int', v: 0, span: this.span(t) }, reg };
    }
    // Java form: `rd, rs1, imm`? Jupiter 3 accepted `lw rd, rs1, imm` too (register first).
    if (t.kind === 'ident' && xRegister(t.text) >= 0 && !this.isPunct('(', 1)) {
      const reg = this.expectXReg();
      this.skipComma();
      const imm = this.parseExpr();
      return { imm, reg };
    }
    const imm = this.parseExpr();
    if (this.isPunct('(')) {
      this.advance();
      const reg = this.expectXReg();
      this.expectClose();
      return { imm, reg };
    }
    // `imm, rs1` (Jupiter 3 form) unless the expression is a symbol: then it is the
    // `sym, rt` pseudo form handled by the caller.
    if (!hasSymbols(imm) || relocOf(imm) !== null) {
      if (this.isPunct(',') && this.peek(1).kind === 'ident' && xRegister(this.peek(1).text) >= 0) {
        this.advance();
        const reg = this.expectXReg();
        return { imm, reg };
      }
      if (this.peek().kind === 'ident' && xRegister(this.peek().text) >= 0) {
        const reg = this.expectXReg();
        return { imm, reg };
      }
    }
    return { imm, reg: -1 };
  }

  /** Require and consume the ')' after a base register. */
  private expectClose(): void {
    if (!this.isPunct(')')) this.fail(this.peek(), "expected ')' after the base register");
    this.advance();
  }

  /** Parse an optional rounding mode name; 7 (dynamic) when absent. */
  private parseRm(): number {
    const t = this.peek();
    if (t.kind === 'ident') {
      const rm = roundingModeNumber(t.text);
      if (rm >= 0) {
        this.advance();
        return rm;
      }
    }
    return 7;
  }

  /** Parse a fence set like `iorw` into its 4-bit mask, or null when no identifier is next. */
  private parseFenceSet(): number | null {
    const t = this.peek();
    if (t.kind !== 'ident') return null;
    let v = 0;
    for (const ch of t.text.toLowerCase()) {
      const b = FENCE_LETTERS[ch];
      if (b === undefined) this.fail(t, `invalid fence set '${t.text}' (use letters i, o, r, w)`);
      v |= b;
    }
    this.advance();
    return v;
  }

  /** Parse operands for a base instruction. Returns null when a load/store pseudo form was emitted. */
  private parseOperands(instr: Instr, t: Token): InstrOperands | null {
    const ops = this.emptyOps();
    const list = instr.operands;
    const source = this.sourceLine(t.line).trim();
    const span = this.span(t);
    for (let i = 0; i < list.length; i++) {
      const op: Operand = list[i]!;
      if (i > 0) this.skipComma();
      switch (op) {
        case 'rd':
          ops.rd = this.expectXReg();
          break;
        case 'rs1':
          ops.rs1 = this.expectXReg();
          break;
        case 'rs2':
          ops.rs2 = this.expectXReg();
          break;
        case 'rs3':
          ops.rs3 = this.expectXReg();
          break;
        case 'fd':
          ops.rd = this.expectFReg();
          break;
        case 'fs1':
          ops.rs1 = this.expectFReg();
          break;
        case 'fs2':
          ops.rs2 = this.expectFReg();
          break;
        case 'fs3':
          ops.rs3 = this.expectFReg();
          break;
        case 'simm12':
        case 'shamt':
        case 'uimm20':
        case 'boff':
        case 'joff':
          ops.imm = this.parseExpr();
          break;
        case 'csr':
          ops.imm = this.parseCsr();
          break;
        case 'zimm5': {
          const e = this.parseExpr();
          ops.rs1 = this.constOrFail(e, 0, 31, 'the CSR immediate');
          break;
        }
        case 'mem': {
          const m = this.parseMem();
          if (m.reg < 0) {
            // pseudo: `lw rd, sym` or `sw rs2, sym, rt`
            return this.loadStorePseudo(instr, ops, m.imm, t, source, span);
          }
          ops.imm = m.imm;
          ops.rs1 = m.reg;
          break;
        }
        case 'amem': {
          if (this.isPunct('(')) {
            this.advance();
            ops.rs1 = this.expectXReg();
            this.expectClose();
          } else if (
            this.peek().kind === 'int' &&
            this.peek().value === 0 &&
            this.isPunct('(', 1)
          ) {
            this.advance();
            this.advance();
            ops.rs1 = this.expectXReg();
            this.expectClose();
          } else {
            ops.rs1 = this.expectXReg();
          }
          break;
        }
        case 'rm':
          ops.rm = this.parseRm();
          break;
        case 'pred': {
          const p = this.parseFenceSet();
          let s: number | null = null;
          if (p !== null) {
            this.skipComma();
            s = this.parseFenceSet();
          }
          const pred = p ?? 0xf;
          const succ = s ?? (p === null ? 0xf : 0);
          if (p !== null && s === null)
            this.fail(
              this.peek(),
              'fence needs both predecessor and successor sets (e.g. fence rw, rw)',
            );
          ops.imm = { k: 'int', v: (pred << 4) | succ, span };
          i++; // consumed 'succ' too
          break;
        }
        default:
          break;
      }
    }
    return ops;
  }

  /** Require `e` to be a constant in [lo, hi]. */
  private constOrFail(e: Expr, lo: number, hi: number, what: string): number {
    if (e.k === 'int' && e.v >= lo && e.v <= hi) return e.v;
    if (e.k === 'un' && e.op === '-' && e.e.k === 'int' && -e.e.v >= lo) return -e.e.v;
    this.diags.error(e.span, `${what} must be a constant between ${lo} and ${hi}`);
    throw new StatementError();
  }

  /** Emit the `auipc` + load/store pair for `lw rd, symbol` and `sw rs2, symbol, rt` forms. */
  private loadStorePseudo(
    instr: Instr,
    ops: InstrOperands,
    sym: Expr,
    t: Token,
    source: string,
    span: Span,
  ): null {
    if (this.opts.bare) {
      this.fail(
        t,
        `'${instr.mnemonic} ${instr.flags & 8 ? 'rs2, symbol, rt' : 'rd, symbol'}' is a pseudo-instruction and --bare is set`,
      );
    }
    const isStore = (instr.flags & 8) !== 0;
    const isFp = (instr.flags & 16) !== 0;
    const name = instr.mnemonic;
    let tmp: number;
    if (isStore) {
      this.skipComma();
      tmp = this.expectXReg();
    } else if (isFp) {
      this.skipComma();
      tmp = this.expectXReg();
    } else {
      tmp = ops.rd;
    }
    this.expectEol();
    const hi: InstrOperands = {
      ...this.emptyOps(),
      rd: tmp,
      imm: { k: 'reloc', fn: '%pcrel_hi', e: sym, span },
    };
    const lo: InstrOperands = {
      ...ops,
      rs1: tmp,
      imm: { k: 'reloc', fn: '%pcrel_lo', e: sym, span },
    };
    const pseudoName = `${name} ${isStore ? 'rs2, symbol, rt' : isFp ? 'fd, symbol, rt' : 'rd, symbol'}`;
    this.pushInstr(byMnemonic('auipc')!, hi, span, source, 'auipc', pseudoName, 0);
    this.pushInstr(instr, lo, span, source, name, pseudoName, 1, -1);
    return null;
  }

  // ---- pseudo expansion ------------------------------------------------------------------

  /** Parse a pseudo-instruction's operands and emit the base instructions it expands to. */
  private expandPseudo(name: string, def: PseudoDef, t: Token, source: string): void {
    const span = this.span(t);
    if (this.opts.bare)
      this.fail(
        t,
        `'${name}' is a pseudo-instruction and --bare is set`,
        `use the base instructions it expands to`,
      );
    const args = this.parsePseudoArgs(def, t);
    this.expectEol();
    const templates = def.expand(args);
    templates.forEach((tpl, i) => {
      const instr = byMnemonic(tpl.m);
      if (instr === undefined) throw new Error(`pseudo ${name} expands to unknown ${tpl.m}`);
      if (!this.extEnabled(instr.ext))
        this.fail(t, `'${name}' expands to '${tpl.m}', which requires the ${instr.ext} extension`);
      const ops = this.emptyOps();
      ops.rd = tpl.rd ?? 0;
      ops.rs1 = tpl.rs1 ?? 0;
      ops.rs2 = tpl.rs2 ?? 0;
      if (tpl.zimm !== undefined) ops.rs1 = this.constOrFail(tpl.zimm, 0, 31, 'the CSR immediate');
      if (tpl.imm !== undefined) {
        let e: Expr = typeof tpl.imm === 'number' ? { k: 'int', v: tpl.imm, span } : tpl.imm;
        if (tpl.reloc !== undefined) e = { k: 'reloc', fn: tpl.reloc as RelocFn, e, span };
        ops.imm = e;
      }
      this.pushInstr(instr, ops, span, source, tpl.m, name, i, tpl.pair);
    });
  }

  /** Try each operand pattern of a pseudo, longest first, and return the first that parses the whole line. */
  private parsePseudoArgs(def: PseudoDef, t: Token): PseudoArgs {
    // Count operands by trying the patterns in order of arity; pick the first that parses.
    const start = this.pos;
    const errors: StatementError[] = [];
    const sorted = [...def.patterns].sort((a, b) => b.length - a.length);
    for (const pat of sorted) {
      this.pos = start;
      const saved = this.diags.items.length;
      try {
        const args = this.parsePattern(pat, t);
        if (!this.atEol()) {
          this.diags.items.length = saved;
          throw new StatementError();
        }
        return args;
      } catch (e) {
        if (e instanceof StatementError || e instanceof ExprSyntaxError) {
          this.diags.items.length = saved;
          errors.push(e as StatementError);
          continue;
        }
        throw e;
      }
    }
    this.pos = start;
    const shapes = def.patterns
      .map((p) => (p.length === 0 ? '(no operands)' : p.map(patName).join(', ')))
      .join(' or ');
    this.fail(t, `invalid operands for '${t.text}'`, `expected ${shapes}`);
  }

  /** Parse operands according to one pattern of register and expression kinds. */
  private parsePattern(pat: readonly PatKind[], t: Token): PseudoArgs {
    const a: PseudoArgs = { x: [], f: [], e: [], span: this.span(t) };
    pat.forEach((k, i) => {
      if (i > 0) this.skipComma();
      switch (k) {
        case 'x':
          a.x.push(this.expectXReg());
          break;
        case 'f':
          a.f.push(this.expectFReg());
          break;
        case 'e':
          a.e.push(this.parseExpr());
          break;
        case 'c':
          a.e.push(this.parseCsr());
          break;
      }
    });
    return a;
  }
}

/** Human name of a pattern kind for error messages. */
function patName(k: PatKind): string {
  switch (k) {
    case 'x':
      return 'register';
    case 'f':
      return 'fp register';
    case 'e':
      return 'immediate/symbol';
    case 'c':
      return 'csr';
  }
}

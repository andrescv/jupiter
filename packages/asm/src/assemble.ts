/** Two-pass assembler: statements -> ObjectFile. */
import { encode, f32ToBits, f64ToBits } from '@jupitersim/isa';
import type { DirectiveStmt, InstrStmt } from './ast.ts';
import { tryCompress } from './compress.ts';
import { DiagnosticSink, type Span, StatementError } from './diagnostics.ts';
import {
  type EvalEnv,
  type Expr,
  ExprEvalError,
  evalExpr,
  hasSymbols,
  type SymValue,
} from './expr.ts';
import type {
  LineInfo,
  ObjectFile,
  Reloc,
  RelocKind,
  RelocTarget,
  Section,
  SectionName,
  SymbolDef,
} from './object.ts';
import { type AssembleOptions, resolveOptions } from './options.ts';
import { Parser } from './parser.ts';

export interface SourceFile {
  name: string;
  text: string;
}

class ByteBuffer {
  private buf = new Uint8Array(256);
  length = 0;

  ensure(n: number): void {
    if (this.length + n <= this.buf.length) return;
    let cap = this.buf.length * 2;
    while (cap < this.length + n) cap *= 2;
    const nb = new Uint8Array(cap);
    nb.set(this.buf.subarray(0, this.length));
    this.buf = nb;
  }

  u8(v: number): void {
    this.ensure(1);
    this.buf[this.length++] = v & 0xff;
  }

  u16(v: number): void {
    this.u8(v);
    this.u8(v >> 8);
  }

  u32(v: number): void {
    this.u16(v);
    this.u16(v >> 16);
  }

  zeros(n: number): void {
    this.ensure(n);
    this.buf.fill(0, this.length, this.length + n);
    this.length += n;
  }

  bytes(): Uint8Array {
    return this.buf.slice(0, this.length);
  }
}

export function assemble(src: SourceFile, options: AssembleOptions = {}): ObjectFile {
  const opts = resolveOptions(options);
  const diags = new DiagnosticSink();
  const stmts = new Parser(src.name, src.text, diags, opts).parse();

  const symbols = new Map<string, SymbolDef>();
  const globals = new Set<string>();
  const externs = new Set<string>();
  const relocs: Reloc[] = [];
  const lines: LineInfo[] = [];
  const pendingEqu: { name: string; expr: Expr; span: Span }[] = [];

  const sizes: Record<SectionName, number> = { text: 0, data: 0, rodata: 0, bss: 0 };

  const lookupConst = (name: string): SymValue | undefined => {
    const s = symbols.get(name);
    if (s === undefined) return undefined;
    if (s.section === null) return { symbol: null, value: s.value };
    return { symbol: name, value: s.value, section: s.section };
  };

  // ---- pass 1: layout -------------------------------------------------------------------
  let section: SectionName = 'text';
  let rvc = opts.rvc;
  const rvcStack: boolean[] = [];

  const defineSymbol = (name: string, sec: SectionName | null, value: number, span: Span): void => {
    const prev = symbols.get(name);
    if (prev !== undefined) {
      diags.error(
        span,
        `symbol '${name}' is already defined (first definition at line ${prev.span.line})`,
      );
      return;
    }
    symbols.set(name, { name, section: sec, value, span, global: false });
  };

  const constEnv: EvalEnv = {
    lookup: lookupConst,
    here: () => ({ symbol: '.', value: sizes[section], section }),
  };

  const constValue = (e: Expr, span: Span, what: string): number | null => {
    try {
      const v = evalExpr(e, constEnv);
      if (v.symbol !== null || v.reloc !== undefined) {
        diags.error(span, `${what} must be a constant, not a symbol`);
        return null;
      }
      if (v.float) {
        diags.error(span, `${what} must be an integer`);
        return null;
      }
      return v.value;
    } catch (err) {
      if (err instanceof ExprEvalError) {
        diags.error(err.span, `${what}: ${err.message}`);
        return null;
      }
      throw err;
    }
  };

  const alignTo = (align: number): void => {
    if (align <= 1) return;
    const rem = sizes[section] % align;
    if (rem !== 0) sizes[section] += align - rem;
  };

  for (const st of stmts) {
    switch (st.kind) {
      case 'label':
        defineSymbol(st.name, section, sizes[section], st.span);
        break;
      case 'section':
        section = st.name;
        break;
      case 'instr': {
        if (section !== 'text') {
          diags.error(
            st.span,
            `instructions are only allowed in the .text section (currently in .${section})`,
          );
          break;
        }
        st.offset = sizes.text;
        st.len = 4;
        if (rvc && st.instr.len === 4) {
          let imm = 0;
          let ok = true;
          if (st.ops.imm !== undefined) {
            if (hasSymbols(st.ops.imm)) ok = false;
            else {
              try {
                const v = evalExpr(st.ops.imm, constEnv);
                if (v.symbol !== null || v.reloc !== undefined || v.float) ok = false;
                else imm = v.value;
              } catch {
                ok = false;
              }
            }
          }
          if (ok) {
            const c = tryCompress(st, imm);
            if (c !== null) {
              st.len = 2;
              st.chw = c.hw;
              st.cid = c.cid;
            }
          }
        }
        sizes.text += st.len;
        break;
      }
      case 'globl':
        for (const n of st.names) globals.add(n.name);
        break;
      case 'extern':
        for (const n of st.names) externs.add(n.name);
        break;
      case 'align': {
        const v = constValue(st.expr, st.span, 'the alignment');
        if (v === null) break;
        if (st.power) {
          if (v < 0 || v > 16)
            diags.error(st.span, `alignment power must be between 0 and 16, got ${v}`);
          else alignTo(1 << v);
        } else {
          if (v <= 0 || (v & (v - 1)) !== 0)
            diags.error(st.span, `alignment must be a power of two, got ${v}`);
          else alignTo(v);
        }
        break;
      }
      case 'data': {
        if (section === 'text') diags.warning(st.span, 'data directive in the .text section');
        const size = st.size === 'float' ? 4 : st.size === 'double' ? 8 : st.size;
        sizes[section] += size * st.exprs.length;
        break;
      }
      case 'ascii':
        for (const s of st.strings) sizes[section] += s.length + (st.nul ? 1 : 0);
        break;
      case 'zero': {
        const v = constValue(st.expr, st.span, 'the size of .zero/.space');
        if (v === null) break;
        if (v < 0) diags.error(st.span, `.zero/.space size cannot be negative (${v})`);
        else sizes[section] += v;
        break;
      }
      case 'equ': {
        // Try now; defer if it references symbols not yet defined.
        try {
          const v = evalExpr(st.expr, constEnv);
          if (v.reloc !== undefined)
            diags.error(st.span, 'relocation functions are not allowed in .equ');
          else if (v.float) diags.error(st.span, '.equ values must be integers');
          else
            defineSymbol(st.name, v.symbol === null ? null : (v.section ?? null), v.value, st.span);
        } catch (err) {
          if (err instanceof ExprEvalError)
            pendingEqu.push({ name: st.name, expr: st.expr, span: st.span });
          else throw err;
        }
        break;
      }
      case 'option':
        switch (st.name) {
          case 'rvc':
            rvc = opts.extensions.has('C');
            if (!opts.extensions.has('C'))
              diags.warning(st.span, '.option rvc ignored: the C extension is disabled');
            break;
          case 'norvc':
            rvc = false;
            break;
          case 'push':
            rvcStack.push(rvc);
            break;
          case 'pop':
            rvc = rvcStack.pop() ?? opts.rvc;
            break;
          case 'relax':
          case 'norelax':
          case 'pic':
          case 'nopic':
            break;
          default:
            diags.warning(st.span, `unknown .option '${st.name}' ignored`);
        }
        break;
    }
  }

  // Resolve deferred .equ definitions (a few rounds for chains).
  for (let round = 0; round < 4 && pendingEqu.length > 0; round++) {
    for (let i = pendingEqu.length - 1; i >= 0; i--) {
      const p = pendingEqu[i]!;
      try {
        const v = evalExpr(p.expr, constEnv);
        defineSymbol(p.name, v.symbol === null ? null : (v.section ?? null), v.value, p.span);
        pendingEqu.splice(i, 1);
      } catch (err) {
        if (!(err instanceof ExprEvalError)) throw err;
      }
    }
  }
  for (const p of pendingEqu) {
    try {
      evalExpr(p.expr, constEnv);
    } catch (err) {
      if (err instanceof ExprEvalError)
        diags.error(err.span, `cannot define '${p.name}': ${err.message}`);
    }
  }

  // Globals must be defined here (Jupiter 3 semantics); `.extern` names are allowed to be absent.
  for (const g of globals) {
    const s = symbols.get(g);
    if (s === undefined) {
      if (!externs.has(g)) {
        const where = stmts.find((s) => s.kind === 'globl' && s.names.some((n) => n.name === g));
        diags.error(
          where?.span ?? { file: src.name, line: 1, col: 1 },
          `global symbol '${g}' is declared with .globl but never defined in this file`,
        );
      }
    } else {
      s.global = true;
    }
  }

  // ---- pass 2: emit ----------------------------------------------------------------------
  const bufs: Record<SectionName, ByteBuffer> = {
    text: new ByteBuffer(),
    data: new ByteBuffer(),
    rodata: new ByteBuffer(),
    bss: new ByteBuffer(),
  };
  section = 'text';
  const hiRelocByOffset = new Map<number, Reloc>();
  let prevTextInstr: InstrStmt | null = null;

  const env: EvalEnv = {
    lookup: lookupConst,
    here: () => ({ symbol: '.', value: bufs[section].length, section }),
    unknown: (name) => {
      externs.add(name);
      return { symbol: name, value: 0 };
    },
  };

  const targetOf = (v: SymValue): RelocTarget => {
    if (v.section !== undefined) return { kind: 'local', section: v.section, offset: v.value };
    return { kind: 'extern', symbol: v.symbol!, addend: v.value };
  };

  const padTo = (sec: SectionName, size: number): void => {
    const b = bufs[sec];
    if (b.length < size) b.zeros(size - b.length);
  };

  const emitInstr = (st: InstrStmt): void => {
    const b = bufs.text;
    // Alignment padding that pass 1 may have inserted (only via .align in text): fill with nops.
    while (b.length < st.offset) {
      if (st.offset - b.length >= 4) b.u32(0x00000013);
      else b.u16(0x0001);
    }
    const span = st.span;
    if (st.len === 2 && st.chw !== undefined) {
      b.u16(st.chw);
      pushLine(st);
      return;
    }
    let imm = 0;
    if (st.ops.imm !== undefined) {
      let v: SymValue;
      try {
        v = evalExpr(st.ops.imm, env);
      } catch (err) {
        if (err instanceof ExprEvalError) {
          diags.error(err.span, err.message);
          b.u32(0);
          pushLine(st);
          return;
        }
        throw err;
      }
      if (v.float) {
        diags.error(st.ops.imm.span, 'floating-point values cannot be used as immediates');
      } else {
        imm = resolveImmediate(st, v, span, b.length) ?? 0;
      }
    } else if (st.instr.operands.includes('pred')) {
      imm = 0xff;
    }
    const ops = st.instr.operands;
    const execImm = ops.includes('uimm20') ? imm << 12 : imm;
    const word = encode(st.instr, {
      rd: st.ops.rd,
      rs1: st.ops.rs1,
      rs2: st.ops.rs2,
      rs3: st.ops.rs3,
      rm: st.ops.rm,
      aq: st.ops.aq,
      rl: st.ops.rl,
      imm: execImm,
    });
    b.u32(word);
    pushLine(st);
  };

  const pushLine = (st: InstrStmt): void => {
    const li: LineInfo = {
      offset: st.offset,
      len: st.len,
      span: st.span,
      source: st.source,
      basic: st.basic,
    };
    if (st.pseudoOf !== undefined) {
      li.pseudoOf = st.pseudoOf;
      li.pseudoIndex = st.pseudoIndex ?? 0;
    }
    lines.push(li);
  };

  /** Range-check a constant or record a relocation. Returns the immediate to encode (0 when relocated). */
  const resolveImmediate = (
    st: InstrStmt,
    v: SymValue,
    span: Span,
    offset: number,
  ): number | null => {
    const ops = st.instr.operands;
    const kind:
      | 'simm12'
      | 'shamt'
      | 'uimm20'
      | 'boff'
      | 'joff'
      | 'mem'
      | 'csr'
      | 'fence'
      | 'other' = ops.includes('uimm20')
      ? 'uimm20'
      : ops.includes('boff')
        ? 'boff'
        : ops.includes('joff')
          ? 'joff'
          : ops.includes('mem')
            ? 'mem'
            : ops.includes('simm12')
              ? 'simm12'
              : ops.includes('shamt')
                ? 'shamt'
                : ops.includes('csr')
                  ? 'csr'
                  : ops.includes('pred')
                    ? 'fence'
                    : 'other';
    const isStore = st.instr.fmt === 'S';

    if (v.symbol === null) {
      // constant
      let value = v.value;
      if (v.reloc === '%hi') value = ((value + 0x800) >>> 12) & 0xfffff;
      else if (v.reloc === '%lo') value = (value << 20) >> 20;
      else if (v.reloc !== undefined) {
        diags.error(span, `${v.reloc} needs a symbol, not a constant`);
        return null;
      }
      switch (kind) {
        case 'simm12':
        case 'mem':
          if (value < -2048 || value > 2047) {
            diags.error(
              span,
              `immediate ${value} is out of range for ${st.instr.mnemonic} (expected -2048 to 2047)`,
              value >= 0 && value <= 4095 ? 'use li/lui for larger constants' : undefined,
            );
            return null;
          }
          return value;
        case 'shamt':
          if (value < 0 || value > 31) {
            diags.error(span, `shift amount ${value} is out of range (expected 0 to 31)`);
            return null;
          }
          return value;
        case 'uimm20':
          if (value < -524288 || value > 0xfffff) {
            diags.error(
              span,
              `immediate ${value} is out of range for ${st.instr.mnemonic} (expected 0 to 0xfffff)`,
            );
            return null;
          }
          return value & 0xfffff;
        case 'boff':
          if (value & 1) {
            diags.error(span, `branch offset ${value} must be even`);
            return null;
          }
          if (value < -4096 || value > 4095) {
            diags.error(span, `branch offset ${value} is out of range (expected -4096 to 4095)`);
            return null;
          }
          return value;
        case 'joff':
          if (value & 1) {
            diags.error(span, `jump offset ${value} must be even`);
            return null;
          }
          if (value < -1048576 || value > 1048575) {
            diags.error(
              span,
              `jump offset ${value} is out of range (expected -1048576 to 1048575)`,
            );
            return null;
          }
          return value;
        case 'csr':
          if (value < 0 || value > 4095) {
            diags.error(span, `CSR number ${value} is out of range (expected 0 to 4095)`);
            return null;
          }
          return value;
        default:
          return value;
      }
    }

    // symbolic: emit a relocation
    const target = targetOf(v);
    const add = (rk: RelocKind, hiOffset?: number | null): number => {
      const r: Reloc = { section: 'text', offset, kind: rk, target, span };
      if (hiOffset !== undefined) r.hiOffset = hiOffset;
      relocs.push(r);
      if (rk === 'PCREL_HI20') hiRelocByOffset.set(offset, r);
      return 0;
    };
    switch (kind) {
      case 'uimm20':
        if (v.reloc === '%hi') return add('HI20');
        if (v.reloc === '%pcrel_hi') return add('PCREL_HI20');
        diags.error(
          span,
          `${st.instr.mnemonic} needs %hi(symbol) or %pcrel_hi(symbol), not a bare symbol`,
        );
        return null;
      case 'simm12':
      case 'mem': {
        if (v.reloc === '%lo') return add(isStore ? 'LO12_S' : 'LO12_I');
        if (v.reloc === '%pcrel_lo') {
          let hiOffset: number | null;
          if (st.pairHi !== undefined) {
            hiOffset = prevTextInstr?.offset ?? null;
          } else if (
            target.kind === 'local' &&
            target.section === 'text' &&
            hiRelocByOffset.has(target.offset)
          ) {
            hiOffset = target.offset; // GNU pairing: the symbol labels the auipc
          } else {
            hiOffset = null; // Jupiter 3 pairing against the previous instruction
          }
          return add(isStore ? 'PCREL_LO12_S' : 'PCREL_LO12_I', hiOffset);
        }
        diags.error(
          span,
          `cannot use the symbol '${v.symbol}' directly as an immediate; use %lo(${v.symbol}) with lui/%hi, or the la pseudo-instruction`,
        );
        return null;
      }
      case 'boff':
        if (v.reloc !== undefined) {
          diags.error(span, `${v.reloc} cannot be used as a branch target`);
          return null;
        }
        return add('BRANCH');
      case 'joff':
        if (v.reloc !== undefined) {
          diags.error(span, `${v.reloc} cannot be used as a jump target`);
          return null;
        }
        return add('JAL');
      default:
        diags.error(
          span,
          `a symbol cannot be used as the ${kind === 'csr' ? 'CSR' : kind === 'shamt' ? 'shift amount' : 'immediate'} of ${st.instr.mnemonic}`,
        );
        return null;
    }
  };

  const emitData = (st: Extract<DirectiveStmt, { kind: 'data' }>): void => {
    const b = bufs[section];
    const size = st.size === 'float' ? 4 : st.size === 'double' ? 8 : st.size;
    for (const e of st.exprs) {
      let v: SymValue;
      try {
        v = evalExpr(e, env);
      } catch (err) {
        if (err instanceof ExprEvalError) {
          diags.error(err.span, err.message);
          b.zeros(size);
          continue;
        }
        throw err;
      }
      if (st.size === 'float' || st.size === 'double') {
        // A hex/binary literal is a raw bit pattern (Jupiter 3: `.float 0x7fc00000` is a NaN).
        if (e.k === 'int' && e.raw !== undefined) {
          const bits = BigInt(e.raw.toLowerCase().startsWith('0b') ? `0b${e.raw.slice(2)}` : e.raw);
          if (st.size === 'float') b.u32(Number(bits & 0xffffffffn));
          else {
            b.u32(Number(bits & 0xffffffffn));
            b.u32(Number((bits >> 32n) & 0xffffffffn));
          }
          continue;
        }
        if (v.symbol !== null) {
          diags.error(e.span, `symbols cannot be used in .${st.size}`);
          b.zeros(size);
          continue;
        }
        if (st.size === 'float') b.u32(f32ToBits(v.value));
        else {
          const [lo, hi] = f64ToBits(v.value);
          b.u32(lo);
          b.u32(hi);
        }
        continue;
      }
      if (v.float) {
        diags.error(
          e.span,
          `floating-point value in .${sizeName(st.size)} (use .float or .double)`,
        );
        b.zeros(size);
        continue;
      }
      if (v.symbol !== null) {
        if (v.reloc !== undefined) {
          diags.error(e.span, 'relocation functions are not allowed in data directives');
          b.zeros(size);
          continue;
        }
        if (size !== 4) {
          diags.error(
            e.span,
            `symbols are only allowed in .word (32-bit), not .${sizeName(st.size)}`,
          );
          b.zeros(size);
          continue;
        }
        relocs.push({
          section,
          offset: b.length,
          kind: 'ABS32',
          target: targetOf(v),
          span: e.span,
        });
        b.u32(0);
        continue;
      }
      const value = v.value;
      const bits = size * 8;
      if (size < 4) {
        const min = -(2 ** (bits - 1));
        const max = 2 ** bits - 1;
        if (value < min || value > max) {
          const msg = `value ${value} does not fit in .${sizeName(st.size)} (${bits} bits); it will be truncated`;
          if (opts.strict) diags.error(e.span, msg);
          else diags.warning(e.span, msg);
        }
      }
      if (size === 1) b.u8(value);
      else if (size === 2) b.u16(value);
      else if (size === 4) b.u32(value);
      else {
        b.u32(value);
        b.u32(value < 0 ? -1 : 0);
      }
    }
  };

  const sizeName = (s: number | string): string =>
    s === 1 ? 'byte' : s === 2 ? 'half' : s === 4 ? 'word' : s === 8 ? 'dword' : String(s);

  const cursors: Record<SectionName, number> = { text: 0, data: 0, rodata: 0, bss: 0 };
  for (const st of stmts) {
    try {
      switch (st.kind) {
        case 'section':
          section = st.name;
          break;
        case 'instr':
          if (section !== 'text') break;
          emitInstr(st);
          prevTextInstr = st;
          break;
        case 'align': {
          const v = st.expr.k === 'int' ? st.expr.v : constValueSilent(st.expr, constEnv);
          if (v === null) break;
          const align = st.power ? 1 << v : v;
          const rem = bufs[section].length % align;
          if (rem !== 0) {
            const pad = align - rem;
            if (section === 'text') {
              // pad with nops (c.nop for a halfword, nop for words)
              let left = pad;
              while (left >= 4) {
                bufs.text.u32(0x00000013);
                left -= 4;
              }
              if (left >= 2) bufs.text.u16(0x0001);
            } else bufs[section].zeros(pad);
          }
          break;
        }
        case 'data':
          emitData(st);
          break;
        case 'ascii':
          for (const s of st.strings) {
            for (let i = 0; i < s.length; i++) bufs[section].u8(s.charCodeAt(i));
            if (st.nul) bufs[section].u8(0);
          }
          break;
        case 'zero': {
          const v = st.expr.k === 'int' ? st.expr.v : constValueSilent(st.expr, constEnv);
          if (v !== null && v > 0) bufs[section].zeros(v);
          break;
        }
        default:
          break;
      }
    } catch (err) {
      if (err instanceof StatementError) continue;
      throw err;
    }
    cursors[section] = bufs[section].length;
  }
  // Pad text to a word boundary (compressed code may end on a halfword).
  if (bufs.text.length % 4 === 2) bufs.text.u16(0x0001);
  for (const s of ['text', 'data', 'rodata', 'bss'] as const) padTo(s, sizes[s]);

  const mkSection = (name: SectionName): Section => ({ name, bytes: bufs[name].bytes(), align: 4 });
  const entry = symbols.get(opts.entry);
  const hasEntry = entry?.global === true && entry.section === 'text';

  return {
    file: src.name,
    sections: {
      text: mkSection('text'),
      data: mkSection('data'),
      rodata: mkSection('rodata'),
      bss: mkSection('bss'),
    },
    symbols,
    globals,
    externs: new Set([...externs].filter((n) => !symbols.has(n))),
    relocs,
    lines,
    diagnostics: diags.items,
    hasEntry,
  };
}

function constValueSilent(e: Expr, env: EvalEnv): number | null {
  try {
    const v = evalExpr(e, env);
    return v.symbol === null && !v.float ? v.value : null;
  } catch {
    return null;
  }
}

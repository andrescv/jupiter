/** Pseudo-instruction definitions: operand patterns and expansions into base instructions. */
import { csrNumber } from '@jupitersim/isa';
import type { Span } from './diagnostics.ts';
import type { Expr, RelocFn } from './expr.ts';
import { evalExpr, hasSymbols } from './expr.ts';

/** Operand pattern: x = integer register, f = fp register, e = expression, c = csr. */
export type PatKind = 'x' | 'f' | 'e' | 'c';

export interface Template {
  m: string;
  rd?: number | undefined;
  rs1?: number | undefined;
  rs2?: number | undefined;
  imm?: Expr | number | undefined;
  /** Wrap `imm` in a relocation function. */
  reloc?: RelocFn | undefined;
  /** Relative index of the paired auipc for %pcrel_lo (e.g. -1). */
  pair?: number | undefined;
  /** 5-bit immediate carried in rs1 for csr*i. */
  zimm?: Expr | undefined;
}

export interface PseudoArgs {
  x: number[];
  f: number[];
  e: Expr[];
  span: Span;
}

export interface PseudoDef {
  /** Accepted operand patterns (alternatives by arity). */
  patterns: readonly (readonly PatKind[])[];
  expand: (a: PseudoArgs) => Template[];
  /** Human description for docs. */
  doc: string;
}

const ZERO = 0;
const RA = 1;
const T1 = 6;

function int(v: number, span: Span): Expr {
  return { k: 'int', v, span };
}

function csrExpr(name: string, span: Span): Expr {
  return int(csrNumber(name), span);
}

/** Split a 32-bit constant into (hi20 << 12, lo12) such that lui+addi reproduce it. */
export function splitHiLo(v: number): { hi: number; lo: number } {
  const lo = (v << 20) >> 20;
  const hi = ((v - lo) >>> 12) & 0xfffff;
  return { hi, lo };
}

export function expandLi(rd: number, e: Expr, span: Span): Template[] {
  if (!hasSymbols(e)) {
    let v: number;
    try {
      const r = evalExpr(e, { lookup: () => undefined, here: () => ({ symbol: null, value: 0 }) });
      if (r.float) return [{ m: 'addi', rd, rs1: ZERO, imm: e }]; // let the encoder report it
      v = r.value;
    } catch {
      return [{ m: 'addi', rd, rs1: ZERO, imm: e }];
    }
    if (v >= -2048 && v <= 2047) return [{ m: 'addi', rd, rs1: ZERO, imm: int(v, span) }];
    const { hi, lo } = splitHiLo(v);
    const out: Template[] = [{ m: 'lui', rd, imm: int(hi, span) }];
    if (lo !== 0) out.push({ m: 'addi', rd, rs1: rd, imm: int(lo, span) });
    return out;
  }
  return [
    { m: 'lui', rd, imm: e, reloc: '%hi' },
    { m: 'addi', rd, rs1: rd, imm: e, reloc: '%lo' },
  ];
}

function la(rd: number, e: Expr): Template[] {
  return [
    { m: 'auipc', rd, imm: e, reloc: '%pcrel_hi' },
    { m: 'addi', rd, rs1: rd, imm: e, reloc: '%pcrel_lo', pair: -1 },
  ];
}

function branchZ(m: string, swap: boolean): PseudoDef {
  return {
    patterns: [['x', 'e']],
    expand: (a) =>
      swap
        ? [{ m, rs1: ZERO, rs2: a.x[0], imm: a.e[0] }]
        : [{ m, rs1: a.x[0], rs2: ZERO, imm: a.e[0] }],
    doc: `${m} against zero`,
  };
}

function branchSwap(m: string): PseudoDef {
  return {
    patterns: [['x', 'x', 'e']],
    expand: (a) => [{ m, rs1: a.x[1], rs2: a.x[0], imm: a.e[0] }],
    doc: `${m} with swapped operands`,
  };
}

function csrRead(name: string): PseudoDef {
  return {
    patterns: [['x']],
    expand: (a) => [{ m: 'csrrs', rd: a.x[0], rs1: ZERO, imm: csrExpr(name, a.span) }],
    doc: `read ${name}`,
  };
}

function csrSwap(name: string, write: 'csrrw' | 'csrrs' | 'csrrc'): PseudoDef {
  return {
    patterns: [['x', 'x'], ['x']],
    expand: (a) =>
      a.x.length === 2
        ? [{ m: write, rd: a.x[0], rs1: a.x[1], imm: csrExpr(name, a.span) }]
        : [{ m: write, rd: ZERO, rs1: a.x[0], imm: csrExpr(name, a.span) }],
    doc: `write ${name}`,
  };
}

function csrSwapI(name: string, write: 'csrrwi' | 'csrrsi' | 'csrrci'): PseudoDef {
  return {
    patterns: [['x', 'e'], ['e']],
    expand: (a) =>
      a.x.length === 1
        ? [{ m: write, rd: a.x[0], rs1: -1, imm: csrExpr(name, a.span), ...zimm(a.e[0]!) }]
        : [{ m: write, rd: ZERO, rs1: -1, imm: csrExpr(name, a.span), ...zimm(a.e[0]!) }],
    doc: `write ${name} with an immediate`,
  };
}

/** The 5-bit immediate of csr*i lives in rs1; carried through `zimmExpr`. */
function zimm(e: Expr): { zimm: Expr } {
  return { zimm: e };
}

function fsgn(m: string, base: string): PseudoDef {
  return {
    patterns: [['f', 'f']],
    expand: (a) => [{ m: base, rd: a.f[0], rs1: a.f[1], rs2: a.f[1] }],
    doc: `${m}: ${base} with rs2 = rs1`,
  };
}

export const PSEUDOS: ReadonlyMap<string, PseudoDef> = new Map<string, PseudoDef>([
  [
    'nop',
    {
      patterns: [[]],
      expand: () => [{ m: 'addi', rd: ZERO, rs1: ZERO, imm: 0 }],
      doc: 'no operation',
    },
  ],
  [
    'li',
    {
      patterns: [['x', 'e']],
      expand: (a) => expandLi(a.x[0]!, a.e[0]!, a.span),
      doc: 'load immediate',
    },
  ],
  [
    'la',
    {
      patterns: [['x', 'e']],
      expand: (a) => la(a.x[0]!, a.e[0]!),
      doc: 'load address (pc-relative)',
    },
  ],
  [
    'lla',
    { patterns: [['x', 'e']], expand: (a) => la(a.x[0]!, a.e[0]!), doc: 'load local address' },
  ],
  [
    'mv',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'addi', rd: a.x[0], rs1: a.x[1], imm: 0 }],
      doc: 'copy register',
    },
  ],
  [
    'not',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'xori', rd: a.x[0], rs1: a.x[1], imm: -1 }],
      doc: 'bitwise not',
    },
  ],
  [
    'neg',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'sub', rd: a.x[0], rs1: ZERO, rs2: a.x[1] }],
      doc: "two's complement negate",
    },
  ],
  [
    'seqz',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'sltiu', rd: a.x[0], rs1: a.x[1], imm: 1 }],
      doc: 'set if equal to zero',
    },
  ],
  [
    'snez',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'sltu', rd: a.x[0], rs1: ZERO, rs2: a.x[1] }],
      doc: 'set if not equal to zero',
    },
  ],
  [
    'sltz',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'slt', rd: a.x[0], rs1: a.x[1], rs2: ZERO }],
      doc: 'set if less than zero',
    },
  ],
  [
    'sgtz',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'slt', rd: a.x[0], rs1: ZERO, rs2: a.x[1] }],
      doc: 'set if greater than zero',
    },
  ],
  ['beqz', branchZ('beq', false)],
  ['bnez', branchZ('bne', false)],
  ['blez', branchZ('bge', true)],
  ['bgez', branchZ('bge', false)],
  ['bltz', branchZ('blt', false)],
  ['bgtz', branchZ('blt', true)],
  ['bgt', branchSwap('blt')],
  ['ble', branchSwap('bge')],
  ['bgtu', branchSwap('bltu')],
  ['bleu', branchSwap('bgeu')],
  ['j', { patterns: [['e']], expand: (a) => [{ m: 'jal', rd: ZERO, imm: a.e[0] }], doc: 'jump' }],
  [
    'jr',
    {
      patterns: [['x']],
      expand: (a) => [{ m: 'jalr', rd: ZERO, rs1: a.x[0], imm: 0 }],
      doc: 'jump register',
    },
  ],
  [
    'ret',
    {
      patterns: [[]],
      expand: () => [{ m: 'jalr', rd: ZERO, rs1: RA, imm: 0 }],
      doc: 'return from subroutine',
    },
  ],
  [
    'call',
    {
      patterns: [['e'], ['x', 'e']],
      expand: (a) => {
        const rd = a.x.length === 1 ? a.x[0]! : RA;
        return [
          { m: 'auipc', rd, imm: a.e[0], reloc: '%pcrel_hi' },
          { m: 'jalr', rd, rs1: rd, imm: a.e[0], reloc: '%pcrel_lo', pair: -1 },
        ];
      },
      doc: 'call far-away subroutine',
    },
  ],
  [
    'tail',
    {
      patterns: [['e']],
      expand: (a) => [
        { m: 'auipc', rd: T1, imm: a.e[0], reloc: '%pcrel_hi' },
        { m: 'jalr', rd: ZERO, rs1: T1, imm: a.e[0], reloc: '%pcrel_lo', pair: -1 },
      ],
      doc: 'tail call far-away subroutine',
    },
  ],
  [
    'csrr',
    {
      patterns: [['x', 'c']],
      expand: (a) => [{ m: 'csrrs', rd: a.x[0], rs1: ZERO, imm: a.e[0] }],
      doc: 'read CSR',
    },
  ],
  [
    'csrw',
    {
      patterns: [['c', 'x']],
      expand: (a) => [{ m: 'csrrw', rd: ZERO, rs1: a.x[0], imm: a.e[0] }],
      doc: 'write CSR',
    },
  ],
  [
    'csrs',
    {
      patterns: [['c', 'x']],
      expand: (a) => [{ m: 'csrrs', rd: ZERO, rs1: a.x[0], imm: a.e[0] }],
      doc: 'set bits in CSR',
    },
  ],
  [
    'csrc',
    {
      patterns: [['c', 'x']],
      expand: (a) => [{ m: 'csrrc', rd: ZERO, rs1: a.x[0], imm: a.e[0] }],
      doc: 'clear bits in CSR',
    },
  ],
  [
    'csrwi',
    {
      patterns: [['c', 'e']],
      expand: (a) => [{ m: 'csrrwi', rd: ZERO, rs1: -1, imm: a.e[0], ...zimm(a.e[1]!) }],
      doc: 'write CSR immediate',
    },
  ],
  [
    'csrsi',
    {
      patterns: [['c', 'e']],
      expand: (a) => [{ m: 'csrrsi', rd: ZERO, rs1: -1, imm: a.e[0], ...zimm(a.e[1]!) }],
      doc: 'set bits in CSR immediate',
    },
  ],
  [
    'csrci',
    {
      patterns: [['c', 'e']],
      expand: (a) => [{ m: 'csrrci', rd: ZERO, rs1: -1, imm: a.e[0], ...zimm(a.e[1]!) }],
      doc: 'clear bits in CSR immediate',
    },
  ],
  ['frcsr', csrRead('fcsr')],
  ['fscsr', csrSwap('fcsr', 'csrrw')],
  ['frrm', csrRead('frm')],
  ['fsrm', csrSwap('frm', 'csrrw')],
  ['fsrmi', csrSwapI('frm', 'csrrwi')],
  ['frflags', csrRead('fflags')],
  ['fsflags', csrSwap('fflags', 'csrrw')],
  ['fsflagsi', csrSwapI('fflags', 'csrrwi')],
  ['rdcycle', csrRead('cycle')],
  ['rdcycleh', csrRead('cycleh')],
  ['rdtime', csrRead('time')],
  ['rdtimeh', csrRead('timeh')],
  ['rdinstret', csrRead('instret')],
  ['rdinstreth', csrRead('instreth')],
  ['fmv.s', fsgn('fmv.s', 'fsgnj.s')],
  ['fabs.s', fsgn('fabs.s', 'fsgnjx.s')],
  ['fneg.s', fsgn('fneg.s', 'fsgnjn.s')],
  ['fmv.d', fsgn('fmv.d', 'fsgnj.d')],
  ['fabs.d', fsgn('fabs.d', 'fsgnjx.d')],
  ['fneg.d', fsgn('fneg.d', 'fsgnjn.d')],
  [
    'zext.b',
    {
      patterns: [['x', 'x']],
      expand: (a) => [{ m: 'andi', rd: a.x[0], rs1: a.x[1], imm: 255 }],
      doc: 'zero-extend byte',
    },
  ],
]);

/** Fallback expansions used when Zbb is disabled. */
export const ZBB_FALLBACKS: ReadonlyMap<string, PseudoDef> = new Map<string, PseudoDef>([
  [
    'sext.b',
    {
      patterns: [['x', 'x']],
      expand: (a) => [
        { m: 'slli', rd: a.x[0], rs1: a.x[1], imm: 24 },
        { m: 'srai', rd: a.x[0], rs1: a.x[0], imm: 24 },
      ],
      doc: 'sign-extend byte',
    },
  ],
  [
    'sext.h',
    {
      patterns: [['x', 'x']],
      expand: (a) => [
        { m: 'slli', rd: a.x[0], rs1: a.x[1], imm: 16 },
        { m: 'srai', rd: a.x[0], rs1: a.x[0], imm: 16 },
      ],
      doc: 'sign-extend halfword',
    },
  ],
  [
    'zext.h',
    {
      patterns: [['x', 'x']],
      expand: (a) => [
        { m: 'slli', rd: a.x[0], rs1: a.x[1], imm: 16 },
        { m: 'srli', rd: a.x[0], rs1: a.x[0], imm: 16 },
      ],
      doc: 'zero-extend halfword',
    },
  ],
]);

export function isPseudo(name: string): boolean {
  return PSEUDOS.has(name) || ZBB_FALLBACKS.has(name);
}

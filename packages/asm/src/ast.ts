/** Statement AST produced by the parser. */
import type { Instr } from '@jupitersim/isa';
import type { Span } from './diagnostics.ts';
import type { Expr } from './expr.ts';
import type { SectionName } from './object.ts';

export interface InstrOperands {
  rd: number;
  rs1: number;
  rs2: number;
  rs3: number;
  rm: number;
  aq: number;
  rl: number;
  /** Immediate expression (undefined when the instruction has no immediate). */
  imm?: Expr;
}

export interface InstrStmt {
  kind: 'instr';
  instr: Instr;
  ops: InstrOperands;
  span: Span;
  /** Original source line. */
  source: string;
  /** Basic (expanded) instruction text. */
  basic: string;
  pseudoOf?: string;
  pseudoIndex?: number;
  /**
   * For `%pcrel_lo` immediates produced by pseudo expansion: the statement index (within the
   * same expansion group, relative to this statement) of the paired `auipc`. Negative = earlier.
   */
  pairHi?: number;
  /** Assigned in pass 1. */
  offset: number;
  /** Assigned in pass 1 (2 when compressed). */
  len: 2 | 4;
  /** Compressed halfword chosen in pass 1, if any. */
  chw?: number;
  /** Compressed entry id. */
  cid?: number;
}

export interface LabelStmt {
  kind: 'label';
  name: string;
  span: Span;
}

export type DataSize = 1 | 2 | 4 | 8 | 'float' | 'double';

export type DirectiveStmt =
  | { kind: 'section'; name: SectionName; span: Span }
  | { kind: 'globl'; names: { name: string; span: Span }[]; span: Span }
  | { kind: 'extern'; names: { name: string; span: Span }[]; span: Span }
  | { kind: 'align'; expr: Expr; power: boolean; span: Span }
  | { kind: 'data'; size: DataSize; exprs: Expr[]; span: Span }
  | { kind: 'ascii'; strings: string[]; nul: boolean; span: Span }
  | { kind: 'zero'; expr: Expr; span: Span }
  | { kind: 'equ'; name: string; expr: Expr; span: Span }
  | { kind: 'option'; name: string; span: Span };

export type Stmt = InstrStmt | LabelStmt | DirectiveStmt;

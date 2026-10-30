/** Linked program: the input of the simulator and the UI. */
import type { Diagnostic, LineInfo, SectionName } from '@jupitersim/asm';
import type { LayoutKind } from '@jupitersim/isa';

export interface Segment {
  name: SectionName;
  start: number;
  bytes: Uint8Array;
  writable: boolean;
  executable: boolean;
}

export interface ProgramLine extends LineInfo {
  /** Absolute address. */
  address: number;
  file: string;
}

export interface Program {
  layout: LayoutKind;
  /** Address of the first instruction to execute. */
  entry: number;
  /** Name of the entry symbol. */
  entrySymbol: string;
  segments: Segment[];
  /** First free address after the data segments (initial program break). */
  heapStart: number;
  text: { start: number; bytes: Uint8Array };
  /** Address -> source info for every instruction. */
  lines: Map<number, ProgramLine>;
  symbols: {
    globals: Map<string, number>;
    /** file -> (name -> address) */
    locals: Map<string, Map<string, number>>;
  };
  /** Addresses of `ebreak` instructions (initial breakpoints, as in Jupiter 3). */
  breakpointsFromEbreak: number[];
  diagnostics: Diagnostic[];
  /** Files in link order. */
  files: string[];
}

export function programHasErrors(p: Program): boolean {
  return p.diagnostics.some((d) => d.severity === 'error');
}

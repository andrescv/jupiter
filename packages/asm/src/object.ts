/** Object-file types produced by the assembler and consumed by the linker. */
import type { Diagnostic, Span } from './diagnostics.ts';

export type SectionName = 'text' | 'data' | 'rodata' | 'bss';
export const SECTION_NAMES: readonly SectionName[] = ['text', 'rodata', 'bss', 'data'];

export type RelocKind =
  | 'HI20' // lui: (S + A + 0x800) >> 12
  | 'LO12_I' // addi/load: (S + A) & 0xfff
  | 'LO12_S' // store
  | 'PCREL_HI20' // auipc: (S + A - P + 0x800) >> 12
  | 'PCREL_LO12_I' // paired with the auipc at `hiOffset` (GNU) or legacy P-4 (Jupiter 3)
  | 'PCREL_LO12_S'
  | 'BRANCH' // B-type offset
  | 'JAL' // J-type offset
  | 'CBRANCH' // c.beqz/c.bnez offset
  | 'CJAL' // c.j/c.jal offset
  | 'ABS32' // .word
  | 'ABS16' // .half
  | 'ABS8'; // .byte

export type RelocTarget =
  | { kind: 'local'; section: SectionName; offset: number }
  | { kind: 'extern'; symbol: string; addend: number };

export interface Reloc {
  section: SectionName;
  /** Byte offset of the instruction or data item inside the section. */
  offset: number;
  kind: RelocKind;
  target: RelocTarget;
  /**
   * For PCREL_LO12_*: offset (in text) of the auipc whose target is reused (GNU pairing).
   * `null` means legacy Jupiter 3 pairing against the previous instruction (P - 4).
   */
  hiOffset?: number | null;
  span: Span;
}

export interface SymbolDef {
  name: string;
  /** `null` for absolute symbols (.equ). */
  section: SectionName | null;
  /** Offset within the section, or the absolute value. */
  value: number;
  span: Span;
  global: boolean;
}

export interface LineInfo {
  /** Offset in the text section. */
  offset: number;
  len: 2 | 4;
  span: Span;
  /** Original source line text. */
  source: string;
  /** Expanded basic instruction text, e.g. `addi a0, zero, 5`. */
  basic: string;
  /** The pseudo-instruction mnemonic this instruction came from, if any. */
  pseudoOf?: string;
  /** Index of this instruction within its pseudo expansion (0-based). */
  pseudoIndex?: number;
}

export interface Section {
  name: SectionName;
  bytes: Uint8Array;
  /** Required alignment of the section start (power of two). */
  align: number;
}

export interface ObjectFile {
  file: string;
  sections: Record<SectionName, Section>;
  symbols: Map<string, SymbolDef>;
  globals: Set<string>;
  /** Symbols referenced but not defined in this file. */
  externs: Set<string>;
  relocs: Reloc[];
  lines: LineInfo[];
  diagnostics: Diagnostic[];
  /** Whether this file defines the requested entry point (`__start` by default). */
  hasEntry: boolean;
}

/** Builds the instruction table: dense ids, mnemonic lookup, exec array and decode dispatch. */
import { buildDispatch, type Dispatch, decodeWith } from '../decode.ts';
import type { Decoded, ExecFn, Ext, Instr, InstrDef } from '../types.ts';
import { RV32A } from './rv32a.ts';
import { ZBA, ZBB, ZBS } from './rv32b.ts';
import { RV32C } from './rv32c.ts';
import { RV32D } from './rv32d.ts';
import { RV32F } from './rv32f.ts';
import { RV32I } from './rv32i.ts';
import { RV32M } from './rv32m.ts';
import { ZICSR } from './zicsr.ts';
import { ZIFENCEI } from './zifencei.ts';

const DEFS: readonly InstrDef[] = [
  ...RV32I,
  ...ZIFENCEI,
  ...ZICSR,
  ...RV32M,
  ...RV32A,
  ...RV32F,
  ...RV32D,
  ...ZBA,
  ...ZBB,
  ...ZBS,
  ...RV32C,
];

/** Reserved ids used by the predecoder. Real instructions start at 0. */
export const OP_INVALID = 0xffff;
export const OP_CONT = 0xfffe;
export const OP_BREAK = 0xfffd;

export const INSTRUCTIONS: readonly Instr[] = DEFS.map((d, id) => ({ ...d, id }));

const byMnemonicMap = new Map<string, Instr>();
for (const ins of INSTRUCTIONS) {
  if (byMnemonicMap.has(ins.mnemonic)) {
    throw new Error(`duplicate instruction mnemonic: ${ins.mnemonic}`);
  }
  byMnemonicMap.set(ins.mnemonic, ins);
}
for (const ins of INSTRUCTIONS) {
  if (ins.expandsTo !== undefined && !byMnemonicMap.has(ins.expandsTo)) {
    throw new Error(`${ins.mnemonic} expands to unknown instruction ${ins.expandsTo}`);
  }
}

export const BY_MNEMONIC: ReadonlyMap<string, Instr> = byMnemonicMap;

/** Dense exec dispatch array indexed by instruction id. */
export const EXEC: readonly ExecFn[] = INSTRUCTIONS.map((i) => i.exec);

export const DISPATCH: Dispatch = buildDispatch(INSTRUCTIONS);

const compressedByTarget = new Map<string, Instr[]>();
for (const ins of INSTRUCTIONS) {
  if (ins.expandsTo !== undefined) {
    const list = compressedByTarget.get(ins.expandsTo) ?? [];
    list.push(ins);
    compressedByTarget.set(ins.expandsTo, list);
  }
}

/** Compressed entries that expand to the given 32-bit mnemonic (for the assembler's compressor). */
export function compressedFor(mnemonic: string): readonly Instr[] {
  return compressedByTarget.get(mnemonic) ?? [];
}

export function byMnemonic(mnemonic: string): Instr | undefined {
  return byMnemonicMap.get(mnemonic.toLowerCase());
}

export function byId(id: number): Instr | undefined {
  return INSTRUCTIONS[id];
}

/** Decode a 32-bit word (or 16-bit halfword in its low bits) with every extension enabled. */
export function decode(word: number): Decoded | null {
  return decodeWith(DISPATCH, byMnemonicMap, word);
}

/** Instructions belonging to the given extensions, in table order. */
export function instructionsFor(exts: readonly Ext[]): Instr[] {
  const set = new Set(exts);
  return INSTRUCTIONS.filter((i) => set.has(i.ext));
}

/** Build a dispatch limited to the given extensions (used by `--isa`). */
export function dispatchFor(exts: readonly Ext[]): Dispatch {
  return buildDispatch(instructionsFor(exts));
}

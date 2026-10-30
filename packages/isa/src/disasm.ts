/** Disassembler built on the instruction table. */
import { toHex32 } from './bits.ts';
import { csrName, fName, RM_NAMES, xName } from './registers.ts';
import { AQ, RD, RL, RM, RS1, RS2, RS3 } from './table/helpers.ts';
import { byId, decode as decodeAll } from './table/index.ts';
import type { Decoded, Instr, Operand } from './types.ts';

export interface DisasmOptions {
  /** Use ABI register names (default true). */
  abi?: boolean;
  /** When given, branch/jump targets are printed as absolute addresses. */
  pc?: number;
  /** Print the C mnemonic instead of the expanded one for compressed instructions (default true). */
  compressed?: boolean;
}

export interface FormattedOperand {
  kind: Operand;
  text: string;
  value: number;
}

const FENCE_BITS = ['w', 'r', 'o', 'i'];

function fenceSet(v: number): string {
  let s = '';
  for (let i = 3; i >= 0; i--) if (v & (1 << i)) s += FENCE_BITS[i];
  return s === '' ? '0' : s;
}

/** Format the operands of a decoded instruction according to the entry's operand list. */
export function formatOperands(
  entry: Instr,
  d: Decoded,
  opts: DisasmOptions = {},
): FormattedOperand[] {
  const abi = opts.abi ?? true;
  const a = d.a;
  const imm = d.imm;
  const out: FormattedOperand[] = [];
  for (const op of entry.operands) {
    switch (op) {
      case 'rd':
        out.push({ kind: op, text: xName(RD(a), abi), value: RD(a) });
        break;
      case 'rs1':
        out.push({ kind: op, text: xName(RS1(a), abi), value: RS1(a) });
        break;
      case 'rs2':
        out.push({ kind: op, text: xName(RS2(a), abi), value: RS2(a) });
        break;
      case 'rs3':
        out.push({ kind: op, text: xName(RS3(a), abi), value: RS3(a) });
        break;
      case 'fd':
        out.push({ kind: op, text: fName(RD(a), abi), value: RD(a) });
        break;
      case 'fs1':
        out.push({ kind: op, text: fName(RS1(a), abi), value: RS1(a) });
        break;
      case 'fs2':
        out.push({ kind: op, text: fName(RS2(a), abi), value: RS2(a) });
        break;
      case 'fs3':
        out.push({ kind: op, text: fName(RS3(a), abi), value: RS3(a) });
        break;
      case 'simm12':
      case 'shamt':
        out.push({ kind: op, text: String(imm), value: imm });
        break;
      case 'uimm20':
        out.push({ kind: op, text: '0x' + (imm >>> 12).toString(16), value: imm >>> 12 });
        break;
      case 'boff':
      case 'joff':
        if (opts.pc !== undefined) {
          const target = (opts.pc + imm) | 0;
          out.push({ kind: op, text: toHex32(target), value: target });
        } else {
          out.push({ kind: op, text: String(imm), value: imm });
        }
        break;
      case 'mem':
        out.push({ kind: op, text: `${imm}(${xName(RS1(a), abi)})`, value: imm });
        break;
      case 'amem':
        out.push({ kind: op, text: `(${xName(RS1(a), abi)})`, value: 0 });
        break;
      case 'csr':
        out.push({ kind: op, text: csrName(imm), value: imm });
        break;
      case 'zimm5':
        out.push({ kind: op, text: String(RS1(a)), value: RS1(a) });
        break;
      case 'rm': {
        const rm = RM(a);
        if (rm !== 7) out.push({ kind: op, text: RM_NAMES[rm] ?? String(rm), value: rm });
        break;
      }
      case 'pred':
        out.push({ kind: op, text: fenceSet((imm >>> 4) & 0xf), value: (imm >>> 4) & 0xf });
        break;
      case 'succ':
        out.push({ kind: op, text: fenceSet(imm & 0xf), value: imm & 0xf });
        break;
      default:
        break;
    }
  }
  return out;
}

/** Mnemonic with `.aq`/`.rl` suffixes for atomics. */
export function mnemonicOf(entry: Instr, d: Decoded): string {
  if (entry.flags & 0x1000) {
    const aq = AQ(d.a);
    const rl = RL(d.a);
    if (aq && rl) return `${entry.mnemonic}.aqrl`;
    if (aq) return `${entry.mnemonic}.aq`;
    if (rl) return `${entry.mnemonic}.rl`;
  }
  return entry.mnemonic;
}

/** Render a decoded instruction as text, e.g. `add t0, a0, a1`. */
export function formatDecoded(d: Decoded, opts: DisasmOptions = {}): string {
  const useC = opts.compressed ?? true;
  const entry = byId(useC ? d.entryId : d.id)!;
  // C entries decode into the 32-bit (a, imm) layout, so their own operand lists render fine.
  const ops = formatOperands(entry, d, opts);
  const name = mnemonicOf(entry, d);
  if (ops.length === 0) return name;
  return `${name} ${ops.map((o) => o.text).join(', ')}`;
}

/** Disassemble one word (or 16-bit halfword in its low bits). Returns null if invalid. */
export function disassemble(word: number, opts: DisasmOptions = {}): string | null {
  const d = decodeAll(word);
  if (d === null) return null;
  return formatDecoded(d, opts);
}

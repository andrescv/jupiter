/** Read-only views for the UI: decoded instruction details and step deltas. */

import {
  byId,
  CFORMAT_FIELDS,
  type Decoded,
  type Doc,
  type Ext,
  type Field,
  type Fmt,
  FORMAT_FIELDS,
  type FormattedOperand,
  formatDecoded,
  formatOperands,
  OP_CONT,
  OP_INVALID,
} from '@jupitersim/isa';
import type { Program, ProgramLine } from '@jupitersim/link';
import { J_CSR, J_FREG, J_HEAP, J_MEM, J_PC, J_XREG } from './journal.ts';
import type { Session } from './session.ts';

export interface FieldView extends Field {
  value: number;
}

export interface DecodedView {
  pc: number;
  word: number;
  len: 2 | 4;
  mnemonic: string;
  ext: Ext;
  fmt: Fmt;
  fields: FieldView[];
  operands: FormattedOperand[];
  /** Disassembly with ABI names and absolute branch targets. */
  text: string;
  /** For compressed instructions, the expanded 32-bit form. */
  expanded: string | null;
  source: ProgramLine | null;
  doc: Doc;
  valid: boolean;
}

export function decodeAt(session: Session, pc: number, program: Program): DecodedView | null {
  const text = session.text;
  const slot = text.slotOf(pc);
  if (slot >= text.slots) return null;
  const id = text.realOp(slot);
  const entryId = text.entry[slot]!;
  const len = text.len[slot]!;
  const mem = session.m.mem;
  const hw = mem.peekByte(pc) | (mem.peekByte(pc + 1) << 8);
  const word = len === 4 ? hw | (mem.peekByte(pc + 2) << 16) | (mem.peekByte(pc + 3) << 24) : hw;
  const source = program.lines.get(pc) ?? null;
  if (id === OP_INVALID || id === OP_CONT || entryId === OP_INVALID) {
    return {
      pc,
      word,
      len: len as 2 | 4,
      mnemonic: '<invalid>',
      ext: 'I',
      fmt: 'I',
      fields: [],
      operands: [],
      text: '<invalid instruction>',
      expanded: null,
      source,
      doc: {
        name: 'Invalid',
        summary: 'This word does not encode a known instruction.',
        pseudocode: '',
        spec: '',
      },
      valid: false,
    };
  }
  const entry = byId(entryId)!;
  const d: Decoded = { id, entryId, len: len as 2 | 4, a: text.a[slot]!, imm: text.imm[slot]! };
  const layout = len === 2 ? CFORMAT_FIELDS[entry.fmt] : FORMAT_FIELDS[entry.fmt];
  const fields: FieldView[] = (layout ?? []).map((f) => ({
    ...f,
    value: (word >>> f.lo) & ((1 << (f.hi - f.lo + 1)) - 1),
  }));
  return {
    pc,
    word,
    len: len as 2 | 4,
    mnemonic: entry.mnemonic,
    ext: entry.ext,
    fmt: entry.fmt,
    fields,
    operands: formatOperands(entry, d, { abi: true, pc }),
    text: formatDecoded(d, { abi: true, pc }),
    expanded: len === 2 ? formatDecoded(d, { abi: true, pc, compressed: false }) : null,
    source,
    doc: entry.doc,
    valid: true,
  };
}

export interface Change<T> {
  index: number;
  old: T;
  new: T;
}

export interface StepDelta {
  /** PC before the step. */
  pc: number;
  /** PC after the step. */
  nextPc: number;
  x: Change<number>[];
  /** f register changes as raw (lo, hi) word pairs. */
  f: { index: number; oldLo: number; oldHi: number; newLo: number; newHi: number }[];
  csr: Change<number>[];
  mem: { addr: number; old: number; new: number }[];
  heap: { old: number; new: number } | null;
}

/** Decode the most recent journal frame into a delta against the current state. */
export function lastStepDelta(session: Session): StepDelta | null {
  const j = session.journal;
  if (j === null || j.frames === 0) return null;
  const recs = j.lastFrame();
  const m = session.m;
  const delta: StepDelta = { pc: 0, nextPc: m.pc, x: [], f: [], csr: [], mem: [], heap: null };
  const seenX = new Set<number>();
  const seenF = new Set<number>();
  const seenC = new Set<number>();
  const seenM = new Set<number>();
  for (const r of recs) {
    switch (r.tag) {
      case J_PC:
        delta.pc = r.b;
        break;
      case J_XREG:
        if (seenX.has(r.a)) break;
        seenX.add(r.a);
        if (m.x[r.a] !== r.b) delta.x.push({ index: r.a, old: r.b, new: m.x[r.a]! });
        break;
      case J_FREG:
        if (seenF.has(r.a)) break;
        seenF.add(r.a);
        if (m.fw[2 * r.a] !== r.b || m.fw[2 * r.a + 1] !== r.c) {
          delta.f.push({
            index: r.a,
            oldLo: r.b,
            oldHi: r.c,
            newLo: m.fw[2 * r.a]!,
            newHi: m.fw[2 * r.a + 1]!,
          });
        }
        break;
      case J_CSR:
        if (seenC.has(r.a)) break;
        seenC.add(r.a);
        if (m.csrRead(r.a) !== r.b) delta.csr.push({ index: r.a, old: r.b, new: m.csrRead(r.a) });
        break;
      case J_MEM: {
        if (seenM.has(r.a)) break;
        seenM.add(r.a);
        const now = m.mem.peekWord(r.a);
        if (now !== r.b) delta.mem.push({ addr: r.a, old: r.b, new: now });
        break;
      }
      case J_HEAP:
        delta.heap = { old: r.b, new: session.ecalls.heap };
        break;
      default:
        break;
    }
  }
  return delta;
}

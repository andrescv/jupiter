/** Links object files into a Program: lays out sections, resolves symbols, applies relocations. */
import type { Diagnostic, ObjectFile, Reloc, SectionName, Span } from '@jupitersim/asm';
import {
  byId,
  decode,
  encImmB,
  encImmI,
  encImmJ,
  encImmS,
  encImmU,
  type LayoutKind,
  STANDARD_DATA_START,
  TEXT_START,
} from '@jupitersim/isa';
import type { Program, ProgramLine, Segment } from './program.ts';

export interface LinkOptions {
  /** Entry symbol (default `__start`). */
  entry?: string;
  /** `jupiter` (byte-identical to Jupiter 3) or `standard` (.data at 0x10000000). */
  layout?: LayoutKind;
  /** Prepend the Jupiter 3 entry stub (auipc/jalr to the entry symbol) at TEXT_START. */
  entryStub?: boolean;
}

const ORDER_JUPITER: readonly SectionName[] = ['text', 'rodata', 'bss', 'data'];
const ORDER_STANDARD: readonly SectionName[] = ['rodata', 'data', 'bss'];

function alignUp(v: number, a: number): number {
  return (v + a - 1) & ~(a - 1);
}

function sext12(v: number): number {
  return (v << 20) >> 20;
}

export function link(objects: readonly ObjectFile[], options: LinkOptions = {}): Program {
  const entryName = options.entry ?? '__start';
  const layout = options.layout ?? 'jupiter';
  const diagnostics: Diagnostic[] = [];
  const error = (span: Span, message: string, hint?: string): void => {
    const d: Diagnostic = { severity: 'error', message, span };
    if (hint !== undefined) d.hint = hint;
    diagnostics.push(d);
  };

  // Propagate assembler diagnostics.
  for (const o of objects) diagnostics.push(...o.diagnostics);

  // Entry file first (Jupiter 3 semantics).
  const files = [...objects];
  const entryIndex = files.findIndex((o) => {
    const s = o.symbols.get(entryName);
    return s?.global && s.section === 'text';
  });
  if (entryIndex > 0) files.unshift(...files.splice(entryIndex, 1));

  const stubBytes = options.entryStub && entryIndex >= 0 ? 8 : 0;

  // ---- layout ----------------------------------------------------------------------------
  const base = new Map<ObjectFile, Record<SectionName, number>>();
  for (const o of files) base.set(o, { text: 0, data: 0, rodata: 0, bss: 0 });
  const segStart: Record<SectionName, number> = { text: TEXT_START, data: 0, rodata: 0, bss: 0 };
  const segEnd: Record<SectionName, number> = { text: 0, data: 0, rodata: 0, bss: 0 };

  let cursor = TEXT_START + stubBytes;
  for (const o of files) {
    base.get(o)!.text = cursor;
    cursor = alignUp(cursor + o.sections.text.bytes.length, 4);
  }
  segEnd.text = cursor;
  if (layout === 'standard') cursor = STANDARD_DATA_START;
  const order = layout === 'jupiter' ? ORDER_JUPITER.slice(1) : ORDER_STANDARD;
  for (const sec of order) {
    segStart[sec] = cursor;
    for (const o of files) {
      base.get(o)![sec] = cursor;
      cursor = alignUp(cursor + o.sections[sec].bytes.length, 4);
    }
    segEnd[sec] = cursor;
  }
  const heapStart = alignUp(cursor, 4);

  // ---- symbols ---------------------------------------------------------------------------
  const globals = new Map<string, number>();
  const globalDef = new Map<string, { file: string; span: Span }>();
  const locals = new Map<string, Map<string, number>>();
  for (const o of files) {
    const b = base.get(o)!;
    const loc = new Map<string, number>();
    for (const s of o.symbols.values()) {
      const addr = s.section === null ? s.value : (b[s.section] + s.value) | 0;
      loc.set(s.name, addr);
      if (s.global) {
        const prev = globalDef.get(s.name);
        if (prev !== undefined) {
          error(s.span, `global symbol '${s.name}' is defined in both ${prev.file} and ${o.file}`);
        } else {
          globals.set(s.name, addr);
          globalDef.set(s.name, { file: o.file, span: s.span });
        }
      }
    }
    locals.set(o.file, loc);
  }

  // ---- bytes -----------------------------------------------------------------------------
  const seg = (name: SectionName): Uint8Array => {
    const bytes = new Uint8Array(Math.max(0, segEnd[name] - segStart[name]));
    for (const o of files) {
      bytes.set(o.sections[name].bytes, base.get(o)![name] - segStart[name]);
    }
    return bytes;
  };
  const textBytes = seg('text');
  const dataBytes = seg('data');
  const rodataBytes = seg('rodata');
  const bssBytes = seg('bss');
  const view = (bytes: Uint8Array): DataView =>
    new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const views: Record<SectionName, DataView> = {
    text: view(textBytes),
    data: view(dataBytes),
    rodata: view(rodataBytes),
    bss: view(bssBytes),
  };

  // ---- relocations -----------------------------------------------------------------------
  const resolveTarget = (o: ObjectFile, r: Reloc): number | null => {
    if (r.target.kind === 'local') return (base.get(o)![r.target.section] + r.target.offset) | 0;
    const g = globals.get(r.target.symbol);
    if (g === undefined) {
      error(
        r.span,
        `undefined symbol '${r.target.symbol}'`,
        `define it with a label, or declare it with .globl in another file`,
      );
      return null;
    }
    return (g + r.target.addend) | 0;
  };

  for (const o of files) {
    const b = base.get(o)!;
    const hiByOffset = new Map<number, Reloc>();
    for (const r of o.relocs) if (r.kind === 'PCREL_HI20') hiByOffset.set(r.offset, r);
    for (const r of o.relocs) {
      const S = resolveTarget(o, r);
      if (S === null) continue;
      const P = (b[r.section] + r.offset) | 0;
      const dv = views[r.section];
      const at = P - segStart[r.section];
      if (r.kind === 'ABS32') {
        dv.setUint32(at, S >>> 0, true);
        continue;
      }
      const word = dv.getInt32(at, true);
      let patched: number;
      switch (r.kind) {
        case 'HI20':
          patched = word | encImmU((S + 0x800) | 0);
          break;
        case 'LO12_I':
          patched = word | encImmI(sext12(S));
          break;
        case 'LO12_S':
          patched = word | encImmS(sext12(S));
          break;
        case 'PCREL_HI20':
          patched = word | encImmU((S - P + 0x800) | 0);
          break;
        case 'PCREL_LO12_I':
        case 'PCREL_LO12_S': {
          let delta: number;
          if (r.hiOffset !== undefined && r.hiOffset !== null) {
            const hi = hiByOffset.get(r.hiOffset);
            if (hi === undefined) {
              error(r.span, '%pcrel_lo refers to an instruction without a %pcrel_hi relocation');
              continue;
            }
            const Shi = resolveTarget(o, hi);
            if (Shi === null) continue;
            delta = (Shi - (b.text + hi.offset)) | 0;
          } else {
            // Jupiter 3 pairing: the auipc is the previous word.
            delta = (S - (P - 4)) | 0;
          }
          patched =
            word | (r.kind === 'PCREL_LO12_I' ? encImmI(sext12(delta)) : encImmS(sext12(delta)));
          break;
        }
        case 'BRANCH': {
          const off = (S - P) | 0;
          if (off & 1) {
            error(r.span, `branch target is not aligned to 2 bytes (offset ${off})`);
            continue;
          }
          if (off < -4096 || off > 4095) {
            error(
              r.span,
              `branch target is too far (offset ${off}, limit ±4 KiB)`,
              'use j/jal or a far branch with an inverted condition',
            );
            continue;
          }
          patched = word | encImmB(off);
          break;
        }
        case 'JAL': {
          const off = (S - P) | 0;
          if (off & 1) {
            error(r.span, `jump target is not aligned to 2 bytes (offset ${off})`);
            continue;
          }
          if (off < -1048576 || off > 1048575) {
            error(r.span, `jump target is too far (offset ${off}, limit ±1 MiB)`, 'use call/tail');
            continue;
          }
          patched = word | encImmJ(off);
          break;
        }
        default:
          error(r.span, `unsupported relocation ${r.kind}`);
          continue;
      }
      dv.setInt32(at, patched, true);
    }
  }

  // ---- entry -----------------------------------------------------------------------------
  let entry = TEXT_START;
  const entryAddr = globals.get(entryName);
  const entryObj = files[0];
  if (entryIndex < 0 || entryAddr === undefined) {
    const span: Span = { file: entryObj?.file ?? '<none>', line: 1, col: 1 };
    error(
      span,
      `entry point '${entryName}' not found`,
      `define a global label: .globl ${entryName}`,
    );
  } else {
    entry = entryAddr;
    if (stubBytes > 0) {
      const dv = views.text;
      const delta = (entry - TEXT_START) | 0;
      dv.setInt32(0, 0x00000317 | encImmU((delta + 0x800) | 0), true); // auipc x6
      dv.setInt32(4, 0x00030067 | encImmI(sext12(delta)), true); // jalr x0, x6, lo
      entry = TEXT_START;
    }
  }

  // ---- lines, breakpoints ----------------------------------------------------------------
  const lines = new Map<number, ProgramLine>();
  for (const o of files) {
    const b = base.get(o)!;
    for (const li of o.lines) {
      const address = (b.text + li.offset) | 0;
      lines.set(address, { ...li, address, file: o.file });
    }
  }
  const breakpointsFromEbreak: number[] = [];
  for (const [addr] of lines) {
    const at = addr - TEXT_START;
    const hw = views.text.getUint16(at, true);
    const w = (hw & 3) === 3 ? views.text.getInt32(at, true) : hw;
    const d = decode(w);
    if (d !== null && byId(d.id)?.mnemonic === 'ebreak') breakpointsFromEbreak.push(addr);
  }

  const segments: Segment[] = [
    { name: 'text', start: TEXT_START, bytes: textBytes, writable: false, executable: true },
  ];
  for (const sec of order) {
    const bytes = sec === 'data' ? dataBytes : sec === 'rodata' ? rodataBytes : bssBytes;
    segments.push({
      name: sec,
      start: segStart[sec],
      bytes,
      writable: sec !== 'rodata',
      executable: false,
    });
  }

  return {
    layout,
    entry,
    entrySymbol: entryName,
    segments,
    heapStart,
    text: { start: TEXT_START, bytes: textBytes },
    lines,
    symbols: { globals, locals },
    breakpointsFromEbreak,
    diagnostics,
    files: files.map((o) => o.file),
  };
}

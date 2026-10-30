/**
 * Breakpoint gutter and current-pc line highlight. Both are driven from outside by effects
 * (`setBreakpointLines`, `setPcLine`) so the React side can push updates per simulator tick
 * without reconfiguring the editor.
 */
import { type Extension, type Range, RangeSet, StateEffect, StateField } from '@codemirror/state';
import { Decoration, type DecorationSet, EditorView, GutterMarker, gutter } from '@codemirror/view';
import type { Program } from '@jupitersim/link';

export interface BreakpointLines {
  /** Lines with a breakpoint set in the simulator. */
  active: ReadonlySet<number>;
  /** Lines the user clicked before the program was assembled (or that have no instruction). */
  pending: ReadonlySet<number>;
}

export const setBreakpointLines = StateEffect.define<BreakpointLines>();
export const setPcLine = StateEffect.define<number | null>();

class BreakpointMarker extends GutterMarker {
  constructor(private readonly pending: boolean) {
    super();
  }
  override eq(other: BreakpointMarker): boolean {
    return other.pending === this.pending;
  }
  override toDOM(): Node {
    const dot = document.createElement('span');
    dot.className = this.pending ? 'cm-breakpoint cm-breakpoint-pending' : 'cm-breakpoint';
    dot.title = this.pending ? 'Pending breakpoint (no instruction yet)' : 'Breakpoint';
    return dot;
  }
}

const activeMarker = new BreakpointMarker(false);
const pendingMarker = new BreakpointMarker(true);

function buildMarkers(
  view: { doc: { lines: number; line(n: number): { from: number } } },
  bp: BreakpointLines,
) {
  const ranges: Range<GutterMarker>[] = [];
  const lines = new Set<number>([...bp.active, ...bp.pending]);
  for (const n of [...lines].sort((a, b) => a - b)) {
    if (n < 1 || n > view.doc.lines) continue;
    const marker = bp.active.has(n) ? activeMarker : pendingMarker;
    ranges.push(marker.range(view.doc.line(n).from));
  }
  return RangeSet.of(ranges, true);
}

export const breakpointField = StateField.define<RangeSet<GutterMarker>>({
  create: () => RangeSet.empty,
  update(set, tr) {
    let next = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setBreakpointLines)) next = buildMarkers(tr.state, e.value);
    }
    return next;
  },
});

const pcLineDeco = Decoration.line({ class: 'cm-pc-line' });

export const pcLineField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(set, tr) {
    let next = set.map(tr.changes);
    for (const e of tr.effects) {
      if (e.is(setPcLine)) {
        const n = e.value;
        next =
          n === null || n < 1 || n > tr.state.doc.lines
            ? Decoration.none
            : Decoration.set([pcLineDeco.range(tr.state.doc.line(n).from)]);
      }
    }
    return next;
  },
  provide: (f) => EditorView.decorations.from(f),
});

const breakpointTheme = EditorView.baseTheme({
  '.cm-breakpoint-gutter .cm-gutterElement': {
    width: '14px',
    cursor: 'pointer',
    display: 'flex',
    alignItems: 'center',
    justifyContent: 'center',
  },
  '.cm-breakpoint': {
    display: 'inline-block',
    width: '9px',
    height: '9px',
    borderRadius: '9999px',
    backgroundColor: 'var(--breakpoint)',
  },
  '.cm-breakpoint-pending': {
    backgroundColor: 'transparent',
    boxShadow: 'inset 0 0 0 1.5px var(--breakpoint)',
  },
  '.cm-pc-line': {
    backgroundColor: 'color-mix(in oklch, var(--pc) 22%, transparent)',
    boxShadow: 'inset 3px 0 0 var(--pc)',
  },
});

/** Gutter whose clicks report the 1-based line number. */
export function breakpointGutter(onToggle: (line: number) => void): Extension {
  return [
    breakpointField,
    pcLineField,
    breakpointTheme,
    gutter({
      class: 'cm-breakpoint-gutter',
      markers: (v) => v.state.field(breakpointField),
      initialSpacer: () => activeMarker,
      domEventHandlers: {
        mousedown(view, line, event) {
          if ((event as MouseEvent).button !== 0) return false;
          onToggle(view.state.doc.lineAt(line.from).number);
          return true;
        },
      },
    }),
  ];
}

// ---- program <-> line mapping ----------------------------------------------------------------

/** First instruction address on each line of `file` (lines are 1-based). */
export function lineToPcMap(program: Program | null, file: string): Map<number, number> {
  const out = new Map<number, number>();
  if (program === null) return out;
  for (const [pc, l] of program.lines) {
    if (l.file !== file) continue;
    const line = l.span.line;
    const prev = out.get(line);
    if (prev === undefined || pc < prev) out.set(line, pc);
  }
  return out;
}

/** Source line of `pc` in `file`, or null if it belongs elsewhere. */
export function pcToLine(program: Program | null, pc: number, file: string): number | null {
  const l = program?.lines.get(pc);
  return l !== undefined && l.file === file ? l.span.line : null;
}

/** Lines of `file` with a breakpoint among `breakpoints` (addresses). */
export function breakpointLines(
  program: Program | null,
  breakpoints: ReadonlySet<number>,
  file: string,
): Set<number> {
  const out = new Set<number>();
  if (program === null) return out;
  for (const pc of breakpoints) {
    const line = pcToLine(program, pc, file);
    if (line !== null) out.add(line);
  }
  return out;
}

/** Breakpoints clicked while no program (or no instruction on that line) was available. */
const pendingBreakpoints = new Map<string, Set<number>>();

export function getPendingBreakpoints(file: string): Set<number> {
  let s = pendingBreakpoints.get(file);
  if (s === undefined) {
    s = new Set();
    pendingBreakpoints.set(file, s);
  }
  return s;
}

export function togglePendingBreakpoint(file: string, line: number): void {
  const s = getPendingBreakpoints(file);
  if (s.has(line)) s.delete(line);
  else s.add(line);
}

export function clearPendingBreakpoints(file: string): void {
  pendingBreakpoints.delete(file);
}

/**
 * Resolve pending lines against a freshly assembled program: returns the addresses to toggle
 * and removes those lines from the pending set.
 */
export function takePendingBreakpoints(program: Program, file: string): number[] {
  const s = pendingBreakpoints.get(file);
  if (s === undefined || s.size === 0) return [];
  const map = lineToPcMap(program, file);
  const pcs: number[] = [];
  for (const line of [...s]) {
    const pc = map.get(line);
    if (pc !== undefined) {
      pcs.push(pc);
      s.delete(line);
    }
  }
  return pcs;
}

const appliedPrograms = new WeakMap<Program, Set<string>>();

/**
 * Like `takePendingBreakpoints`, but only once per (program, file) pair so the caller can
 * invoke it on every tick without re-toggling.
 */
export function applyPendingBreakpoints(program: Program, file: string): number[] {
  let files = appliedPrograms.get(program);
  if (files === undefined) {
    files = new Set();
    appliedPrograms.set(program, files);
  }
  if (files.has(file)) return [];
  files.add(file);
  return takePendingBreakpoints(program, file);
}

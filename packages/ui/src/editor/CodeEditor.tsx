/**
 * CodeMirror wrapper for one tab. A single `EditorView` is reused across tabs; each tab keeps
 * its own `EditorState` (undo history, selection) and scroll position in a module-level cache
 * so switching back restores where the user was.
 */
import {
  autocompletion,
  closeBrackets,
  closeBracketsKeymap,
  completionKeymap,
} from '@codemirror/autocomplete';
import {
  defaultKeymap,
  history,
  historyKeymap,
  indentWithTab,
  toggleComment,
} from '@codemirror/commands';
import { bracketMatching, indentOnInput, indentUnit } from '@codemirror/language';
import { forceLinting, lintGutter, lintKeymap } from '@codemirror/lint';
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from '@codemirror/search';
import { Compartment, EditorState, type Extension, type StateEffect } from '@codemirror/state';
import {
  crosshairCursor,
  drawSelection,
  dropCursor,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  rectangularSelection,
} from '@codemirror/view';
import { useEffect, useRef } from 'react';
import { useClient } from '../app/context.ts';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import { useSimTick } from '../hooks/useSim.ts';
import type { Settings } from '../platform/types.ts';
import { useSettings } from '../stores/settings.ts';
import { useUi } from '../stores/ui.ts';
import { type Tab, useWorkspace } from '../stores/workspace.ts';
import {
  applyPendingBreakpoints,
  breakpointGutter,
  breakpointLines,
  getPendingBreakpoints,
  lineToPcMap,
  pcToLine,
  setBreakpointLines,
  setPcLine,
} from './breakpoints.ts';
import { riscvCompletions } from './completion.ts';
import { riscvHover } from './hover.ts';
import { riscvLinter } from './lint.ts';
import { riscvLanguage } from './riscv-language.ts';

export interface CodeEditorProps {
  tab: Tab;
  settings: Settings['editor'];
  onChange: (text: string) => void;
}

interface CachedState {
  state: EditorState;
  scroll: StateEffect<unknown> | null;
}

const stateCache = new Map<string, CachedState>();

/** Drop cached editor state for tabs that no longer exist. */
export function disposeEditorStates(keep: ReadonlySet<string>): void {
  for (const id of [...stateCache.keys()]) if (!keep.has(id)) stateCache.delete(id);
}

export function hasCachedEditorState(id: string): boolean {
  return stateCache.has(id);
}

const tabSizeComp = new Compartment();
const fontComp = new Compartment();
const wrapComp = new Compartment();
const themeComp = new Compartment();

function appTheme(dark: boolean): Extension {
  const subtle = (v: string, pct: number) => `color-mix(in oklch, var(${v}) ${pct}%, transparent)`;
  return EditorView.theme(
    {
      '&': { backgroundColor: 'transparent', color: 'var(--foreground)', height: '100%' },
      '.cm-scroller': { overflow: 'auto', lineHeight: '1.55' },
      '.cm-content': { caretColor: 'var(--foreground)', padding: '6px 0' },
      '.cm-line': { padding: '0 8px' },
      '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--foreground)' },
      '&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection':
        { backgroundColor: subtle('--primary', 20) },
      '.cm-activeLine': { backgroundColor: subtle('--accent', 40) },
      '.cm-activeLineGutter': { backgroundColor: subtle('--accent', 40) },
      '.cm-gutters': {
        backgroundColor: 'var(--sidebar)',
        color: 'var(--muted-foreground)',
        borderRight: '1px solid var(--border)',
      },
      '.cm-lineNumbers .cm-gutterElement': { minWidth: '3.5ch', padding: '0 6px 0 8px' },
      '.cm-matchingBracket, &.cm-focused .cm-matchingBracket': {
        backgroundColor: subtle('--primary', 15),
        outline: '1px solid var(--border)',
      },
      '.cm-searchMatch': { backgroundColor: subtle('--changed', 45) },
      '.cm-searchMatch.cm-searchMatch-selected': { backgroundColor: subtle('--changed', 80) },
      '.cm-selectionMatch': { backgroundColor: subtle('--primary', 10) },
      // Panels (search / replace)
      '.cm-panels': { backgroundColor: 'var(--sidebar)', color: 'var(--foreground)' },
      '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--border)' },
      '.cm-panel.cm-search': {
        padding: '6px 8px',
        fontFamily: 'var(--font-sans)',
        fontSize: '12px',
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        gap: '4px',
      },
      '.cm-panel.cm-search label': { display: 'inline-flex', alignItems: 'center', gap: '4px' },
      '.cm-panel.cm-search [name=close]': { color: 'var(--muted-foreground)', fontSize: '16px' },
      '.cm-textfield': {
        backgroundColor: 'var(--background)',
        border: '1px solid var(--input)',
        borderRadius: 'calc(var(--radius) - 2px)',
        color: 'var(--foreground)',
        fontFamily: 'var(--font-mono)',
        fontSize: '12px',
        padding: '2px 6px',
      },
      '.cm-textfield:focus': { outline: '2px solid ' + subtle('--ring', 50), outlineOffset: '0' },
      '.cm-button': {
        backgroundImage: 'none',
        backgroundColor: 'var(--secondary)',
        color: 'var(--secondary-foreground)',
        border: '1px solid var(--border)',
        borderRadius: 'calc(var(--radius) - 2px)',
        padding: '2px 8px',
        cursor: 'pointer',
        fontSize: '12px',
      },
      '.cm-button:hover': { backgroundColor: 'var(--accent)', color: 'var(--accent-foreground)' },
      '.cm-button:active': { backgroundImage: 'none', backgroundColor: 'var(--accent)' },
      // Tooltips (completion, lint, hover)
      '.cm-tooltip': {
        backgroundColor: 'var(--popover)',
        color: 'var(--popover-foreground)',
        border: '1px solid var(--border)',
        borderRadius: 'calc(var(--radius) - 2px)',
        boxShadow: '0 4px 12px rgb(0 0 0 / 0.15)',
      },
      '.cm-tooltip.cm-tooltip-hover': {
        backgroundColor: 'transparent',
        border: 'none',
        boxShadow: 'none',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul': {
        fontFamily: 'var(--font-mono)',
        maxHeight: '14em',
      },
      '.cm-tooltip.cm-tooltip-autocomplete > ul > li': { padding: '2px 6px' },
      '.cm-tooltip-autocomplete ul li[aria-selected]': {
        backgroundColor: 'var(--accent)',
        color: 'var(--accent-foreground)',
      },
      '.cm-completionDetail': { color: 'var(--muted-foreground)', marginLeft: '0.75em' },
      '.cm-completionInfo': {
        fontFamily: 'var(--font-sans)',
        fontSize: '12px',
        padding: '6px 8px',
        maxWidth: '24rem',
      },
      '.cm-tooltip-lint': { fontFamily: 'var(--font-sans)', fontSize: '12px' },
      '.cm-diagnostic': { padding: '4px 8px', whiteSpace: 'pre-wrap' },
      '.cm-diagnostic-error': { borderLeftColor: 'var(--destructive)' },
      '.cm-diagnostic-warning': { borderLeftColor: 'var(--changed)' },
      '.cm-lintRange-error': {
        backgroundImage: 'none',
        textDecoration: 'underline wavy var(--destructive)',
        textUnderlineOffset: '3px',
      },
      '.cm-lintRange-warning': {
        backgroundImage: 'none',
        textDecoration: 'underline wavy var(--changed)',
        textUnderlineOffset: '3px',
      },
      '.cm-gutter-lint .cm-gutterElement': { padding: '0 2px' },
    },
    { dark },
  );
}

function fontTheme(size: number): Extension {
  return EditorView.theme({
    '&': { fontSize: `${size}px` },
    '.cm-content, .cm-gutters': { fontFamily: 'var(--font-mono)' },
  });
}

function buildState(
  tab: Tab,
  settings: Settings['editor'],
  dark: boolean,
  onToggleBreakpoint: (line: number) => void,
): EditorState {
  return EditorState.create({
    doc: tab.text,
    extensions: [
      lineNumbers(),
      breakpointGutter(onToggleBreakpoint),
      lintGutter(),
      highlightActiveLineGutter(),
      highlightActiveLine(),
      history(),
      drawSelection(),
      dropCursor(),
      rectangularSelection(),
      crosshairCursor(),
      bracketMatching(),
      closeBrackets(),
      indentOnInput(),
      highlightSelectionMatches(),
      search({ top: true }),
      autocompletion({ override: [riscvCompletions], activateOnTyping: true, icons: false }),
      riscvHover,
      riscvLinter(tab.id),
      riscvLanguage(),
      keymap.of([
        { key: 'Mod-/', run: toggleComment },
        ...closeBracketsKeymap,
        ...defaultKeymap,
        ...historyKeymap,
        ...searchKeymap,
        ...completionKeymap,
        ...lintKeymap,
        indentWithTab,
      ]),
      tabSizeComp.of([
        EditorState.tabSize.of(settings.tabSize),
        indentUnit.of(' '.repeat(settings.tabSize)),
      ]),
      fontComp.of(fontTheme(settings.fontSize)),
      wrapComp.of(settings.lineWrapping ? EditorView.lineWrapping : []),
      themeComp.of(appTheme(dark)),
    ],
  });
}

export function CodeEditor({ tab, settings, onChange }: CodeEditorProps) {
  const client = useClient();
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const tabIdRef = useRef(tab.id);
  tabIdRef.current = tab.id;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const clientRef = useRef<SimulatorClient>(client);
  clientRef.current = client;
  const lineMapRef = useRef<{ program: unknown; map: Map<number, number> } | null>(null);
  const dark = useUi((s) => s.dark);
  const uiView = useUi((s) => s.view);

  const lineMap = (): Map<number, number> => {
    const program = clientRef.current.program;
    const cached = lineMapRef.current;
    if (cached !== null && cached.program === program) return cached.map;
    const map = lineToPcMap(program, tabIdRef.current);
    lineMapRef.current = { program, map };
    return map;
  };

  /** Push breakpoint and pc decorations into the view (no-op when nothing changed). */
  const syncSimState = (view: EditorView, scrollToPc: boolean) => {
    const c = clientRef.current;
    const file = tabIdRef.current;
    const program = c.program;
    if (program !== null) {
      for (const pc of applyPendingBreakpoints(program, file)) void c.toggleBreakpoint(pc);
    }
    const active = breakpointLines(program, c.breakpoints, file);
    const pending = getPendingBreakpoints(file);
    const pcLine = program !== null ? pcToLine(program, c.pc, file) : null;
    const effects: StateEffect<unknown>[] = [
      setBreakpointLines.of({ active, pending: new Set(pending) }),
      setPcLine.of(pcLine),
    ];
    if (scrollToPc && pcLine !== null && pcLine <= view.state.doc.lines) {
      effects.push(
        EditorView.scrollIntoView(view.state.doc.line(pcLine).from, { y: 'nearest', yMargin: 40 }),
      );
    }
    view.dispatch({ effects });
  };
  const syncRef = useRef(syncSimState);
  syncRef.current = syncSimState;

  const onToggleBreakpoint = (line: number) => {
    const c = clientRef.current;
    const pc = c.program !== null ? lineMap().get(line) : undefined;
    const file = tabIdRef.current;
    const pending = getPendingBreakpoints(file);
    if (pc !== undefined && !pending.has(line)) void c.toggleBreakpoint(pc);
    else {
      if (pending.has(line)) pending.delete(line);
      else pending.add(line);
      const view = viewRef.current;
      if (view) syncRef.current(view, false);
    }
  };
  const toggleRef = useRef(onToggleBreakpoint);
  toggleRef.current = onToggleBreakpoint;

  // Create the view once.
  useEffect(() => {
    const host = hostRef.current;
    if (host === null) return;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({ doc: '' }),
      dispatchTransactions(trs, v) {
        v.update(trs);
        for (const tr of trs) {
          if (tr.docChanged) {
            onChangeRef.current(v.state.doc.toString());
            break;
          }
        }
      },
    });
    viewRef.current = view;
    return () => {
      stateCache.set(tabIdRef.current, { state: view.state, scroll: view.scrollSnapshot() });
      view.destroy();
      viewRef.current = null;
    };
  }, []);

  // Swap state when the tab changes (restoring the cached state if there is one).
  const prevTabRef = useRef<string | null>(null);
  const tabId = tab.id;
  useEffect(() => {
    const view = viewRef.current;
    if (view === null) return;
    const prev = prevTabRef.current;
    if (prev === tabId) return;
    if (prev !== null) stateCache.set(prev, { state: view.state, scroll: view.scrollSnapshot() });
    prevTabRef.current = tabId;
    const current = useSettings.getState().settings.editor;
    const isDark = useUi.getState().dark;
    const cached = stateCache.get(tabId);
    const text = tabRef.current.text;
    if (cached !== undefined) {
      view.setState(cached.state);
      const effects: StateEffect<unknown>[] = [
        tabSizeComp.reconfigure([
          EditorState.tabSize.of(current.tabSize),
          indentUnit.of(' '.repeat(current.tabSize)),
        ]),
        fontComp.reconfigure(fontTheme(current.fontSize)),
        wrapComp.reconfigure(current.lineWrapping ? EditorView.lineWrapping : []),
        themeComp.reconfigure(appTheme(isDark)),
      ];
      if (cached.scroll !== null) effects.push(cached.scroll);
      view.dispatch({ effects });
      // The buffer may have changed while this tab was inactive (e.g. loaded from an example).
      if (view.state.doc.toString() !== text) {
        view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
      }
    } else {
      view.setState(buildState(tabRef.current, current, isDark, (line) => toggleRef.current(line)));
    }
    lineMapRef.current = null;
    syncRef.current(view, true);
  }, [tabId]);

  // External text changes (store updated by something other than this editor).
  useEffect(() => {
    const view = viewRef.current;
    if (view === null || prevTabRef.current !== tab.id) return;
    if (view.state.doc.toString() !== tab.text) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: tab.text } });
    }
  }, [tab.text, tab.id]);

  // Settings and theme.
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: tabSizeComp.reconfigure([
        EditorState.tabSize.of(settings.tabSize),
        indentUnit.of(' '.repeat(settings.tabSize)),
      ]),
    });
  }, [settings.tabSize]);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: fontComp.reconfigure(fontTheme(settings.fontSize)) });
  }, [settings.fontSize]);
  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapComp.reconfigure(settings.lineWrapping ? EditorView.lineWrapping : []),
    });
  }, [settings.lineWrapping]);
  useEffect(() => {
    viewRef.current?.dispatch({ effects: themeComp.reconfigure(appTheme(dark)) });
  }, [dark]);

  // Re-lint when assembler options change.
  const lintKey = useSettings(
    (s) =>
      `${s.settings.permitPseudos}|${s.settings.strictWarnings}|${s.settings.rvc}|${s.settings.startLabel}`,
  );
  useEffect(() => {
    void lintKey;
    const view = viewRef.current;
    if (view !== null) forceLinting(view);
  }, [lintKey]);

  // Simulator state: breakpoints and the pc line, once per tick.
  const tick = useSimTick(client);
  const lastPcRef = useRef<number | null>(null);
  useEffect(() => {
    const view = viewRef.current;
    if (view === null) return;
    void tick;
    const pc = clientRef.current.pc;
    const moved = pc !== lastPcRef.current;
    lastPcRef.current = pc;
    syncRef.current(view, moved && uiView === 'editor');
  }, [tick, uiView]);

  // Find / replace requests from the actions layer.
  useEffect(() => {
    const onEvent = (e: Event) => {
      const view = viewRef.current;
      if (view === null) return;
      const detail = (e as CustomEvent<'find' | 'replace'>).detail;
      openSearchPanel(view);
      if (detail === 'replace') {
        const field = view.dom.querySelector<HTMLInputElement>('.cm-search [name=replace]');
        field?.focus();
        field?.select();
      }
    };
    document.addEventListener('jupiter:editor', onEvent);
    return () => document.removeEventListener('jupiter:editor', onEvent);
  }, []);

  // Jump requests (problems panel, inspector).
  const jump = useWorkspace((s) => s.pendingJump);
  useEffect(() => {
    const view = viewRef.current;
    if (jump === null || view === null || jump.file !== tab.id) return;
    const lineNo = Math.min(Math.max(jump.line, 1), view.state.doc.lines);
    const line = view.state.doc.line(lineNo);
    const pos = Math.min(line.from + Math.max((jump.col ?? 1) - 1, 0), line.to);
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: 'center' }),
    });
    view.focus();
    useWorkspace.getState().clearJump();
  }, [jump, tab.id]);

  return <div ref={hostRef} className="h-full min-h-0 select-text [&_.cm-editor]:h-full" />;
}

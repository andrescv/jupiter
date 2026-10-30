/**
 * Bundled example programs. The sources live in `examples/` at the repository root and are
 * inlined at build time through Vite's `?raw` imports (explicit paths: a glob outside the
 * package root is not reliably resolved).
 */
import arrays from '../../../../../examples/arrays.s?raw';
import fibonacci from '../../../../../examples/fibonacci.s?raw';
import float from '../../../../../examples/float.s?raw';
import functions from '../../../../../examples/functions.s?raw';
import hello from '../../../../../examples/hello.s?raw';
import index from '../../../../../examples/index.json';
import loopsSum from '../../../../../examples/loops_sum.s?raw';
import strings from '../../../../../examples/strings.s?raw';
import { useUi } from '../../stores/ui.ts';
import { useWorkspace } from '../../stores/workspace.ts';

export interface Example {
  file: string;
  title: string;
  topic: string;
  /** 1 (intro) to 3 (advanced). */
  difficulty: number;
  description: string;
  text: string;
}

const SOURCES: Record<string, string> = {
  'hello.s': hello,
  'loops_sum.s': loopsSum,
  'arrays.s': arrays,
  'strings.s': strings,
  'functions.s': functions,
  'fibonacci.s': fibonacci,
  'float.s': float,
};

export const EXAMPLES: readonly Example[] = index.flatMap((e) => {
  const text = SOURCES[e.file];
  return text === undefined ? [] : [{ ...e, text }];
});

/** Open an example in a new untitled tab and show the editor. */
export function openExample(example: Example): void {
  const ws = useWorkspace.getState();
  const tab = ws.newFile();
  ws.setText(tab.id, example.text);
  useUi.getState().set({ view: 'editor' });
}

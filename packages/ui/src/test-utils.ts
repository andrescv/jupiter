/** Test helpers: a fake Platform and an in-process Worker that runs the real simulator core. */
import { WorkerMain } from '@jupitersim/worker';
import { DEFAULT_SETTINGS, type Entry, type Platform, type Settings } from './platform/types.ts';

/** A Worker-compatible object that routes messages to a WorkerMain on the same thread. */
export class InProcessWorker {
  onmessage: ((e: { data: unknown }) => void) | null = null;
  private readonly main: WorkerMain;
  constructor() {
    const workerSide = {
      postMessage: (m: unknown) => queueMicrotask(() => this.onmessage?.({ data: m })),
      onmessage: null as ((e: { data: unknown }) => void) | null,
    };
    this.main = new WorkerMain(workerSide, (fn) => queueMicrotask(fn));
    this.uiSide = workerSide;
  }
  private readonly uiSide: { onmessage: ((e: { data: unknown }) => void) | null };
  postMessage(m: unknown): void {
    queueMicrotask(() => this.uiSide.onmessage?.({ data: m }));
  }
  terminate(): void {}
  addEventListener(): void {}
  removeEventListener(): void {}
}

export function fakePlatform(
  overrides: Partial<Settings> = {},
): Platform & { files: Map<string, string> } {
  const files = new Map<string, string>();
  const tree: Entry[] = [];
  return {
    files,
    app: {
      kind: 'web',
      version: 'test',
      platform: 'linux',
      onOpenFiles: () => () => {},
      setTitle: () => {},
      setEdited: () => {},
      openExternal: () => {},
      ready: () => {},
    },
    fs: {
      readText: async (id) => files.get(id) ?? '',
      writeText: async (id, text) => void files.set(id, text),
      readDir: async () => tree,
      create: async (dir, name) => {
        files.set(`${dir}/${name}`, '');
        return `${dir}/${name}`;
      },
      mkdir: async (dir, name) => `${dir}/${name}`,
      rename: async (id) => id,
      remove: async (id) => void files.delete(id),
      nameOf: (id) => id.split('/').pop() ?? id,
    },
    dialogs: {
      openFiles: async () => [],
      openFolder: async () => null,
      saveFile: async (name, text) => {
        files.set(name, text);
        return name;
      },
      confirm: async () => 0,
    },
    settings: { load: async () => ({ ...DEFAULT_SETTINGS, ...overrides }), save: async () => {} },
    theme: { systemDark: () => false, onSystemChange: () => () => {} },
    createWorker: () => new InProcessWorker() as unknown as Worker,
  };
}

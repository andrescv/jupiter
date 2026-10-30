/**
 * Browser platform adapter: File System Access API when available (handles persisted in
 * IndexedDB), otherwise an in-memory file system with download/upload fallbacks.
 */
import type { Entry, Platform, Settings } from '@jupitersim/ui';
import SimWorker from '@jupitersim/ui/worker?worker';
import { get as idbGet, set as idbSet } from 'idb-keyval';

type FileHandle = FileSystemFileHandle;
type DirHandle = FileSystemDirectoryHandle;

const hasFSA =
  typeof window !== 'undefined' &&
  'showOpenFilePicker' in window &&
  'showDirectoryPicker' in window;

/** Handles live here; ids are `fsa:<n>` for picked handles, `mem:<path>` for the memory fs. */
const handles = new Map<string, FileHandle | DirHandle>();
const memory = new Map<string, string>();
let nextId = 1;

function register(h: FileHandle | DirHandle): string {
  for (const [id, existing] of handles) if (existing === h) return id;
  const id = `fsa:${nextId++}`;
  handles.set(id, h);
  return id;
}

async function listDir(dir: DirHandle, base: string): Promise<Entry[]> {
  const out: Entry[] = [];
  for await (const [name, h] of dir.entries()) {
    if (name.startsWith('.')) continue;
    const id = register(h);
    if (h.kind === 'directory')
      out.push({
        id,
        name,
        kind: 'dir',
        children: await listDir(h as DirHandle, `${base}/${name}`),
      });
    else out.push({ id, name, kind: 'file' });
  }
  out.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1,
  );
  return out;
}

async function ensurePermission(
  h: FileHandle | DirHandle,
  mode: 'read' | 'readwrite',
): Promise<boolean> {
  const q = await h.queryPermission({ mode });
  if (q === 'granted') return true;
  return (await h.requestPermission({ mode })) === 'granted';
}

function download(name: string, text: string): void {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

export function createWebPlatform(): Platform {
  const nameOf = (id: string): string => {
    const h = handles.get(id);
    if (h) return h.name;
    return id.replace(/^mem:/, '').split('/').pop() ?? id;
  };
  return {
    app: {
      kind: 'web',
      version: __APP_VERSION__,
      platform: 'web',
      onOpenFiles: () => () => {},
      setTitle: (t) => {
        document.title = t;
      },
      setEdited: () => {},
      openExternal: (url) => window.open(url, '_blank', 'noopener'),
      ready: () => {},
    },
    fs: {
      async readText(id) {
        const h = handles.get(id);
        if (h && h.kind === 'file') {
          await ensurePermission(h, 'read');
          return (await (h as FileHandle).getFile()).text();
        }
        return memory.get(id) ?? '';
      },
      async writeText(id, text) {
        const h = handles.get(id);
        if (h && h.kind === 'file') {
          await ensurePermission(h, 'readwrite');
          const w = await (h as FileHandle).createWritable();
          await w.write(text);
          await w.close();
          return;
        }
        memory.set(id, text);
      },
      async readDir(id) {
        const h = handles.get(id);
        if (h && h.kind === 'directory') {
          await ensurePermission(h, 'read');
          return listDir(h as DirHandle, '');
        }
        return [...memory.keys()]
          .filter((k) => k.startsWith(`${id}/`))
          .map((k) => ({ id: k, name: nameOf(k), kind: 'file' as const }));
      },
      async create(dir, name) {
        const h = handles.get(dir);
        if (h && h.kind === 'directory') {
          const f = await (h as DirHandle).getFileHandle(name, { create: true });
          return register(f);
        }
        const id = `${dir}/${name}`;
        memory.set(id, '');
        return id;
      },
      async mkdir(dir, name) {
        const h = handles.get(dir);
        if (h && h.kind === 'directory')
          return register(await (h as DirHandle).getDirectoryHandle(name, { create: true }));
        return `${dir}/${name}`;
      },
      async rename(id, newName) {
        const h = handles.get(id) as
          | (FileHandle & { move?: (n: string) => Promise<void> })
          | undefined;
        if (h?.move) {
          await h.move(newName);
          return id;
        }
        const text = memory.get(id) ?? '';
        memory.delete(id);
        const nid = `${id.split('/').slice(0, -1).join('/')}/${newName}`;
        memory.set(nid, text);
        return nid;
      },
      async remove(id) {
        const h = handles.get(id) as (FileHandle & { remove?: () => Promise<void> }) | undefined;
        if (h?.remove) await h.remove();
        handles.delete(id);
        memory.delete(id);
      },
      nameOf,
    },
    dialogs: {
      async openFiles() {
        if (hasFSA) {
          try {
            const hs = await window.showOpenFilePicker({
              multiple: true,
              types: [
                { description: 'RISC-V assembly', accept: { 'text/x-asm': ['.s', '.asm', '.S'] } },
              ],
            });
            return hs.map(register);
          } catch {
            return [];
          }
        }
        return new Promise((resolve) => {
          const input = document.createElement('input');
          input.type = 'file';
          input.multiple = true;
          input.accept = '.s,.asm,.S';
          input.onchange = async () => {
            const ids: string[] = [];
            for (const f of input.files ?? []) {
              const id = `mem:${f.name}`;
              memory.set(id, await f.text());
              ids.push(id);
            }
            resolve(ids);
          };
          input.click();
        });
      },
      async openFolder() {
        if (!hasFSA) return null;
        try {
          const h = await window.showDirectoryPicker({ mode: 'readwrite' });
          const id = register(h);
          await idbSet('jupiter:lastFolder', h);
          return id;
        } catch {
          return null;
        }
      },
      async saveFile(suggested, text) {
        if (hasFSA) {
          try {
            const h = await window.showSaveFilePicker({
              suggestedName: suggested,
              types: [{ description: 'RISC-V assembly', accept: { 'text/x-asm': ['.s'] } }],
            });
            const w = await h.createWritable();
            await w.write(text);
            await w.close();
            return register(h);
          } catch {
            return null;
          }
        }
        download(suggested, text);
        const id = `mem:${suggested}`;
        memory.set(id, text);
        return id;
      },
      async confirm(opts) {
        // Browser dialogs are limited: OK = first button, Cancel = cancelId (or last).
        const ok = window.confirm(
          `${opts.title}\n\n${opts.message}\n\nOK = ${opts.buttons[0]}, Cancel = ${opts.buttons[opts.cancelId ?? opts.buttons.length - 1]}`,
        );
        return ok ? 0 : (opts.cancelId ?? opts.buttons.length - 1);
      },
    },
    settings: {
      async load() {
        try {
          const s = localStorage.getItem('jupiter:settings');
          const parsed = s ? (JSON.parse(s) as Partial<Settings>) : {};
          // Restore the last folder handle if the browser still grants access.
          const h = await idbGet<DirHandle>('jupiter:lastFolder');
          if (h && (await h.queryPermission({ mode: 'readwrite' })) === 'granted')
            parsed.lastFolder = register(h);
          else parsed.lastFolder = null;
          return parsed;
        } catch {
          return {};
        }
      },
      async save(s) {
        try {
          localStorage.setItem('jupiter:settings', JSON.stringify({ ...s, lastFolder: null }));
        } catch {
          /* private mode */
        }
      },
    },
    theme: {
      systemDark: () => window.matchMedia('(prefers-color-scheme: dark)').matches,
      onSystemChange: (cb) => {
        const mq = window.matchMedia('(prefers-color-scheme: dark)');
        const h = (e: MediaQueryListEvent) => cb(e.matches);
        mq.addEventListener('change', h);
        return () => mq.removeEventListener('change', h);
      },
    },
    createWorker: () => new SimWorker(),
  };
}

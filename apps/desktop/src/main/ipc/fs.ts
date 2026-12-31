import { type FSWatcher, watch } from 'node:fs';
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve, sep } from 'node:path';
import type { DirEntry } from '@shared/ipc';
import { BrowserWindow, ipcMain } from 'electron';

/** Paths the renderer may touch: folders it opened and files returned by dialogs. */
const allowed = new Set<string>();

export function allowPath(p: string): void {
  allowed.add(resolve(p));
}

export function assertAllowed(p: string): string {
  const r = resolve(p);
  for (const a of allowed) if (r === a || r.startsWith(a + sep)) return r;
  throw new Error(`access to ${p} is not permitted`);
}

async function listDir(dir: string): Promise<DirEntry[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const out: DirEntry[] = [];
  // Sibling folders are read in parallel.
  await Promise.all(
    entries.map(async (e) => {
      if (e.name.startsWith('.') || e.name === 'node_modules') return;
      const id = join(dir, e.name);
      if (e.isDirectory()) out.push({ id, name: e.name, kind: 'dir', children: await listDir(id) });
      else if (e.isFile()) out.push({ id, name: e.name, kind: 'file' });
    }),
  );
  out.sort((a, b) =>
    a.kind === b.kind ? a.name.localeCompare(b.name) : a.kind === 'dir' ? -1 : 1,
  );
  return out;
}

const watchers = new Map<string, FSWatcher>();

export function registerFsIpc(): void {
  ipcMain.handle('fs:readText', (_e, id: string) => readFile(assertAllowed(id), 'utf8'));
  ipcMain.handle('fs:writeText', async (_e, id: string, text: string) => {
    const p = assertAllowed(id);
    const tmp = `${p}.jupiter-tmp`;
    await writeFile(tmp, text, 'utf8');
    await rename(tmp, p);
  });
  ipcMain.handle('fs:readDir', (_e, id: string) => listDir(assertAllowed(id)));
  ipcMain.handle('fs:create', async (_e, dir: string, name: string) => {
    const p = join(assertAllowed(dir), basename(name));
    await writeFile(p, '', { flag: 'wx' });
    return p;
  });
  ipcMain.handle('fs:mkdir', async (_e, dir: string, name: string) => {
    const p = join(assertAllowed(dir), basename(name));
    await mkdir(p);
    return p;
  });
  ipcMain.handle('fs:rename', async (_e, id: string, newName: string) => {
    const p = assertAllowed(id);
    const np = join(dirname(p), basename(newName));
    await rename(p, np);
    return np;
  });
  ipcMain.handle('fs:remove', async (_e, id: string) => {
    const p = assertAllowed(id);
    const s = await stat(p);
    await rm(p, { recursive: s.isDirectory() });
  });
  ipcMain.handle('fs:watch', (e, id: string) => {
    const p = assertAllowed(id);
    if (watchers.has(p)) return;
    const win = BrowserWindow.fromWebContents(e.sender);
    try {
      const w = watch(p, { recursive: true }, (kind, filename) => {
        if (!filename || win?.isDestroyed()) return;
        win?.webContents.send('fs:changed', {
          kind: kind === 'rename' ? 'created' : 'changed',
          id: join(p, filename.toString()),
        });
      });
      watchers.set(p, w);
    } catch {
      /* recursive watch unsupported: ignore */
    }
  });
  ipcMain.handle('fs:unwatch', (_e, id: string) => {
    const p = resolve(id);
    watchers.get(p)?.close();
    watchers.delete(p);
  });
}

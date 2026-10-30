/** Platform adapter backed by the preload bridge. */
import type { Entry, Platform, Settings, ThemePref } from '@jupitersim/ui';
import SimWorker from '@jupitersim/ui/worker?worker';
import type { DirEntry } from '@shared/ipc';

function toEntry(e: DirEntry): Entry {
  const out: Entry = { id: e.id, name: e.name, kind: e.kind };
  if (e.children) out.children = e.children.map(toEntry);
  return out;
}

export async function createElectronPlatform(): Promise<Platform> {
  const b = window.jupiter;
  const info = await b.invoke('app:info');
  const sep = info.platform === 'win32' ? '\\' : '/';
  const watchers = new Map<
    string,
    Set<(ev: { kind: 'changed' | 'created' | 'removed'; id: string }) => void>
  >();
  b.on('fs:changed', (ev) => {
    for (const [dir, cbs] of watchers) if (ev.id.startsWith(dir)) for (const cb of cbs) cb(ev);
  });
  return {
    app: {
      kind: 'electron',
      version: info.version,
      platform: info.platform === 'darwin' || info.platform === 'win32' ? info.platform : 'linux',
      onOpenFiles: (cb) => {
        const off = b.on('app:openFiles', cb);
        if (info.argvFiles.length) queueMicrotask(() => cb(info.argvFiles));
        return off;
      },
      onMenuAction: (cb) => b.on('menu:action', cb),
      setMenuState: (s) => void b.invoke('menu:setState', s),
      setTitle: (t) => void b.invoke('window:setTitle', t),
      setEdited: (e) => void b.invoke('window:setEdited', e),
      openExternal: (url) => void b.invoke('app:openExternal', url),
      ready: () => void b.invoke('app:ready'),
    },
    fs: {
      readText: (id) => b.invoke('fs:readText', id),
      writeText: (id, text) => b.invoke('fs:writeText', id, text),
      readDir: async (id) => (await b.invoke('fs:readDir', id)).map(toEntry),
      create: (dir, name) => b.invoke('fs:create', dir, name),
      mkdir: (dir, name) => b.invoke('fs:mkdir', dir, name),
      rename: (id, name) => b.invoke('fs:rename', id, name),
      remove: (id) => b.invoke('fs:remove', id),
      nameOf: (id) => id.split(sep).pop() ?? id,
      watch: (id, cb) => {
        let set = watchers.get(id);
        if (!set) {
          set = new Set();
          watchers.set(id, set);
          void b.invoke('fs:watch', id);
        }
        set.add(cb);
        return () => {
          set!.delete(cb);
          if (set!.size === 0) {
            watchers.delete(id);
            void b.invoke('fs:unwatch', id);
          }
        };
      },
    },
    dialogs: {
      openFiles: () => b.invoke('dialog:openFiles'),
      openFolder: () => b.invoke('dialog:openFolder'),
      saveFile: (suggested, text) => b.invoke('dialog:saveFile', suggested, text),
      confirm: (opts) => b.invoke('dialog:confirm', opts),
    },
    settings: {
      load: () => b.invoke('settings:load'),
      save: (s: Settings) => b.invoke('settings:save', s),
    },
    theme: {
      systemDark: () => window.matchMedia('(prefers-color-scheme: dark)').matches,
      onSystemChange: (cb) => b.on('theme:changed', cb),
      apply: (pref: ThemePref) => void b.invoke('theme:apply', pref),
    },
    updater: {
      check: () => b.invoke('updater:check'),
      download: () => b.invoke('updater:download'),
      install: () => b.invoke('updater:install'),
      onStatus: (cb) => b.on('updater:status', cb),
    },
    createWorker: () => new SimWorker(),
  };
}

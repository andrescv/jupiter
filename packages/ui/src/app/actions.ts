/** Application commands: one place that the toolbar, menus, palette and shortcuts call into. */
import type { SourceFile } from '@jupitersim/asm';
import type { Ext } from '@jupitersim/isa';
import { toast } from 'sonner';
import { isSourceFile } from '@/lib/source-files';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import type { MenuAction, Platform } from '../platform/types.ts';
import { useConsole } from '../stores/console.ts';
import { useSettings } from '../stores/settings.ts';
import { useUi } from '../stores/ui.ts';
import { isDirty, useWorkspace } from '../stores/workspace.ts';

export interface ActionDef {
  id: MenuAction | string;
  title: string;
  /** Display label of the shortcut, e.g. "F5" or "Mod+S" (Mod = Cmd on macOS, Ctrl elsewhere). */
  shortcut?: string;
  group: 'File' | 'Edit' | 'Run' | 'View' | 'Help';
  run: () => void | Promise<void>;
  enabled?: () => boolean;
}

export const DOCS_URL = 'https://github.com/andrescv/jupiter#readme';
export const SPEC_URL = 'https://docs.riscv.org/reference/isa/v20260120/unpriv/unpriv-index.html';

export function createActions(platform: Platform, client: SimulatorClient): ActionDef[] {
  const ws = useWorkspace;
  const ui = useUi;
  const consoleStore = useConsole;

  const gatherSources = async (): Promise<SourceFile[] | null> => {
    const { tabs, activeTab, folder, platform: p } = ws.getState();
    const { assembleScope: scope, sourceExtensions } = useSettings.getState().settings;
    const byTab = (id: string) => tabs.find((t) => t.id === id);
    if (
      scope === 'selected' ||
      (scope === 'directory' && folder === null) ||
      (scope === 'open' && tabs.length === 0)
    ) {
      const t = activeTab ? byTab(activeTab) : undefined;
      if (!t) {
        toast.error('Open or create a file first');
        return null;
      }
      return [{ name: t.id, text: t.text }];
    }
    if (scope === 'open') return tabs.map((t) => ({ name: t.id, text: t.text }));
    // directory: every source file in the folder tree, with open-tab contents taking precedence
    if (!p || !folder) return null;
    const out: SourceFile[] = [];
    const walk = async (
      entries: { id: string; name: string; kind: string; children?: unknown }[],
    ) => {
      for (const e of entries) {
        if (e.kind === 'dir') await walk((e.children ?? []) as typeof entries);
        else if (isSourceFile(e.name, sourceExtensions)) {
          const t = byTab(e.id);
          out.push({ name: e.id, text: t ? t.text : await p.fs.readText(e.id) });
        }
      }
    };
    await walk(ws.getState().tree);
    return out;
  };

  const assemble = async (): Promise<boolean> => {
    const files = await gatherSources();
    if (files === null) return false;
    const s = useSettings.getState().settings;
    const exts: Ext[] = ['I', 'M', 'A', 'F', 'D', 'Zicsr', 'Zifencei', 'C', 'Zba', 'Zbb', 'Zbs'];
    const r = await client.assemble(
      files,
      {
        bare: !s.permitPseudos,
        strict: s.strictWarnings,
        rvc: s.rvc,
        entry: s.startLabel,
        extensions: exts,
      },
      { entry: s.startLabel, layout: s.layout },
      {
        historySize: s.historySize,
        selfModifying: s.selfModifying,
        trapMisaligned: s.trapMisaligned,
        ebreakBreakpoints: s.ebreakBreakpoints,
        cache: s.cache.enabled
          ? {
              associativity: s.cache.associativity,
              blockSize: s.cache.blockSize,
              numBlocks: s.cache.numBlocks,
              policy: s.cache.policy,
            }
          : null,
      },
    );
    ws.getState().setProblems(r.diagnostics.map((d) => ({ diagnostic: d, file: d.span.file })));
    const errors = r.diagnostics.filter((d) => d.severity === 'error').length;
    if (r.program === null) {
      toast.error(`Assembly failed with ${errors} error${errors === 1 ? '' : 's'}`);
      ui.getState().set({ bottomOpen: true, bottomTab: 'problems' });
      return false;
    }
    consoleStore.getState().clear();
    const warnings = r.diagnostics.length;
    toast.success(
      warnings ? `Assembled with ${warnings} warning${warnings === 1 ? '' : 's'}` : 'Assembled',
      { duration: 1500 },
    );
    ui.getState().set({ view: 'simulator', inspectPc: null });
    return true;
  };

  const ensureProgram = async (): Promise<boolean> => {
    if (client.program !== null && client.status !== 'halted' && client.status !== 'error')
      return true;
    if (client.program !== null && (client.status === 'halted' || client.status === 'error')) {
      await client.reset();
      consoleStore.getState().clear();
      return true;
    }
    return assemble();
  };

  const confirmDiscard = async (name: string): Promise<boolean> => {
    const i = await platform.dialogs.confirm({
      title: 'Unsaved changes',
      message: `Save changes to ${name} before closing?`,
      buttons: ['Save', "Don't Save", 'Cancel'],
      defaultId: 0,
      cancelId: 2,
    });
    return i !== 2;
  };

  const actions: ActionDef[] = [
    {
      id: 'file.new',
      title: 'New File',
      shortcut: 'Mod+N',
      group: 'File',
      run: () => void ws.getState().newFile(),
    },
    {
      id: 'file.open',
      title: 'Open File…',
      shortcut: 'Mod+O',
      group: 'File',
      run: async () => {
        for (const id of await platform.dialogs.openFiles()) await ws.getState().openFile(id);
      },
    },
    {
      id: 'file.openFolder',
      title: 'Open Folder…',
      shortcut: 'Mod+Shift+O',
      group: 'File',
      run: async () => {
        const id = await platform.dialogs.openFolder();
        if (id) {
          await ws.getState().openFolder(id);
          useSettings.getState().update({ lastFolder: id });
        }
      },
    },
    {
      id: 'file.save',
      title: 'Save',
      shortcut: 'Mod+S',
      group: 'File',
      run: async () => {
        const a = ws.getState().activeTab;
        if (a) await ws.getState().save(a);
      },
    },
    {
      id: 'file.saveAs',
      title: 'Save As…',
      shortcut: 'Mod+Shift+S',
      group: 'File',
      run: async () => {
        const a = ws.getState().activeTab;
        if (a) await ws.getState().saveAs(a);
      },
    },
    {
      id: 'file.saveAll',
      title: 'Save All',
      shortcut: 'Mod+Alt+S',
      group: 'File',
      run: () => ws.getState().saveAll(),
    },
    {
      id: 'file.closeTab',
      title: 'Close Tab',
      shortcut: 'Mod+W',
      group: 'File',
      run: async () => {
        const st = ws.getState();
        const tab = st.tabs.find((t) => t.id === st.activeTab);
        if (!tab) return;
        if (isDirty(tab)) {
          const i = await platform.dialogs.confirm({
            title: 'Unsaved changes',
            message: `Save changes to ${tab.name}?`,
            buttons: ['Save', "Don't Save", 'Cancel'],
            defaultId: 0,
            cancelId: 2,
          });
          if (i === 2) return;
          if (i === 0 && !(await st.save(tab.id))) return;
        }
        st.closeTab(tab.id);
      },
    },
    {
      id: 'file.closeFolder',
      title: 'Close Folder',
      group: 'File',
      run: () => ws.getState().closeFolder(),
      enabled: () => ws.getState().folder !== null,
    },
    {
      id: 'edit.find',
      title: 'Find',
      shortcut: 'Mod+F',
      group: 'Edit',
      run: () => {
        document.dispatchEvent(new CustomEvent('jupiter:editor', { detail: 'find' }));
      },
    },
    {
      id: 'edit.replace',
      title: 'Replace',
      shortcut: 'Mod+H',
      group: 'Edit',
      run: () => {
        document.dispatchEvent(new CustomEvent('jupiter:editor', { detail: 'replace' }));
      },
    },
    {
      id: 'run.assemble',
      title: 'Assemble',
      shortcut: 'F6',
      group: 'Run',
      run: () => void assemble(),
    },
    {
      id: 'run.run',
      title: 'Run',
      shortcut: 'F5',
      group: 'Run',
      run: async () => {
        if (client.status === 'running') return;
        if (!(await ensureProgram())) return;
        await client.run();
      },
    },
    {
      id: 'run.step',
      title: 'Step',
      shortcut: 'F10',
      group: 'Run',
      run: async () => {
        if (client.status === 'running') return;
        if (!(await ensureProgram())) return;
        await client.stepOnce();
      },
    },
    {
      id: 'run.backstep',
      title: 'Back-step',
      shortcut: 'Shift+F10',
      group: 'Run',
      run: () => client.stepBack(),
      enabled: () => client.canStepBack && client.status !== 'running',
    },
    {
      id: 'run.stop',
      title: 'Stop',
      shortcut: 'Shift+F5',
      group: 'Run',
      run: () => client.pause(),
      enabled: () => client.status === 'running',
    },
    {
      id: 'run.reset',
      title: 'Reset',
      shortcut: 'Mod+Shift+F5',
      group: 'Run',
      run: async () => {
        await client.reset();
        consoleStore.getState().clear();
      },
      enabled: () => client.program !== null,
    },
    {
      id: 'run.clearBreakpoints',
      title: 'Clear All Breakpoints',
      group: 'Run',
      run: () => client.clearBreakpoints(),
      enabled: () => client.program !== null,
    },
    {
      id: 'view.editor',
      title: 'Show Editor',
      shortcut: 'Mod+1',
      group: 'View',
      run: () => ui.getState().set({ view: 'editor' }),
    },
    {
      id: 'view.simulator',
      title: 'Show Simulator',
      shortcut: 'Mod+2',
      group: 'View',
      run: () => ui.getState().set({ view: 'simulator' }),
    },
    {
      id: 'view.console',
      title: 'Toggle Console',
      shortcut: 'Mod+`',
      group: 'View',
      run: () => ui.getState().toggle('bottomOpen'),
    },
    {
      id: 'view.sidebar',
      title: 'Toggle Sidebar',
      shortcut: 'Mod+B',
      group: 'View',
      run: () => ui.getState().toggle('sidebarOpen'),
    },
    {
      id: 'view.palette',
      title: 'Command Palette',
      shortcut: 'Mod+K',
      group: 'View',
      run: () => ui.getState().toggle('paletteOpen'),
    },
    {
      id: 'view.settings',
      title: 'Settings',
      shortcut: 'Mod+,',
      group: 'View',
      run: () => ui.getState().set({ settingsOpen: true }),
    },
    {
      id: 'view.theme.light',
      title: 'Theme: Light',
      group: 'View',
      run: () => useSettings.getState().update({ theme: 'light' }),
    },
    {
      id: 'view.theme.dark',
      title: 'Theme: Dark',
      group: 'View',
      run: () => useSettings.getState().update({ theme: 'dark' }),
    },
    {
      id: 'view.theme.system',
      title: 'Theme: System',
      group: 'View',
      run: () => useSettings.getState().update({ theme: 'system' }),
    },
    {
      id: 'help.docs',
      title: 'Documentation',
      group: 'Help',
      run: () => platform.app.openExternal(DOCS_URL),
    },
    {
      id: 'help.spec',
      title: 'RISC-V Specification',
      group: 'Help',
      run: () => platform.app.openExternal(SPEC_URL),
    },
    {
      id: 'help.about',
      title: 'About Jupiter',
      group: 'Help',
      run: () => ui.getState().set({ aboutOpen: true }),
    },
    {
      id: 'help.checkUpdates',
      title: 'Check for Updates…',
      group: 'Help',
      run: () => platform.updater?.check() ?? Promise.resolve(),
      enabled: () => platform.updater !== undefined,
    },
  ];
  void confirmDiscard;
  return actions;
}

/** Parse "Mod+Shift+F5" into a matcher against KeyboardEvent. */
export function shortcutMatches(shortcut: string, e: KeyboardEvent, isMac: boolean): boolean {
  const parts = shortcut.split('+');
  const key = parts.pop()!;
  const mods = new Set(parts.map((p) => p.toLowerCase()));
  const mod = isMac ? e.metaKey : e.ctrlKey;
  if (mods.has('mod') !== mod) return false;
  if (mods.has('shift') !== e.shiftKey) return false;
  if (mods.has('alt') !== e.altKey) return false;
  if (!isMac && mods.has('mod') && e.metaKey) return false;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (key === '`') return e.code === 'Backquote';
  if (key === ',') return e.code === 'Comma';
  return k === key.toLowerCase() || e.code === `Key${key.toUpperCase()}`;
}

export function formatShortcut(shortcut: string, isMac: boolean): string {
  return shortcut
    .replace('Mod', isMac ? '⌘' : 'Ctrl')
    .replace('Shift', isMac ? '⇧' : 'Shift')
    .replace('Alt', isMac ? '⌥' : 'Alt')
    .replace(/\+/g, isMac ? '' : '+');
}

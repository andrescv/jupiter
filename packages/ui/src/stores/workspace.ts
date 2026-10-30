import type { Diagnostic } from '@jupitersim/asm';
import { create } from 'zustand';
import type { DirId, Entry, FileId, Platform } from '../platform/types.ts';

export interface Tab {
  id: FileId;
  name: string;
  text: string;
  savedText: string;
  /** Untitled buffers have no backing file yet. */
  untitled: boolean;
}

export interface Problem {
  diagnostic: Diagnostic;
  /** Tab id the diagnostic refers to (matches the file name passed to the assembler). */
  file: string;
}

interface WorkspaceState {
  platform: Platform | null;
  folder: DirId | null;
  tree: Entry[];
  tabs: Tab[];
  activeTab: FileId | null;
  problems: Problem[];
  untitledCounter: number;
  /** Set by the editor to jump to a line in a tab. */
  pendingJump: { file: FileId; line: number; col?: number } | null;

  init(platform: Platform): void;
  openFolder(id: DirId): Promise<void>;
  closeFolder(): void;
  refreshTree(): Promise<void>;
  openFile(id: FileId): Promise<Tab>;
  newFile(): Tab;
  setText(id: FileId, text: string): void;
  closeTab(id: FileId): void;
  /** Re-key an open tab after its file was renamed/moved on disk (keeps the buffer and dirty state). */
  renameTab(oldId: FileId, newId: FileId, name: string): void;
  activate(id: FileId): void;
  save(id: FileId): Promise<boolean>;
  saveAs(id: FileId): Promise<boolean>;
  saveAll(): Promise<void>;
  setProblems(problems: Problem[]): void;
  jumpTo(file: FileId, line: number, col?: number): void;
  clearJump(): void;
}

export const useWorkspace = create<WorkspaceState>((set, get) => ({
  platform: null,
  folder: null,
  tree: [],
  tabs: [],
  activeTab: null,
  problems: [],
  untitledCounter: 0,
  pendingJump: null,

  init(platform) {
    set({ platform });
  },

  async openFolder(id) {
    set({ folder: id });
    await get().refreshTree();
  },

  closeFolder() {
    set({ folder: null, tree: [] });
  },

  async refreshTree() {
    const { platform, folder } = get();
    if (!platform || !folder) return;
    const tree = await platform.fs.readDir(folder);
    set({ tree });
  },

  async openFile(id) {
    const { platform, tabs } = get();
    const existing = tabs.find((t) => t.id === id);
    if (existing) {
      set({ activeTab: id });
      return existing;
    }
    if (!platform) throw new Error('no platform');
    const text = await platform.fs.readText(id);
    const tab: Tab = { id, name: platform.fs.nameOf(id), text, savedText: text, untitled: false };
    set({ tabs: [...get().tabs, tab], activeTab: id });
    return tab;
  },

  newFile() {
    const n = get().untitledCounter + 1;
    const id = `untitled:${n}`;
    const tab: Tab = { id, name: `untitled-${n}.s`, text: '', savedText: '', untitled: true };
    set({ tabs: [...get().tabs, tab], activeTab: id, untitledCounter: n });
    return tab;
  },

  setText(id, text) {
    set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, text } : t)) });
  },

  closeTab(id) {
    const tabs = get().tabs;
    const idx = tabs.findIndex((t) => t.id === id);
    const next = tabs.filter((t) => t.id !== id);
    let active = get().activeTab;
    if (active === id) active = next[Math.min(idx, next.length - 1)]?.id ?? null;
    set({ tabs: next, activeTab: active });
  },

  renameTab(oldId, newId, name) {
    set({
      tabs: get().tabs.map((t) =>
        t.id === oldId ? { ...t, id: newId, name, untitled: false } : t,
      ),
      activeTab: get().activeTab === oldId ? newId : get().activeTab,
    });
  },

  activate(id) {
    set({ activeTab: id });
  },

  async save(id) {
    const { platform, tabs } = get();
    const tab = tabs.find((t) => t.id === id);
    if (!platform || !tab) return false;
    if (tab.untitled) return get().saveAs(id);
    await platform.fs.writeText(tab.id, tab.text);
    set({ tabs: get().tabs.map((t) => (t.id === id ? { ...t, savedText: t.text } : t)) });
    return true;
  },

  async saveAs(id) {
    const { platform, tabs } = get();
    const tab = tabs.find((t) => t.id === id);
    if (!platform || !tab) return false;
    const newId = await platform.dialogs.saveFile(tab.name, tab.text);
    if (newId === null) return false;
    const name = platform.fs.nameOf(newId);
    set({
      tabs: get().tabs.map((t) =>
        t.id === id ? { ...t, id: newId, name, savedText: t.text, untitled: false } : t,
      ),
      activeTab: get().activeTab === id ? newId : get().activeTab,
    });
    await get().refreshTree();
    return true;
  },

  async saveAll() {
    for (const t of get().tabs) if (t.text !== t.savedText) await get().save(t.id);
  },

  setProblems(problems) {
    set({ problems });
  },

  jumpTo(file, line, col) {
    const jump = col === undefined ? { file, line } : { file, line, col };
    set({ pendingJump: jump });
  },

  clearJump() {
    set({ pendingJump: null });
  },
}));

export function isDirty(tab: Tab): boolean {
  return tab.text !== tab.savedText;
}

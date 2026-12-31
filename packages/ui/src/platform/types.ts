/**
 * Platform adapter: everything the UI needs from its host (Electron or the browser).
 * `FileId` is opaque: an absolute path on Electron, a handle key on the web.
 */

export type FileId = string;
export type DirId = string;

export interface Entry {
  id: FileId | DirId;
  name: string;
  kind: 'file' | 'dir';
  children?: Entry[];
}

export type FsEvent = { kind: 'changed' | 'created' | 'removed'; id: FileId | DirId };

export interface PlatformFs {
  readText(id: FileId): Promise<string>;
  writeText(id: FileId, text: string): Promise<void>;
  /** Recursive listing of a directory (sorted: dirs first, then files). */
  readDir(id: DirId): Promise<Entry[]>;
  /** Create an empty file inside `dir`. */
  create(dir: DirId, name: string): Promise<FileId>;
  mkdir(dir: DirId, name: string): Promise<DirId>;
  rename(id: FileId | DirId, newName: string): Promise<FileId | DirId>;
  remove(id: FileId | DirId): Promise<void>;
  /** Display name for an id (base name). */
  nameOf(id: FileId | DirId): string;
  /** Watch a directory. Optional on platforms without file watching. */
  watch?(id: DirId, cb: (ev: FsEvent) => void): () => void;
}

export interface PlatformDialogs {
  openFiles(): Promise<FileId[]>;
  openFolder(): Promise<DirId | null>;
  /** Returns the chosen file id after writing `text`, or null if cancelled. */
  saveFile(suggestedName: string, text: string): Promise<FileId | null>;
  confirm(opts: {
    title: string;
    message: string;
    buttons: string[];
    defaultId?: number;
    cancelId?: number;
  }): Promise<number>;
}

export type ThemePref = 'light' | 'dark' | 'system';

export interface Settings {
  theme: ThemePref;
  startLabel: string;
  permitPseudos: boolean;
  selfModifying: boolean;
  strictWarnings: boolean;
  rvc: boolean;
  layout: 'jupiter' | 'standard';
  assembleScope: 'selected' | 'open' | 'directory';
  /** Extensions treated as assembly sources (lowercase, with the dot). */
  sourceExtensions: string[];
  historySize: number;
  trapMisaligned: boolean;
  ebreakBreakpoints: boolean;
  cache: {
    enabled: boolean;
    associativity: number;
    blockSize: number;
    numBlocks: number;
    policy: 'LRU' | 'FIFO' | 'RAND';
  };
  editor: { tabSize: number; fontSize: number; lineWrapping: boolean; minimap: boolean };
  console: { fontSize: number };
  panels: Record<string, Record<string, number>>;
  recent: string[];
  lastFolder: string | null;
  checkUpdates: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  startLabel: '__start',
  permitPseudos: true,
  selfModifying: false,
  strictWarnings: false,
  rvc: false,
  layout: 'jupiter',
  assembleScope: 'open',
  sourceExtensions: ['.s', '.asm'],
  historySize: 2000,
  trapMisaligned: false,
  ebreakBreakpoints: true,
  cache: { enabled: false, associativity: 1, blockSize: 16, numBlocks: 4, policy: 'LRU' },
  editor: { tabSize: 2, fontSize: 13, lineWrapping: false, minimap: false },
  console: { fontSize: 13 },
  panels: {},
  recent: [],
  lastFolder: null,
  checkUpdates: true,
};

export interface PlatformSettings {
  load(): Promise<Partial<Settings>>;
  save(settings: Settings): Promise<void>;
}

export type MenuAction =
  | 'file.new'
  | 'file.open'
  | 'file.openFolder'
  | 'file.save'
  | 'file.saveAs'
  | 'file.saveAll'
  | 'file.closeTab'
  | 'file.closeFolder'
  | 'edit.find'
  | 'edit.replace'
  | 'run.assemble'
  | 'run.run'
  | 'run.step'
  | 'run.backstep'
  | 'run.stop'
  | 'run.reset'
  | 'run.clearBreakpoints'
  | 'view.editor'
  | 'view.simulator'
  | 'view.console'
  | 'view.palette'
  | 'view.settings'
  | 'view.theme.light'
  | 'view.theme.dark'
  | 'view.theme.system'
  | 'help.docs'
  | 'help.spec'
  | 'help.about'
  | 'help.checkUpdates';

export interface MenuState {
  hasProgram: boolean;
  running: boolean;
  canBackstep: boolean;
  hasFolder: boolean;
  dirty: boolean;
}

export interface UpdaterStatus {
  state: 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'none' | 'error';
  version?: string;
  percent?: number;
  message?: string;
}

export interface PlatformApp {
  kind: 'electron' | 'web';
  version: string;
  platform: 'darwin' | 'win32' | 'linux' | 'web';
  /** Files opened from the OS (file association, argv, drag onto dock). */
  onOpenFiles(cb: (ids: FileId[]) => void): () => void;
  /** Native menu actions (Electron). */
  onMenuAction?(cb: (action: MenuAction) => void): () => void;
  setMenuState?(state: MenuState): void;
  setTitle(title: string): void;
  setEdited(edited: boolean): void;
  openExternal(url: string): void;
  /** Called by the UI once it can receive events. */
  ready(): void;
}

export interface PlatformUpdater {
  check(): Promise<void>;
  download(): Promise<void>;
  install(): Promise<void>;
  onStatus(cb: (s: UpdaterStatus) => void): () => void;
}

export interface PlatformTheme {
  /** Whether the OS currently prefers dark. */
  systemDark(): boolean;
  onSystemChange(cb: (dark: boolean) => void): () => void;
  /** Tell the host which theme the UI uses (Electron adjusts native chrome). */
  apply?(pref: ThemePref): void;
}

export interface Platform {
  app: PlatformApp;
  fs: PlatformFs;
  dialogs: PlatformDialogs;
  settings: PlatformSettings;
  theme: PlatformTheme;
  updater?: PlatformUpdater;
  /** Create the simulator worker. */
  createWorker(): Worker;
}

/** IPC contract shared by main, preload and renderer. */
import type {
  MenuAction,
  MenuState,
  Settings,
  ThemePref,
  UpdaterStatus,
} from '@jupitersim/ui/platform';

export interface DirEntry {
  id: string;
  name: string;
  kind: 'file' | 'dir';
  children?: DirEntry[];
}

export interface AppInfo {
  version: string;
  platform:
    | 'darwin'
    | 'win32'
    | 'linux'
    | 'aix'
    | 'android'
    | 'freebsd'
    | 'haiku'
    | 'openbsd'
    | 'sunos'
    | 'cygwin'
    | 'netbsd';
  arch: string;
  argvFiles: string[];
}

/** invoke channels: name -> [args, result] */
export interface Invokes {
  'fs:readText': [[id: string], string];
  'fs:writeText': [[id: string, text: string], void];
  'fs:readDir': [[id: string], DirEntry[]];
  'fs:create': [[dir: string, name: string], string];
  'fs:mkdir': [[dir: string, name: string], string];
  'fs:rename': [[id: string, newName: string], string];
  'fs:remove': [[id: string], void];
  'fs:watch': [[id: string], void];
  'fs:unwatch': [[id: string], void];
  'dialog:openFiles': [[], string[]];
  'dialog:openFolder': [[], string | null];
  'dialog:saveFile': [[suggested: string, text: string], string | null];
  'dialog:confirm': [
    [
      opts: {
        title: string;
        message: string;
        buttons: string[];
        defaultId?: number;
        cancelId?: number;
      },
    ],
    number,
  ];
  'settings:load': [[], Partial<Settings>];
  'settings:save': [[settings: Settings], void];
  'theme:systemDark': [[], boolean];
  'theme:apply': [[pref: ThemePref], void];
  'app:info': [[], AppInfo];
  'app:openExternal': [[url: string], void];
  'app:ready': [[], void];
  'window:setTitle': [[title: string], void];
  'window:setEdited': [[edited: boolean], void];
  'menu:setState': [[state: MenuState], void];
  'updater:check': [[], void];
  'updater:download': [[], void];
  'updater:install': [[], void];
}

/** event channels main -> renderer */
export interface Events {
  'fs:changed': { kind: 'changed' | 'created' | 'removed'; id: string };
  'menu:action': MenuAction;
  'app:openFiles': string[];
  'theme:changed': boolean;
  'updater:status': UpdaterStatus;
}

export interface JupiterBridge {
  invoke<K extends keyof Invokes>(channel: K, ...args: Invokes[K][0]): Promise<Invokes[K][1]>;
  on<K extends keyof Events>(channel: K, cb: (payload: Events[K]) => void): () => void;
}

declare global {
  interface Window {
    jupiter: JupiterBridge;
  }
}

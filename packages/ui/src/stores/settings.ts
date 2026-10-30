import { create } from 'zustand';
import { DEFAULT_SETTINGS, type Platform, type Settings } from '../platform/types.ts';

interface SettingsState {
  settings: Settings;
  loaded: boolean;
  platform: Platform | null;
  init(platform: Platform): Promise<void>;
  update(patch: Partial<Settings> | ((s: Settings) => Partial<Settings>)): void;
}

let saveTimer: ReturnType<typeof setTimeout> | null = null;

export const useSettings = create<SettingsState>((set, get) => ({
  settings: DEFAULT_SETTINGS,
  loaded: false,
  platform: null,
  async init(platform) {
    let stored: Partial<Settings> = {};
    try {
      stored = await platform.settings.load();
    } catch {
      /* first run */
    }
    set({
      platform,
      loaded: true,
      settings: {
        ...DEFAULT_SETTINGS,
        ...stored,
        cache: { ...DEFAULT_SETTINGS.cache, ...(stored.cache ?? {}) },
        editor: { ...DEFAULT_SETTINGS.editor, ...(stored.editor ?? {}) },
        console: { ...DEFAULT_SETTINGS.console, ...(stored.console ?? {}) },
      },
    });
  },
  update(patch) {
    const next = {
      ...get().settings,
      ...(typeof patch === 'function' ? patch(get().settings) : patch),
    };
    set({ settings: next });
    const platform = get().platform;
    if (platform === null) return;
    if (saveTimer !== null) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      saveTimer = null;
      void platform.settings.save(next);
    }, 250);
  },
}));

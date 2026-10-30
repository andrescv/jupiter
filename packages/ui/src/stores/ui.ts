import { create } from 'zustand';

export type View = 'editor' | 'simulator';
export type RightTab = 'registers' | 'memory' | 'symbols' | 'cache' | 'inspector';
export type BottomTab = 'console' | 'problems' | 'trace';
export type IntDisplay = 'hex' | 'dec' | 'unsigned' | 'ascii';
export type FloatDisplay = 'hex' | 'float';
export type MemoryDisplay = 'hex' | 'dec' | 'unsigned' | 'ascii';

interface UiState {
  view: View;
  rightTab: RightTab;
  bottomTab: BottomTab;
  bottomOpen: boolean;
  sidebarOpen: boolean;
  paletteOpen: boolean;
  settingsOpen: boolean;
  aboutOpen: boolean;
  dark: boolean;
  intDisplay: IntDisplay;
  floatDisplay: FloatDisplay;
  memoryDisplay: MemoryDisplay;
  /** Address the memory panel is scrolled to. */
  memoryAddress: number;
  /** Instruction address shown in the inspector (null = follow pc). */
  inspectPc: number | null;
  set(patch: Partial<UiState>): void;
  toggle(key: 'bottomOpen' | 'sidebarOpen' | 'paletteOpen' | 'settingsOpen' | 'aboutOpen'): void;
}

export const useUi = create<UiState>((set, get) => ({
  view: 'editor',
  rightTab: 'registers',
  bottomTab: 'console',
  bottomOpen: true,
  sidebarOpen: true,
  paletteOpen: false,
  settingsOpen: false,
  aboutOpen: false,
  dark: false,
  intDisplay: 'hex',
  floatDisplay: 'float',
  memoryDisplay: 'hex',
  memoryAddress: 0x10000,
  inspectPc: null,
  set(patch) {
    set(patch);
  },
  toggle(key) {
    set({ [key]: !get()[key] } as Partial<UiState>);
  },
}));

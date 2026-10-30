import type { Settings } from '@jupitersim/ui/platform';
import Store from 'electron-store';

export interface WindowState {
  x?: number;
  y?: number;
  width: number;
  height: number;
  maximized: boolean;
}

interface Schema {
  settings: Partial<Settings>;
  window: WindowState;
}

export const store = new Store<Schema>({
  name: 'jupiter',
  defaults: { settings: {}, window: { width: 1280, height: 800, maximized: false } },
});

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { TooltipProvider } from '@/components/ui/tooltip';
import { DEFAULT_SETTINGS, type Entry } from '../platform/types.ts';
import { useSettings } from '../stores/settings.ts';
import { useUi } from '../stores/ui.ts';
import { useWorkspace } from '../stores/workspace.ts';
import { fakePlatform } from '../test-utils.ts';
import { PlatformContext } from './context.ts';
import { SettingsDialog } from './SettingsDialog.tsx';
import { Sidebar } from './Sidebar.tsx';

const TREE: Entry[] = [
  {
    id: '/p/lib',
    name: 'lib',
    kind: 'dir',
    children: [
      { id: '/p/lib/util.asm', name: 'util.asm', kind: 'file' },
      { id: '/p/lib/data.bin', name: 'data.bin', kind: 'file' },
    ],
  },
  {
    id: '/p/docs',
    name: 'docs',
    kind: 'dir',
    children: [
      { id: '/p/docs/img', name: 'img', kind: 'dir', children: [] },
      { id: '/p/docs/guide.md', name: 'guide.md', kind: 'file' },
    ],
  },
  { id: '/p/main.s', name: 'main.s', kind: 'file' },
  { id: '/p/macros.inc', name: 'macros.inc', kind: 'file' },
  { id: '/p/README.md', name: 'README.md', kind: 'file' },
];

function setup() {
  const platform = fakePlatform();
  useWorkspace.setState({ platform, folder: '/p', tree: TREE });
  render(
    <PlatformContext.Provider value={platform}>
      <TooltipProvider>
        <Sidebar actions={new Map()} />
        <SettingsDialog />
      </TooltipProvider>
    </PlatformContext.Provider>,
  );
  return platform;
}

beforeEach(() => {
  globalThis.ResizeObserver ??= class {
    observe() {}
    unobserve() {}
    disconnect() {}
  } as unknown as typeof ResizeObserver;
  useSettings.setState({ settings: DEFAULT_SETTINGS, platform: null });
});

afterEach(() => {
  cleanup();
  useUi.getState().set({ settingsOpen: false });
  useSettings.setState({ settings: DEFAULT_SETTINGS });
  useWorkspace.setState({ tabs: [], activeTab: null, folder: null, tree: [] });
});

test('hides non-source files at every depth but keeps every folder', () => {
  setup();
  fireEvent.click(screen.getByTitle('lib'));
  expect(screen.getByTitle('main.s')).toBeInTheDocument();
  expect(screen.getByTitle('util.asm')).toBeInTheDocument();
  fireEvent.click(screen.getByTitle('docs'));
  expect(screen.getByTitle('img')).toBeInTheDocument();
  for (const name of ['macros.inc', 'README.md', 'data.bin', 'guide.md'])
    expect(screen.queryByTitle(name)).toBeNull();
});

test('editing the extensions setting updates the tree', () => {
  setup();
  act(() => useUi.getState().set({ settingsOpen: true }));
  const input = screen.getByLabelText('Source file extensions');
  fireEvent.change(input, { target: { value: 's, inc' } });
  fireEvent.blur(input);
  expect(useSettings.getState().settings.sourceExtensions).toEqual(['.s', '.inc']);
  expect(screen.getByTitle('macros.inc')).toBeInTheDocument();

  fireEvent.change(input, { target: { value: '' } });
  fireEvent.blur(input);
  expect(useSettings.getState().settings.sourceExtensions).toEqual(['.s', '.asm']);
  expect(screen.queryByTitle('macros.inc')).toBeNull();
});

test('deleting a folder warns about files the tree hides', async () => {
  const platform = setup();
  const confirm = vi.spyOn(platform.dialogs, 'confirm').mockResolvedValue(1);
  fireEvent.contextMenu(screen.getByTitle('lib'));
  fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
  expect(confirm.mock.calls[0]?.[0].message).toContain('1 file not shown');
});

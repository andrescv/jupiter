// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createActions } from '../app/actions.ts';
import { ClientContext, PlatformContext } from '../app/context.ts';
import { EditorView } from '../app/EditorView.tsx';
import { SimulatorClient } from '../core/SimulatorClient.ts';
import { DEFAULT_SETTINGS, type Platform } from '../platform/types.ts';
import { useSettings } from '../stores/settings.ts';
import { useWorkspace } from '../stores/workspace.ts';

function fakeWorker(): Worker {
  return {
    postMessage() {},
    terminate() {},
    onmessage: null,
    addEventListener() {},
    removeEventListener() {},
  } as unknown as Worker;
}

function fakePlatform(): Platform {
  return {
    app: {
      kind: 'web',
      version: 'test',
      platform: 'web',
      onOpenFiles: () => () => {},
      setTitle() {},
      setEdited() {},
      openExternal() {},
      ready() {},
    },
    fs: {
      readText: async () => '',
      writeText: async () => {},
      readDir: async () => [],
      create: async (_d, n) => n,
      mkdir: async (_d, n) => n,
      rename: async (_i, n) => n,
      remove: async () => {},
      nameOf: (id) => id,
    },
    dialogs: {
      openFiles: async () => [],
      openFolder: async () => null,
      saveFile: async () => null,
      confirm: async () => 0,
    },
    settings: { load: async () => ({}), save: async () => {} },
    theme: { systemDark: () => false, onSystemChange: () => () => {} },
    createWorker: fakeWorker,
  };
}

beforeAll(() => {
  // CodeMirror measures text with ranges, which jsdom does not lay out.
  const rect = () => ({
    x: 0,
    y: 0,
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    width: 0,
    height: 0,
    toJSON: () => ({}),
  });
  const list = () => Object.assign([] as DOMRect[], { item: () => null }) as unknown as DOMRectList;
  Range.prototype.getClientRects = list;
  Range.prototype.getBoundingClientRect = rect as unknown as () => DOMRect;
  Element.prototype.getClientRects ??= list;
  if (typeof document.elementFromPoint !== 'function') document.elementFromPoint = () => null;
});

afterEach(() => {
  cleanup();
  useWorkspace.setState({ tabs: [], activeTab: null, pendingJump: null, untitledCounter: 0 });
});

function renderEditor() {
  const platform = fakePlatform();
  const client = new SimulatorClient(platform.createWorker());
  useWorkspace.getState().init(platform);
  useSettings.setState({ settings: DEFAULT_SETTINGS, loaded: true, platform });
  const actions = new Map(createActions(platform, client).map((a) => [a.id, a]));
  const utils = render(
    <PlatformContext.Provider value={platform}>
      <ClientContext.Provider value={client}>
        <EditorView actions={actions} />
      </ClientContext.Provider>
    </PlatformContext.Provider>,
  );
  return { ...utils, client, platform };
}

describe('EditorView', () => {
  it('shows the welcome screen and creates a file from it', () => {
    renderEditor();
    expect(screen.getByText('Jupiter')).toBeInTheDocument();
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /new file/i }));
    });
    expect(useWorkspace.getState().tabs).toHaveLength(1);
    expect(screen.getByRole('tab', { name: /untitled-1\.s/ })).toBeInTheDocument();
    expect(document.querySelector('.cm-editor')).not.toBeNull();
  });

  it('renders the tab text in CodeMirror and switches tabs', () => {
    renderEditor();
    act(() => {
      const ws = useWorkspace.getState();
      const t = ws.newFile();
      ws.setText(t.id, 'addi a0, zero, 1\n');
    });
    expect(document.querySelector('.cm-content')?.textContent).toContain('addi a0, zero, 1');
    act(() => {
      const ws = useWorkspace.getState();
      const t = ws.newFile();
      ws.setText(t.id, 'nop\n');
    });
    expect(screen.getAllByRole('tab')).toHaveLength(2);
    expect(document.querySelector('.cm-content')?.textContent).toContain('nop');
    act(() => {
      useWorkspace.getState().activate('untitled:1');
    });
    expect(document.querySelector('.cm-content')?.textContent).toContain('addi a0, zero, 1');
  });

  it('closes a clean tab from its close button', () => {
    renderEditor();
    act(() => {
      useWorkspace.getState().newFile();
    });
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /close untitled-1\.s/i }));
    });
    return new Promise<void>((resolve) =>
      setTimeout(() => {
        expect(useWorkspace.getState().tabs).toHaveLength(0);
        resolve();
      }, 0),
    );
  });
});

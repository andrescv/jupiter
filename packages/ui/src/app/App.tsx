import { useEffect, useMemo, useRef, useState } from 'react';
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable';
import { Toaster } from '@/components/ui/sonner';
import { TooltipProvider } from '@/components/ui/tooltip';
import { SimulatorClient } from '../core/SimulatorClient.ts';
import type { Platform } from '../platform/types.ts';
import { useConsole } from '../stores/console.ts';
import { useSettings } from '../stores/settings.ts';
import { useUi } from '../stores/ui.ts';
import { isDirty, useWorkspace } from '../stores/workspace.ts';
import { AboutDialog } from './AboutDialog.tsx';
import { type ActionDef, createActions, shortcutMatches } from './actions.ts';
import { BottomDock } from './BottomDock.tsx';
import { ClientContext, PlatformContext } from './context.ts';
import { MainArea } from './MainArea.tsx';
import { Palette } from './Palette.tsx';
import { RightDock } from './RightDock.tsx';
import { SettingsDialog } from './SettingsDialog.tsx';
import { Sidebar } from './Sidebar.tsx';
import { Toolbar } from './Toolbar.tsx';

export interface AppProps {
  platform: Platform;
}

export function App({ platform }: AppProps) {
  const [client] = useState(() => new SimulatorClient(platform.createWorker()));
  const actions = useMemo(() => createActions(platform, client), [platform, client]);
  const actionMap = useMemo(() => new Map(actions.map((a) => [a.id, a])), [actions]);
  const loaded = useSettings((s) => s.loaded);
  const initRef = useRef(false);

  // One-time wiring: stores, console streams, host events, theme.
  useEffect(() => {
    if (initRef.current) return;
    initRef.current = true;
    useWorkspace.getState().init(platform);
    void useSettings
      .getState()
      .init(platform)
      .then(async () => {
        const s = useSettings.getState().settings;
        if (s.lastFolder) {
          try {
            await useWorkspace.getState().openFolder(s.lastFolder);
          } catch {
            useSettings.getState().update({ lastFolder: null });
          }
        }
        platform.app.ready();
      });
    const offOut = client.onOutput((text, stream) => useConsole.getState().append(text, stream));
    const offIn = client.onInputRequest((kind) => {
      useConsole.getState().setInputMode(kind);
      useUi.getState().set({ bottomOpen: true, bottomTab: 'console' });
    });
    const offOpen = platform.app.onOpenFiles((ids) => {
      for (const id of ids) void useWorkspace.getState().openFile(id);
    });
    const offMenu = platform.app.onMenuAction?.((id) => void actionMap.get(id)?.run());
    return () => {
      offOut();
      offIn();
      offOpen();
      offMenu?.();
    };
  }, [platform, client, actionMap]);

  // Theme
  const themePref = useSettings((s) => s.settings.theme);
  useEffect(() => {
    const apply = () => {
      const dark = themePref === 'dark' || (themePref === 'system' && platform.theme.systemDark());
      document.documentElement.classList.toggle('dark', dark);
      useUi.getState().set({ dark });
    };
    apply();
    platform.theme.apply?.(themePref);
    return platform.theme.onSystemChange(apply);
  }, [themePref, platform]);

  // Keyboard shortcuts
  useEffect(() => {
    const isMac = platform.app.platform === 'darwin';
    const onKey = (e: KeyboardEvent) => {
      // Native menus already deliver these on Electron; only handle in the browser or for
      // shortcuts the menu does not own (F-keys without modifiers are fine in both).
      for (const a of actions) {
        if (!a.shortcut || !shortcutMatches(a.shortcut, e, isMac)) continue;
        if (platform.app.kind === 'electron' && a.shortcut.includes('Mod')) return; // menu handles it
        if (a.enabled && !a.enabled()) return;
        e.preventDefault();
        void a.run();
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [actions, platform]);

  // Title, edited state and native menu state
  const tabs = useWorkspace((s) => s.tabs);
  const activeTab = useWorkspace((s) => s.activeTab);
  const folder = useWorkspace((s) => s.folder);
  useEffect(() => {
    const tab = tabs.find((t) => t.id === activeTab);
    const dirty = tabs.some(isDirty);
    platform.app.setTitle(tab ? `${tab.name}${isDirty(tab) ? ' •' : ''} — Jupiter` : 'Jupiter');
    platform.app.setEdited(dirty);
    platform.app.setMenuState?.({
      hasProgram: client.program !== null,
      running: client.status === 'running',
      canBackstep: client.canStepBack,
      hasFolder: folder !== null,
      dirty,
    });
  }, [tabs, activeTab, folder, platform, client]);

  const sidebarOpen = useUi((s) => s.sidebarOpen);
  const bottomOpen = useUi((s) => s.bottomOpen);
  const panels = useSettings((s) => s.settings.panels);
  const updateSettings = useSettings((s) => s.update);
  const layoutProps = (id: string) => ({
    defaultLayout: panels[id],
    onLayoutChanged: (layout: Record<string, number>) =>
      updateSettings((s) => ({ panels: { ...s.panels, [id]: layout } })),
  });

  if (!loaded) return <div className="h-full bg-background" />;

  return (
    <PlatformContext.Provider value={platform}>
      <ClientContext.Provider value={client}>
        <TooltipProvider delayDuration={300}>
          <div className="flex h-full flex-col overflow-hidden">
            <Toolbar actions={actionMap} />
            <ResizablePanelGroup
              orientation="horizontal"
              className="min-h-0 flex-1"
              {...layoutProps('main')}
            >
              {sidebarOpen && (
                <>
                  <ResizablePanel defaultSize="18%" minSize="12%" maxSize="35%" id="sidebar">
                    <Sidebar actions={actionMap} />
                  </ResizablePanel>
                  <ResizableHandle />
                </>
              )}
              <ResizablePanel id="center" minSize="30%">
                <ResizablePanelGroup orientation="vertical" {...layoutProps('center')}>
                  <ResizablePanel id="main" minSize="30%">
                    <MainArea actions={actionMap} />
                  </ResizablePanel>
                  {bottomOpen && (
                    <>
                      <ResizableHandle />
                      <ResizablePanel defaultSize="28%" minSize="10%" id="bottom">
                        <BottomDock />
                      </ResizablePanel>
                    </>
                  )}
                </ResizablePanelGroup>
              </ResizablePanel>
              <ResizableHandle />
              <ResizablePanel defaultSize="32%" minSize="20%" maxSize="50%" id="right">
                <RightDock />
              </ResizablePanel>
            </ResizablePanelGroup>
          </div>
          <Palette actions={actions} />
          <SettingsDialog />
          <AboutDialog />
          <Toaster position="bottom-right" richColors closeButton />
        </TooltipProvider>
      </ClientContext.Provider>
    </PlatformContext.Provider>
  );
}

export type { ActionDef };

import { BookOpen, FilePlus, FolderOpen, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { clearPendingBreakpoints } from '../editor/breakpoints.ts';
import { CodeEditor, disposeEditorStates } from '../editor/CodeEditor.tsx';
import { useSettings } from '../stores/settings.ts';
import { useUi } from '../stores/ui.ts';
import { isDirty, type Tab, useWorkspace } from '../stores/workspace.ts';
import { type ActionDef, formatShortcut } from './actions.ts';
import { usePlatform } from './context.ts';
import { ExamplesGallery } from './examples/ExamplesGallery.tsx';

function TabButton({
  tab,
  active,
  onActivate,
  onClose,
}: {
  tab: Tab;
  active: boolean;
  onActivate: () => void;
  onClose: () => void;
}) {
  const dirty = isDirty(tab);
  return (
    <div
      role="tab"
      aria-selected={active}
      tabIndex={0}
      title={tab.untitled ? tab.name : tab.id}
      onClick={onActivate}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') onActivate();
      }}
      onAuxClick={(e) => {
        if (e.button === 1) {
          e.preventDefault();
          onClose();
        }
      }}
      className={cn(
        'group relative flex h-full shrink-0 cursor-default select-none items-center gap-1.5 border-r pr-1.5 pl-3 text-xs',
        active
          ? 'bg-background text-foreground after:absolute after:inset-x-0 after:top-0 after:h-0.5 after:bg-primary'
          : 'bg-sidebar text-muted-foreground hover:bg-accent/60 hover:text-foreground',
      )}
    >
      <span className="max-w-[16rem] truncate">{tab.name}</span>
      <button
        type="button"
        aria-label={dirty ? `Close ${tab.name} (unsaved)` : `Close ${tab.name}`}
        onClick={(e) => {
          e.stopPropagation();
          onClose();
        }}
        className={cn(
          'flex size-4 items-center justify-center rounded hover:bg-accent',
          dirty ? 'text-foreground' : 'text-muted-foreground opacity-0 group-hover:opacity-100',
          active && 'opacity-100',
        )}
      >
        {dirty ? <span className="size-2 rounded-full bg-foreground group-hover:hidden" /> : null}
        <X className={cn('size-3', dirty && 'hidden group-hover:block')} />
      </button>
    </div>
  );
}

function EmptyState({
  actions,
  onExamples,
}: {
  actions: Map<string, ActionDef>;
  onExamples: () => void;
}) {
  const isMac = usePlatform().app.platform === 'darwin';
  const run = (id: string) => void actions.get(id)?.run();
  const key = (id: string) => {
    const s = actions.get(id)?.shortcut;
    return s ? formatShortcut(s, isMac) : '';
  };
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 bg-background p-6 text-center">
      <div>
        <div className="font-semibold text-3xl tracking-tight">Jupiter</div>
        <p className="mt-1 text-muted-foreground text-sm">
          A RISC-V assembler and simulator. Open a file or folder to begin.
        </p>
      </div>
      <div className="grid w-full max-w-xs grid-cols-1 gap-2">
        <Button variant="outline" size="sm" onClick={() => run('file.new')}>
          <FilePlus /> New File
          <span className="ml-auto text-muted-foreground text-xs">{key('file.new')}</span>
        </Button>
        <Button variant="outline" size="sm" onClick={() => run('file.open')}>
          <FolderOpen /> Open File…
          <span className="ml-auto text-muted-foreground text-xs">{key('file.open')}</span>
        </Button>
        <Button variant="outline" size="sm" onClick={() => run('file.openFolder')}>
          <FolderOpen /> Open Folder…
          <span className="ml-auto text-muted-foreground text-xs">{key('file.openFolder')}</span>
        </Button>
        <Button variant="secondary" size="sm" onClick={onExamples}>
          <BookOpen /> Examples
        </Button>
      </div>
    </div>
  );
}

export function EditorView({ actions }: { actions: Map<string, ActionDef> }) {
  const platform = usePlatform();
  const tabs = useWorkspace((s) => s.tabs);
  const activeTab = useWorkspace((s) => s.activeTab);
  const activate = useWorkspace((s) => s.activate);
  const setText = useWorkspace((s) => s.setText);
  const editorSettings = useSettings((s) => s.settings.editor);
  const [examplesOpen, setExamplesOpen] = useState(false);
  const tab = tabs.find((t) => t.id === activeTab) ?? tabs[0];

  // Drop per-tab editor state (and pending breakpoints) once a tab is closed.
  useEffect(() => {
    const ids = new Set(tabs.map((t) => t.id));
    disposeEditorStates(ids);
  }, [tabs]);

  // A jump to a tab that is not active (or not open yet) activates it first.
  const jump = useWorkspace((s) => s.pendingJump);
  useEffect(() => {
    if (jump === null) return;
    const ws = useWorkspace.getState();
    if (jump.file === ws.activeTab) {
      useUi.getState().set({ view: 'editor' });
      return;
    }
    if (ws.tabs.some((t) => t.id === jump.file)) {
      ws.activate(jump.file);
      useUi.getState().set({ view: 'editor' });
    } else if (!jump.file.startsWith('untitled:')) {
      void ws
        .openFile(jump.file)
        .then(() => useUi.getState().set({ view: 'editor' }))
        .catch(() => ws.clearJump());
    } else ws.clearJump();
  }, [jump]);

  const closeTab = async (t: Tab) => {
    const ws = useWorkspace.getState();
    if (isDirty(t)) {
      const i = await platform.dialogs.confirm({
        title: 'Unsaved changes',
        message: `Save changes to ${t.name}?`,
        buttons: ['Save', "Don't Save", 'Cancel'],
        defaultId: 0,
        cancelId: 2,
      });
      if (i === 2) return;
      if (i === 0 && !(await ws.save(t.id))) return;
    }
    clearPendingBreakpoints(t.id);
    ws.closeTab(t.id);
  };

  return (
    <div className="flex h-full flex-col bg-background">
      {tabs.length > 0 && (
        <div
          role="tablist"
          className="flex h-8 shrink-0 items-stretch overflow-x-auto border-b bg-sidebar [scrollbar-width:thin]"
        >
          {tabs.map((t) => (
            <TabButton
              key={t.id}
              tab={t}
              active={t.id === tab?.id}
              onActivate={() => activate(t.id)}
              onClose={() => void closeTab(t)}
            />
          ))}
        </div>
      )}
      <div className="min-h-0 flex-1">
        {tab ? (
          <CodeEditor
            tab={tab}
            settings={editorSettings}
            onChange={(text) => setText(tab.id, text)}
          />
        ) : (
          <EmptyState actions={actions} onExamples={() => setExamplesOpen(true)} />
        )}
      </div>
      <ExamplesGallery open={examplesOpen} onOpenChange={setExamplesOpen} />
    </div>
  );
}

import {
  BookOpen,
  ChevronDown,
  ChevronRight,
  File,
  FileCode,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  ListCollapse,
  RefreshCw,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import type { DirId, Entry, FileId } from '../platform/types.ts';
import { isDirty, useWorkspace } from '../stores/workspace.ts';
import type { ActionDef } from './actions.ts';
import { usePlatform } from './context.ts';
import { DifficultyDots } from './examples/ExamplesGallery.tsx';
import { EXAMPLES, openExample } from './examples/sources.ts';

type Pending =
  | { kind: 'new-file'; dir: DirId }
  | { kind: 'new-dir'; dir: DirId }
  | { kind: 'rename'; id: FileId | DirId; name: string }
  | null;

const ROW = 'flex h-6 w-full items-center gap-1 pr-2 text-left text-xs select-none';

function IconButton({
  label,
  onClick,
  children,
  disabled,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="icon-xs"
          className="size-5"
          aria-label={label}
          onClick={onClick}
          disabled={disabled}
        >
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom">{label}</TooltipContent>
    </Tooltip>
  );
}

function SectionHeader({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children?: React.ReactNode;
}) {
  return (
    <div className="flex h-7 shrink-0 items-center gap-1 pr-1 pl-1">
      <button
        type="button"
        onClick={onToggle}
        className="flex min-w-0 flex-1 items-center gap-1 font-semibold text-[11px] uppercase tracking-wide"
      >
        {open ? (
          <ChevronDown className="size-3.5 shrink-0" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0" />
        )}
        <span className="truncate">{title}</span>
      </button>
      {open && children}
    </div>
  );
}

function InlineInput({
  initial,
  depth,
  onCommit,
  onCancel,
}: {
  initial: string;
  depth: number;
  onCommit: (name: string) => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState(initial);
  return (
    <div className="flex h-6 items-center pr-2" style={{ paddingLeft: `${depth * 12 + 6}px` }}>
      <Input
        autoFocus
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onFocus={(e) => {
          const dot = initial.lastIndexOf('.');
          e.target.setSelectionRange(0, dot > 0 ? dot : initial.length);
        }}
        onBlur={onCancel}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            const name = value.trim();
            if (name !== '') onCommit(name);
            else onCancel();
          } else if (e.key === 'Escape') onCancel();
        }}
        className="h-5 rounded-sm px-1 py-0 text-xs"
      />
    </div>
  );
}

interface TreeCallbacks {
  expanded: ReadonlySet<DirId>;
  toggleDir: (id: DirId) => void;
  openFile: (id: FileId) => void;
  activeTab: FileId | null;
  pending: Pending;
  setPending: (p: Pending) => void;
  commitPending: (name: string) => void;
  remove: (entry: Entry) => void;
}

function TreeNode({ entry, depth, cb }: { entry: Entry; depth: number; cb: TreeCallbacks }) {
  const isDir = entry.kind === 'dir';
  const open = isDir && cb.expanded.has(entry.id);
  const renaming = cb.pending?.kind === 'rename' && cb.pending.id === entry.id;
  const Icon = isDir
    ? open
      ? FolderOpen
      : Folder
    : /\.(s|asm|S)$/.test(entry.name)
      ? FileCode
      : File;
  const parentDir = isDir ? entry.id : undefined;
  return (
    <div>
      <ContextMenu>
        <ContextMenuTrigger asChild>
          {renaming ? (
            <InlineInput
              initial={entry.name}
              depth={depth}
              onCommit={cb.commitPending}
              onCancel={() => cb.setPending(null)}
            />
          ) : (
            <button
              type="button"
              onClick={() => (isDir ? cb.toggleDir(entry.id) : cb.openFile(entry.id))}
              className={cn(
                ROW,
                'hover:bg-sidebar-accent',
                !isDir &&
                  cb.activeTab === entry.id &&
                  'bg-sidebar-accent text-sidebar-accent-foreground',
              )}
              style={{ paddingLeft: `${depth * 12 + 6}px` }}
              title={entry.name}
            >
              {isDir ? (
                open ? (
                  <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                ) : (
                  <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
                )
              ) : (
                <span className="w-3.5 shrink-0" />
              )}
              <Icon className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate">{entry.name}</span>
            </button>
          )}
        </ContextMenuTrigger>
        <ContextMenuContent className="w-44">
          {isDir && (
            <>
              <ContextMenuItem onSelect={() => cb.setPending({ kind: 'new-file', dir: entry.id })}>
                New File
              </ContextMenuItem>
              <ContextMenuItem onSelect={() => cb.setPending({ kind: 'new-dir', dir: entry.id })}>
                New Folder
              </ContextMenuItem>
              <ContextMenuSeparator />
            </>
          )}
          <ContextMenuItem
            onSelect={() => cb.setPending({ kind: 'rename', id: entry.id, name: entry.name })}
          >
            Rename
          </ContextMenuItem>
          <ContextMenuItem variant="destructive" onSelect={() => cb.remove(entry)}>
            Delete
          </ContextMenuItem>
        </ContextMenuContent>
      </ContextMenu>
      {isDir && open && (
        <div>
          {cb.pending !== null && cb.pending.kind !== 'rename' && cb.pending.dir === parentDir && (
            <InlineInput
              initial=""
              depth={depth + 1}
              onCommit={cb.commitPending}
              onCancel={() => cb.setPending(null)}
            />
          )}
          {(entry.children ?? []).map((c) => (
            <TreeNode key={c.id} entry={c} depth={depth + 1} cb={cb} />
          ))}
        </div>
      )}
    </div>
  );
}

export function Sidebar({ actions }: { actions: Map<string, ActionDef> }) {
  const platform = usePlatform();
  const folder = useWorkspace((s) => s.folder);
  const tree = useWorkspace((s) => s.tree);
  const tabs = useWorkspace((s) => s.tabs);
  const activeTab = useWorkspace((s) => s.activeTab);
  const [expanded, setExpanded] = useState<ReadonlySet<DirId>>(() => new Set());
  const [pending, setPending] = useState<Pending>(null);
  const [sections, setSections] = useState({ editors: true, explorer: true, examples: true });
  const toggleSection = (k: keyof typeof sections) => setSections((s) => ({ ...s, [k]: !s[k] }));

  // Keep the tree fresh when the host can watch the folder.
  useEffect(() => {
    if (folder === null || platform.fs.watch === undefined) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const off = platform.fs.watch(folder, () => {
      if (timer !== null) clearTimeout(timer);
      timer = setTimeout(() => void useWorkspace.getState().refreshTree(), 150);
    });
    return () => {
      if (timer !== null) clearTimeout(timer);
      off();
    };
  }, [folder, platform]);

  const toggleDir = useCallback((id: DirId) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }, []);

  const openFile = useCallback((id: FileId) => {
    void useWorkspace.getState().openFile(id);
  }, []);

  const startPending = useCallback((p: Pending) => {
    if (p !== null && p.kind !== 'rename') setExpanded((prev) => new Set(prev).add(p.dir));
    setPending(p);
  }, []);

  const commitPending = useCallback(
    async (name: string) => {
      const p = pending;
      setPending(null);
      if (p === null) return;
      const ws = useWorkspace.getState();
      try {
        if (p.kind === 'new-file') {
          const id = await platform.fs.create(p.dir, name);
          await ws.refreshTree();
          await ws.openFile(id);
        } else if (p.kind === 'new-dir') {
          await platform.fs.mkdir(p.dir, name);
          await ws.refreshTree();
        } else if (name !== p.name) {
          const newId = await platform.fs.rename(p.id, name);
          const tab = ws.tabs.find((t) => t.id === p.id);
          if (tab !== undefined && !isDirty(tab)) {
            ws.closeTab(tab.id);
            await ws.openFile(newId);
          }
          await ws.refreshTree();
        }
      } catch (err) {
        await platform.dialogs.confirm({
          title: 'File operation failed',
          message: err instanceof Error ? err.message : String(err),
          buttons: ['OK'],
        });
      }
    },
    [pending, platform],
  );

  const remove = useCallback(
    async (entry: Entry) => {
      const i = await platform.dialogs.confirm({
        title: `Delete ${entry.kind === 'dir' ? 'folder' : 'file'}`,
        message: `Delete "${entry.name}"? This cannot be undone.`,
        buttons: ['Delete', 'Cancel'],
        defaultId: 1,
        cancelId: 1,
      });
      if (i !== 0) return;
      const ws = useWorkspace.getState();
      await platform.fs.remove(entry.id);
      const gone = (e: Entry): FileId[] =>
        e.kind === 'dir' ? (e.children ?? []).flatMap(gone) : [e.id];
      for (const id of gone(entry)) if (ws.tabs.some((t) => t.id === id)) ws.closeTab(id);
      await ws.refreshTree();
    },
    [platform],
  );

  const cb: TreeCallbacks = useMemo(
    () => ({
      expanded,
      toggleDir,
      openFile,
      activeTab,
      pending,
      setPending: startPending,
      commitPending: (name) => void commitPending(name),
      remove: (e) => void remove(e),
    }),
    [expanded, toggleDir, openFile, activeTab, pending, startPending, commitPending, remove],
  );

  const folderName = folder === null ? 'Explorer' : platform.fs.nameOf(folder) || folder;
  const sortedExamples = useMemo(
    () => [...EXAMPLES].sort((a, b) => a.difficulty - b.difficulty),
    [],
  );

  return (
    <div className="flex h-full flex-col overflow-hidden bg-sidebar text-sidebar-foreground">
      {tabs.length > 0 && (
        <div className="flex shrink-0 flex-col border-b">
          <SectionHeader
            title="Open Editors"
            open={sections.editors}
            onToggle={() => toggleSection('editors')}
          />
          {sections.editors && (
            <div className="max-h-40 overflow-y-auto pb-1">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => useWorkspace.getState().activate(t.id)}
                  className={cn(
                    ROW,
                    'pl-5 hover:bg-sidebar-accent',
                    t.id === activeTab && 'bg-sidebar-accent text-sidebar-accent-foreground',
                  )}
                  title={t.untitled ? t.name : t.id}
                >
                  <FileCode className="size-3.5 shrink-0 text-muted-foreground" />
                  <span className="truncate">{t.name}</span>
                  {isDirty(t) && <span className="ml-auto size-1.5 rounded-full bg-foreground" />}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex min-h-0 flex-1 flex-col">
        <SectionHeader
          title={folderName}
          open={sections.explorer}
          onToggle={() => toggleSection('explorer')}
        >
          {folder !== null && (
            <div className="flex items-center">
              <IconButton
                label="New File"
                onClick={() => startPending({ kind: 'new-file', dir: folder })}
              >
                <FilePlus />
              </IconButton>
              <IconButton
                label="New Folder"
                onClick={() => startPending({ kind: 'new-dir', dir: folder })}
              >
                <FolderPlus />
              </IconButton>
              <IconButton
                label="Refresh"
                onClick={() => void useWorkspace.getState().refreshTree()}
              >
                <RefreshCw />
              </IconButton>
              <IconButton label="Collapse Folders" onClick={() => setExpanded(new Set())}>
                <ListCollapse />
              </IconButton>
              <IconButton
                label="Close Folder"
                onClick={() => void actions.get('file.closeFolder')?.run()}
              >
                <X />
              </IconButton>
            </div>
          )}
        </SectionHeader>
        {sections.explorer &&
          (folder === null ? (
            <div className="flex flex-col gap-2 px-3 py-2 text-muted-foreground text-xs">
              <p>No folder open.</p>
              <Button
                variant="outline"
                size="xs"
                className="justify-start"
                onClick={() => void actions.get('file.openFolder')?.run()}
              >
                <FolderOpen /> Open Folder
              </Button>
            </div>
          ) : (
            <ContextMenu>
              <ContextMenuTrigger asChild>
                <div className="min-h-0 flex-1 overflow-auto pb-2">
                  {pending !== null && pending.kind !== 'rename' && pending.dir === folder && (
                    <InlineInput
                      initial=""
                      depth={0}
                      onCommit={(name) => void commitPending(name)}
                      onCancel={() => setPending(null)}
                    />
                  )}
                  {tree.map((e) => (
                    <TreeNode key={e.id} entry={e} depth={0} cb={cb} />
                  ))}
                  {tree.length === 0 && (
                    <p className="px-3 py-2 text-muted-foreground text-xs">Empty folder.</p>
                  )}
                </div>
              </ContextMenuTrigger>
              <ContextMenuContent className="w-44">
                <ContextMenuItem onSelect={() => startPending({ kind: 'new-file', dir: folder })}>
                  New File
                </ContextMenuItem>
                <ContextMenuItem onSelect={() => startPending({ kind: 'new-dir', dir: folder })}>
                  New Folder
                </ContextMenuItem>
                <ContextMenuSeparator />
                <ContextMenuItem onSelect={() => void useWorkspace.getState().refreshTree()}>
                  Refresh
                </ContextMenuItem>
              </ContextMenuContent>
            </ContextMenu>
          ))}
      </div>

      <div className={cn('flex shrink-0 flex-col border-t', sections.examples && 'max-h-[40%]')}>
        <SectionHeader
          title="Examples"
          open={sections.examples}
          onToggle={() => toggleSection('examples')}
        />
        {sections.examples && (
          <div className="min-h-0 overflow-y-auto pb-1">
            {sortedExamples.map((e) => (
              <button
                key={e.file}
                type="button"
                onClick={() => openExample(e)}
                className={cn(ROW, 'pl-5 hover:bg-sidebar-accent')}
                title={e.description}
              >
                <BookOpen className="size-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">{e.title}</span>
                <DifficultyDots level={e.difficulty} className="ml-auto" />
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

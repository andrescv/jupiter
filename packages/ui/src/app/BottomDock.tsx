import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { useTraceRecorder } from '../hooks/useTrace.ts';
import { ConsolePanel } from '../panels/Console.tsx';
import { ProblemsPanel } from '../panels/Problems.tsx';
import { TracePanel } from '../panels/Trace.tsx';
import { type BottomTab, useUi } from '../stores/ui.ts';
import { useWorkspace } from '../stores/workspace.ts';
import { useClient } from './context.ts';

const TABS: { id: BottomTab; label: string }[] = [
  { id: 'console', label: 'Console' },
  { id: 'problems', label: 'Problems' },
  { id: 'trace', label: 'Trace' },
];

/**
 * Console, problems and trace. Every tab stays mounted (hidden when inactive) so the console
 * keeps its scroll position and status watcher and the trace recorder keeps running.
 */
export function BottomDock() {
  const client = useClient();
  useTraceRecorder(client);
  const tab = useUi((s) => s.bottomTab);
  const set = useUi((s) => s.set);
  const problemCount = useWorkspace((s) => s.problems.length);

  return (
    <Tabs
      value={tab}
      onValueChange={(v) => set({ bottomTab: v as BottomTab })}
      className="h-full gap-0 border-t"
    >
      <TabsList className="h-7 w-full justify-start rounded-none border-b bg-transparent p-0">
        {TABS.map((t) => (
          <TabsTrigger
            key={t.id}
            value={t.id}
            className="h-full flex-none rounded-none border-0 border-b-2 border-b-transparent px-3 text-xs data-[state=active]:border-b-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent"
          >
            {t.label}
            {t.id === 'problems' && problemCount > 0 && (
              <span className="rounded-full bg-muted px-1.5 text-[10px] text-muted-foreground tabular-nums">
                {problemCount}
              </span>
            )}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent
        value="console"
        forceMount
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <ConsolePanel />
      </TabsContent>
      <TabsContent
        value="problems"
        forceMount
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <ProblemsPanel />
      </TabsContent>
      <TabsContent
        value="trace"
        forceMount
        className="min-h-0 flex-1 overflow-hidden data-[state=inactive]:hidden"
      >
        <TracePanel />
      </TabsContent>
    </Tabs>
  );
}

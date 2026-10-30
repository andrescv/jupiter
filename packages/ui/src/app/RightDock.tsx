import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { InstructionInspector } from '../inspector/InstructionInspector.tsx';
import { CachePanel } from '../panels/Cache.tsx';
import { MemoryPanel } from '../panels/Memory.tsx';
import { RegistersPanel } from '../panels/Registers.tsx';
import { SymbolsPanel } from '../panels/Symbols.tsx';
import { type RightTab, useUi } from '../stores/ui.ts';

const TABS: { id: RightTab; label: string }[] = [
  { id: 'registers', label: 'Registers' },
  { id: 'memory', label: 'Memory' },
  { id: 'symbols', label: 'Symbols' },
  { id: 'cache', label: 'Cache' },
  { id: 'inspector', label: 'Inspector' },
];

export function RightDock() {
  const tab = useUi((s) => s.rightTab);
  const set = useUi((s) => s.set);
  return (
    <Tabs
      value={tab}
      onValueChange={(v) => set({ rightTab: v as RightTab })}
      className="h-full gap-0 border-l bg-sidebar"
    >
      <TabsList className="h-7 w-full rounded-none border-b bg-transparent p-0">
        {TABS.map((t) => (
          <TabsTrigger
            key={t.id}
            value={t.id}
            className="h-full rounded-none border-0 border-b-2 border-b-transparent px-1 text-xs data-[state=active]:border-b-foreground data-[state=active]:bg-transparent data-[state=active]:shadow-none dark:data-[state=active]:bg-transparent"
          >
            {t.label}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="registers" className="min-h-0 flex-1 overflow-hidden">
        <RegistersPanel />
      </TabsContent>
      <TabsContent value="memory" className="min-h-0 flex-1 overflow-hidden">
        <MemoryPanel />
      </TabsContent>
      <TabsContent value="symbols" className="min-h-0 flex-1 overflow-hidden">
        <SymbolsPanel />
      </TabsContent>
      <TabsContent value="cache" className="min-h-0 flex-1 overflow-hidden">
        <CachePanel />
      </TabsContent>
      <TabsContent value="inspector" className="min-h-0 flex-1 overflow-hidden">
        <InstructionInspector />
      </TabsContent>
    </Tabs>
  );
}

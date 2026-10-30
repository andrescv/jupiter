import { Download, Trash2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { usePlatform } from '../app/context.ts';
import { TRACE_LIMIT, useTrace } from '../hooks/useTrace.ts';
import { useUi } from '../stores/ui.ts';
import { hex32 } from './format.ts';

export function TracePanel() {
  const platform = usePlatform();
  const entries = useTrace((s) => s.entries);
  const scrollRef = useRef<HTMLDivElement>(null);

  // biome-ignore lint/correctness/useExhaustiveDependencies: follow the newest entry
  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [entries.length]);

  const exportJson = () => {
    void platform.dialogs.saveFile('trace.json', JSON.stringify(entries, null, 2));
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b px-1 py-0.5">
        <span className="px-1 text-[10px] text-muted-foreground">
          last {Math.min(entries.length, TRACE_LIMIT)} of up to {TRACE_LIMIT} steps
        </span>
        <div className="ml-auto flex items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={exportJson}
                disabled={entries.length === 0}
                aria-label="Export trace"
              >
                <Download />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Export as JSON</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => useTrace.getState().clear()}
                disabled={entries.length === 0}
                aria-label="Clear trace"
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Clear trace</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
        {entries.length === 0 ? (
          <p className="p-3 text-muted-foreground text-xs">
            Step through a program to record a trace.
          </p>
        ) : (
          <table className="w-full select-text font-mono text-xs">
            <thead className="sticky top-0 z-10 bg-background text-[10px] text-muted-foreground uppercase tracking-wide">
              <tr>
                <th className="w-14 px-2 py-0.5 text-right font-medium">Step</th>
                <th className="w-24 px-2 py-0.5 text-left font-medium">Address</th>
                <th className="px-2 py-0.5 text-left font-medium">Instruction</th>
                <th className="px-2 py-0.5 text-left font-medium">Changes</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e, i) => (
                <tr
                  key={e.step}
                  className={cn('cursor-pointer hover:bg-muted/60', i % 2 === 1 && 'bg-muted/20')}
                  onClick={() => useUi.getState().set({ inspectPc: e.pc, rightTab: 'inspector' })}
                >
                  <td className="px-2 py-0.5 text-right text-muted-foreground tabular-nums">
                    {e.step}
                  </td>
                  <td className="px-2 py-0.5 tabular-nums">{hex32(e.pc)}</td>
                  <td className="truncate px-2 py-0.5">{e.text}</td>
                  <td className="truncate px-2 py-0.5 text-muted-foreground">{e.changes}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

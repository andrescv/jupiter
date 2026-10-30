import { disassemble } from '@jupitersim/isa';
import type { ProgramLine } from '@jupitersim/link';
import { useVirtualizer } from '@tanstack/react-virtual';
import { memo, useEffect, useRef } from 'react';
import { Badge } from '@/components/ui/badge';
import { Kbd } from '@/components/ui/kbd';
import { cn } from '@/lib/utils';
import { useClient } from '../app/context.ts';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import { baseName, useProgramRows } from '../hooks/useProgram.ts';
import { useSimTick } from '../hooks/useSim.ts';
import { useUi } from '../stores/ui.ts';
import { useWorkspace } from '../stores/workspace.ts';
import { formatBytes, hex16, hex32 } from './format.ts';

const ROW_HEIGHT = 24;
const MANUAL_SCROLL_GRACE_MS = 2000;

/** Instruction bits at `pc` (handles halfword-aligned instructions when RVC is on). */
export function instrWord(client: SimulatorClient, pc: number, len: 2 | 4): number {
  let w = client.byte(pc) | (client.byte(pc + 1) << 8);
  if (len === 4) w |= (client.byte(pc + 2) << 16) | (client.byte(pc + 3) << 24);
  return w | 0;
}

interface RowProps {
  client: SimulatorClient;
  line: ProgramLine;
  pc: number;
  isPc: boolean;
  hasBreakpoint: boolean;
  word: number;
  showFile: boolean;
  isInspected: boolean;
  start: number;
}

const Row = memo(function Row({
  client,
  line,
  pc,
  isPc,
  hasBreakpoint,
  word,
  showFile,
  isInspected,
  start,
}: RowProps) {
  const compressed = line.len === 2;
  const basic =
    line.pseudoOf !== undefined
      ? line.basic
      : (disassemble(compressed ? word & 0xffff : word, { pc }) ?? line.basic);
  const first = line.pseudoIndex === undefined || line.pseudoIndex === 0;
  const inGroup = line.pseudoOf !== undefined;
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: virtualized row; click inspects, Enter via tabIndex
    <div
      className={cn(
        'group absolute inset-x-0 flex items-center gap-2 border-l-2 border-transparent px-1 font-mono text-xs',
        isPc && 'border-pc bg-pc/20',
        !isPc && isInspected && 'bg-accent/60',
        !isPc && 'hover:bg-muted/60',
      )}
      style={{ height: ROW_HEIGHT, transform: `translateY(${start}px)` }}
      onClick={() => useUi.getState().set({ inspectPc: pc, rightTab: 'inspector' })}
      onKeyDown={(e) => {
        if (e.key === 'Enter') useUi.getState().set({ inspectPc: pc, rightTab: 'inspector' });
      }}
      tabIndex={-1}
    >
      <button
        type="button"
        className="flex size-4 shrink-0 items-center justify-center"
        onClick={(e) => {
          e.stopPropagation();
          void client.toggleBreakpoint(pc);
        }}
        aria-label={hasBreakpoint ? 'Remove breakpoint' : 'Set breakpoint'}
        aria-pressed={hasBreakpoint}
      >
        <span
          className={cn(
            'size-2.5 rounded-full border',
            hasBreakpoint
              ? 'border-breakpoint bg-breakpoint'
              : 'border-muted-foreground/40 opacity-0 hover:opacity-100 group-hover:opacity-60',
          )}
        />
      </button>
      <span
        className={cn(
          'w-20 shrink-0 tabular-nums',
          isPc ? 'text-pc-foreground' : 'text-muted-foreground',
        )}
      >
        {hex32(pc)}
      </span>
      <span className="w-20 shrink-0 tabular-nums text-muted-foreground">
        {compressed ? (
          <>
            {hex16(word)}
            <Badge variant="outline" className="ml-1 h-3.5 px-0.5 text-[9px]">
              C
            </Badge>
          </>
        ) : (
          hex32(word)
        )}
      </span>
      <span className="flex w-56 shrink-0 items-center gap-1 truncate">
        {inGroup && (
          <span
            className={cn(
              'h-4 w-0.5 shrink-0 rounded bg-muted-foreground/40',
              first && 'bg-muted-foreground/70',
            )}
            aria-hidden
          />
        )}
        <span className="truncate">{basic}</span>
        {inGroup && first && (
          <Badge variant="secondary" className="h-4 shrink-0 px-1 text-[9px]">
            {line.pseudoOf}
          </Badge>
        )}
      </span>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: double-click opens the source line */}
      <span
        className="min-w-0 flex-1 cursor-pointer truncate text-muted-foreground"
        onDoubleClick={(e) => {
          e.stopPropagation();
          useWorkspace.getState().jumpTo(line.file, line.span.line, line.span.col);
          useUi.getState().set({ view: 'editor' });
        }}
        title={
          first ? `${baseName(line.file)}:${line.span.line} (double-click to open)` : undefined
        }
      >
        {first ? line.source.trim() : ''}
      </span>
      {showFile && (
        <span className="w-24 shrink-0 truncate text-[10px] text-muted-foreground">
          {baseName(line.file)}
        </span>
      )}
    </div>
  );
});

export function TextSegment() {
  const client = useClient();
  useSimTick(client);
  const { program, pcs, rows, fileCount } = useProgramRows(client);
  const inspectPc = useUi((s) => s.inspectPc);
  const parentRef = useRef<HTMLDivElement>(null);
  const lastManualScroll = useRef(0);
  const programmatic = useRef(false);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 12,
  });

  // Follow the pc: scroll it into view (centered) unless the user scrolled recently.
  const pc = client.pc;
  useEffect(() => {
    const el = parentRef.current;
    if (!el || rows.length === 0) return;
    const idx = pcs.indexOf(pc);
    if (idx < 0) return;
    const top = idx * ROW_HEIGHT;
    const visible = top >= el.scrollTop && top + ROW_HEIGHT <= el.scrollTop + el.clientHeight;
    if (visible) return;
    if (performance.now() - lastManualScroll.current < MANUAL_SCROLL_GRACE_MS) return;
    programmatic.current = true;
    virtualizer.scrollToIndex(idx, { align: 'center' });
    requestAnimationFrame(() => {
      programmatic.current = false;
    });
  }, [pc, pcs, rows.length, virtualizer]);

  if (program === null)
    return (
      <div className="flex h-full flex-col items-center justify-center gap-2 text-muted-foreground text-sm">
        <p>Assemble a program to see the text segment</p>
        <p className="flex items-center gap-1 text-xs">
          Press <Kbd>F6</Kbd> to assemble the open files
        </p>
      </div>
    );

  const items = virtualizer.getVirtualItems();
  const showFile = fileCount > 1;

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-3 border-b px-2 py-1 text-[11px] text-muted-foreground">
        <span className="font-medium text-foreground">Text</span>
        <span className="font-mono">{hex32(program.text.start)}</span>
        <span>{formatBytes(program.text.bytes.length)}</span>
        <span>{rows.length} instructions</span>
        <span className="ml-auto truncate">
          entry <span className="font-mono">{program.entrySymbol}</span>{' '}
          <span className="font-mono">{hex32(program.entry)}</span>
        </span>
      </div>
      <div className="flex items-center gap-2 border-b bg-muted/30 px-1 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
        <span className="size-4 shrink-0" />
        <span className="w-20 shrink-0">Address</span>
        <span className="w-20 shrink-0">Code</span>
        <span className="w-56 shrink-0">Basic</span>
        <span className="flex-1">Source</span>
        {showFile && <span className="w-24 shrink-0">File</span>}
      </div>
      <div
        ref={parentRef}
        className="min-h-0 flex-1 overflow-auto"
        onScroll={() => {
          if (!programmatic.current) lastManualScroll.current = performance.now();
        }}
        onWheel={() => {
          lastManualScroll.current = performance.now();
        }}
      >
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {items.map((item) => {
            const line = rows[item.index]!;
            const rowPc = pcs[item.index]!;
            return (
              <Row
                key={rowPc}
                client={client}
                line={line}
                pc={rowPc}
                isPc={rowPc === pc}
                hasBreakpoint={client.breakpoints.has(rowPc)}
                word={instrWord(client, rowPc, line.len)}
                showFile={showFile}
                isInspected={inspectPc === rowPc}
                start={item.start}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

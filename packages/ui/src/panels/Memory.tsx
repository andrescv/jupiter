import { GLOBAL_POINTER } from '@jupitersim/isa';
import { useVirtualizer } from '@tanstack/react-virtual';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { useClient } from '../app/context.ts';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import { useSimTick } from '../hooks/useSim.ts';
import { type MemoryDisplay, useUi } from '../stores/ui.ts';
import { EditableValue } from './EditableValue.tsx';
import { ascii4, formatByte, hex32, parseInt32 } from './format.ts';

const ROW_HEIGHT = 22;
/** Rows rendered around the current address (the window scrolls inside the panel). */
const WINDOW_ROWS = 256;
const PAGE_ROWS = 16;

const DISPLAYS: { id: MemoryDisplay; label: string }[] = [
  { id: 'hex', label: 'hex' },
  { id: 'dec', label: 'dec' },
  { id: 'unsigned', label: 'uns' },
  { id: 'ascii', label: 'ascii' },
];

/** Resolve a "go to" string: hex/decimal number or a symbol name (globals, then any file's locals). */
export function resolveAddress(client: SimulatorClient, text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const n = parseInt32(t);
  if (n !== null && /^[+-]?(0x|0b|\d)/i.test(t)) return n;
  const p = client.program;
  if (p === null) return null;
  const g = p.symbols.globals.get(t);
  if (g !== undefined) return g;
  for (const m of p.symbols.locals.values()) {
    const v = m.get(t);
    if (v !== undefined) return v;
  }
  return null;
}

interface RowProps {
  client: SimulatorClient;
  addr: number;
  display: MemoryDisplay;
  allocated: boolean;
  changed: boolean;
  step: number;
  start: number;
  mark: 'sp' | 'gp' | 'heap' | null;
  word: number;
}

const Row = memo(function Row({
  client,
  addr,
  display,
  allocated,
  changed,
  step,
  start,
  mark,
  word,
}: RowProps) {
  return (
    <div
      className={cn(
        'absolute inset-x-0 grid grid-cols-[5.5rem_repeat(4,minmax(2rem,1fr))_3rem_6rem] items-center gap-1 px-2 font-mono text-xs',
        !allocated && 'text-muted-foreground/50',
        mark === 'sp' && 'bg-pc/10',
      )}
      style={{ height: ROW_HEIGHT, transform: `translateY(${start}px)` }}
    >
      <span className="tabular-nums text-muted-foreground">
        {hex32(addr)}
        {mark && <span className="ml-1 text-[9px] text-pc-foreground">{mark}</span>}
      </span>
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="select-text text-right tabular-nums">
          {formatByte((word >>> (8 * i)) & 0xff, display)}
        </span>
      ))}
      <span className="select-text whitespace-pre text-muted-foreground">{ascii4(word)}</span>
      <EditableValue
        key={`${addr}-${step}`}
        text={hex32(word)}
        changed={changed}
        onCommit={(text) => {
          const v = parseInt32(text);
          if (v === null) return false;
          void client.writeWord(addr, v);
          return true;
        }}
      />
    </div>
  );
});

export function MemoryPanel() {
  const client = useClient();
  useSimTick(client);
  const address = useUi((s) => s.memoryAddress);
  const display = useUi((s) => s.memoryDisplay);
  const set = useUi((s) => s.set);
  const [goto, setGoto] = useState('');
  const [segment, setSegment] = useState<string>('');
  const parentRef = useRef<HTMLDivElement>(null);
  const program = client.program;

  // The window starts a few pages before `address` so the user can scroll up a little too.
  const base = useMemo(() => {
    const aligned = (address & ~0x3) >>> 0;
    const before = Math.min(aligned, PAGE_ROWS * 4 * 2);
    return (aligned - before) >>> 0;
  }, [address]);
  const rowCount = Math.min(WINDOW_ROWS, Math.floor((0x100000000 - base) / 4));

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => parentRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  });

  // Scroll so that `address` is the first visible row whenever it changes.
  useEffect(() => {
    const idx = Math.floor((((address & ~0x3) >>> 0) - base) / 4);
    if (idx >= 0 && idx < rowCount) virtualizer.scrollToIndex(idx, { align: 'start' });
  }, [address, base, rowCount, virtualizer]);

  const segments = useMemo(() => {
    const out: { id: string; label: string; addr: () => number }[] = [];
    if (program) {
      out.push({ id: 'text', label: 'Text', addr: () => program.text.start });
      for (const s of program.segments)
        if (s.name !== 'text') out.push({ id: s.name, label: `.${s.name}`, addr: () => s.start });
    }
    out.push({ id: 'heap', label: 'Heap', addr: () => client.heap });
    out.push({
      id: 'stack',
      label: 'Stack (sp)',
      addr: () => ((client.x[2]! >>> 0) - PAGE_ROWS * 4 + 16) >>> 0,
    });
    out.push({ id: 'gp', label: 'gp', addr: () => client.x[3]! >>> 0 || GLOBAL_POINTER });
    return out;
  }, [program, client]);

  const page = (rows: number) => {
    const next = Math.max(0, Math.min(0xfffffffc, address + rows * 4));
    set({ memoryAddress: next >>> 0 });
    setSegment('');
  };

  const items = virtualizer.getVirtualItems();
  const sp = client.x[2]! >>> 0;
  const gp = client.x[3]! >>> 0;
  const heap = client.heap >>> 0;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: PageUp/PageDown page the view when the panel is focused
    <div
      className="flex h-full min-h-0 flex-col outline-none"
      onKeyDown={(e) => {
        if (e.key === 'PageUp') {
          e.preventDefault();
          page(-PAGE_ROWS);
        } else if (e.key === 'PageDown') {
          e.preventDefault();
          page(PAGE_ROWS);
        }
      }}
    >
      <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1">
        <Select
          value={segment}
          onValueChange={(v) => {
            setSegment(v);
            const s = segments.find((x) => x.id === v);
            if (s) set({ memoryAddress: s.addr() >>> 0 });
          }}
        >
          <SelectTrigger size="sm" className="h-6 w-28 text-xs" aria-label="Segment">
            <SelectValue placeholder="Segment" />
          </SelectTrigger>
          <SelectContent>
            {segments.map((s) => (
              <SelectItem key={s.id} value={s.id} className="text-xs">
                {s.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          value={goto}
          onChange={(e) => setGoto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return;
            const a = resolveAddress(client, goto);
            if (a === null) return;
            set({ memoryAddress: a >>> 0 });
            setSegment('');
          }}
          placeholder="Go to 0x…, 42 or symbol"
          className="h-6 w-40 font-mono text-xs"
          aria-label="Go to address"
          spellCheck={false}
        />
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => page(-PAGE_ROWS)}
          aria-label="Previous page"
        >
          <ChevronUp />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          onClick={() => page(PAGE_ROWS)}
          aria-label="Next page"
        >
          <ChevronDown />
        </Button>
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          className="ml-auto"
          value={display}
          onValueChange={(v) => {
            if (v) set({ memoryDisplay: v as MemoryDisplay });
          }}
          aria-label="Byte display"
        >
          {DISPLAYS.map((d) => (
            <ToggleGroupItem key={d.id} value={d.id} className="h-5 min-w-0 px-1.5 text-[10px]">
              {d.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
      </div>
      <div className="grid grid-cols-[5.5rem_repeat(4,minmax(2rem,1fr))_3rem_6rem] gap-1 border-b bg-muted/30 px-2 py-0.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
        <span>Address</span>
        <span className="text-right">+0</span>
        <span className="text-right">+1</span>
        <span className="text-right">+2</span>
        <span className="text-right">+3</span>
        <span>ascii</span>
        <span>word</span>
      </div>
      {/* biome-ignore lint/a11y/noNoninteractiveTabindex: the scroll region takes focus for paging keys */}
      <div ref={parentRef} className="min-h-0 flex-1 overflow-auto" tabIndex={0}>
        <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
          {items.map((item) => {
            const addr = (base + item.index * 4) >>> 0;
            const mark = addr === sp ? 'sp' : addr === gp ? 'gp' : addr === heap ? 'heap' : null;
            return (
              <Row
                key={addr}
                client={client}
                addr={addr}
                display={display}
                allocated={client.hasPage(addr)}
                changed={client.changedMem.has(addr)}
                step={client.step}
                start={item.start}
                mark={mark}
                word={client.word(addr)}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}

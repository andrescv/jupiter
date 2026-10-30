import type { CacheBlockView, CacheConfig } from '@jupitersim/sim';
import { useMemo } from 'react';
import { Label } from '@/components/ui/label';
import { Progress } from '@/components/ui/progress';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useClient } from '../app/context.ts';
import { useSimTick } from '../hooks/useSim.ts';
import { useSettings } from '../stores/settings.ts';
import { formatBytes } from './format.ts';

const POW2 = (from: number, to: number): number[] => {
  const out: number[] = [];
  for (let v = from; v <= to; v *= 2) out.push(v);
  return out;
};
const ASSOC = POW2(1, 16);
const BLOCK_SIZES = POW2(4, 256);
const NUM_BLOCKS = POW2(1, 256);
const POLICIES: CacheConfig['policy'][] = ['LRU', 'FIFO', 'RAND'];

const STATE_CLASS: Record<CacheBlockView['state'], string> = {
  empty: 'bg-muted text-muted-foreground',
  hit: 'bg-pc/30',
  miss: 'bg-destructive/20',
};

function NumberSelect({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: number;
  options: number[];
  onChange: (v: number) => void;
  disabled: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id} className="text-xs">
        {label}
      </Label>
      <Select value={String(value)} onValueChange={(v) => onChange(Number(v))} disabled={disabled}>
        <SelectTrigger id={id} size="sm" className="h-6 w-20 text-xs">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((o) => (
            <SelectItem key={o} value={String(o)} className="text-xs">
              {o}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function CachePanel() {
  const client = useClient();
  useSimTick(client);
  const settings = useSettings((s) => s.settings.cache);
  const update = useSettings((s) => s.update);
  const view = client.cache;
  const running = client.status === 'running';

  const apply = (patch: Partial<typeof settings>) => {
    const next = { ...settings, ...patch };
    update({ cache: next });
    const cfg: CacheConfig = {
      associativity: next.associativity,
      blockSize: next.blockSize,
      numBlocks: next.numBlocks,
      policy: next.policy,
    };
    void client.configureCache(next.enabled ? cfg : null);
  };

  const sets = useMemo(() => {
    if (!view) return [];
    const bySet = new Map<number, CacheBlockView[]>();
    for (const b of view.blocks) {
      const arr = bySet.get(b.set) ?? [];
      arr.push(b);
      bySet.set(b.set, arr);
    }
    return [...bySet.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([set, blocks]) => ({ set, blocks: blocks.sort((a, b) => a.way - b.way) }));
  }, [view]);

  const cfg = view?.config ?? settings;
  const size = cfg.blockSize * cfg.numBlocks;
  const numSets = Math.max(1, Math.floor(cfg.numBlocks / cfg.associativity));
  const enabled = view !== null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-auto">
      <div className="flex items-center justify-between border-b px-2 py-1">
        <Label htmlFor="cache-enabled" className="text-xs">
          Cache simulator
        </Label>
        <Switch
          id="cache-enabled"
          className="scale-75"
          checked={settings.enabled}
          disabled={running}
          onCheckedChange={(on) => apply({ enabled: on })}
        />
      </div>
      {!enabled && !settings.enabled && (
        <p className="px-2 py-2 text-muted-foreground text-xs">
          Enable the cache simulator in Settings or with the switch above. Loads and stores are then
          tracked through a configurable direct-mapped or set-associative cache.
        </p>
      )}
      {!enabled && settings.enabled && (
        <p className="px-2 py-2 text-muted-foreground text-xs">
          The cache will be active once a program is assembled.
        </p>
      )}
      <div className="space-y-1 border-b px-2 py-2">
        <NumberSelect
          id="cache-assoc"
          label="Associativity"
          value={settings.associativity}
          options={ASSOC}
          onChange={(v) => apply({ associativity: v })}
          disabled={running}
        />
        <NumberSelect
          id="cache-block"
          label="Block size (bytes)"
          value={settings.blockSize}
          options={BLOCK_SIZES}
          onChange={(v) => apply({ blockSize: v })}
          disabled={running}
        />
        <NumberSelect
          id="cache-blocks"
          label="Blocks"
          value={settings.numBlocks}
          options={NUM_BLOCKS}
          onChange={(v) => apply({ numBlocks: v })}
          disabled={running}
        />
        <div className="flex items-center justify-between gap-2">
          <Label htmlFor="cache-policy" className="text-xs">
            Replacement
          </Label>
          <Select
            value={settings.policy}
            onValueChange={(v) => apply({ policy: v as CacheConfig['policy'] })}
            disabled={running}
          >
            <SelectTrigger id="cache-policy" size="sm" className="h-6 w-20 text-xs">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {POLICIES.map((p) => (
                <SelectItem key={p} value={p} className="text-xs">
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <p className="pt-1 text-[11px] text-muted-foreground">
          {formatBytes(size)} total · {numSets} set{numSets === 1 ? '' : 's'} × {cfg.associativity}{' '}
          way{cfg.associativity === 1 ? '' : 's'}
        </p>
      </div>
      {view && (
        <>
          <div className="space-y-1 border-b px-2 py-2 text-xs">
            <div className="grid grid-cols-3 gap-1 text-center">
              <Stat label="accesses" value={view.stats.accesses} />
              <Stat label="hits" value={view.stats.hits} className="text-pc-foreground" />
              <Stat label="misses" value={view.stats.misses} className="text-destructive" />
            </div>
            <div className="flex items-center gap-2">
              <Progress value={view.stats.hitRate * 100} className="h-1.5" />
              <span className="w-12 text-right font-mono tabular-nums">
                {(view.stats.hitRate * 100).toFixed(1)}%
              </span>
            </div>
          </div>
          <div className="px-2 py-2">
            <div className="mb-1 flex gap-2 text-[10px] text-muted-foreground">
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm bg-pc/30" /> hit
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm bg-destructive/20" /> miss
              </span>
              <span className="flex items-center gap-1">
                <span className="size-2 rounded-sm bg-muted" /> empty
              </span>
            </div>
            <div className="space-y-1">
              {sets.map((s) => (
                <div key={s.set} className="flex items-center gap-1">
                  <span className="w-8 shrink-0 font-mono text-[10px] text-muted-foreground">
                    s{s.set}
                  </span>
                  <div
                    className="grid flex-1 gap-1"
                    style={{
                      gridTemplateColumns: `repeat(${Math.min(s.blocks.length, 8)}, minmax(0, 1fr))`,
                    }}
                  >
                    {s.blocks.map((b) => (
                      <Tooltip key={`${b.set}-${b.way}`}>
                        <TooltipTrigger asChild>
                          <div
                            className={cn(
                              'flex h-7 flex-col items-center justify-center rounded border font-mono text-[10px] leading-3',
                              STATE_CLASS[b.state],
                              !b.valid && 'border-dashed',
                            )}
                          >
                            <span>{b.valid ? `0x${b.tag.toString(16)}` : '—'}</span>
                            <span className="text-[9px] text-muted-foreground">
                              {b.valid ? `age ${b.age}` : 'empty'}
                            </span>
                          </div>
                        </TooltipTrigger>
                        <TooltipContent side="left" className="font-mono text-xs">
                          <div>
                            set {b.set}, way {b.way}
                          </div>
                          <div>valid: {b.valid ? 'yes' : 'no'}</div>
                          <div>tag: 0x{b.tag.toString(16)}</div>
                          <div>age: {b.age}</div>
                          <div>last access: {b.state}</div>
                        </TooltipContent>
                      </Tooltip>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function Stat({ label, value, className }: { label: string; value: number; className?: string }) {
  return (
    <div className="rounded border px-1 py-0.5">
      <div className={cn('font-mono text-sm tabular-nums', className)}>{value}</div>
      <div className="text-[10px] text-muted-foreground">{label}</div>
    </div>
  );
}

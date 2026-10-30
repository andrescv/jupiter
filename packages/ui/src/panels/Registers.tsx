import { F_ABI, RM_NAMES, X_ABI } from '@jupitersim/isa';
import { bitsToF32, f32ToBits } from '@jupitersim/sim';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import { useClient } from '../app/context.ts';
import { useSimTick } from '../hooks/useSim.ts';
import { WhatChanged } from '../inspector/WhatChanged.tsx';
import { fflagNames } from '../inspector/whatChanged.ts';
import { type FloatDisplay, type IntDisplay, useUi } from '../stores/ui.ts';
import { EditableValue } from './EditableValue.tsx';
import {
  formatDouble,
  formatInt,
  formatSingle,
  hex32,
  isBoxedSingle,
  parseFloatText,
  parseInt32,
} from './format.ts';

type RegView = 'x' | 'f' | 'csr';

const INT_DISPLAYS: { id: IntDisplay; label: string }[] = [
  { id: 'hex', label: 'hex' },
  { id: 'dec', label: 'dec' },
  { id: 'unsigned', label: 'uns' },
  { id: 'ascii', label: 'ascii' },
];

const toggleItemClass = 'h-5 min-w-0 px-1.5 text-[10px]';

function Header({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-10 grid grid-cols-[5.5rem_1fr] border-b bg-sidebar px-2 py-0.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
      {children}
    </div>
  );
}

function IntegerRegisters() {
  const client = useClient();
  useSimTick(client);
  const display = useUi((s) => s.intDisplay);
  const step = client.step;
  const commit = (i: number) => (text: string) => {
    const v = parseInt32(text);
    if (v === null) return false;
    void client.setRegister(i, v);
    return true;
  };
  return (
    <div>
      <Header>
        <span>Reg</span>
        <span>Value</span>
      </Header>
      <div className="grid grid-cols-[5.5rem_1fr] items-center border-b bg-pc/10 px-2 py-0.5 text-xs">
        <span className="font-mono text-pc-foreground">pc</span>
        <EditableValue text={hex32(client.pc)} onCommit={() => false} disabled />
      </div>
      {Array.from({ length: 32 }, (_, i) => (
        <div
          key={X_ABI[i]}
          className={cn(
            'grid grid-cols-[5.5rem_1fr] items-center px-2 py-0.5 text-xs hover:bg-muted/50',
            i % 2 === 1 && 'bg-muted/20',
          )}
        >
          <span className="font-mono">
            {X_ABI[i]}
            <span className="ml-1 text-[10px] text-muted-foreground">x{i}</span>
          </span>
          <EditableValue
            key={`${X_ABI[i]}-${step}`}
            text={formatInt(client.x[i]!, display)}
            onCommit={commit(i)}
            disabled={i === 0}
            changed={client.changedX.has(i)}
            title={
              display === 'hex'
                ? `${client.x[i]} (${client.x[i]! >>> 0} unsigned)`
                : hex32(client.x[i]!)
            }
          />
        </div>
      ))}
    </div>
  );
}

function FloatRegisters() {
  const client = useClient();
  useSimTick(client);
  const display = useUi((s) => s.floatDisplay);
  const step = client.step;
  const commit = (i: number) => (text: string) => {
    const v = parseFloatText(text);
    if (v === null) return false;
    void client.setFRegister(i, f32ToBits(v), 0xffffffff);
    return true;
  };
  return (
    <div>
      <Header>
        <span>Reg</span>
        <span>Value</span>
      </Header>
      {Array.from({ length: 32 }, (_, i) => {
        const lo = client.fw[2 * i]!;
        const hi = client.fw[2 * i + 1]!;
        const boxed = isBoxedSingle(hi);
        let text: string;
        if (display === 'float')
          text = boxed ? formatSingle(bitsToF32(lo)) : formatDouble(client.f[i]!);
        else text = boxed ? hex32(lo) : `${hex32(hi)}${hex32(lo).slice(2)}`;
        return (
          <div
            key={F_ABI[i]}
            className={cn(
              'grid grid-cols-[5.5rem_1fr] items-center px-2 py-0.5 text-xs hover:bg-muted/50',
              i % 2 === 1 && 'bg-muted/20',
            )}
          >
            <span className="font-mono">
              {F_ABI[i]}
              <span className="ml-1 text-[10px] text-muted-foreground">f{i}</span>
            </span>
            <span className="flex items-center gap-1">
              <EditableValue
                key={`${F_ABI[i]}-${step}`}
                text={text}
                onCommit={commit(i)}
                changed={client.changedF.has(i)}
                title={boxed ? `single ${hex32(lo)}` : `double ${hex32(hi)}${hex32(lo).slice(2)}`}
              />
              {!boxed && (
                <Badge variant="outline" className="h-4 shrink-0 px-1 text-[9px]" title="double">
                  d
                </Badge>
              )}
            </span>
          </div>
        );
      })}
    </div>
  );
}

const ALL_FLAGS = ['NV', 'DZ', 'OF', 'UF', 'NX'];

function CsrView() {
  const client = useClient();
  useSimTick(client);
  const fflags = client.fcsr & 0x1f;
  const frm = (client.fcsr >>> 5) & 7;
  const active = new Set(fflagNames(fflags));
  const row = (name: string, value: React.ReactNode, changed = false) => (
    <div
      key={name}
      className="grid grid-cols-[5.5rem_1fr] items-center px-2 py-0.5 text-xs hover:bg-muted/50"
    >
      <span className="font-mono">{name}</span>
      <span data-changed={changed ? 'true' : undefined} className="select-text font-mono">
        {value}
      </span>
    </div>
  );
  const csrChanged = client.lastDelta?.csr.length ? client.step : -1;
  return (
    <div>
      <Header>
        <span>CSR</span>
        <span>Value</span>
      </Header>
      {row(
        'fflags',
        <span key={csrChanged} className="flex gap-1">
          {ALL_FLAGS.map((f) => (
            <Badge
              key={f}
              variant={active.has(f) ? 'default' : 'outline'}
              className={cn('h-4 px-1 text-[9px]', !active.has(f) && 'text-muted-foreground')}
            >
              {f}
            </Badge>
          ))}
        </span>,
      )}
      {row('frm', `${RM_NAMES[frm] || '?'} (${frm})`)}
      {row('fcsr', hex32(client.fcsr))}
      {row('cycle', String(client.instret))}
      {row('instret', String(client.instret))}
      <p className="px-2 pt-2 text-[10px] text-muted-foreground">
        NV invalid · DZ divide by zero · OF overflow · UF underflow · NX inexact
      </p>
    </div>
  );
}

export function RegistersPanel() {
  const [view, setView] = useState<RegView>('x');
  const intDisplay = useUi((s) => s.intDisplay);
  const floatDisplay = useUi((s) => s.floatDisplay);
  const set = useUi((s) => s.set);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-2 py-1">
        <ToggleGroup
          type="single"
          size="sm"
          variant="outline"
          value={view}
          onValueChange={(v) => {
            if (v) setView(v as RegView);
          }}
          aria-label="Register file"
        >
          <ToggleGroupItem value="x" className={toggleItemClass}>
            x
          </ToggleGroupItem>
          <ToggleGroupItem value="f" className={toggleItemClass}>
            f
          </ToggleGroupItem>
          <ToggleGroupItem value="csr" className={toggleItemClass}>
            csr
          </ToggleGroupItem>
        </ToggleGroup>
        <div className="ml-auto">
          {view === 'x' && (
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              value={intDisplay}
              onValueChange={(v) => {
                if (v) set({ intDisplay: v as IntDisplay });
              }}
              aria-label="Integer display"
            >
              {INT_DISPLAYS.map((d) => (
                <ToggleGroupItem key={d.id} value={d.id} className={toggleItemClass}>
                  {d.label}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          )}
          {view === 'f' && (
            <ToggleGroup
              type="single"
              size="sm"
              variant="outline"
              value={floatDisplay}
              onValueChange={(v) => {
                if (v) set({ floatDisplay: v as FloatDisplay });
              }}
              aria-label="Float display"
            >
              <ToggleGroupItem value="float" className={toggleItemClass}>
                float
              </ToggleGroupItem>
              <ToggleGroupItem value="hex" className={toggleItemClass}>
                hex
              </ToggleGroupItem>
            </ToggleGroup>
          )}
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {view === 'x' && <IntegerRegisters />}
        {view === 'f' && <FloatRegisters />}
        {view === 'csr' && <CsrView />}
      </div>
      <div className="max-h-[40%] shrink-0 overflow-auto">
        <WhatChanged collapsible />
      </div>
    </div>
  );
}

import { ChevronDown, ChevronRight } from 'lucide-react';
import { useState } from 'react';
import { cn } from '@/lib/utils';
import { useClient } from '../app/context.ts';
import { useSimTick } from '../hooks/useSim.ts';
import { type ChangeLine, describeDelta } from './whatChanged.ts';

const KIND_CLASS: Record<ChangeLine['kind'], string> = {
  x: 'text-foreground',
  f: 'text-foreground',
  mem: 'text-foreground',
  csr: 'text-muted-foreground',
  heap: 'text-muted-foreground',
  pc: 'text-pc-foreground',
};

/** Lines describing the last executed instruction's effects. */
export function WhatChanged({ collapsible = false }: { collapsible?: boolean }) {
  const client = useClient();
  useSimTick(client);
  const [open, setOpen] = useState(true);
  const delta = client.lastDelta;
  const len = delta ? (client.line(delta.pc)?.len ?? 4) : 4;
  const lines = delta ? describeDelta(delta, len) : [];

  const body =
    delta === null ? (
      <p className="px-2 py-1 text-muted-foreground text-xs italic">
        Step the program to see what changed.
      </p>
    ) : (
      <ul className="select-text px-2 py-1 font-mono text-xs leading-5">
        {lines.map((l) => (
          <li key={`${client.step}-${l.text}`} className={cn(KIND_CLASS[l.kind])}>
            {l.text}
          </li>
        ))}
      </ul>
    );

  if (!collapsible)
    return (
      <section>
        <h3 className="px-2 pt-2 font-medium text-muted-foreground text-xs uppercase tracking-wide">
          What changed
        </h3>
        {body}
      </section>
    );

  return (
    <section className="border-t">
      <button
        type="button"
        className="flex w-full items-center gap-1 px-2 py-1 text-left font-medium text-muted-foreground text-xs uppercase tracking-wide hover:text-foreground"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        {open ? <ChevronDown className="size-3" /> : <ChevronRight className="size-3" />}
        What changed
        {delta && !open && (
          <span className="ml-auto font-normal normal-case tracking-normal">
            {lines.length} change{lines.length === 1 ? '' : 's'}
          </span>
        )}
      </button>
      {open && body}
    </section>
  );
}

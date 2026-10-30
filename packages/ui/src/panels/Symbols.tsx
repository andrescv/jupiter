import { useMemo, useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { useClient } from '../app/context.ts';
import { baseName, segmentOf, useProgramRows } from '../hooks/useProgram.ts';
import { useUi } from '../stores/ui.ts';
import { hex32 } from './format.ts';

interface SymbolRow {
  name: string;
  address: number;
  segment: string | null;
  scope: 'global' | string;
}

export function SymbolsPanel() {
  const client = useClient();
  const { program } = useProgramRows(client);
  const [filter, setFilter] = useState('');
  const set = useUi((s) => s.set);

  const groups = useMemo(() => {
    if (program === null) return [];
    const out: { title: string; rows: SymbolRow[] }[] = [];
    const sortRows = (rows: SymbolRow[]) => rows.sort((a, b) => a.address - b.address);
    const globals: SymbolRow[] = [];
    for (const [name, address] of program.symbols.globals)
      globals.push({ name, address, segment: segmentOf(program, address), scope: 'global' });
    out.push({ title: 'Globals', rows: sortRows(globals) });
    for (const [file, map] of program.symbols.locals) {
      const rows: SymbolRow[] = [];
      for (const [name, address] of map)
        if (program.symbols.globals.get(name) !== address)
          rows.push({ name, address, segment: segmentOf(program, address), scope: file });
      if (rows.length) out.push({ title: baseName(file), rows: sortRows(rows) });
    }
    return out;
  }, [program]);

  const q = filter.trim().toLowerCase();
  const visible = groups
    .map((g) => ({
      ...g,
      rows: q ? g.rows.filter((r) => r.name.toLowerCase().includes(q)) : g.rows,
    }))
    .filter((g) => g.rows.length > 0);

  const open = (row: SymbolRow) => {
    if (program?.lines.has(row.address)) set({ inspectPc: row.address, rightTab: 'inspector' });
    else set({ memoryAddress: row.address >>> 0, rightTab: 'memory' });
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="border-b px-2 py-1">
        <Input
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter symbols"
          className="h-6 text-xs"
          aria-label="Filter symbols"
          spellCheck={false}
        />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        {program === null ? (
          <p className="p-3 text-muted-foreground text-xs">Assemble a program to list symbols.</p>
        ) : visible.length === 0 ? (
          <p className="p-3 text-muted-foreground text-xs">No symbols match.</p>
        ) : (
          visible.map((g) => (
            <section key={g.title}>
              <h3 className="sticky top-0 z-10 border-b bg-sidebar px-2 py-0.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
                {g.title}
              </h3>
              {g.rows.map((r) => (
                <button
                  type="button"
                  key={`${g.title}:${r.name}`}
                  onClick={() => open(r)}
                  className="grid w-full grid-cols-[1fr_5.5rem_3.5rem] items-center gap-1 px-2 py-0.5 text-left text-xs hover:bg-muted/60"
                  title={program.lines.has(r.address) ? 'Inspect instruction' : 'Show in memory'}
                >
                  <span className="truncate font-mono">{r.name}</span>
                  <span className="font-mono text-muted-foreground tabular-nums">
                    {hex32(r.address)}
                  </span>
                  <span>
                    {r.segment && (
                      <Badge variant="outline" className="h-4 px-1 text-[9px]">
                        {r.segment}
                      </Badge>
                    )}
                  </span>
                </button>
              ))}
            </section>
          ))
        )}
      </div>
    </div>
  );
}

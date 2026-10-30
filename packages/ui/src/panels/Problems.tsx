import { AlertTriangle, CircleX } from 'lucide-react';
import { useMemo } from 'react';
import { baseName } from '../hooks/useProgram.ts';
import { useUi } from '../stores/ui.ts';
import { type Problem, useWorkspace } from '../stores/workspace.ts';

export function ProblemsPanel() {
  const problems = useWorkspace((s) => s.problems);
  const groups = useMemo(() => {
    const byFile = new Map<string, Problem[]>();
    for (const p of problems) {
      const arr = byFile.get(p.file) ?? [];
      arr.push(p);
      byFile.set(p.file, arr);
    }
    return [...byFile.entries()].map(([file, items]) => ({
      file,
      items: items.sort(
        (a, b) =>
          a.diagnostic.span.line - b.diagnostic.span.line ||
          a.diagnostic.span.col - b.diagnostic.span.col,
      ),
    }));
  }, [problems]);

  if (problems.length === 0)
    return <p className="p-3 text-muted-foreground text-xs">No problems.</p>;

  const open = (p: Problem) => {
    useWorkspace.getState().jumpTo(p.file, p.diagnostic.span.line, p.diagnostic.span.col);
    useUi.getState().set({ view: 'editor' });
  };

  return (
    <div className="h-full min-h-0 overflow-auto">
      {groups.map((g) => (
        <section key={g.file}>
          <h3 className="sticky top-0 z-10 border-b bg-background px-2 py-0.5 font-medium text-[10px] text-muted-foreground uppercase tracking-wide">
            {baseName(g.file)}{' '}
            <span className="font-normal normal-case tracking-normal">({g.items.length})</span>
          </h3>
          {g.items.map((p) => (
            <button
              type="button"
              key={`${p.diagnostic.span.line}:${p.diagnostic.span.col}:${p.diagnostic.message}`}
              onClick={() => open(p)}
              className="flex w-full items-start gap-1.5 px-2 py-0.5 text-left text-xs hover:bg-muted/60"
            >
              {p.diagnostic.severity === 'error' ? (
                <CircleX className="mt-0.5 size-3 shrink-0 text-destructive" />
              ) : (
                <AlertTriangle className="mt-0.5 size-3 shrink-0 text-changed-foreground" />
              )}
              <span className="min-w-0 flex-1">
                <span className="font-mono text-muted-foreground">
                  {p.diagnostic.span.line}:{p.diagnostic.span.col}
                </span>{' '}
                <span className="select-text">{p.diagnostic.message}</span>
                {p.diagnostic.hint && (
                  <span className="block select-text text-muted-foreground">
                    {p.diagnostic.hint}
                  </span>
                )}
              </span>
            </button>
          ))}
        </section>
      ))}
    </div>
  );
}

import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { cn } from '@/lib/utils';
import { EXAMPLES, type Example, openExample } from './sources.ts';

export function DifficultyDots({ level, className }: { level: number; className?: string }) {
  return (
    <span
      role="img"
      className={cn('inline-flex items-center gap-0.5', className)}
      aria-label={`difficulty ${level} of 3`}
    >
      {[1, 2, 3].map((i) => (
        <span
          key={i}
          className={cn(
            'size-1.5 rounded-full',
            i <= level ? 'bg-foreground/70' : 'bg-foreground/15',
          )}
        />
      ))}
    </span>
  );
}

function ExampleCard({ example, onOpen }: { example: Example; onOpen: (e: Example) => void }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(example)}
      className="flex flex-col items-start gap-1 rounded-md border bg-card p-3 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex w-full items-center justify-between gap-2">
        <span className="font-medium text-sm">{example.title}</span>
        <DifficultyDots level={example.difficulty} />
      </div>
      <p className="text-muted-foreground text-xs">{example.description}</p>
      <div className="mt-1 flex items-center gap-1.5">
        <Badge variant="secondary" className="h-4 px-1.5 text-[10px]">
          {example.topic}
        </Badge>
        <span className="font-mono text-[10px] text-muted-foreground">{example.file}</span>
      </div>
    </button>
  );
}

export function ExamplesGallery({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const sorted = [...EXAMPLES].sort((a, b) => a.difficulty - b.difficulty);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle>Examples</DialogTitle>
          <DialogDescription>
            Small programs that show one idea each. Opening one creates a new untitled tab.
          </DialogDescription>
        </DialogHeader>
        <div className="grid max-h-[60vh] grid-cols-1 gap-2 overflow-y-auto sm:grid-cols-2">
          {sorted.map((e) => (
            <ExampleCard
              key={e.file}
              example={e}
              onOpen={(ex) => {
                openExample(ex);
                onOpenChange(false);
              }}
            />
          ))}
        </div>
      </DialogContent>
    </Dialog>
  );
}

import { ChevronLeft, Hammer, Pause, Play, RotateCcw, StepForward } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Kbd } from '@/components/ui/kbd';
import { Separator } from '@/components/ui/separator';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useSimTick } from '../hooks/useSim.ts';
import { useUi } from '../stores/ui.ts';
import { type ActionDef, formatShortcut } from './actions.ts';
import { useClient, usePlatform } from './context.ts';

function ToolButton({
  action,
  icon,
  isMac,
  disabled,
}: {
  action: ActionDef;
  icon: React.ReactNode;
  isMac: boolean;
  disabled?: boolean;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 gap-1.5 px-2"
          onClick={() => void action.run()}
          disabled={disabled}
          aria-label={action.title}
        >
          {icon}
          <span className="hidden text-xs md:inline">{action.title}</span>
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" className="flex items-center gap-2">
        {action.title}
        {action.shortcut && <Kbd>{formatShortcut(action.shortcut, isMac)}</Kbd>}
      </TooltipContent>
    </Tooltip>
  );
}

export function Toolbar({ actions }: { actions: Map<string, ActionDef> }) {
  const client = useClient();
  const platform = usePlatform();
  const isMac = platform.app.platform === 'darwin';
  useSimTick(client);
  const view = useUi((s) => s.view);
  const setUi = useUi((s) => s.set);
  const running = client.status === 'running';
  const a = (id: string) => actions.get(id)!;
  const status = statusText(client.status);
  return (
    <div
      className={cn(
        'flex h-9 shrink-0 items-center gap-1 border-b bg-sidebar px-2',
        isMac && 'pl-20 [-webkit-app-region:drag]',
      )}
    >
      <div className="flex items-center gap-0.5 [-webkit-app-region:no-drag]">
        <ToolButton
          action={a('run.assemble')}
          icon={<Hammer className="size-3.5" />}
          isMac={isMac}
          disabled={running}
        />
        <Separator orientation="vertical" className="mx-1 h-5" />
        {running ? (
          <ToolButton action={a('run.stop')} icon={<Pause className="size-3.5" />} isMac={isMac} />
        ) : (
          <ToolButton action={a('run.run')} icon={<Play className="size-3.5" />} isMac={isMac} />
        )}
        <ToolButton
          action={a('run.step')}
          icon={<StepForward className="size-3.5" />}
          isMac={isMac}
          disabled={running}
        />
        <ToolButton
          action={a('run.backstep')}
          icon={<ChevronLeft className="size-3.5" />}
          isMac={isMac}
          disabled={running || !client.canStepBack}
        />
        <ToolButton
          action={a('run.reset')}
          icon={<RotateCcw className="size-3.5" />}
          isMac={isMac}
          disabled={running || client.program === null}
        />
      </div>
      <div className="ml-auto flex items-center gap-2 [-webkit-app-region:no-drag]">
        <span className="font-mono text-muted-foreground text-xs" data-testid="status">
          {client.program
            ? `pc 0x${(client.pc >>> 0).toString(16).padStart(8, '0')} · ${client.step.toLocaleString()} steps · ${status}`
            : status}
        </span>
        <div className="flex rounded-md border p-0.5">
          <Button
            variant={view === 'editor' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setUi({ view: 'editor' })}
          >
            Editor
          </Button>
          <Button
            variant={view === 'simulator' ? 'secondary' : 'ghost'}
            size="sm"
            className="h-6 px-2 text-xs"
            onClick={() => setUi({ view: 'simulator' })}
          >
            Simulator
          </Button>
        </div>
      </div>
    </div>
  );
}

function statusText(s: string): string {
  switch (s) {
    case 'empty':
      return 'no program';
    case 'ready':
      return 'ready';
    case 'running':
      return 'running';
    case 'paused':
      return 'paused';
    case 'waiting-input':
      return 'waiting for input';
    case 'halted':
      return 'exited';
    case 'error':
      return 'error';
    default:
      return s;
  }
}

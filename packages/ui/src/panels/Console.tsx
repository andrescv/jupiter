import { ChevronRight, Copy, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { useClient } from '../app/context.ts';
import type { SimStatus } from '../core/SimulatorClient.ts';
import { useSimTick } from '../hooks/useSim.ts';
import { type ConsoleLine, useConsole } from '../stores/console.ts';
import { useSettings } from '../stores/settings.ts';
import { formatRate, hex32 } from './format.ts';

const STREAM_CLASS: Record<ConsoleLine['stream'], string> = {
  stdout: 'text-foreground',
  stderr: 'text-destructive',
  stdin: 'text-pc-foreground',
  info: 'text-muted-foreground italic',
};

/** Append an info line once per halt/trap transition. */
function useStatusLog(status: SimStatus) {
  const client = useClient();
  const prev = useRef<SimStatus>(status);
  useEffect(() => {
    if (prev.current === status) return;
    prev.current = status;
    const c = useConsole.getState();
    if (status === 'halted') c.info(`exit(${client.exitCode})`);
    else if (status === 'error' && client.trap) {
      const t = client.trap;
      c.info(
        `${t.message} at pc ${hex32(t.pc)}${t.addr !== undefined ? ` (address ${hex32(t.addr)})` : ''}`,
      );
    }
  }, [status, client]);
}

export function ConsolePanel() {
  const client = useClient();
  useSimTick(client);
  useStatusLog(client.status);
  const lines = useConsole((s) => s.lines);
  const partial = useConsole((s) => s.partial);
  const partialStream = useConsole((s) => s.partialStream);
  const inputMode = useConsole((s) => s.inputMode);
  const fontSize = useSettings((s) => s.settings.console.fontSize);
  const [input, setInput] = useState('');
  const scrollRef = useRef<HTMLDivElement>(null);
  const stickToBottom = useRef(true);
  const inputRef = useRef<HTMLInputElement>(null);

  // Auto-scroll unless the user scrolled up.
  // biome-ignore lint/correctness/useExhaustiveDependencies: scroll when content changes
  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickToBottom.current) el.scrollTop = el.scrollHeight;
  }, [lines, partial, inputMode]);

  useEffect(() => {
    if (inputMode !== null) inputRef.current?.focus();
  }, [inputMode]);

  const send = (text: string) => {
    const c = useConsole.getState();
    c.echoInput(text);
    c.setInputMode(null);
    setInput('');
    void client.sendInput(text);
  };

  const copyAll = () => {
    const text = [...lines.map((l) => l.text), partial].filter((t) => t !== '').join('\n');
    void navigator.clipboard?.writeText(text);
  };

  const running = client.status === 'running';

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-1 border-b px-1 py-0.5">
        {running && (
          <span className="flex items-center gap-1 rounded-full bg-pc/20 px-2 py-0.5 text-[10px] text-pc-foreground">
            <span className="size-1.5 animate-pulse rounded-full bg-pc" />
            {formatRate(client.ipsEstimate)}
          </span>
        )}
        {client.status === 'waiting-input' && (
          <span className="rounded-full bg-changed/40 px-2 py-0.5 text-[10px] text-changed-foreground">
            waiting for input
          </span>
        )}
        <div className="ml-auto flex items-center">
          <Tooltip>
            <TooltipTrigger asChild>
              <Button variant="ghost" size="icon-xs" onClick={copyAll} aria-label="Copy output">
                <Copy />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Copy output</TooltipContent>
          </Tooltip>
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-xs"
                onClick={() => useConsole.getState().clear()}
                aria-label="Clear console"
              >
                <Trash2 />
              </Button>
            </TooltipTrigger>
            <TooltipContent>Clear console</TooltipContent>
          </Tooltip>
        </div>
      </div>
      <div
        ref={scrollRef}
        className="min-h-0 flex-1 select-text overflow-auto px-2 py-1 font-mono"
        style={{ fontSize, lineHeight: 1.45 }}
        onScroll={(e) => {
          const el = e.currentTarget;
          stickToBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 4;
        }}
      >
        {lines.map((l) => (
          <div key={l.id} className={cn('whitespace-pre-wrap break-all', STREAM_CLASS[l.stream])}>
            {l.text || ' '}
          </div>
        ))}
        {partial !== '' && (
          <div className={cn('whitespace-pre-wrap break-all', STREAM_CLASS[partialStream])}>
            {partial}
          </div>
        )}
        {inputMode !== null && (
          <div className="flex items-center gap-1 text-pc-foreground">
            <ChevronRight className="size-3 shrink-0" />
            <input
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={(e) => {
                if (inputMode === 'char') {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    send('\n');
                  } else if (e.key.length === 1 && !e.metaKey && !e.ctrlKey) {
                    e.preventDefault();
                    send(e.key);
                  }
                  return;
                }
                if (e.key === 'Enter') {
                  e.preventDefault();
                  send(input);
                }
              }}
              className="min-w-0 flex-1 bg-transparent font-mono outline-none"
              style={{ fontSize }}
              placeholder={inputMode === 'char' ? 'press a key' : 'type a line and press Enter'}
              aria-label="Program input"
              spellCheck={false}
              autoComplete="off"
            />
          </div>
        )}
      </div>
    </div>
  );
}

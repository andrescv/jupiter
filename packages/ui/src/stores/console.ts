import { create } from 'zustand';

export interface ConsoleLine {
  id: number;
  text: string;
  stream: 'stdout' | 'stderr' | 'stdin' | 'info';
}

const MAX_LINES = 5000;

interface ConsoleState {
  lines: ConsoleLine[];
  /** Partial last line (not yet terminated by a newline) per stream. */
  partial: string;
  partialStream: 'stdout' | 'stderr';
  inputMode: 'line' | 'char' | null;
  append(text: string, stream: 'stdout' | 'stderr'): void;
  info(text: string): void;
  echoInput(text: string): void;
  setInputMode(mode: 'line' | 'char' | null): void;
  clear(): void;
}

let nextId = 1;

export const useConsole = create<ConsoleState>((set, get) => ({
  lines: [],
  partial: '',
  partialStream: 'stdout',
  inputMode: null,
  append(text, stream) {
    const st = get();
    let buf = st.partialStream === stream ? st.partial + text : st.partial + text;
    const lines = [...st.lines];
    if (st.partialStream !== stream && st.partial !== '') {
      lines.push({ id: nextId++, text: st.partial, stream: st.partialStream });
      buf = text;
    }
    let nl = buf.indexOf('\n');
    while (nl !== -1) {
      lines.push({ id: nextId++, text: buf.slice(0, nl), stream });
      buf = buf.slice(nl + 1);
      nl = buf.indexOf('\n');
    }
    if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
    set({ lines, partial: buf, partialStream: stream });
  },
  info(text) {
    const st = get();
    const lines = [...st.lines];
    if (st.partial !== '') lines.push({ id: nextId++, text: st.partial, stream: st.partialStream });
    lines.push({ id: nextId++, text, stream: 'info' });
    set({ lines, partial: '' });
  },
  echoInput(text) {
    const st = get();
    const lines = [
      ...st.lines,
      { id: nextId++, text: st.partial + text, stream: 'stdin' as const },
    ];
    set({ lines, partial: '' });
  },
  setInputMode(mode) {
    set({ inputMode: mode });
  },
  clear() {
    set({ lines: [], partial: '' });
  },
}));

import { F_ABI, X_ABI } from '@jupitersim/isa';
import type { StepDelta } from '@jupitersim/sim';
import { useEffect } from 'react';
import { create } from 'zustand';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import { hex32 } from '../panels/format.ts';
import { instrWord } from '../panels/TextSegment.tsx';

export interface TraceEntry {
  step: number;
  pc: number;
  text: string;
  /** First register/memory change, e.g. "a0 ← 0x0000002a". */
  changes: string;
}

export const TRACE_LIMIT = 200;

interface TraceState {
  entries: TraceEntry[];
  push(e: TraceEntry): void;
  /** Drop entries at or after `step` (back-step). */
  truncate(step: number): void;
  clear(): void;
}

export const useTrace = create<TraceState>((set, get) => ({
  entries: [],
  push(e) {
    const entries = [...get().entries, e];
    if (entries.length > TRACE_LIMIT) entries.splice(0, entries.length - TRACE_LIMIT);
    set({ entries });
  },
  truncate(step) {
    set({ entries: get().entries.filter((e) => e.step < step) });
  },
  clear() {
    set({ entries: [] });
  },
}));

export function summarizeDelta(d: StepDelta): string {
  const x = d.x[0];
  if (x) return `${X_ABI[x.index] ?? `x${x.index}`} ← ${hex32(x.new)}`;
  const f = d.f[0];
  if (f) return `${F_ABI[f.index] ?? `f${f.index}`} ← ${hex32(f.newLo)}`;
  const m = d.mem[0];
  if (m) return `mem[${hex32(m.addr)}] ← ${hex32(m.new)}`;
  if (d.nextPc !== (d.pc + 4) >>> 0 && d.nextPc !== (d.pc + 2) >>> 0)
    return `pc → ${hex32(d.nextPc)}`;
  return '';
}

/**
 * Record one trace entry per single step. The delta for a step arrives one tick after the
 * snapshot, so an entry is pushed when a *new* delta object shows up and the step counter has
 * advanced by exactly one since the last record. Runs (many steps at once) record only their
 * last instruction; a reset clears the ring.
 */
export function useTraceRecorder(client: SimulatorClient): void {
  useEffect(() => {
    let lastStep = client.step;
    let lastDelta = client.lastDelta;
    return client.subscribe(() => {
      const trace = useTrace.getState();
      if (client.step === 0 && lastStep !== 0) {
        trace.clear();
        lastStep = 0;
        lastDelta = client.lastDelta;
        return;
      }
      if (client.step < lastStep) {
        trace.truncate(client.step);
        lastStep = client.step;
        lastDelta = client.lastDelta;
        return;
      }
      const delta = client.lastDelta;
      if (delta === null || delta === lastDelta) return;
      lastDelta = delta;
      if (client.step === lastStep) return;
      const line = client.line(delta.pc);
      const len = line?.len ?? 4;
      const text = line?.basic ?? hex32(instrWord(client, delta.pc, len));
      trace.push({ step: client.step, pc: delta.pc, text, changes: summarizeDelta(delta) });
      lastStep = client.step;
    });
  }, [client]);
}

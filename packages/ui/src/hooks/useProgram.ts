import { STACK_POINTER } from '@jupitersim/isa';
import type { Program, ProgramLine } from '@jupitersim/link';
import { useMemo } from 'react';
import type { SimulatorClient } from '../core/SimulatorClient.ts';
import { useSimTick } from './useSim.ts';

export interface ProgramRows {
  program: Program | null;
  /** Instruction addresses in ascending order. */
  pcs: number[];
  /** Lines in the same order as `pcs`. */
  rows: ProgramLine[];
  /** Number of distinct files linked. */
  fileCount: number;
}

/** Addresses within 1 MiB below the initial stack pointer count as stack. */
const STACK_MARK = STACK_POINTER - 0x100000;

const EMPTY: ProgramRows = { program: null, pcs: [], rows: [], fileCount: 0 };

/** Sorted instruction list for the current program; recomputed only when the program changes. */
export function useProgramRows(client: SimulatorClient): ProgramRows {
  useSimTick(client);
  const program = client.program;
  return useMemo(() => {
    if (program === null) return EMPTY;
    const pcs = [...program.lines.keys()].sort((a, b) => a - b);
    const rows = pcs.map((pc) => program.lines.get(pc)!);
    const files = new Set(rows.map((r) => r.file));
    return { program, pcs, rows, fileCount: files.size };
  }, [program]);
}

export function baseName(file: string): string {
  const i = Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\'));
  return i >= 0 ? file.slice(i + 1) : file;
}

/** Name of the segment an address belongs to, or null if it is outside every segment. */
export function segmentOf(program: Program | null, addr: number): string | null {
  if (program === null) return null;
  const a = addr >>> 0;
  for (const s of program.segments)
    if (a >= s.start >>> 0 && a < (s.start + Math.max(s.bytes.length, 1)) >>> 0) return s.name;
  if (a >= program.heapStart >>> 0 && a <= STACK_POINTER) return a >= STACK_MARK ? 'stack' : 'heap';
  return null;
}

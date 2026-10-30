import type { Program, ProgramLine } from '@jupitersim/link';
import { describe, expect, it } from 'vitest';
import {
  applyPendingBreakpoints,
  breakpointLines,
  getPendingBreakpoints,
  lineToPcMap,
  pcToLine,
  takePendingBreakpoints,
  togglePendingBreakpoint,
} from './breakpoints.ts';

function line(address: number, file: string, l: number): ProgramLine {
  return {
    address,
    file,
    offset: 0,
    len: 4,
    span: { file, line: l, col: 3 },
    source: '',
    basic: '',
  };
}

function program(lines: ProgramLine[]): Program {
  return { lines: new Map(lines.map((l) => [l.address, l])) } as unknown as Program;
}

const prog = program([
  line(0x0, 'a.s', 3),
  line(0x4, 'a.s', 4), // `li` expanding to two instructions on line 4
  line(0x8, 'a.s', 4),
  line(0xc, 'b.s', 2),
]);

describe('line <-> pc mapping', () => {
  it('maps each line of a file to its first instruction address', () => {
    expect([...lineToPcMap(prog, 'a.s')]).toEqual([
      [3, 0x0],
      [4, 0x4],
    ]);
    expect(lineToPcMap(null, 'a.s').size).toBe(0);
  });

  it('maps a pc to a line only within the same file', () => {
    expect(pcToLine(prog, 0x8, 'a.s')).toBe(4);
    expect(pcToLine(prog, 0xc, 'a.s')).toBeNull();
    expect(pcToLine(prog, 0xc, 'b.s')).toBe(2);
  });

  it('derives breakpoint lines from addresses', () => {
    expect([...breakpointLines(prog, new Set([0x0, 0x8, 0xc]), 'a.s')]).toEqual([3, 4]);
  });

  it('resolves pending breakpoints once a program exists', () => {
    togglePendingBreakpoint('p.s', 4);
    togglePendingBreakpoint('p.s', 9);
    const p = program([line(0x100, 'p.s', 4)]);
    expect(takePendingBreakpoints(p, 'p.s')).toEqual([0x100]);
    expect([...getPendingBreakpoints('p.s')]).toEqual([9]);
    // applyPendingBreakpoints only fires once per program/file pair
    togglePendingBreakpoint('q.s', 1);
    const q = program([line(0x200, 'q.s', 1)]);
    expect(applyPendingBreakpoints(q, 'q.s')).toEqual([0x200]);
    togglePendingBreakpoint('q.s', 1);
    expect(applyPendingBreakpoints(q, 'q.s')).toEqual([]);
  });
});

import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { assemble, formatDiagnostic } from '@jupitersim/asm';
import { link, programHasErrors } from '@jupitersim/link';
import { ScriptedHost, Session, STOP_BUDGET, STOP_HALT, stopReasonName } from '../src/index.ts';

const ROOT = join(import.meta.dir, '../../../tests');
const DIR = join(ROOT, 'riscv-tests');
const files = readdirSync(DIR)
  .filter((f) => f.endsWith('.s'))
  .sort();

function build(paths: string[], rvc = false) {
  const objs = paths.map((p) => assemble({ name: p, text: readFileSync(p, 'utf8') }, { rvc }));
  const program = link(objs);
  if (programHasErrors(program)) {
    throw new Error(program.diagnostics.map((d) => formatDiagnostic(d)).join('\n'));
  }
  return program;
}

function runToEnd(s: Session, maxSteps = 5_000_000): number {
  let r = s.run(100_000);
  let total = 100_000;
  while (r === STOP_BUDGET && total < maxSteps) {
    r = s.run(100_000);
    total += 100_000;
  }
  return r;
}

describe('riscv-tests conformance', () => {
  for (const f of files) {
    test(f, () => {
      const program = build([join(DIR, f)]);
      const host = new ScriptedHost();
      const s = new Session(program, host);
      const r = runToEnd(s);
      expect(stopReasonName(r), s.trap?.message ?? '').toBe('halt');
      expect(s.exitCode).toBe(0);
      if (f === 'ecall.s') expect(host.out).toBe('0'); // print_int prints a1 (0)
    });
  }

  test('multi-file: test.s + print.s', () => {
    const program = build([join(ROOT, 'others/print.s'), join(ROOT, 'others/test.s')]);
    const host = new ScriptedHost();
    const s = new Session(program, host);
    expect(runToEnd(s)).toBe(STOP_HALT);
    expect(s.exitCode).toBe(0);
    expect(host.out).toBe('187');
  });
});

describe('riscv-tests with compressed code (rvc)', () => {
  for (const f of files) {
    test(f, () => {
      const program = build([join(DIR, f)], true);
      const s = new Session(program, new ScriptedHost());
      expect(runToEnd(s)).toBe(STOP_HALT);
      expect(s.exitCode).toBe(0);
    });
  }
});

describe('back-step restores the initial state', () => {
  for (const f of files.filter((n) =>
    ['add.s', 'sw.s', 'lb.s', 'farith.s', 'fls.s', 'mul.s', 'relocations.s', 'csr.s'].includes(n),
  )) {
    test(f, () => {
      const program = build([join(DIR, f)]);
      const s = new Session(program, new ScriptedHost(), { historySize: 1_000_000 });
      const x0 = Int32Array.from(s.m.x);
      const f0 = Uint32Array.from(s.m.fw);
      const pc0 = s.m.pc;
      let n = 0;
      while (s.step() === 0 && n < 100_000) n++;
      expect(s.halted).toBe(true);
      let back = 0;
      while (s.stepBack()) back++;
      expect(back).toBe(s.steps + back); // steps is 0 now
      expect(s.steps).toBe(0);
      expect(s.m.pc).toBe(pc0);
      expect(Array.from(s.m.x)).toEqual(Array.from(x0));
      expect(Array.from(s.m.fw)).toEqual(Array.from(f0));
      // memory equals a fresh load
      const fresh = new Session(program, new ScriptedHost(), { historySize: 0 });
      for (const pi of s.m.mem.allocatedPages()) {
        expect(Array.from(s.m.mem.pages[pi]!)).toEqual(
          Array.from(fresh.m.mem.read(pi << 16, 1 << 16)),
        );
      }
      // and re-running still passes
      expect(runToEnd(s)).toBe(STOP_HALT);
      expect(s.exitCode).toBe(0);
    });
  }
});

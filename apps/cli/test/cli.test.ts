import { describe, expect, test } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '../../..');
const MAIN = join(import.meta.dir, '../src/main.ts');

function run(args: string[], stdin = ''): { code: number; out: string; err: string } {
  const r = Bun.spawnSync(['bun', MAIN, ...args], { cwd: ROOT, stdin: Buffer.from(stdin) });
  return { code: r.exitCode, out: r.stdout.toString(), err: r.stderr.toString() };
}

describe('jupiter CLI', () => {
  test('--version and --help', () => {
    expect(run(['--version']).out).toMatch(/^Jupiter v/);
    expect(run(['-h']).out).toContain('usage: jupiter');
  });

  test('runs the fibonacci example with stdin', () => {
    const r = run(['examples/fibonacci.s'], '10\n');
    expect(r.code).toBe(0);
    expect(r.out).toBe('Please enter a number: \nThe 10 fibonnaci number is: 55\n');
    expect(r.err).toBe('exit(0)\n');
  });

  test('test command runs the conformance corpus', () => {
    const r = run(['test', 'tests/riscv-tests']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('60 passed, 0 failed');
  });

  test('asm listing and dumps', () => {
    const r = run(['asm', 'tests/others/test.s', 'tests/others/print.s']);
    expect(r.code).toBe(0);
    expect(r.out).toContain('0x00010000  0x0bb00513  addi a0, zero, 187');
    const dir = mkdtempSync(join(tmpdir(), 'jupiter-cli-'));
    try {
      const out = join(dir, 'code.hex');
      const d = run(['asm', '--dump-code', out, 'tests/riscv-tests/add.s']);
      expect(d.code).toBe(0);
      expect(readFileSync(out, 'utf8').split('\n')[0]).toBe('0x00100593');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test('reports assembler errors with exit code 1', () => {
    const r = run(['tests/others/test.s']);
    expect(r.code).toBe(1);
    expect(r.err).toContain("undefined symbol 'print'");
  });

  test('disasm', () => {
    expect(run(['disasm', '00b502b3', '0x1141']).out).toBe(
      '0x00010000  0x00b502b3  add t0, a0, a1\n0x00010004  0x00001141  c.addi sp, -16\n',
    );
  });
});

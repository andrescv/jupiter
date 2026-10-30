/** `jupiter test <dir>`: run every .s file and report pass/fail by exit code. */

import { readFileSync } from 'node:fs';
import { assemble } from '@jupitersim/asm';
import { link, programHasErrors } from '@jupitersim/link';
import { ScriptedHost, Session, STOP_BUDGET, STOP_HALT } from '@jupitersim/sim';
import type { ParsedArgs } from '../args.ts';
import { buildOptions, expandInputs } from '../build.ts';
import { simOptions } from './run.ts';

export function testCommand(args: ParsedArgs): number {
  const files = expandInputs(args.positional.length ? args.positional : ['.']);
  const { asm, link: linkOpts } = buildOptions(args);
  const sim = simOptions(args);
  let pass = 0;
  let fail = 0;
  const t0 = performance.now();
  for (const f of files) {
    const obj = assemble({ name: f, text: readFileSync(f, 'utf8') }, asm);
    const program = link([obj], linkOpts);
    let status: string;
    if (programHasErrors(program)) {
      status = `assemble error: ${program.diagnostics.find((d) => d.severity === 'error')?.message}`;
    } else {
      const s = new Session(program, new ScriptedHost(), { ...sim, historySize: 0 });
      let r = s.run(1_000_000);
      let budget = 1;
      while (r === STOP_BUDGET && budget < 200) {
        r = s.run(1_000_000);
        budget++;
      }
      if (r === STOP_HALT && s.exitCode === 0) status = 'ok';
      else if (r === STOP_HALT) status = `exit(${s.exitCode})`;
      else status = s.trap?.message ?? `stopped (${r})`;
    }
    const ok = status === 'ok';
    if (ok) pass++;
    else fail++;
    process.stdout.write(`${ok ? 'PASS' : 'FAIL'}  ${f}${ok ? '' : `  ${status}`}\n`);
  }
  const ms = (performance.now() - t0).toFixed(0);
  process.stdout.write(`\n${pass} passed, ${fail} failed (${files.length} files, ${ms} ms)\n`);
  return fail === 0 ? 0 : 1;
}

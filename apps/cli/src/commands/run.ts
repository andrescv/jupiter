/** `jupiter run`: assemble, link and simulate until exit. */
import { writeFileSync } from 'node:fs';
import { type DumpFormat, dumpCode, dumpData } from '@jupitersim/link';
import {
  type CacheConfig,
  Session,
  type SimOptions,
  STOP_BUDGET,
  STOP_EBREAK,
  STOP_HALT,
  STOP_TRAP,
} from '@jupitersim/sim';
import type { ParsedArgs } from '../args.ts';
import { UsageError } from '../args.ts';
import { build, expandInputs, parseExtensions } from '../build.ts';
import { CliHost } from '../host.ts';
import { Debugger } from './debug.ts';

export function simOptions(args: ParsedArgs): SimOptions {
  const o: SimOptions = {
    selfModifying: args.flags.has('self'),
  };
  const hist = args.flags.get('hist');
  if (typeof hist === 'string') {
    const n = Number.parseInt(hist, 10);
    if (!Number.isInteger(n) || n < 0) throw new UsageError(`invalid history size: ${hist}`);
    o.historySize = n;
  }
  const exts = parseExtensions(args.flags.get('isa') as string | undefined);
  if (exts) o.extensions = exts;
  if (args.flags.has('cache')) {
    const cache: Partial<CacheConfig> = {};
    const num = (name: string): number | undefined => {
      const v = args.flags.get(name);
      if (typeof v !== 'string') return undefined;
      const n = Number.parseInt(v, 10);
      if (!Number.isInteger(n) || n <= 0) throw new UsageError(`invalid ${name}: ${v}`);
      return n;
    };
    const assoc = num('assoc');
    const bs = num('block-size');
    const nb = num('num-blocks');
    if (assoc !== undefined) cache.associativity = assoc;
    if (bs !== undefined) cache.blockSize = bs;
    if (nb !== undefined) cache.numBlocks = nb;
    const policy = args.flags.get('policy');
    if (typeof policy === 'string') {
      const p = policy.toUpperCase();
      if (p !== 'LRU' && p !== 'FIFO' && p !== 'RAND')
        throw new UsageError(`invalid policy: ${policy}`);
      cache.policy = p;
    }
    o.cache = cache;
  }
  return o;
}

export function writeDumps(args: ParsedArgs, program: Parameters<typeof dumpCode>[0]): void {
  const fmt = (args.flags.get('format') as string | undefined) ?? 'hex';
  if (fmt !== 'hex' && fmt !== 'bin') throw new UsageError(`invalid format: ${fmt}`);
  const code = args.flags.get('dump-code');
  if (typeof code === 'string') writeFileSync(code, dumpCode(program, fmt as DumpFormat));
  const data = args.flags.get('dump-data');
  if (typeof data === 'string') writeFileSync(data, dumpData(program, fmt as DumpFormat));
}

export function runCommand(args: ParsedArgs, debug = false): number {
  const files = expandInputs(args.positional);
  const built = build(files, args);
  if (built === null) return 1;
  writeDumps(args, built.program);
  const host = new CliHost();
  const session = new Session(built.program, host, simOptions(args));
  if (debug || args.flags.has('debug')) {
    return new Debugger(session, built, host).repl();
  }
  let r = session.run(1_000_000);
  while (r === STOP_BUDGET) r = session.run(1_000_000);
  if (r === STOP_EBREAK) {
    // Jupiter 3 drops into the debugger on ebreak / breakpoints.
    return new Debugger(session, built, host).repl();
  }
  return finish(session, r, host);
}

export function finish(session: Session, r: number, host: CliHost): number {
  if (session.ecalls.printed) host.stdout('\n');
  if (session.cache) {
    const s = session.cache.stats();
    host.stdout(
      `accesses: ${s.accesses}, hits: ${s.hits}, misses: ${s.misses}, hit rate: ${s.hitRate.toFixed(2)}\n\n`,
    );
  }
  if (r === STOP_HALT) {
    host.stderr(`exit(${session.exitCode})\n`);
    return session.exitCode;
  }
  if (r === STOP_TRAP) {
    host.stderr(
      `error: ${session.trap?.message ?? 'simulation error'} (pc = 0x${(session.m.pc >>> 0).toString(16).padStart(8, '0')})\nexit(2)\n`,
    );
    return 2;
  }
  return 0;
}

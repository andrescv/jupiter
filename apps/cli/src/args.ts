/** Tiny argument parser for the Jupiter 3 compatible command line. */

export interface ParsedArgs {
  command: 'run' | 'asm' | 'disasm' | 'test' | 'debug' | 'help' | 'version' | 'license';
  positional: string[];
  flags: Map<string, string | true>;
}

const WITH_VALUE = new Set([
  'start',
  'hist',
  'assoc',
  'block-size',
  'num-blocks',
  'policy',
  'dump-code',
  'dump-data',
  'format',
  'layout',
  'isa',
]);

const SHORT: Record<string, string> = {
  h: 'help',
  v: 'version',
  l: 'license',
  b: 'bare',
  s: 'self',
  e: 'extrict',
  g: 'debug',
  c: 'cache',
};

const COMMANDS = new Set(['run', 'asm', 'disasm', 'test', 'debug']);

export class UsageError extends Error {}

export function parseArgs(argv: string[]): ParsedArgs {
  const flags = new Map<string, string | true>();
  const positional: string[] = [];
  let command: ParsedArgs['command'] | null = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      let name = eq === -1 ? a.slice(2) : a.slice(2, eq);
      if (name === 'strict') name = 'extrict';
      if (WITH_VALUE.has(name)) {
        const value = eq === -1 ? argv[++i] : a.slice(eq + 1);
        if (value === undefined) throw new UsageError(`--${name} needs a value`);
        flags.set(name, value);
      } else {
        flags.set(name, true);
      }
      continue;
    }
    if (a.startsWith('-') && a.length > 1) {
      for (const ch of a.slice(1)) {
        const name = SHORT[ch];
        if (name === undefined) throw new UsageError(`unknown option -${ch}`);
        flags.set(name, true);
      }
      continue;
    }
    if (command === null && COMMANDS.has(a) && positional.length === 0) {
      command = a as ParsedArgs['command'];
      continue;
    }
    positional.push(a);
  }
  if (flags.has('help')) command = 'help';
  else if (flags.has('version')) command = 'version';
  else if (flags.has('license')) command = 'license';
  else if (command === null) command = flags.has('debug') ? 'debug' : 'run';
  return { command, positional, flags };
}

export const HELP = `Jupiter RISC-V Assembler & Runtime Simulator

usage: jupiter [command] [options] <files or directories...>

commands:
  run      assemble, link and run (default)
  asm      assemble and link only (use --dump-code/--dump-data)
  disasm   disassemble hex words or a binary file
  test     run every .s file in a directory and report pass/fail
  debug    run with the interactive debugger (same as -g)

options:
  -h, --help             show this help and exit
  -v, --version          show the version and exit
  -l, --license          show the license and exit
  -b, --bare             bare machine mode (pseudo-instructions are errors)
  -s, --self             allow self-modifying code
  -e, --extrict          strict mode: lossy conversions are errors (alias: --strict)
  -g, --debug            start the interactive debugger
      --start <label>    entry point label (default: __start)
      --hist <n>         back-step history size (default: 2000)
  -c, --cache            enable the cache simulator
      --assoc <n>        cache associativity (default: 1)
      --block-size <n>   cache block size in bytes (default: 16)
      --num-blocks <n>   number of cache blocks (default: 4)
      --policy <p>       cache replacement policy: LRU, FIFO or RAND (default: LRU)
      --dump-code <f>    write the text segment to a file
      --dump-data <f>    write the data segments to a file
      --format <fmt>     dump format: hex (default) or bin
      --rvc              emit compressed instructions
      --layout <l>       memory layout: jupiter (default) or standard
      --isa <ext,...>    enabled extensions (default: all), e.g. I,M,A,F,D,Zicsr,Zifencei,C,Zba,Zbb,Zbs
`;

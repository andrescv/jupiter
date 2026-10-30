#!/usr/bin/env bun
import { HELP, parseArgs, UsageError } from './args.ts';
import { asmCommand } from './commands/asm.ts';
import { disasmCommand } from './commands/disasm.ts';
import { runCommand } from './commands/run.ts';
import { testCommand } from './commands/test.ts';

declare const JUPITER_VERSION: string | undefined;
const VERSION = typeof JUPITER_VERSION === 'string' ? JUPITER_VERSION : '4.0.0-dev';

export function main(argv: string[]): number {
  try {
    const args = parseArgs(argv);
    switch (args.command) {
      case 'help':
        process.stdout.write(HELP);
        return 0;
      case 'version':
        process.stdout.write(`Jupiter v${VERSION}\n`);
        return 0;
      case 'license':
        process.stdout.write(
          'Jupiter is free software licensed under the GNU GPL v3. See https://github.com/andrescv/jupiter\n',
        );
        return 0;
      case 'asm':
        return asmCommand(args);
      case 'disasm':
        return disasmCommand(args);
      case 'test':
        return testCommand(args);
      case 'debug':
        return runCommand(args, true);
      default:
        return runCommand(args);
    }
  } catch (err) {
    if (err instanceof UsageError) {
      process.stderr.write(`error: ${err.message}\n`);
      return 1;
    }
    throw err;
  }
}

if (import.meta.main) {
  process.exitCode = main(process.argv.slice(2));
}

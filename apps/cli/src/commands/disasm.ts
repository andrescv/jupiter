/** `jupiter disasm`: disassemble hex words given on the command line or read from a file. */
import { readFileSync } from 'node:fs';
import { disassemble, toHex32 } from '@jupitersim/isa';
import type { ParsedArgs } from '../args.ts';
import { UsageError } from '../args.ts';

export function disasmCommand(args: ParsedArgs): number {
  if (args.positional.length === 0) throw new UsageError('disasm needs hex words or a file');
  const words: number[] = [];
  for (const p of args.positional) {
    if (/^(0x)?[0-9a-fA-F]+$/.test(p)) {
      words.push(Number.parseInt(p, 16));
      continue;
    }
    const text = readFileSync(p, 'utf8');
    for (const tok of text.split(/\s+/))
      if (/^(0x)?[0-9a-fA-F]+$/.test(tok)) words.push(Number.parseInt(tok, 16));
  }
  let pc = 0x10000;
  for (const w of words) {
    const d = disassemble(w, { pc });
    process.stdout.write(`${toHex32(pc)}  ${toHex32(w)}  ${d ?? '<invalid>'}\n`);
    pc += (w & 3) === 3 ? 4 : 2;
  }
  return 0;
}

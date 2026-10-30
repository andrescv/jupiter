/** `jupiter asm`: assemble and link only; print the listing or write dumps. */
import { disassemble, toHex32 } from '@jupitersim/isa';
import type { ParsedArgs } from '../args.ts';
import { build, expandInputs } from '../build.ts';
import { writeDumps } from './run.ts';

export function asmCommand(args: ParsedArgs): number {
  const files = expandInputs(args.positional);
  const built = build(files, args);
  if (built === null) return 1;
  writeDumps(args, built.program);
  if (!args.flags.has('dump-code') && !args.flags.has('dump-data')) {
    const p = built.program;
    const dv = new DataView(p.text.bytes.buffer, p.text.bytes.byteOffset, p.text.bytes.byteLength);
    const addrs = [...p.lines.keys()].sort((a, b) => a - b);
    for (const addr of addrs) {
      const li = p.lines.get(addr)!;
      const off = addr - p.text.start;
      const word = li.len === 2 ? dv.getUint16(off, true) : dv.getUint32(off, true);
      const code = li.len === 2 ? `    0x${word.toString(16).padStart(4, '0')}` : toHex32(word);
      const text = disassemble(word, { pc: addr }) ?? '<invalid>';
      process.stdout.write(`${toHex32(addr)}  ${code}  ${text.padEnd(32)} ${li.source}\n`);
    }
  }
  return 0;
}

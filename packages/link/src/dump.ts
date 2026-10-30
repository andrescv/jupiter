/** `--dump-code` / `--dump-data` output, matching Jupiter 3's Dump.java format. */
import type { Program } from './program.ts';

function words(bytes: Uint8Array): string[] {
  const out: string[] = [];
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  for (let i = 0; i + 4 <= bytes.length; i += 4) {
    out.push('0x' + dv.getUint32(i, true).toString(16).padStart(8, '0'));
  }
  return out;
}

export type DumpFormat = 'hex' | 'bin';

function fmt(lines: string[], format: DumpFormat): string {
  if (format === 'hex') return lines.join('\n') + (lines.length ? '\n' : '');
  return (
    lines.map((l) => Number.parseInt(l, 16).toString(2).padStart(32, '0')).join('\n') +
    (lines.length ? '\n' : '')
  );
}

/** One word per line for the whole text segment. */
export function dumpCode(p: Program, format: DumpFormat = 'hex'): string {
  return fmt(words(p.text.bytes), format);
}

/** One word per line for the data segments (rodata, bss, data in layout order). */
export function dumpData(p: Program, format: DumpFormat = 'hex'): string {
  const lines: string[] = [];
  for (const s of p.segments) if (s.name !== 'text') lines.push(...words(s.bytes));
  return fmt(lines, format);
}

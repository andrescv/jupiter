/** Number formatting helpers shared by the simulator panels. */

import type { IntDisplay } from '../stores/ui.ts';

export function hex32(v: number): string {
  return '0x' + (v >>> 0).toString(16).padStart(8, '0');
}

export function hex16(v: number): string {
  return '0x' + (v & 0xffff).toString(16).padStart(4, '0');
}

export function hex8(v: number): string {
  return '0x' + (v & 0xff).toString(16).padStart(2, '0');
}

export function signed(v: number): string {
  return String(v | 0);
}

export function unsigned(v: number): string {
  return String(v >>> 0);
}

/** Printable ASCII or a middle dot. */
export function asciiChar(b: number): string {
  const c = b & 0xff;
  return c >= 0x20 && c < 0x7f ? String.fromCharCode(c) : '·';
}

/** Four characters for a little-endian word, lowest byte first. */
export function ascii4(v: number): string {
  let s = '';
  for (let i = 0; i < 4; i++) s += asciiChar(v >>> (8 * i));
  return s;
}

export function formatInt(v: number, display: IntDisplay): string {
  switch (display) {
    case 'hex':
      return hex32(v);
    case 'dec':
      return signed(v);
    case 'unsigned':
      return unsigned(v);
    case 'ascii':
      return ascii4(v);
  }
}

export function formatByte(b: number, display: IntDisplay): string {
  switch (display) {
    case 'hex':
      return hex8(b);
    case 'dec':
      return String((b << 24) >> 24);
    case 'unsigned':
      return String(b & 0xff);
    case 'ascii':
      return asciiChar(b);
  }
}

/** Single-precision value with up to 9 significant digits (the shortest round-trip form). */
export function formatSingle(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
  if (Object.is(v, -0)) return '-0.0';
  const f = Math.fround(v);
  for (let digits = 1; digits <= 9; digits++) {
    const s = f.toPrecision(digits);
    if (Math.fround(Number(s)) === f) return normalizeFloatText(s);
  }
  return normalizeFloatText(f.toPrecision(9));
}

/** Double-precision value in the shortest round-trip form. */
export function formatDouble(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (!Number.isFinite(v)) return v > 0 ? 'Infinity' : '-Infinity';
  if (Object.is(v, -0)) return '-0.0';
  return normalizeFloatText(String(v));
}

function normalizeFloatText(s: string): string {
  // Collapse "1.50000" to "1.5" and make integers look like floats ("3" becomes "3.0").
  if (/e/i.test(s)) {
    const [m, e] = s.split(/e/i) as [string, string];
    return `${trimZeros(m)}e${e}`;
  }
  return trimZeros(s);
}

function trimZeros(s: string): string {
  if (!s.includes('.')) return `${s}.0`;
  const t = s.replace(/0+$/, '');
  return t.endsWith('.') ? `${t}0` : t;
}

/** Whether a 64-bit f register holds a NaN-boxed single (high word all ones). */
export function isBoxedSingle(hi: number): boolean {
  return hi >>> 0 === 0xffffffff;
}

/**
 * Parse user input as a 32-bit integer: hex (0x..), binary (0b..), decimal (negative allowed),
 * or a single quoted character. Returns null when the text is not a number.
 */
export function parseInt32(text: string): number | null {
  const t = text.trim();
  if (t === '') return null;
  const m = /^'(.)'$/.exec(t);
  if (m) return m[1]!.charCodeAt(0);
  let neg = false;
  let s = t;
  if (s.startsWith('-')) {
    neg = true;
    s = s.slice(1);
  } else if (s.startsWith('+')) s = s.slice(1);
  let v: number;
  if (/^0x[0-9a-f]+$/i.test(s)) v = Number.parseInt(s.slice(2), 16);
  else if (/^0b[01]+$/i.test(s)) v = Number.parseInt(s.slice(2), 2);
  else if (/^[0-9]+$/.test(s)) v = Number.parseInt(s, 10);
  else return null;
  if (!Number.isFinite(v) || v > 0xffffffff) return null;
  return (neg ? -v : v) | 0;
}

/** Parse a float literal (decimal, hex pattern 0x.. interpreted as raw bits is NOT done here). */
export function parseFloatText(text: string): number | null {
  const t = text.trim().toLowerCase();
  if (t === '') return null;
  if (t === 'nan') return Number.NaN;
  if (t === 'inf' || t === 'infinity' || t === '+inf') return Number.POSITIVE_INFINITY;
  if (t === '-inf' || t === '-infinity') return Number.NEGATIVE_INFINITY;
  if (!/^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/.test(t)) return null;
  const v = Number(t);
  return Number.isNaN(v) ? null : v;
}

/** 32-bit pattern as a binary string, grouped in nibbles. */
export function bin32(v: number, bits = 32): string {
  const s = (v >>> 0).toString(2).padStart(bits, '0').slice(-bits);
  return s.replace(/(.{4})(?=.)/g, '$1 ');
}

/** "12.3 M instr/s" style rate. */
export function formatRate(ips: number): string {
  if (ips >= 1e9) return `${(ips / 1e9).toFixed(2)} G instr/s`;
  if (ips >= 1e6) return `${(ips / 1e6).toFixed(1)} M instr/s`;
  if (ips >= 1e3) return `${(ips / 1e3).toFixed(1)} k instr/s`;
  return `${Math.round(ips)} instr/s`;
}

export function formatBytes(n: number): string {
  if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1)} MiB`;
  if (n >= 1024) return `${(n / 1024).toFixed(1)} KiB`;
  return `${n} B`;
}

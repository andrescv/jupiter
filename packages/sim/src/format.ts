/** Output formatting helpers that reproduce Java's number formatting. */

/** Shortest decimal digits that round-trip through float32, like Java's Float.toString. */
export function javaFloatToString(v: number): string {
  const f = Math.fround(v);
  if (Number.isNaN(f)) return 'NaN';
  if (f === Number.POSITIVE_INFINITY) return 'Infinity';
  if (f === Number.NEGATIVE_INFINITY) return '-Infinity';
  if (f === 0) return Object.is(f, -0) ? '-0.0' : '0.0';
  let digits = '';
  for (let p = 1; p <= 9; p++) {
    const s = f.toPrecision(p);
    if (Math.fround(Number.parseFloat(s)) === f) {
      digits = s;
      break;
    }
  }
  if (digits === '') digits = f.toPrecision(9);
  const num = Number.parseFloat(digits);
  return javaStyle(num, digits);
}

/** Java's Double.toString for a double. */
export function javaDoubleToString(v: number): string {
  if (Number.isNaN(v)) return 'NaN';
  if (v === Number.POSITIVE_INFINITY) return 'Infinity';
  if (v === Number.NEGATIVE_INFINITY) return '-Infinity';
  if (v === 0) return Object.is(v, -0) ? '-0.0' : '0.0';
  return javaStyle(v, String(v));
}

function javaStyle(num: number, digits: string): string {
  const abs = Math.abs(num);
  const neg = num < 0 ? '-' : '';
  // Java uses plain notation for 1e-3 <= |x| < 1e7, scientific otherwise.
  if (abs >= 1e-3 && abs < 1e7) {
    let s = Number.parseFloat(digits).toString();
    if (s.includes('e')) s = abs.toFixed(20).replace(/0+$/, '');
    s = s.replace('-', '');
    if (!s.includes('.')) s += '.0';
    if (s.endsWith('.')) s += '0';
    return neg + s;
  }
  // scientific: mantissa with at least one fraction digit, exponent without '+'
  const exp = Math.floor(Math.log10(abs));
  let mant = abs / 10 ** exp;
  // Fix rounding drift (9.999999 becomes 10).
  let e = exp;
  if (mant >= 10) {
    mant /= 10;
    e++;
  }
  // Recover digit string from the shortest representation.
  const sig = Number.parseFloat(digits.replace('-', ''));
  const expStr = sig.toExponential();
  const [m, ex] = expStr.split('e') as [string, string];
  let mantissa = m;
  if (!mantissa.includes('.')) mantissa += '.0';
  void mant;
  void e;
  return `${neg}${mantissa}E${Number.parseInt(ex, 10)}`;
}

export function toHex8(v: number): string {
  return '0x' + (v >>> 0).toString(16).padStart(8, '0');
}

export function toBin32(v: number): string {
  return '0b' + (v >>> 0).toString(2).padStart(32, '0');
}

/** Java Integer.parseInt-like: optional sign, decimal digits only. Returns null if invalid. */
export function parseJavaInt(s: string): number | null {
  const t = s.trim();
  if (!/^[+-]?\d+$/.test(t)) {
    // Jupiter 3 also accepted hex/binary via Data.atoi
    if (/^[+-]?0x[0-9a-fA-F]+$/i.test(t)) return Number.parseInt(t, 16) | 0;
    if (/^[+-]?0b[01]+$/i.test(t)) return Number.parseInt(t.replace(/0b/i, ''), 2) | 0;
    return null;
  }
  const v = Number.parseInt(t, 10);
  if (v < -2147483648 || v > 4294967295) return null;
  return v | 0;
}

export function parseJavaFloat(s: string): number | null {
  const t = s.trim();
  if (!/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(t) && !/^[+-]?(NaN|Infinity)$/.test(t))
    return null;
  const v = Number.parseFloat(t);
  return Number.isNaN(v) && !/NaN/.test(t) ? null : v;
}

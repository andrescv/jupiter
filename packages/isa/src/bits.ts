/** Bit-twiddling helpers shared by encoder, decoder and simulator. */

/** Sign-extend the low `bits` bits of `value`. */
export function sext(value: number, bits: number): number {
  const shift = 32 - bits;
  return (value << shift) >> shift;
}

/** Extract bits hi..lo (inclusive) of a 32-bit word, unsigned. */
export function bits(word: number, hi: number, lo: number): number {
  return (word >>> lo) & (((1 << (hi - lo + 1)) - 1) >>> 0);
}

/** Single bit as 0/1. */
export function bit(word: number, i: number): number {
  return (word >>> i) & 1;
}

/** Format a 32-bit value as `0x` + 8 lowercase hex digits (unsigned). */
export function toHex32(value: number): string {
  return '0x' + (value >>> 0).toString(16).padStart(8, '0');
}

/** Format the low 16 bits of `value` as `0x` + 4 lowercase hex digits. */
export function toHex16(value: number): string {
  return '0x' + (value & 0xffff).toString(16).padStart(4, '0');
}

/** Number of set bits in a 32-bit word. */
export function popcount(v: number): number {
  v = v - ((v >>> 1) & 0x55555555);
  v = (v & 0x33333333) + ((v >>> 2) & 0x33333333);
  return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24;
}

/** Number of leading zero bits in a 32-bit word (32 for 0). */
export function clz32(v: number): number {
  return Math.clz32(v);
}

/** Number of trailing zero bits in a 32-bit word (32 for 0). */
export function ctz32(v: number): number {
  if (v === 0) return 32;
  return 31 - Math.clz32(v & -v);
}

/** Is `value` representable as a signed immediate of `bits` bits? */
export function fitsSigned(value: number, bits: number): boolean {
  const min = -(2 ** (bits - 1));
  const max = 2 ** (bits - 1) - 1;
  return value >= min && value <= max;
}

/** Is `value` representable as an unsigned immediate of `bits` bits? */
export function fitsUnsigned(value: number, bits: number): boolean {
  return value >= 0 && value <= 2 ** bits - 1;
}

/** Interpret a 32-bit value as unsigned. */
export function u32(value: number): number {
  return value >>> 0;
}

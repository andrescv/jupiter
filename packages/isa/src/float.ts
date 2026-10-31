/**
 * Pure IEEE 754 helpers for the F and D extensions. Nothing here touches a `Machine`;
 * the table files in `table/rv32f.ts` and `table/rv32d.ts` glue these onto registers.
 *
 * Design notes
 * ------------
 * JavaScript only offers round-to-nearest-even double arithmetic, so:
 *
 * - **Single precision** (`*F32`): operands are singles (24-bit significands). Products of
 *   two singles fit in 48 bits and are therefore exact in a double; sums, quotients and
 *   square roots are computed in double and then rounded to single with `roundF32`.
 *   Rounding twice (exact -> double -> single) is innocuous because 53 >= 2*24 + 2, and for
 *   the operations where the double result may be inexact we additionally pass a *residual*
 *   (the sign of `exact - double`) so that ties and directed modes are resolved exactly.
 *   Error-free transformations supply the residual: TwoSum for addition (and the FMA's final
 *   addition), and a Dekker/Veltkamp TwoProduct of the quotient/root to check `a - q*b`.
 * - **Double precision** (`*F64`): add/sub/mul use TwoSum / TwoProduct to learn whether the
 *   double result was exact and in which direction the true value lies, then nudge the
 *   result by one ulp for RTZ/RDN/RUP/RMM. Division and square root use the residual
 *   `a - q*b` / `x - s*s` computed with TwoProduct. When operands are so large or small that
 *   those tricks could overflow or lose the error term, or when a result overflows, we fall
 *   back to an exact BigInt path (`roundBig`), which is also how `fmaF64` is implemented.
 * - **Flags**: NX when the delivered result differs from the exact value; OF when the result
 *   rounded with an unbounded exponent would exceed the largest finite value (so under RTZ a
 *   value in (MAX, 2^emax+1) sets only NX); UF uses tininess *after* rounding (as Spike's
 *   softfloat build does): inexact and |result| < smallest normal; DZ for x/0 with finite
 *   non-zero x; NV for invalid operations (inf - inf, 0 * inf, 0/0, inf/inf, sqrt(-x),
 *   signalling-NaN inputs, and out-of-range/NaN integer conversions).
 * - **NaNs**: every NaN result is the canonical quiet NaN (0x7fc00000 / 0x7ff8000000000000)
 *   as the RISC-V spec requires. Signalling NaN detection needs the raw bit pattern, so the
 *   value-level helpers here never see one; callers add NV for sNaN inputs themselves using
 *   `isSignalingNaNF32Bits` / `isSignalingNaNF64Bits`.
 */
import {
  FF_DZ,
  FF_NV,
  FF_NX,
  FF_OF,
  FF_UF,
  RM_RDN,
  RM_RMM,
  RM_RNE,
  RM_RTZ,
  RM_RUP,
} from './registers.ts';

/** Result of a floating-point helper: the value plus the fflags bits it raised. */
export interface FpResult {
  value: number;
  flags: number;
}

// ---------------------------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------------------------

/** Canonical quiet NaN patterns the F/D extensions produce (single, and double as lo/hi words). */
export const CANONICAL_NAN_F32 = 0x7fc00000;
export const CANONICAL_NAN_F64_LO = 0;
export const CANONICAL_NAN_F64_HI = 0x7ff80000;

/** (2 - 2^-23) * 2^127 */
export const F32_MAX = 3.4028234663852886e38;
/** 2^-126 */
export const F32_MIN_NORMAL = 2 ** -126;
/** 2^-149 */
export const F32_MIN_SUBNORMAL = 2 ** -149;
/** (2 - 2^-52) * 2^1023 */
export const F64_MAX = Number.MAX_VALUE;
/** 2^-1022 */
export const F64_MIN_NORMAL = 2 ** -1022;
/** 2^-1074 */
export const F64_MIN_SUBNORMAL = 2 ** -1074;

/** fclass result bits. */
export const FCLASS_NEG_INF = 1 << 0;
export const FCLASS_NEG_NORMAL = 1 << 1;
export const FCLASS_NEG_SUBNORMAL = 1 << 2;
export const FCLASS_NEG_ZERO = 1 << 3;
export const FCLASS_POS_ZERO = 1 << 4;
export const FCLASS_POS_SUBNORMAL = 1 << 5;
export const FCLASS_POS_NORMAL = 1 << 6;
export const FCLASS_POS_INF = 1 << 7;
export const FCLASS_SNAN = 1 << 8;
export const FCLASS_QNAN = 1 << 9;

// ---------------------------------------------------------------------------------------------
// Bit casts
// ---------------------------------------------------------------------------------------------

const CONV = new ArrayBuffer(8);
const F32V = new Float32Array(CONV);
const F64V = new Float64Array(CONV);
const U32V = new Uint32Array(CONV);
F64V[0] = 1;
/** Index of the low word of the double in `U32V` (0 on little-endian hosts). */
const LO = U32V[0] === 0 ? 0 : 1;
const HI = 1 - LO;

/** Raw bits of a single. NaN always yields the canonical NaN. */
export function f32ToBits(x: number): number {
  if (Number.isNaN(x)) return CANONICAL_NAN_F32;
  F32V[0] = x;
  return U32V[0]!;
}

/** Single from its raw bits (the result of a signalling NaN pattern is some NaN). */
export function bitsToF32(bits: number): number {
  U32V[0] = bits;
  return F32V[0]!;
}

/** Raw bits of a double as `[lo, hi]` unsigned words. NaN always yields the canonical NaN. */
export function f64ToBits(x: number): [number, number] {
  if (Number.isNaN(x)) return [CANONICAL_NAN_F64_LO, CANONICAL_NAN_F64_HI];
  F64V[0] = x;
  return [U32V[LO]!, U32V[HI]!];
}

/** Double from its raw `lo`/`hi` words (the result of a signalling NaN pattern is some NaN). */
export function bitsToF64(lo: number, hi: number): number {
  U32V[LO] = lo;
  U32V[HI] = hi;
  return F64V[0]!;
}

// ---------------------------------------------------------------------------------------------
// Classification
// ---------------------------------------------------------------------------------------------

/** Is the single bit pattern any NaN (exponent all ones, non-zero mantissa)? */
export function isNaNF32Bits(bits: number): boolean {
  return (bits & 0x7f800000) === 0x7f800000 && (bits & 0x007fffff) !== 0;
}

/** Is the single bit pattern a signalling NaN (quiet bit clear)? */
export function isSignalingNaNF32Bits(bits: number): boolean {
  return isNaNF32Bits(bits) && (bits & 0x00400000) === 0;
}

/** Is the double bit pattern any NaN (exponent all ones, non-zero mantissa)? */
export function isNaNF64Bits(lo: number, hi: number): boolean {
  return (hi & 0x7ff00000) === 0x7ff00000 && ((hi & 0x000fffff) !== 0 || lo !== 0);
}

/** Is the double bit pattern a signalling NaN (quiet bit clear)? */
export function isSignalingNaNF64Bits(lo: number, hi: number): boolean {
  return isNaNF64Bits(lo, hi) && (hi & 0x00080000) === 0;
}

/** 10-bit `fclass.s` mask for a single's bit pattern. */
export function classifyF32(bits: number): number {
  const neg = bits >>> 31 !== 0;
  const exp = (bits >>> 23) & 0xff;
  const mant = bits & 0x007fffff;
  if (exp === 0xff) {
    if (mant === 0) return neg ? FCLASS_NEG_INF : FCLASS_POS_INF;
    return mant & 0x00400000 ? FCLASS_QNAN : FCLASS_SNAN;
  }
  if (exp === 0) {
    if (mant === 0) return neg ? FCLASS_NEG_ZERO : FCLASS_POS_ZERO;
    return neg ? FCLASS_NEG_SUBNORMAL : FCLASS_POS_SUBNORMAL;
  }
  return neg ? FCLASS_NEG_NORMAL : FCLASS_POS_NORMAL;
}

/** 10-bit `fclass.d` mask for a double's bit pattern. */
export function classifyF64(lo: number, hi: number): number {
  const neg = hi >>> 31 !== 0;
  const exp = (hi >>> 20) & 0x7ff;
  const mantZero = (hi & 0x000fffff) === 0 && lo === 0;
  if (exp === 0x7ff) {
    if (mantZero) return neg ? FCLASS_NEG_INF : FCLASS_POS_INF;
    return hi & 0x00080000 ? FCLASS_QNAN : FCLASS_SNAN;
  }
  if (exp === 0) {
    if (mantZero) return neg ? FCLASS_NEG_ZERO : FCLASS_POS_ZERO;
    return neg ? FCLASS_NEG_SUBNORMAL : FCLASS_POS_SUBNORMAL;
  }
  return neg ? FCLASS_NEG_NORMAL : FCLASS_POS_NORMAL;
}

// ---------------------------------------------------------------------------------------------
// Sign injection
// ---------------------------------------------------------------------------------------------

/**
 * Sign injection on a 32-bit word: the result is `x` with its sign bit replaced by the sign of
 * `y` (mode 0, fsgnj), its negation (mode 1, fsgnjn) or the xor of both signs (mode 2, fsgnjx).
 * Works for single bit patterns and for the high word of a double alike.
 */
export function fsgnj32(x: number, y: number, mode: number): number {
  const sx = x & 0x80000000;
  const sy = y & 0x80000000;
  const sign = mode === 0 ? sy : mode === 1 ? sy ^ 0x80000000 : sx ^ sy;
  return ((x & 0x7fffffff) | sign) >>> 0;
}

// ---------------------------------------------------------------------------------------------
// Neighbours
// ---------------------------------------------------------------------------------------------

/** Smallest single strictly greater than `x` (a single). */
export function nextUpF32(x: number): number {
  if (Number.isNaN(x) || x === Infinity) return x;
  if (x === 0) return F32_MIN_SUBNORMAL;
  const b = f32ToBits(x);
  return bitsToF32(x > 0 ? b + 1 : b - 1);
}

/** Largest single strictly less than `x` (a single). */
export function nextDownF32(x: number): number {
  return -nextUpF32(-x);
}

/** Smallest double strictly greater than `x`. */
export function nextUpF64(x: number): number {
  if (Number.isNaN(x) || x === Infinity) return x;
  if (x === 0) return F64_MIN_SUBNORMAL;
  const [lo, hi] = f64ToBits(x);
  if (x > 0) {
    const nlo = (lo + 1) >>> 0;
    return bitsToF64(nlo, nlo === 0 ? hi + 1 : hi);
  }
  const nlo = (lo - 1) >>> 0;
  return bitsToF64(nlo, lo === 0 ? hi - 1 : hi);
}

/** Largest double strictly less than `x`. */
export function nextDownF64(x: number): number {
  return -nextUpF64(-x);
}

// ---------------------------------------------------------------------------------------------
// Error-free transformations
// ---------------------------------------------------------------------------------------------

/** Error of the double sum `s = a + b` (Knuth's TwoSum). Exact unless `s` overflowed. */
export function twoSumErr(a: number, b: number, s: number): number {
  const bb = s - a;
  return a - (s - bb) + (b - bb);
}

const SPLITTER = 134217729; // 2^27 + 1

/**
 * Error of the double product `p = a * b` (Dekker's TwoProduct with Veltkamp splitting).
 * Exact when neither operand exceeds 2^996 in magnitude and the error is not below the
 * subnormal range; callers keep operands within [2^-450, 2^450] to guarantee that.
 */
export function twoProductErr(a: number, b: number, p: number): number {
  let t = SPLITTER * a;
  const ah = t - (t - a);
  const al = a - ah;
  t = SPLITTER * b;
  const bh = t - (t - b);
  const bl = b - bh;
  return ah * bh - p + ah * bl + al * bh + al * bl;
}

// ---------------------------------------------------------------------------------------------
// Rounding a double to single
// ---------------------------------------------------------------------------------------------

/**
 * Round the double `x` to single precision under rounding mode `rm`.
 *
 * `residual` refines `x` when it is itself an inexact (round-to-nearest) double result:
 * only its sign matters and it means the exact value is `x + tiny*sign(residual)`. With it
 * the function resolves ties (an `x` exactly halfway between two singles is only a true tie
 * when `residual === 0`) and directed modes correctly even when `x` is representable.
 *
 * RNE and RMM both use `Math.fround` (ties to even); RMM differs only on exact ties, where it
 * picks the candidate with the larger magnitude. RTZ/RDN/RUP take `fround` and step one single
 * toward the required direction when it went the wrong way. Overflow follows IEEE: directed
 * modes that round toward zero deliver +-F32_MAX instead of infinity.
 */
export function roundF32(x: number, rm: number, residual = 0): number {
  if (Number.isNaN(x)) return NaN;
  const r = Math.fround(x);
  if (r === x) {
    if (residual === 0 || !Number.isFinite(x)) return r;
    // x is representable but the exact value lies slightly beyond it.
    switch (rm) {
      case RM_RTZ:
        if (x === 0) return residual > 0 ? 0 : -0;
        if (x > 0 && residual < 0) return nextDownF32(x);
        if (x < 0 && residual > 0) return nextUpF32(x);
        return r;
      case RM_RDN:
        return residual < 0 ? nextDownF32(x) : r;
      case RM_RUP:
        return residual > 0 ? nextUpF32(x) : r;
      default:
        return r;
    }
  }
  // x lies strictly between two singles (or beyond the largest finite one).
  let lo: number;
  let hi: number;
  if (r > x) {
    hi = r;
    lo = nextDownF32(r);
  } else {
    lo = r;
    hi = nextUpF32(r);
  }
  switch (rm) {
    case RM_RNE:
      if (residual !== 0 && hi - x === x - lo) return residual > 0 ? hi : lo;
      return r;
    case RM_RMM:
      if (hi - x === x - lo) {
        if (residual !== 0) return residual > 0 ? hi : lo;
        return x > 0 ? hi : lo;
      }
      return r;
    case RM_RTZ:
      return x > 0 ? lo : hi;
    case RM_RDN:
      return lo;
    case RM_RUP:
      return hi;
    default:
      return r;
  }
}

const TWO_POW_128 = 2 ** 128;

/**
 * fflags raised when rounding the (double-held) value `exact` to single produced `rounded`.
 * `residual` has the same meaning as in `roundF32` (non-zero means `exact` is itself inexact).
 *
 * - NX: `rounded !== exact` or `residual !== 0`.
 * - OF: `exact` is finite but either `rounded` is infinite or |exact| >= 2^128 (the rounded
 *   value with an unbounded exponent exceeds F32_MAX, which also covers RTZ's +-F32_MAX).
 * - UF: inexact and |rounded| < 2^-126 (tininess detected after rounding).
 */
export function flagsAfterF32(exact: number, rounded: number, residual = 0): number {
  if (Number.isNaN(exact)) return 0;
  let flags = 0;
  const inexact = rounded !== exact || residual !== 0;
  if (inexact) flags |= FF_NX;
  if (Number.isFinite(exact)) {
    if (!Number.isFinite(rounded) || Math.abs(exact) >= TWO_POW_128) flags |= FF_OF;
    else if (inexact && Math.abs(rounded) < F32_MIN_NORMAL) flags |= FF_UF;
  }
  return flags;
}

/** `roundF32` plus `flagsAfterF32` in one call. */
export function roundF32WithFlags(x: number, rm: number, residual = 0): FpResult {
  const value = roundF32(x, rm, residual);
  return { value, flags: flagsAfterF32(x, value, residual) };
}

// ---------------------------------------------------------------------------------------------
// Exact BigInt path (used for fmaF64 and for extreme-magnitude double operations)
// ---------------------------------------------------------------------------------------------

interface Format {
  /** Significand bits including the hidden one. */
  prec: number;
  /** Exponent of the smallest subnormal. */
  emin: number;
  /** Exponent of the leading bit of the largest finite value. */
  emax: number;
  max: number;
}

const FMT64: Format = { prec: 53, emin: -1074, emax: 1023, max: F64_MAX };

function bitLength(v: bigint): number {
  return v === 0n ? 0 : v.toString(2).length;
}

interface Decomposed {
  neg: boolean;
  mant: bigint;
  exp: number;
}

/** `x` (finite, non-zero) as `(-1)^neg * mant * 2^exp` with an integer `mant`. */
function decomposeF64(x: number): Decomposed {
  const [lo, hi] = f64ToBits(x);
  const e = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0x000fffff) << 32n) | BigInt(lo);
  let exp: number;
  if (e === 0) {
    exp = -1074;
  } else {
    mant |= 1n << 52n;
    exp = e - 1075;
  }
  return { neg: hi >>> 31 !== 0, mant, exp };
}

function overflowResult(neg: boolean, rm: number, fmt: Format): FpResult {
  const flags = FF_OF | FF_NX;
  switch (rm) {
    case RM_RTZ:
      return { value: neg ? -fmt.max : fmt.max, flags };
    case RM_RDN:
      return { value: neg ? -Infinity : fmt.max, flags };
    case RM_RUP:
      return { value: neg ? -fmt.max : Infinity, flags };
    default:
      return { value: neg ? -Infinity : Infinity, flags };
  }
}

/**
 * Correctly round `(-1)^neg * mant * 2^exp` (with `sticky` meaning the true magnitude is
 * strictly between `mant*2^exp` and `(mant+1)*2^exp`) to the format under mode `rm`.
 * `mant` must be non-zero.
 */
function roundBig(
  neg: boolean,
  mant: bigint,
  exp: number,
  sticky: boolean,
  rm: number,
  fmt: Format,
): FpResult {
  const len = bitLength(mant);
  const lead = exp + len - 1; // exponent of the leading bit
  const lsbExp = Math.max(lead - (fmt.prec - 1), fmt.emin);
  const drop = lsbExp - exp;
  let roundBit = false;
  let stickyLow = sticky;
  if (drop > 0) {
    const d = BigInt(drop);
    roundBit = ((mant >> (d - 1n)) & 1n) === 1n;
    if (!stickyLow) stickyLow = (mant & ((1n << (d - 1n)) - 1n)) !== 0n;
    mant >>= d;
  } else if (drop < 0) {
    mant <<= BigInt(-drop);
  }
  const inexact = roundBit || stickyLow;
  let inc = false;
  switch (rm) {
    case RM_RNE:
      inc = roundBit && (stickyLow || (mant & 1n) === 1n);
      break;
    case RM_RMM:
      inc = roundBit;
      break;
    case RM_RDN:
      inc = neg && inexact;
      break;
    case RM_RUP:
      inc = !neg && inexact;
      break;
    default:
      break;
  }
  if (inc) mant += 1n;
  if (bitLength(mant) + lsbExp - 1 > fmt.emax) return overflowResult(neg, rm, fmt);
  let value = Number(mant) * 2 ** lsbExp;
  if (neg) value = -value;
  let flags = inexact ? FF_NX : 0;
  if (inexact && Math.abs(value) < 2 ** (fmt.emin + fmt.prec - 1)) flags |= FF_UF;
  return { value, flags };
}

/** Round an exact signed BigInt scaled value; handles the zero case (sign by `negZero`). */
function roundBigSigned(
  v: bigint,
  exp: number,
  sticky: boolean,
  rm: number,
  fmt: Format,
  negZero: boolean,
): FpResult {
  if (v === 0n && !sticky) return { value: negZero ? -0 : 0, flags: 0 };
  const neg = v < 0n;
  return roundBig(neg, neg ? -v : v, exp, sticky, rm, fmt);
}

function isqrt(n: bigint): bigint {
  if (n < 2n) return n;
  let x = 1n << BigInt((bitLength(n) >> 1) + 1);
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** Exact `a + b` in the given format (finite, non-zero operands). */
function addExact(a: number, b: number, rm: number, fmt: Format): FpResult {
  const da = decomposeF64(a);
  const db = decomposeF64(b);
  const exp = Math.min(da.exp, db.exp);
  const ma = (da.neg ? -da.mant : da.mant) << BigInt(da.exp - exp);
  const mb = (db.neg ? -db.mant : db.mant) << BigInt(db.exp - exp);
  return roundBigSigned(ma + mb, exp, false, rm, fmt, rm === RM_RDN);
}

/** Exact `a * b` (finite, non-zero operands). */
function mulExact(a: number, b: number, rm: number, fmt: Format): FpResult {
  const da = decomposeF64(a);
  const db = decomposeF64(b);
  return roundBig(da.neg !== db.neg, da.mant * db.mant, da.exp + db.exp, false, rm, fmt);
}

/** `a / b` with a 64-bit-plus quotient and a sticky remainder (finite, non-zero operands). */
function divExact(a: number, b: number, rm: number, fmt: Format): FpResult {
  const da = decomposeF64(a);
  const db = decomposeF64(b);
  const shift = 64 + Math.max(0, bitLength(db.mant) - bitLength(da.mant));
  const num = da.mant << BigInt(shift);
  const q = num / db.mant;
  const sticky = q * db.mant !== num;
  return roundBig(da.neg !== db.neg, q, da.exp - db.exp - shift, sticky, rm, fmt);
}

/** sqrt(x) for finite positive x. */
function sqrtExact(x: number, rm: number, fmt: Format): FpResult {
  const d = decomposeF64(x);
  let mant = d.mant;
  let exp = d.exp;
  if (exp & 1) {
    mant <<= 1n;
    exp -= 1;
  }
  const k = 64;
  mant <<= BigInt(2 * k);
  exp -= 2 * k;
  const root = isqrt(mant);
  return roundBig(false, root, exp / 2, root * root !== mant, rm, fmt);
}

// ---------------------------------------------------------------------------------------------
// Double-precision fast paths
// ---------------------------------------------------------------------------------------------

const SAFE_LO = 2 ** -450;
const SAFE_HI = 2 ** 450;

function inSafeRange(x: number): boolean {
  const m = Math.abs(x);
  return m >= SAFE_LO && m <= SAFE_HI;
}

/**
 * Apply a non-RNE rounding mode to the double RNE result `r` whose exact value is
 * `r + tiny*sign(e)`. When `e` is the exact error (TwoSum / TwoProduct) a tie is detected
 * as `|e| == half an ulp`; for residuals of division/sqrt ties cannot occur.
 */
function adjustF64(r: number, e: number, rm: number): number {
  if (e === 0 || Number.isNaN(r) || !Number.isFinite(r)) return r;
  switch (rm) {
    case RM_RMM: {
      // RNE chose the even candidate; on a tie RMM wants the one with larger magnitude.
      if (e > 0 === r > 0) {
        const other = e > 0 ? nextUpF64(r) : nextDownF64(r);
        if (other - r === 2 * e) return other;
      }
      return r;
    }
    case RM_RTZ:
      if (r > 0 && e < 0) return nextDownF64(r);
      if (r < 0 && e > 0) return nextUpF64(r);
      return r;
    case RM_RDN:
      return e < 0 ? nextDownF64(r) : r;
    case RM_RUP:
      return e > 0 ? nextUpF64(r) : r;
    default:
      return r;
  }
}

function flagsF64(value: number, inexact: boolean): number {
  let flags = inexact ? FF_NX : 0;
  if (inexact && Math.abs(value) < F64_MIN_NORMAL) flags |= FF_UF;
  return flags;
}

/** NaN result for an operation whose inputs may or may not have been NaN. */
function nanResult(inputsNaN: boolean): FpResult {
  return { value: NaN, flags: inputsNaN ? 0 : FF_NV };
}

/** Sign of an exact zero sum `a + b` where `a === -b`: +0 except under RDN. */
function zeroSum(a: number, b: number, rm: number): number {
  if (Object.is(a, -b)) return rm === RM_RDN ? -0 : 0;
  return a + b;
}

/**
 * `a*b + c` when at least one operand is NaN or infinite (the value is then exact and
 * independent of precision). 0 * inf is invalid even when `c` is a NaN; otherwise NaN inputs
 * just propagate. Note the product is evaluated only when it cannot spuriously overflow.
 */
function fmaSpecial(a: number, b: number, c: number): FpResult {
  const infTimesZero =
    (Math.abs(a) === Infinity && b === 0) || (a === 0 && Math.abs(b) === Infinity);
  if (Number.isNaN(a) || Number.isNaN(b) || Number.isNaN(c))
    return { value: NaN, flags: infTimesZero ? FF_NV : 0 };
  if (infTimesZero) return { value: NaN, flags: FF_NV };
  if (!Number.isFinite(a) || !Number.isFinite(b)) {
    const s = a * b + c; // +-inf, or NaN for inf - inf
    return Number.isNaN(s) ? { value: NaN, flags: FF_NV } : { value: s, flags: 0 };
  }
  return { value: c, flags: 0 }; // only c is infinite; the finite product cannot matter
}

// ---------------------------------------------------------------------------------------------
// Single-precision arithmetic
// ---------------------------------------------------------------------------------------------

/** `fadd.s`: correctly rounded single sum under rounding mode `rm`. */
export function addF32(a: number, b: number, rm: number): FpResult {
  const s = a + b;
  if (Number.isNaN(s)) return nanResult(Number.isNaN(a) || Number.isNaN(b));
  if (!Number.isFinite(s)) return { value: s, flags: 0 }; // an infinite operand
  if (s === 0) return { value: zeroSum(a, b, rm), flags: 0 };
  const e = twoSumErr(a, b, s);
  return roundF32WithFlags(s, rm, e);
}

/** `fsub.s`: correctly rounded single difference under rounding mode `rm`. */
export function subF32(a: number, b: number, rm: number): FpResult {
  return addF32(a, -b, rm);
}

/** `fmul.s`: correctly rounded single product under rounding mode `rm`. */
export function mulF32(a: number, b: number, rm: number): FpResult {
  const p = a * b; // exact: 24 x 24 bits fit in a double
  if (Number.isNaN(p)) return nanResult(Number.isNaN(a) || Number.isNaN(b));
  if (!Number.isFinite(p) || p === 0) return { value: p, flags: 0 };
  return roundF32WithFlags(p, rm);
}

/** `fdiv.s`: correctly rounded single quotient under rounding mode `rm`. DZ on finite / 0. */
export function divF32(a: number, b: number, rm: number): FpResult {
  const q = a / b;
  if (Number.isNaN(q)) return nanResult(Number.isNaN(a) || Number.isNaN(b));
  if (b === 0) return { value: q, flags: Number.isFinite(a) ? FF_DZ : 0 };
  if (!Number.isFinite(q) || q === 0 || !Number.isFinite(a)) return { value: q, flags: 0 };
  // residual = a - q*b, exact in sign; the direction of the true quotient is residual / b.
  const p = q * b;
  const e = twoProductErr(q, b, p);
  let residual = a - p - e;
  if (b < 0) residual = -residual;
  return roundF32WithFlags(q, rm, residual);
}

/** `fsqrt.s`: correctly rounded single square root under rounding mode `rm`. NV on negative input. */
export function sqrtF32(x: number, rm: number): FpResult {
  if (Number.isNaN(x)) return nanResult(true);
  if (x < 0) return nanResult(false);
  if (x === 0 || x === Infinity) return { value: x, flags: 0 };
  const s = Math.sqrt(x);
  const p = s * s;
  const e = twoProductErr(s, s, p);
  const residual = x - p - e;
  return roundF32WithFlags(s, rm, residual);
}

/**
 * Correctly rounded single-precision `a*b + c`. The product of two singles is exact in a
 * double (48 significant bits); TwoSum then yields `s + e == p + c` exactly, and `roundF32`
 * uses the sign of `e` to resolve ties and directed rounding.
 */
export function fmaF32(a: number, b: number, c: number, rm: number): FpResult {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    return fmaSpecial(a, b, c);
  }
  const p = a * b;
  const s = p + c;
  if (s === 0) return { value: zeroSum(p, c, rm), flags: 0 };
  const e = twoSumErr(p, c, s);
  return roundF32WithFlags(s, rm, e);
}

// ---------------------------------------------------------------------------------------------
// Double-precision arithmetic
// ---------------------------------------------------------------------------------------------

/** `fadd.d`: correctly rounded double sum under rounding mode `rm`. */
export function addF64(a: number, b: number, rm: number): FpResult {
  const s = a + b;
  if (Number.isNaN(s)) return nanResult(Number.isNaN(a) || Number.isNaN(b));
  if (!Number.isFinite(s)) {
    if (!Number.isFinite(a) || !Number.isFinite(b)) return { value: s, flags: 0 };
    return addExact(a, b, rm, FMT64);
  }
  if (s === 0) return { value: zeroSum(a, b, rm), flags: 0 };
  const e = twoSumErr(a, b, s);
  const value = adjustF64(s, e, rm);
  return { value, flags: flagsF64(value, e !== 0) };
}

/** `fsub.d`: correctly rounded double difference under rounding mode `rm`. */
export function subF64(a: number, b: number, rm: number): FpResult {
  return addF64(a, -b, rm);
}

/** `fmul.d`: correctly rounded double product under rounding mode `rm`. */
export function mulF64(a: number, b: number, rm: number): FpResult {
  const p = a * b;
  if (Number.isNaN(p)) return nanResult(Number.isNaN(a) || Number.isNaN(b));
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0 || b === 0) {
    return { value: p, flags: 0 };
  }
  if (!Number.isFinite(p) || !inSafeRange(a) || !inSafeRange(b)) return mulExact(a, b, rm, FMT64);
  const e = twoProductErr(a, b, p);
  const value = adjustF64(p, e, rm);
  return { value, flags: flagsF64(value, e !== 0) };
}

/** `fdiv.d`: correctly rounded double quotient under rounding mode `rm`. DZ on finite / 0. */
export function divF64(a: number, b: number, rm: number): FpResult {
  const q = a / b;
  if (Number.isNaN(q)) return nanResult(Number.isNaN(a) || Number.isNaN(b));
  if (b === 0) return { value: q, flags: Number.isFinite(a) ? FF_DZ : 0 };
  if (!Number.isFinite(a) || !Number.isFinite(b) || a === 0) return { value: q, flags: 0 };
  if (!Number.isFinite(q) || !inSafeRange(a) || !inSafeRange(b) || !inSafeRange(q)) {
    return divExact(a, b, rm, FMT64);
  }
  const p = q * b;
  const e = twoProductErr(q, b, p);
  let residual = a - p - e;
  if (b < 0) residual = -residual;
  const value = adjustF64(q, residual, rm);
  return { value, flags: flagsF64(value, residual !== 0) };
}

/** `fsqrt.d`: correctly rounded double square root under rounding mode `rm`. NV on negative input. */
export function sqrtF64(x: number, rm: number): FpResult {
  if (Number.isNaN(x)) return nanResult(true);
  if (x < 0) return nanResult(false);
  if (x === 0 || x === Infinity) return { value: x, flags: 0 };
  if (!inSafeRange(x)) return sqrtExact(x, rm, FMT64);
  const s = Math.sqrt(x);
  const p = s * s;
  const e = twoProductErr(s, s, p);
  const residual = x - p - e;
  const value = adjustF64(s, residual, rm);
  return { value, flags: flagsF64(value, residual !== 0) };
}

/**
 * Correctly rounded double-precision `a*b + c`, computed exactly with BigInt arithmetic
 * (the product has up to 106 bits and the sum is aligned to the smaller exponent). Slow but
 * exact; FMA is rare enough in student programs for this to be acceptable.
 */
export function fmaF64(a: number, b: number, c: number, rm: number): FpResult {
  if (!Number.isFinite(a) || !Number.isFinite(b) || !Number.isFinite(c)) {
    return fmaSpecial(a, b, c);
  }
  if (a === 0 || b === 0) {
    const p = a * b; // an exact signed zero
    if (c === 0) return { value: zeroSum(p, c, rm), flags: 0 };
    return { value: c, flags: 0 };
  }
  const da = decomposeF64(a);
  const db = decomposeF64(b);
  let prod = da.mant * db.mant;
  if (da.neg !== db.neg) prod = -prod;
  let exp = da.exp + db.exp;
  if (c === 0) return roundBigSigned(prod, exp, false, rm, FMT64, false);
  const dc = decomposeF64(c);
  let mc = dc.neg ? -dc.mant : dc.mant;
  if (dc.exp < exp) {
    prod <<= BigInt(exp - dc.exp);
    exp = dc.exp;
  } else {
    mc <<= BigInt(dc.exp - exp);
  }
  return roundBigSigned(prod + mc, exp, false, rm, FMT64, rm === RM_RDN);
}

// ---------------------------------------------------------------------------------------------
// Min / max (IEEE 754-2019 minimumNumber / maximumNumber, as the F extension specifies)
// ---------------------------------------------------------------------------------------------

/** Minimum where a single NaN operand yields the other operand and -0 < +0. */
export function fminF32(a: number, b: number): number {
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  if (a === 0 && b === 0) return Object.is(a, -0) || Object.is(b, -0) ? -0 : 0;
  return Math.min(a, b);
}

/** Maximum where a single NaN operand yields the other operand and -0 < +0. */
export function fmaxF32(a: number, b: number): number {
  if (Number.isNaN(a)) return b;
  if (Number.isNaN(b)) return a;
  if (a === 0 && b === 0) return Object.is(a, 0) || Object.is(b, 0) ? 0 : -0;
  return Math.max(a, b);
}

/** `fmin.d` / `fmax.d`: same NaN and signed-zero rules as the single versions. */
export const fminF64 = fminF32;
export const fmaxF64 = fmaxF32;

// ---------------------------------------------------------------------------------------------
// Conversions
// ---------------------------------------------------------------------------------------------

/** Round a finite double to an integral double under rounding mode `rm`. */
export function roundToIntegral(x: number, rm: number): number {
  switch (rm) {
    case RM_RTZ:
      return Math.trunc(x);
    case RM_RDN:
      return Math.floor(x);
    case RM_RUP:
      return Math.ceil(x);
    default: {
      const f = Math.floor(x);
      const d = x - f;
      if (d < 0.5) return f;
      if (d > 0.5) return f + 1;
      if (rm === RM_RMM) return x > 0 ? f + 1 : f; // ties away from zero
      return f % 2 === 0 ? f : f + 1; // ties to even
    }
  }
}

/**
 * Convert a floating-point value to a 32-bit integer (`fcvt.w.*` / `fcvt.wu.*`).
 * NaN and out-of-range values saturate per the spec table and raise NV; otherwise NX when
 * the value was not integral. The value is returned as a signed 32-bit number in both cases
 * (unsigned results are the two's-complement pattern).
 */
export function cvtF64ToInt(x: number, rm: number, signed: boolean): FpResult {
  const max = signed ? 0x7fffffff : 0xffffffff;
  const min = signed ? -0x80000000 : 0;
  if (Number.isNaN(x)) return { value: max | 0, flags: FF_NV };
  if (x === Infinity) return { value: max | 0, flags: FF_NV };
  if (x === -Infinity) return { value: min | 0, flags: FF_NV };
  const n = roundToIntegral(x, rm);
  if (n > max) return { value: max | 0, flags: FF_NV };
  if (n < min) return { value: min | 0, flags: FF_NV };
  return { value: n | 0, flags: n !== x ? FF_NX : 0 };
}

/** `fcvt.w.s` / `fcvt.wu.s`: singles are exact doubles, so the double conversion applies. */
export const cvtF32ToInt = cvtF64ToInt;

/** Convert a 32-bit integer (signed or unsigned pattern) to single. NX when rounding occurs. */
export function cvtIntToF32(v: number, signed: boolean, rm: number): FpResult {
  const x = signed ? v | 0 : v >>> 0;
  const value = roundF32(x, rm);
  return { value, flags: value !== x ? FF_NX : 0 };
}

/** Convert a 32-bit integer to double (always exact). */
export function cvtIntToF64(v: number, signed: boolean): FpResult {
  return { value: signed ? v | 0 : v >>> 0, flags: 0 };
}

/** Narrow a double to single (`fcvt.s.d`). */
export function cvtF64ToF32(x: number, rm: number): FpResult {
  if (Number.isNaN(x)) return { value: NaN, flags: 0 };
  return roundF32WithFlags(x, rm);
}

// ---------------------------------------------------------------------------------------------
// Comparisons
// ---------------------------------------------------------------------------------------------

/**
 * `feq` (quiet: NV only for signalling NaNs, handled by the caller) and `flt`/`fle`
 * (signalling: NV for any NaN). Returns 0/1 plus flags.
 */
export function compareEq(a: number, b: number): FpResult {
  return { value: a === b ? 1 : 0, flags: 0 };
}

/** `flt`: signalling comparison, NV for any NaN operand. */
export function compareLt(a: number, b: number): FpResult {
  if (Number.isNaN(a) || Number.isNaN(b)) return { value: 0, flags: FF_NV };
  return { value: a < b ? 1 : 0, flags: 0 };
}

/** `fle`: signalling comparison, NV for any NaN operand. */
export function compareLe(a: number, b: number): FpResult {
  if (Number.isNaN(a) || Number.isNaN(b)) return { value: 0, flags: FF_NV };
  return { value: a <= b ? 1 : 0, flags: 0 };
}

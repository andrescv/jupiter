import { describe, expect, test } from 'bun:test';
import {
  addF32,
  addF64,
  bitsToF32,
  bitsToF64,
  CANONICAL_NAN_F32,
  classifyF32,
  classifyF64,
  cvtF32ToInt,
  cvtIntToF32,
  divF32,
  divF64,
  F32_MAX,
  F32_MIN_NORMAL,
  F32_MIN_SUBNORMAL,
  FCLASS_NEG_INF,
  FCLASS_NEG_NORMAL,
  FCLASS_NEG_SUBNORMAL,
  FCLASS_NEG_ZERO,
  FCLASS_POS_INF,
  FCLASS_POS_NORMAL,
  FCLASS_POS_SUBNORMAL,
  FCLASS_POS_ZERO,
  FCLASS_QNAN,
  FCLASS_SNAN,
  FF_DZ,
  FF_NV,
  FF_NX,
  FF_OF,
  FF_UF,
  f32ToBits,
  f64ToBits,
  fmaF32,
  fmaF64,
  fmaxF32,
  fminF32,
  fsgnj32,
  isNaNF32Bits,
  isSignalingNaNF32Bits,
  isSignalingNaNF64Bits,
  mulF32,
  mulF64,
  nextDownF32,
  nextUpF32,
  nextUpF64,
  RM_RDN,
  RM_RMM,
  RM_RNE,
  RM_RTZ,
  RM_RUP,
  roundF32,
  sqrtF32,
  sqrtF64,
  subF64,
} from '../src/index.ts';

// ------------------------------------------------------------------------------------------
// Exact rational reference (BigInt numerator over a power-of-two denominator)
// ------------------------------------------------------------------------------------------

interface Rat {
  num: bigint;
  den: bigint;
}

/** Exact rational value of a finite double. */
function toRat(x: number): Rat {
  if (x === 0) return { num: 0n, den: 1n };
  const [lo, hi] = f64ToBits(x);
  const neg = hi >>> 31 !== 0;
  const e = (hi >>> 20) & 0x7ff;
  let mant = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
  let exp: number;
  if (e === 0) exp = -1074;
  else {
    mant |= 1n << 52n;
    exp = e - 1075;
  }
  let num = neg ? -mant : mant;
  let den = 1n;
  if (exp >= 0) num <<= BigInt(exp);
  else den <<= BigInt(-exp);
  return { num, den };
}

function ratAdd(a: Rat, b: Rat): Rat {
  return { num: a.num * b.den + b.num * a.den, den: a.den * b.den };
}
function ratMul(a: Rat, b: Rat): Rat {
  return { num: a.num * b.num, den: a.den * b.den };
}
function ratDiv(a: Rat, b: Rat): Rat {
  const num = a.num * b.den;
  const den = a.den * b.num;
  return den < 0n ? { num: -num, den: -den } : { num, den };
}
function ratCmp(a: Rat, b: Rat): number {
  const l = a.num * b.den;
  const r = b.num * a.den;
  return l < r ? -1 : l > r ? 1 : 0;
}
function ratAbs(a: Rat): Rat {
  return { num: a.num < 0n ? -a.num : a.num, den: a.den };
}
function ratSub(a: Rat, b: Rat): Rat {
  return ratAdd(a, { num: -b.num, den: b.den });
}
function ratEqNum(a: Rat, x: number): boolean {
  return Number.isFinite(x) && ratCmp(a, toRat(x)) === 0;
}

/**
 * Check that `r` is the correct rounding of `exact` to single precision under `rm`,
 * independently of how `roundF32` works, using neighbour properties.
 */
function checkRoundedF32(exact: Rat, r: number, rm: number, label: string): void {
  // Beyond the largest finite single: the rounding candidates are F32_MAX and infinity.
  const up = nextUpF32(r);
  const down = nextDownF32(r);
  const rr = Number.isFinite(r) ? toRat(r) : null;
  switch (rm) {
    case RM_RNE:
    case RM_RMM: {
      if (rr === null) {
        // Overflow to infinity: |exact| must be at least F32_MAX + half an ulp.
        const threshold = ratAdd(toRat(F32_MAX), toRat(2 ** 103)); // ulp(F32_MAX) = 2^104
        expect(ratCmp(ratAbs(exact), threshold) >= 0, label).toBe(true);
        return;
      }
      const dr = ratAbs(ratSub(exact, rr));
      if (Number.isFinite(up)) {
        const c = ratCmp(dr, ratAbs(ratSub(exact, toRat(up))));
        expect(c <= 0, `${label}: nearer candidate above`).toBe(true);
        if (c === 0) {
          if (rm === RM_RNE) expect(f32ToBits(r) & 1, `${label}: tie to even`).toBe(0);
          else expect(Math.abs(r) >= Math.abs(up), `${label}: tie to max magnitude`).toBe(true);
        }
      }
      if (Number.isFinite(down)) {
        const c = ratCmp(dr, ratAbs(ratSub(exact, toRat(down))));
        expect(c <= 0, `${label}: nearer candidate below`).toBe(true);
        if (c === 0) {
          if (rm === RM_RNE) expect(f32ToBits(r) & 1, `${label}: tie to even`).toBe(0);
          else expect(Math.abs(r) >= Math.abs(down), `${label}: tie to max magnitude`).toBe(true);
        }
      }
      return;
    }
    case RM_RTZ: {
      expect(Number.isFinite(r), label).toBe(true);
      expect(ratCmp(ratAbs(rr!), ratAbs(exact)) <= 0, `${label}: |r| <= |exact|`).toBe(true);
      const away = r >= 0 && !Object.is(r, -0) ? up : down;
      if (Number.isFinite(away)) {
        expect(ratCmp(ratAbs(toRat(away)), ratAbs(exact)) > 0, `${label}: next away > exact`).toBe(
          true,
        );
      }
      return;
    }
    case RM_RDN: {
      if (r === -Infinity) {
        expect(ratCmp(exact, toRat(-F32_MAX)) < 0, label).toBe(true);
        return;
      }
      expect(Number.isFinite(r), label).toBe(true);
      expect(ratCmp(rr!, exact) <= 0, `${label}: r <= exact`).toBe(true);
      if (Number.isFinite(up))
        expect(ratCmp(toRat(up), exact) > 0, `${label}: up > exact`).toBe(true);
      return;
    }
    case RM_RUP: {
      if (r === Infinity) {
        expect(ratCmp(exact, toRat(F32_MAX)) > 0, label).toBe(true);
        return;
      }
      expect(Number.isFinite(r), label).toBe(true);
      expect(ratCmp(rr!, exact) >= 0, `${label}: r >= exact`).toBe(true);
      if (Number.isFinite(down)) {
        expect(ratCmp(toRat(down), exact) < 0, `${label}: down < exact`).toBe(true);
      }
      return;
    }
    default:
      throw new Error('bad rm');
  }
}

let seed = 0x12345678;
function rnd(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}

/** Random finite single with a wide spread of exponents, including subnormals. */
function randomF32(): number {
  const kind = rnd() % 8;
  let bits = rnd();
  if (kind === 0)
    bits = (bits & 0x807fffff) | 0; // subnormal/zero
  else if (kind < 5) bits = (bits & 0x807fffff) | ((100 + (rnd() % 60)) << 23); // mid-range
  if (isNaNF32Bits(bits) || (bits & 0x7f800000) === 0x7f800000) bits = 0x3f800000;
  return bitsToF32(bits);
}

function randomF64(): number {
  const kind = rnd() % 8;
  let hi = rnd();
  const lo = rnd();
  if (kind === 0) hi = hi & 0x800fffff;
  else if (kind < 5) hi = (hi & 0x800fffff) | ((900 + (rnd() % 250)) << 20);
  if ((hi & 0x7ff00000) === 0x7ff00000) hi = 0x3ff00000;
  return bitsToF64(lo, hi);
}

const MODES = [RM_RNE, RM_RTZ, RM_RDN, RM_RUP, RM_RMM];

// ------------------------------------------------------------------------------------------

describe('bit casts and classification', () => {
  test('f32 <-> bits', () => {
    expect(f32ToBits(1)).toBe(0x3f800000);
    expect(f32ToBits(-2)).toBe(0xc0000000);
    expect(f32ToBits(NaN)).toBe(CANONICAL_NAN_F32);
    expect(bitsToF32(0x40490fdb)).toBeCloseTo(3.14159274, 7);
    expect(Object.is(bitsToF32(0x80000000), -0)).toBe(true);
  });

  test('f64 <-> bits', () => {
    expect(f64ToBits(1)).toEqual([0, 0x3ff00000]);
    expect(f64ToBits(NaN)).toEqual([0, 0x7ff80000]);
    expect(bitsToF64(0, 0xbff00000)).toBe(-1);
    expect(bitsToF64(1, 0)).toBe(2 ** -1074);
  });

  test('NaN predicates', () => {
    expect(isSignalingNaNF32Bits(0x7f800001)).toBe(true);
    expect(isSignalingNaNF32Bits(0x7fc00000)).toBe(false);
    expect(isSignalingNaNF32Bits(0x7f800000)).toBe(false);
    expect(isSignalingNaNF64Bits(1, 0x7ff00000)).toBe(true);
    expect(isSignalingNaNF64Bits(0, 0x7ff80000)).toBe(false);
  });

  test('classifyF32 covers every class', () => {
    expect(classifyF32(0xff800000)).toBe(FCLASS_NEG_INF);
    expect(classifyF32(0xbf800000)).toBe(FCLASS_NEG_NORMAL);
    expect(classifyF32(0x80000001)).toBe(FCLASS_NEG_SUBNORMAL);
    expect(classifyF32(0x80000000)).toBe(FCLASS_NEG_ZERO);
    expect(classifyF32(0x00000000)).toBe(FCLASS_POS_ZERO);
    expect(classifyF32(0x00000001)).toBe(FCLASS_POS_SUBNORMAL);
    expect(classifyF32(0x3f800000)).toBe(FCLASS_POS_NORMAL);
    expect(classifyF32(0x7f800000)).toBe(FCLASS_POS_INF);
    expect(classifyF32(0x7f800001)).toBe(FCLASS_SNAN);
    expect(classifyF32(0x7fc00000)).toBe(FCLASS_QNAN);
  });

  test('classifyF64 covers every class', () => {
    expect(classifyF64(0, 0xfff00000)).toBe(FCLASS_NEG_INF);
    expect(classifyF64(0, 0xbff00000)).toBe(FCLASS_NEG_NORMAL);
    expect(classifyF64(1, 0x80000000)).toBe(FCLASS_NEG_SUBNORMAL);
    expect(classifyF64(0, 0x80000000)).toBe(FCLASS_NEG_ZERO);
    expect(classifyF64(0, 0)).toBe(FCLASS_POS_ZERO);
    expect(classifyF64(1, 0)).toBe(FCLASS_POS_SUBNORMAL);
    expect(classifyF64(0, 0x3ff00000)).toBe(FCLASS_POS_NORMAL);
    expect(classifyF64(0, 0x7ff00000)).toBe(FCLASS_POS_INF);
    expect(classifyF64(1, 0x7ff00000)).toBe(FCLASS_SNAN);
    expect(classifyF64(0, 0x7ff80000)).toBe(FCLASS_QNAN);
  });

  test('fsgnj32', () => {
    expect(fsgnj32(0x3f800000, 0x80000000, 0)).toBe(0xbf800000);
    expect(fsgnj32(0x3f800000, 0x80000000, 1)).toBe(0x3f800000);
    expect(fsgnj32(0xbf800000, 0x80000000, 2)).toBe(0x3f800000);
    expect(fsgnj32(0xbf800000, 0xbf800000, 2)).toBe(0x3f800000);
  });

  test('neighbours', () => {
    expect(nextUpF32(0)).toBe(F32_MIN_SUBNORMAL);
    expect(nextUpF32(F32_MAX)).toBe(Infinity);
    expect(nextDownF32(Infinity)).toBe(F32_MAX);
    expect(Object.is(nextUpF32(-F32_MIN_SUBNORMAL), -0)).toBe(true);
    expect(nextUpF32(1)).toBe(1 + 2 ** -23);
    expect(nextUpF64(1)).toBe(1 + 2 ** -52);
    expect(nextUpF64(0)).toBe(2 ** -1074);
    expect(nextUpF64(-(2 ** -1074))).toBe(-0);
    expect(nextUpF64(2 - 2 ** -52)).toBe(2);
  });
});

describe('roundF32', () => {
  test('matches fround under RNE and respects direction under directed modes', () => {
    for (let i = 0; i < 3000; i++) {
      const x = randomF64();
      for (const rm of MODES) {
        const r = roundF32(x, rm);
        if (rm === RM_RNE) expect(r).toBe(Math.fround(x));
        checkRoundedF32(toRat(x), r, rm, `roundF32(${x}, ${rm})`);
      }
    }
  });

  test('overflow handling per mode', () => {
    const big = 2 ** 130;
    expect(roundF32(big, RM_RNE)).toBe(Infinity);
    expect(roundF32(big, RM_RTZ)).toBe(F32_MAX);
    expect(roundF32(big, RM_RDN)).toBe(F32_MAX);
    expect(roundF32(big, RM_RUP)).toBe(Infinity);
    expect(roundF32(-big, RM_RDN)).toBe(-Infinity);
    expect(roundF32(-big, RM_RUP)).toBe(-F32_MAX);
  });

  test('ties: RNE to even, RMM away from zero', () => {
    const tie = 1 + 2 ** -24; // halfway between 1 and 1 + 2^-23
    expect(roundF32(tie, RM_RNE)).toBe(1);
    expect(roundF32(tie, RM_RMM)).toBe(1 + 2 ** -23);
    expect(roundF32(-tie, RM_RMM)).toBe(-(1 + 2 ** -23));
    // A residual breaks the tie.
    expect(roundF32(tie, RM_RNE, 1)).toBe(1 + 2 ** -23);
    expect(roundF32(tie, RM_RNE, -1)).toBe(1);
  });

  test('residual nudges representable values under directed modes', () => {
    expect(roundF32(1, RM_RUP, 1)).toBe(1 + 2 ** -23);
    expect(roundF32(1, RM_RDN, -1)).toBe(1 - 2 ** -24);
    expect(roundF32(1, RM_RTZ, -1)).toBe(1 - 2 ** -24);
    expect(roundF32(-1, RM_RTZ, 1)).toBe(-(1 - 2 ** -24));
    expect(roundF32(1, RM_RNE, 1)).toBe(1);
  });
});

describe('single-precision arithmetic against exact rationals', () => {
  test('add/sub/mul/div/sqrt/fma are correctly rounded with correct NX', () => {
    for (let i = 0; i < 1500; i++) {
      const a = randomF32();
      const b = randomF32();
      const c = randomF32();
      const ra = toRat(a);
      const rb = toRat(b);
      for (const rm of MODES) {
        const add = addF32(a, b, rm);
        const exactAdd = ratAdd(ra, rb);
        checkRoundedF32(exactAdd, add.value, rm, `add ${a} ${b} rm${rm}`);
        expect((add.flags & FF_NX) !== 0, `add NX ${a} ${b}`).toBe(!ratEqNum(exactAdd, add.value));

        const mul = mulF32(a, b, rm);
        const exactMul = ratMul(ra, rb);
        checkRoundedF32(exactMul, mul.value, rm, `mul ${a} ${b} rm${rm}`);
        expect((mul.flags & FF_NX) !== 0, `mul NX ${a} ${b}`).toBe(!ratEqNum(exactMul, mul.value));

        if (b !== 0) {
          const div = divF32(a, b, rm);
          const exactDiv = ratDiv(ra, rb);
          checkRoundedF32(exactDiv, div.value, rm, `div ${a} ${b} rm${rm}`);
          expect((div.flags & FF_NX) !== 0, `div NX ${a} ${b}`).toBe(
            !ratEqNum(exactDiv, div.value),
          );
        }

        const fma = fmaF32(a, b, c, rm);
        const exactFma = ratAdd(exactMul, toRat(c));
        checkRoundedF32(exactFma, fma.value, rm, `fma ${a} ${b} ${c} rm${rm}`);
        expect((fma.flags & FF_NX) !== 0, `fma NX ${a} ${b} ${c}`).toBe(
          !ratEqNum(exactFma, fma.value),
        );

        if (a > 0) {
          const s = sqrtF32(a, rm);
          // sqrt is exact iff s*s == a; otherwise check the neighbours bracket the root.
          const rs = toRat(s.value);
          const sq = ratMul(rs, rs);
          const cmp = ratCmp(sq, ra);
          expect((s.flags & FF_NX) !== 0).toBe(cmp !== 0);
          if (cmp !== 0) {
            const up = toRat(nextUpF32(s.value));
            const down = toRat(nextDownF32(s.value));
            const upSq = ratMul(up, up);
            const downSq = ratMul(down, down);
            if (rm === RM_RUP) {
              expect(cmp > 0 && ratCmp(downSq, ra) < 0, `sqrt rup ${a}`).toBe(true);
            } else if (rm === RM_RDN || rm === RM_RTZ) {
              expect(cmp < 0 && ratCmp(upSq, ra) > 0, `sqrt rdn ${a}`).toBe(true);
            } else {
              // nearest: the root lies within half an ulp; both neighbours must be farther
              const mid = (q: Rat, p: Rat): Rat => ({
                num: q.num * p.den + p.num * q.den,
                den: 2n * q.den * p.den,
              });
              expect(ratCmp(ratMul(mid(rs, down), mid(rs, down)), ra) < 0, `sqrt rne lo ${a}`).toBe(
                true,
              );
              expect(ratCmp(ratMul(mid(rs, up), mid(rs, up)), ra) > 0, `sqrt rne hi ${a}`).toBe(
                true,
              );
            }
          }
        }
      }
    }
  });

  test('special values and flags', () => {
    expect(addF32(1.5, 2.25, RM_RNE)).toEqual({ value: 3.75, flags: 0 });
    const r = addF32(Math.fround(0.1), Math.fround(0.2), RM_RNE);
    expect(r.value).toBe(Math.fround(Math.fround(0.1) + Math.fround(0.2)));
    expect(r.flags).toBe(FF_NX);
    expect(addF32(Infinity, -Infinity, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    expect(addF32(NaN, 1, RM_RNE)).toEqual({ value: NaN, flags: 0 });
    expect(divF32(1, 0, RM_RNE)).toEqual({ value: Infinity, flags: FF_DZ });
    expect(divF32(-1, 0, RM_RNE)).toEqual({ value: -Infinity, flags: FF_DZ });
    expect(divF32(0, 0, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    expect(divF32(Infinity, 0, RM_RNE)).toEqual({ value: Infinity, flags: 0 });
    expect(mulF32(0, Infinity, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    expect(sqrtF32(-4, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    expect(sqrtF32(4, RM_RNE)).toEqual({ value: 2, flags: 0 });
    expect(Object.is(sqrtF32(-0, RM_RNE).value, -0)).toBe(true);
    // overflow and underflow
    const of = mulF32(F32_MAX, 2, RM_RNE);
    expect(of.value).toBe(Infinity);
    expect(of.flags).toBe(FF_OF | FF_NX);
    const ofTz = mulF32(F32_MAX, 2, RM_RTZ);
    expect(ofTz.value).toBe(F32_MAX);
    expect(ofTz.flags).toBe(FF_OF | FF_NX);
    const uf = mulF32(F32_MIN_NORMAL, (1 + 2 ** -23) * 2 ** -3, RM_RNE);
    expect(uf.flags & FF_UF).toBe(FF_UF);
    expect(uf.flags & FF_NX).toBe(FF_NX);
    const exactSub = mulF32(F32_MIN_NORMAL, 0.5, RM_RNE);
    expect(exactSub.flags).toBe(0);
    // fma invalid: 0 * inf + NaN still raises NV
    expect(fmaF32(0, Infinity, NaN, RM_RNE).flags).toBe(FF_NV);
    expect(fmaF32(Infinity, 1, NaN, RM_RNE).flags).toBe(0);
    expect(fmaF32(Infinity, 1, -Infinity, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    // signed zeros
    expect(Object.is(addF32(0, -0, RM_RNE).value, 0)).toBe(true);
    expect(Object.is(addF32(0, -0, RM_RDN).value, -0)).toBe(true);
    expect(Object.is(addF32(1, -1, RM_RDN).value, -0)).toBe(true);
    expect(Object.is(addF32(-0, -0, RM_RNE).value, -0)).toBe(true);
  });
});

describe('min/max', () => {
  test('NaN and signed zero handling', () => {
    expect(fminF32(NaN, 2)).toBe(2);
    expect(fminF32(2, NaN)).toBe(2);
    expect(fminF32(NaN, NaN)).toBeNaN();
    expect(Object.is(fminF32(0, -0), -0)).toBe(true);
    expect(Object.is(fmaxF32(-0, 0), 0)).toBe(true);
    expect(fmaxF32(-1, -3)).toBe(-1);
    expect(fminF32(-1, -3)).toBe(-3);
  });
});

describe('conversions', () => {
  test('cvtF32ToInt rounding modes and saturation', () => {
    expect(cvtF32ToInt(3.7, RM_RNE, true)).toEqual({ value: 4, flags: FF_NX });
    expect(cvtF32ToInt(3.7, RM_RTZ, true)).toEqual({ value: 3, flags: FF_NX });
    expect(cvtF32ToInt(3.7, RM_RDN, true)).toEqual({ value: 3, flags: FF_NX });
    expect(cvtF32ToInt(3.7, RM_RUP, true)).toEqual({ value: 4, flags: FF_NX });
    expect(cvtF32ToInt(2.5, RM_RNE, true).value).toBe(2);
    expect(cvtF32ToInt(2.5, RM_RMM, true).value).toBe(3);
    expect(cvtF32ToInt(-2.5, RM_RMM, true).value).toBe(-3);
    expect(cvtF32ToInt(-2.5, RM_RNE, true).value).toBe(-2);
    expect(cvtF32ToInt(4, RM_RNE, true)).toEqual({ value: 4, flags: 0 });
    expect(cvtF32ToInt(NaN, RM_RNE, true)).toEqual({ value: 0x7fffffff, flags: FF_NV });
    expect(cvtF32ToInt(-1e10, RM_RNE, true)).toEqual({ value: -0x80000000, flags: FF_NV });
    expect(cvtF32ToInt(1e10, RM_RNE, true)).toEqual({ value: 0x7fffffff, flags: FF_NV });
    expect(cvtF32ToInt(-1, RM_RNE, false)).toEqual({ value: 0, flags: FF_NV });
    expect(cvtF32ToInt(-0.5, RM_RTZ, false)).toEqual({ value: 0, flags: FF_NX });
    expect(cvtF32ToInt(NaN, RM_RNE, false)).toEqual({ value: -1, flags: FF_NV });
    expect(cvtF32ToInt(4294967040, RM_RNE, false)).toEqual({ value: 4294967040 | 0, flags: 0 });
    expect(cvtF32ToInt(2 ** 32, RM_RNE, false)).toEqual({ value: -1, flags: FF_NV });
    expect(cvtF32ToInt(-Infinity, RM_RNE, true)).toEqual({ value: -0x80000000, flags: FF_NV });
  });

  test('cvtIntToF32', () => {
    expect(cvtIntToF32(7, true, RM_RNE)).toEqual({ value: 7, flags: 0 });
    expect(cvtIntToF32(-1, false, RM_RNE)).toEqual({ value: 4294967296, flags: FF_NX });
    expect(cvtIntToF32(-1, true, RM_RNE)).toEqual({ value: -1, flags: 0 });
    const r = cvtIntToF32(16777217, true, RM_RNE);
    expect(r).toEqual({ value: 16777216, flags: FF_NX });
    expect(cvtIntToF32(16777217, true, RM_RUP).value).toBe(16777218);
    expect(cvtIntToF32(-16777217, true, RM_RTZ).value).toBe(-16777216);
  });
});

describe('double-precision arithmetic', () => {
  test('RNE results equal native JS arithmetic with correct NX', () => {
    for (let i = 0; i < 1500; i++) {
      const a = randomF64();
      const b = randomF64();
      const add = addF64(a, b, RM_RNE);
      expect(add.value).toBe(a + b);
      if (Number.isFinite(a + b)) {
        expect((add.flags & FF_NX) !== 0, `add ${a} ${b}`).toBe(
          !ratEqNum(ratAdd(toRat(a), toRat(b)), a + b),
        );
      }
      const mul = mulF64(a, b, RM_RNE);
      expect(mul.value).toBe(a * b);
      if (Number.isFinite(a * b) && a * b !== 0) {
        expect((mul.flags & FF_NX) !== 0, `mul ${a} ${b}`).toBe(
          !ratEqNum(ratMul(toRat(a), toRat(b)), a * b),
        );
      }
      if (b !== 0) {
        const div = divF64(a, b, RM_RNE);
        expect(div.value).toBe(a / b);
        if (Number.isFinite(a / b) && a / b !== 0) {
          expect((div.flags & FF_NX) !== 0, `div ${a} ${b}`).toBe(
            !ratEqNum(ratDiv(toRat(a), toRat(b)), a / b),
          );
        }
      }
    }
  });

  test('directed rounding brackets the exact value', () => {
    for (let i = 0; i < 500; i++) {
      const a = randomF64();
      const b = randomF64();
      const exact = ratAdd(toRat(a), toRat(b));
      if (!Number.isFinite(a + b)) continue;
      const dn = addF64(a, b, RM_RDN).value;
      const up = addF64(a, b, RM_RUP).value;
      expect(ratCmp(toRat(dn), exact) <= 0, `rdn ${a} ${b}`).toBe(true);
      expect(ratCmp(toRat(up), exact) >= 0, `rup ${a} ${b}`).toBe(true);
      expect(up === dn || up === nextUpF64(dn), `adjacent ${a} ${b}`).toBe(true);
      const exactMul = ratMul(toRat(a), toRat(b));
      if (Number.isFinite(a * b) && a * b !== 0) {
        const mdn = mulF64(a, b, RM_RDN).value;
        const mup = mulF64(a, b, RM_RUP).value;
        expect(ratCmp(toRat(mdn), exactMul) <= 0, `mul rdn ${a} ${b}`).toBe(true);
        expect(ratCmp(toRat(mup), exactMul) >= 0, `mul rup ${a} ${b}`).toBe(true);
        expect(mup === mdn || mup === nextUpF64(mdn), `mul adjacent ${a} ${b}`).toBe(true);
      }
    }
  });

  test('special values', () => {
    expect(addF64(0.1, 0.2, RM_RNE)).toEqual({ value: 0.30000000000000004, flags: FF_NX });
    expect(addF64(1, 2 ** -53, RM_RNE)).toEqual({ value: 1, flags: FF_NX });
    expect(addF64(1, 2 ** -53, RM_RMM).value).toBe(1 + 2 ** -52);
    expect(addF64(1, 2 ** -53, RM_RUP).value).toBe(1 + 2 ** -52);
    expect(addF64(1, 2 ** -53, RM_RTZ).value).toBe(1);
    expect(subF64(Infinity, Infinity, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    expect(divF64(1, 0, RM_RNE)).toEqual({ value: Infinity, flags: FF_DZ });
    expect(sqrtF64(2, RM_RNE)).toEqual({ value: Math.SQRT2, flags: FF_NX });
    expect(sqrtF64(9, RM_RNE)).toEqual({ value: 3, flags: 0 });
    expect(sqrtF64(-1, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    const of = mulF64(Number.MAX_VALUE, 2, RM_RNE);
    expect(of).toEqual({ value: Infinity, flags: FF_OF | FF_NX });
    expect(mulF64(Number.MAX_VALUE, 2, RM_RTZ)).toEqual({
      value: Number.MAX_VALUE,
      flags: FF_OF | FF_NX,
    });
    const uf = mulF64(2 ** -1022, (1 + 2 ** -52) * 2 ** -3, RM_RNE);
    expect(uf.flags).toBe(FF_UF | FF_NX);
    // extreme magnitudes take the exact BigInt path
    expect(mulF64(2 ** -600, 2 ** -600, RM_RNE)).toEqual({ value: 0, flags: FF_UF | FF_NX });
    expect(mulF64(2 ** -600, 3 * 2 ** -460, RM_RNE)).toEqual({ value: 3 * 2 ** -1060, flags: 0 });
    expect(divF64(2 ** 600, 2 ** -600, RM_RNE)).toEqual({ value: Infinity, flags: FF_OF | FF_NX });
    expect(divF64(1, 3 * 2 ** 600, RM_RNE).value).toBe(1 / (3 * 2 ** 600));
  });

  test('fmaF64 is exact', () => {
    // (1 + 2^-52)^2 - 1 = 2^-51 + 2^-104: a rounded product would lose the 2^-104 term
    // entirely; the fused result sees it (a tie, rounded to even) and reports NX.
    const r = fmaF64(1 + 2 ** -52, 1 + 2 ** -52, -1, RM_RNE);
    expect(r.value).toBe(2 ** -51);
    expect(r.flags).toBe(FF_NX);
    expect(fmaF64(1 + 2 ** -52, 1 + 2 ** -52, -1, RM_RUP).value).toBe(2 ** -51 + 2 ** -103);
    expect(fmaF64(1 + 2 ** -52, 1 + 2 ** -52, -1 - 2 ** -51, RM_RNE)).toEqual({
      value: 2 ** -104,
      flags: 0,
    });
    expect(fmaF64(2, 3, 4, RM_RNE)).toEqual({ value: 10, flags: 0 });
    expect(fmaF64(0.1, 10, -1, RM_RNE).value).toBe(5.551115123125783e-17);
    expect(fmaF64(Infinity, 0, 1, RM_RNE)).toEqual({ value: NaN, flags: FF_NV });
    expect(fmaF64(1e308, 10, -Infinity, RM_RNE)).toEqual({ value: -Infinity, flags: 0 });
    expect(fmaF64(1e308, 10, 0, RM_RNE)).toEqual({ value: Infinity, flags: FF_OF | FF_NX });
    expect(Object.is(fmaF64(1, -1, 1, RM_RDN).value, -0)).toBe(true);
    for (let i = 0; i < 300; i++) {
      const a = randomF64();
      const b = randomF64();
      const c = randomF64();
      if (!Number.isFinite(a * b + c)) continue;
      const exact = ratAdd(ratMul(toRat(a), toRat(b)), toRat(c));
      const dn = fmaF64(a, b, c, RM_RDN).value;
      const up = fmaF64(a, b, c, RM_RUP).value;
      const ne = fmaF64(a, b, c, RM_RNE);
      expect(ratCmp(toRat(dn), exact) <= 0, `fma rdn ${a} ${b} ${c}`).toBe(true);
      expect(ratCmp(toRat(up), exact) >= 0, `fma rup ${a} ${b} ${c}`).toBe(true);
      expect(up === dn || up === nextUpF64(dn)).toBe(true);
      expect(ne.value === dn || ne.value === up).toBe(true);
      expect((ne.flags & FF_NX) !== 0).toBe(up !== dn);
    }
  });
});

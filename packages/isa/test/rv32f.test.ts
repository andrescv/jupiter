import { describe, expect, test } from 'bun:test';
import {
  bitsToF32,
  byMnemonic,
  CANONICAL_NAN_F32,
  disassemble,
  F32_MAX,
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
  f32ToBits,
  type Machine,
  packA,
  RM_DYN,
  RM_RDN,
  RM_RMM,
  RM_RNE,
  RM_RTZ,
  RM_RUP,
  type TrapKind,
} from '../src/index.ts';

const dis = (w: number) => disassemble(w, { abi: true });

describe('RV32F disassembly', () => {
  test('golden vectors', () => {
    expect(dis(0x0020f053)).toBe('fadd.s ft0, ft1, ft2');
    expect(dis(0x00209053)).toBe('fadd.s ft0, ft1, ft2, rtz');
    expect(dis(0x0820f053)).toBe('fsub.s ft0, ft1, ft2');
    expect(dis(0x1020f053)).toBe('fmul.s ft0, ft1, ft2');
    expect(dis(0x1820f053)).toBe('fdiv.s ft0, ft1, ft2');
    expect(dis(0x5800f053)).toBe('fsqrt.s ft0, ft1');
    expect(dis(0xc0051553)).toBe('fcvt.w.s a0, fa0, rtz');
    expect(dis(0xc0157553)).toBe('fcvt.wu.s a0, fa0');
    expect(dis(0x00812507)).toBe('flw fa0, 8(sp)');
    expect(dis(0xfea12c27)).toBe('fsw fa0, -8(sp)');
    expect(dis(0x68c5f543)).toBe('fmadd.s fa0, fa1, fa2, fa3');
    expect(dis(0x68c5f547)).toBe('fmsub.s fa0, fa1, fa2, fa3');
    expect(dis(0x68c5854b)).toBe('fnmsub.s fa0, fa1, fa2, fa3, rne');
    expect(dis(0x68c5f54f)).toBe('fnmadd.s fa0, fa1, fa2, fa3');
    expect(dis(0x20b58553)).toBe('fsgnj.s fa0, fa1, fa1');
    expect(dis(0x20b59553)).toBe('fsgnjn.s fa0, fa1, fa1');
    expect(dis(0x20b5a553)).toBe('fsgnjx.s fa0, fa1, fa1');
    expect(dis(0x28c58553)).toBe('fmin.s fa0, fa1, fa2');
    expect(dis(0x28c59553)).toBe('fmax.s fa0, fa1, fa2');
    expect(dis(0xe0050553)).toBe('fmv.x.w a0, fa0');
    expect(dis(0xe0051553)).toBe('fclass.s a0, fa0');
    expect(dis(0xa0c5a553)).toBe('feq.s a0, fa1, fa2');
    expect(dis(0xa0c59553)).toBe('flt.s a0, fa1, fa2');
    expect(dis(0xa0c58553)).toBe('fle.s a0, fa1, fa2');
    expect(dis(0xd0057553)).toBe('fcvt.s.w fa0, a0');
    expect(dis(0xd0157553)).toBe('fcvt.s.wu fa0, a0');
    expect(dis(0xf0050553)).toBe('fmv.w.x fa0, a0');
  });

  test('all 26 F instructions are present', () => {
    const names = [
      'flw',
      'fsw',
      'fmadd.s',
      'fmsub.s',
      'fnmsub.s',
      'fnmadd.s',
      'fadd.s',
      'fsub.s',
      'fmul.s',
      'fdiv.s',
      'fsqrt.s',
      'fsgnj.s',
      'fsgnjn.s',
      'fsgnjx.s',
      'fmin.s',
      'fmax.s',
      'fcvt.w.s',
      'fcvt.wu.s',
      'fmv.x.w',
      'feq.s',
      'flt.s',
      'fle.s',
      'fclass.s',
      'fcvt.s.w',
      'fcvt.s.wu',
      'fmv.w.x',
    ];
    for (const n of names) expect(byMnemonic(n)?.ext, n).toBe('F');
  });
});

// ------------------------------------------------------------------------------------------

export class FakeMachine implements Machine {
  x = new Int32Array(32);
  f = new Float64Array(32);
  fw = new Uint32Array(this.f.buffer);
  pc = 0;
  nextPc = 4;
  stop = 0;
  fflags = 0;
  frm = RM_RNE;
  memory = new Map<number, number>();
  mem = {
    loadByte: (): number => {
      throw new Error('unused');
    },
    loadByteU: (): number => {
      throw new Error('unused');
    },
    loadHalf: (): number => {
      throw new Error('unused');
    },
    loadHalfU: (): number => {
      throw new Error('unused');
    },
    loadWord: (addr: number): number => this.memory.get(addr >>> 0) ?? 0,
    storeByte: (): void => {
      throw new Error('unused');
    },
    storeHalf: (): void => {
      throw new Error('unused');
    },
    storeWord: (addr: number, value: number): void => {
      this.memory.set(addr >>> 0, value | 0);
    },
  };
  csrRead(): number {
    return 0;
  }
  csrWrite(): void {}
  setFflags(mask: number): void {
    this.fflags |= mask;
  }
  roundingMode(rm: number): number {
    if (rm === RM_DYN) return this.frm;
    if (rm > 4) throw new Error('invalid rm');
    return rm;
  }
  ecall(): void {}
  ebreak(): void {}
  fence(): void {}
  fenceI(): void {}
  reserve(): void {}
  checkReservation(): boolean {
    return false;
  }
  trap(kind: TrapKind): void {
    throw new Error(`trap ${kind}`);
  }
  getF32(i: number): number {
    return bitsToF32(this.getF32Bits(i));
  }
  setF32(i: number, value: number): void {
    this.setF32Bits(i, f32ToBits(value));
  }
  getF32Bits(i: number): number {
    return this.fw[2 * i + 1] === 0xffffffff ? this.fw[2 * i]! : CANONICAL_NAN_F32;
  }
  setF32Bits(i: number, bits: number): void {
    this.fw[2 * i] = bits >>> 0;
    this.fw[2 * i + 1] = 0xffffffff;
  }
}

function exec(
  m: Machine,
  mnemonic: string,
  rd: number,
  rs1: number,
  rs2 = 0,
  rs3 = 0,
  rm = RM_DYN,
  imm = 0,
): void {
  byMnemonic(mnemonic)!.exec(m, packA(rd, rs1, rs2, rs3, rm), imm);
}

/** Run a binary single op on fresh registers and return the result bits and flags. */
function binop(
  mnemonic: string,
  a: number,
  b: number,
  rm = RM_DYN,
): { value: number; bits: number; flags: number } {
  const m = new FakeMachine();
  m.setF32(1, a);
  m.setF32(2, b);
  exec(m, mnemonic, 0, 1, 2, 0, rm);
  return { value: m.getF32(0), bits: m.getF32Bits(0), flags: m.fflags };
}

describe('RV32F semantics', () => {
  test('fadd.s exact and inexact', () => {
    expect(binop('fadd.s', 1.5, 2.25)).toEqual({ value: 3.75, bits: 0x40700000, flags: 0 });
    const r = binop('fadd.s', Math.fround(0.1), Math.fround(0.2));
    expect(r.value).toBe(Math.fround(Math.fround(0.1) + Math.fround(0.2)));
    expect(r.flags).toBe(FF_NX);
    expect(binop('fadd.s', 1, 2 ** -24, RM_RUP).value).toBe(1 + 2 ** -23);
    expect(binop('fadd.s', 1, 2 ** -24, RM_RNE).value).toBe(1);
    expect(binop('fadd.s', 1, 2 ** -24, RM_RMM).value).toBe(1 + 2 ** -23);
    expect(binop('fadd.s', -1, -(2 ** -24), RM_RDN).value).toBe(-(1 + 2 ** -23));
  });

  test('fsub.s inf - inf is invalid and yields the canonical NaN', () => {
    const r = binop('fsub.s', Infinity, Infinity);
    expect(r.bits).toBe(CANONICAL_NAN_F32);
    expect(r.flags).toBe(FF_NV);
  });

  test('qNaN propagates silently, sNaN raises NV; both give the canonical NaN', () => {
    const m = new FakeMachine();
    m.setF32Bits(1, 0x7fc12345); // qNaN with payload
    m.setF32(2, 1);
    exec(m, 'fadd.s', 0, 1, 2);
    expect(m.getF32Bits(0)).toBe(CANONICAL_NAN_F32);
    expect(m.fflags).toBe(0);
    m.setF32Bits(1, 0x7f800001); // sNaN
    exec(m, 'fmul.s', 0, 1, 2);
    expect(m.getF32Bits(0)).toBe(CANONICAL_NAN_F32);
    expect(m.fflags).toBe(FF_NV);
  });

  test('fdiv.s by zero', () => {
    expect(binop('fdiv.s', 1, 0)).toEqual({ value: Infinity, bits: 0x7f800000, flags: FF_DZ });
    expect(binop('fdiv.s', -1, 0).value).toBe(-Infinity);
    expect(binop('fdiv.s', 0, 0).flags).toBe(FF_NV);
    expect(binop('fdiv.s', 1, 3).flags).toBe(FF_NX);
    expect(binop('fdiv.s', 1, 3).value).toBe(Math.fround(1 / 3));
    expect(binop('fdiv.s', 6, 3)).toEqual({ value: 2, bits: 0x40000000, flags: 0 });
  });

  test('fmul.s overflow', () => {
    expect(binop('fmul.s', F32_MAX, 2).flags).toBe(FF_OF | FF_NX);
    expect(binop('fmul.s', F32_MAX, 2).value).toBe(Infinity);
    expect(binop('fmul.s', F32_MAX, 2, RM_RTZ).value).toBe(F32_MAX);
  });

  test('fsqrt.s', () => {
    const m = new FakeMachine();
    m.setF32(1, 9);
    exec(m, 'fsqrt.s', 0, 1);
    expect(m.getF32(0)).toBe(3);
    expect(m.fflags).toBe(0);
    m.setF32(1, 2);
    exec(m, 'fsqrt.s', 0, 1);
    expect(m.getF32(0)).toBe(Math.fround(Math.SQRT2));
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    m.setF32(1, -1);
    exec(m, 'fsqrt.s', 0, 1);
    expect(m.getF32Bits(0)).toBe(CANONICAL_NAN_F32);
    expect(m.fflags).toBe(FF_NV);
  });

  test('fmin.s / fmax.s with NaN and signed zeros', () => {
    expect(binop('fmin.s', NaN, 2)).toEqual({ value: 2, bits: 0x40000000, flags: 0 });
    expect(binop('fmax.s', 2, NaN).value).toBe(2);
    expect(binop('fmin.s', NaN, NaN).bits).toBe(CANONICAL_NAN_F32);
    expect(binop('fmin.s', 1, 3).value).toBe(1);
    expect(binop('fmax.s', 1, 3).value).toBe(3);
    expect(binop('fmin.s', 0, -0).bits).toBe(0x80000000);
    expect(binop('fmax.s', -0, 0).bits).toBe(0);
    // signalling NaN raises NV but still returns the other operand
    const m = new FakeMachine();
    m.setF32Bits(1, 0x7f800001);
    m.setF32(2, 5);
    exec(m, 'fmin.s', 0, 1, 2);
    expect(m.getF32(0)).toBe(5);
    expect(m.fflags).toBe(FF_NV);
  });

  test('fcvt.w.s rounding modes', () => {
    const m = new FakeMachine();
    m.setF32(10, Math.fround(3.7));
    for (const [rm, expected] of [
      [RM_RNE, 4],
      [RM_RTZ, 3],
      [RM_RDN, 3],
      [RM_RUP, 4],
      [RM_RMM, 4],
    ] as const) {
      m.fflags = 0;
      exec(m, 'fcvt.w.s', 10, 10, 0, 0, rm);
      expect(m.x[10], `rm ${rm}`).toBe(expected);
      expect(m.fflags).toBe(FF_NX);
    }
    m.setF32(10, -3.5);
    m.fflags = 0;
    exec(m, 'fcvt.w.s', 10, 10, 0, 0, RM_RNE);
    expect(m.x[10]).toBe(-4);
    exec(m, 'fcvt.w.s', 10, 10, 0, 0, RM_RTZ);
    expect(m.x[10]).toBe(-3);
    // dynamic rounding mode from frm
    m.setF32(10, Math.fround(3.7));
    m.frm = RM_RTZ;
    exec(m, 'fcvt.w.s', 10, 10, 0, 0, RM_DYN);
    expect(m.x[10]).toBe(3);
  });

  test('fcvt.w.s / fcvt.wu.s saturation and NaN', () => {
    const m = new FakeMachine();
    m.setF32Bits(10, CANONICAL_NAN_F32);
    exec(m, 'fcvt.w.s', 10, 10);
    expect(m.x[10]).toBe(0x7fffffff);
    expect(m.fflags).toBe(FF_NV);
    m.fflags = 0;
    m.setF32(10, -1e10);
    exec(m, 'fcvt.w.s', 10, 10);
    expect(m.x[10]).toBe(-0x80000000);
    expect(m.fflags).toBe(FF_NV);
    m.fflags = 0;
    m.setF32(10, -1);
    exec(m, 'fcvt.wu.s', 10, 10);
    expect(m.x[10]).toBe(0);
    expect(m.fflags).toBe(FF_NV);
    m.fflags = 0;
    m.setF32(10, 3e9);
    exec(m, 'fcvt.wu.s', 10, 10);
    expect(m.x[10]! >>> 0).toBe(3000000000);
    expect(m.fflags).toBe(0);
    m.setF32Bits(10, CANONICAL_NAN_F32);
    exec(m, 'fcvt.wu.s', 10, 10);
    expect(m.x[10]).toBe(-1); // 2^32 - 1
  });

  test('fcvt.s.w / fcvt.s.wu', () => {
    const m = new FakeMachine();
    m.x[1] = -7;
    exec(m, 'fcvt.s.w', 0, 1);
    expect(m.getF32(0)).toBe(-7);
    exec(m, 'fcvt.s.wu', 0, 1);
    expect(m.getF32(0)).toBe(4294967296); // rounded up from 2^32 - 7
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    m.x[1] = 16777217;
    exec(m, 'fcvt.s.w', 0, 1, 0, 0, RM_RTZ);
    expect(m.getF32(0)).toBe(16777216);
    expect(m.fflags).toBe(FF_NX);
  });

  test('fclass.s of every class', () => {
    const m = new FakeMachine();
    const cases: [number, number][] = [
      [0xff800000, FCLASS_NEG_INF],
      [0xbf800000, FCLASS_NEG_NORMAL],
      [0x80000001, FCLASS_NEG_SUBNORMAL],
      [0x80000000, FCLASS_NEG_ZERO],
      [0x00000000, FCLASS_POS_ZERO],
      [0x00000001, FCLASS_POS_SUBNORMAL],
      [0x3f800000, FCLASS_POS_NORMAL],
      [0x7f800000, FCLASS_POS_INF],
      [0x7f800001, FCLASS_SNAN],
      [0x7fc00000, FCLASS_QNAN],
    ];
    for (const [bits, mask] of cases) {
      m.setF32Bits(1, bits);
      exec(m, 'fclass.s', 5, 1);
      expect(m.x[5], bits.toString(16)).toBe(mask);
    }
    expect(m.fflags).toBe(0);
  });

  test('sign injection', () => {
    const m = new FakeMachine();
    m.setF32(1, 1.5);
    m.setF32(2, -2);
    exec(m, 'fsgnj.s', 0, 1, 2);
    expect(m.getF32(0)).toBe(-1.5);
    exec(m, 'fsgnjn.s', 0, 1, 2);
    expect(m.getF32(0)).toBe(1.5);
    exec(m, 'fsgnjn.s', 0, 1, 1); // fneg.s
    expect(m.getF32(0)).toBe(-1.5);
    exec(m, 'fsgnjx.s', 0, 2, 2); // fabs.s
    expect(m.getF32(0)).toBe(2);
    m.setF32Bits(1, 0x7f812345); // sNaN passes through unchanged
    exec(m, 'fsgnj.s', 0, 1, 1);
    expect(m.getF32Bits(0)).toBe(0x7f812345);
    expect(m.fflags).toBe(0);
  });

  test('comparisons', () => {
    const m = new FakeMachine();
    m.setF32(1, 1);
    m.setF32(2, 2);
    exec(m, 'flt.s', 5, 1, 2);
    expect(m.x[5]).toBe(1);
    exec(m, 'fle.s', 5, 2, 1);
    expect(m.x[5]).toBe(0);
    exec(m, 'feq.s', 5, 1, 1);
    expect(m.x[5]).toBe(1);
    m.setF32(3, -0);
    m.setF32(4, 0);
    exec(m, 'feq.s', 5, 3, 4);
    expect(m.x[5]).toBe(1);
    expect(m.fflags).toBe(0);
    // quiet NaN: feq is quiet, flt/fle signal
    m.setF32Bits(3, CANONICAL_NAN_F32);
    exec(m, 'feq.s', 5, 3, 1);
    expect(m.x[5]).toBe(0);
    expect(m.fflags).toBe(0);
    exec(m, 'flt.s', 5, 3, 1);
    expect(m.x[5]).toBe(0);
    expect(m.fflags).toBe(FF_NV);
    m.fflags = 0;
    m.setF32Bits(3, 0x7f800001);
    exec(m, 'feq.s', 5, 3, 1);
    expect(m.fflags).toBe(FF_NV);
  });

  test('fmadd family matches an exact reference', () => {
    // Exact reference: a*b is exact in a double (48 bits); emulate the fused add via BigInt.
    const toBig = (x: number): [bigint, number] => {
      // returns mantissa * 2^exp for a finite double
      if (x === 0) return [0n, 0];
      const bits = new DataView(new ArrayBuffer(8));
      bits.setFloat64(0, x);
      const hi = bits.getUint32(0);
      const lo = bits.getUint32(4);
      const e = (hi >>> 20) & 0x7ff;
      let m = (BigInt(hi & 0xfffff) << 32n) | BigInt(lo);
      const exp = e === 0 ? -1074 : e - 1075;
      if (e !== 0) m |= 1n << 52n;
      if (hi >>> 31) m = -m;
      return [m, exp];
    };
    const exactSum = (p: number, c: number): [bigint, number] => {
      const [mp, ep] = toBig(p);
      const [mc, ec] = toBig(c);
      const e = Math.min(ep, ec);
      return [(mp << BigInt(ep - e)) + (mc << BigInt(ec - e)), e];
    };
    const cases: [number, number, number][] = [
      [1.5, 2.5, 0.25],
      [Math.fround(0.1), Math.fround(0.3), Math.fround(-0.03)],
      [1 + 2 ** -23, 1 + 2 ** -23, -1],
      [3e10, 7e-5, 1e-20],
      [-(2 ** 60), 2 ** 60, 2 ** 120],
    ];
    const m = new FakeMachine();
    for (const [a, b, c] of cases) {
      m.setF32(1, a);
      m.setF32(2, b);
      m.setF32(3, c);
      const p = Math.fround(a) * Math.fround(b);
      const [sum, e] = exactSum(p, Math.fround(c));
      // Reference RNE result: Number(sum) * 2^e is exact when sum < 2^53, else rounds in
      // double first (still fine for these magnitudes), then fround.
      const ref = Math.fround(Number(sum) * 2 ** e);
      exec(m, 'fmadd.s', 0, 1, 2, 3, RM_RNE);
      expect(m.getF32(0), `fmadd ${a} ${b} ${c}`).toBe(ref);
      exec(m, 'fmsub.s', 0, 1, 2, 3, RM_RNE);
      const [sumS, eS] = exactSum(p, -Math.fround(c));
      expect(m.getF32(0), `fmsub ${a} ${b} ${c}`).toBe(Math.fround(Number(sumS) * 2 ** eS));
      exec(m, 'fnmsub.s', 0, 1, 2, 3, RM_RNE);
      const [sumN, eN] = exactSum(-p, Math.fround(c));
      expect(m.getF32(0), `fnmsub ${a} ${b} ${c}`).toBe(Math.fround(Number(sumN) * 2 ** eN));
      exec(m, 'fnmadd.s', 0, 1, 2, 3, RM_RNE);
      const [sumNA, eNA] = exactSum(-p, -Math.fround(c));
      expect(m.getF32(0), `fnmadd ${a} ${b} ${c}`).toBe(Math.fround(Number(sumNA) * 2 ** eNA));
    }
    // The fused result differs from the separately rounded one:
    // (1 + 2^-23)(1 - 2^-23) - 1 = -2^-46 exactly, but fmul alone rounds the product to 1.
    m.fflags = 0;
    m.setF32(1, 1 + 2 ** -23);
    m.setF32(2, 1 - 2 ** -23);
    m.setF32(3, -1);
    exec(m, 'fmadd.s', 0, 1, 2, 3, RM_RNE);
    expect(m.getF32(0)).toBe(-(2 ** -46));
    expect(m.fflags).toBe(0);
    exec(m, 'fmul.s', 4, 1, 2, 0, RM_RNE);
    exec(m, 'fadd.s', 4, 4, 3, 0, RM_RNE);
    expect(m.getF32(4)).toBe(0);
    expect(m.fflags).toBe(FF_NX);
  });

  test('fmv.x.w / fmv.w.x and NaN boxing', () => {
    const m = new FakeMachine();
    m.x[1] = 0xc0490fdb | 0;
    exec(m, 'fmv.w.x', 0, 1);
    expect(m.fw[1]).toBe(0xffffffff);
    expect(m.getF32(0)).toBe(Math.fround(-3.14159274));
    exec(m, 'fmv.x.w', 2, 0);
    expect(m.x[2]).toBe(0xc0490fdb | 0);
    // a NaN-boxed NaN moves its raw pattern
    m.setF32Bits(0, 0x7fc00001);
    exec(m, 'fmv.x.w', 2, 0);
    expect(m.x[2]).toBe(0x7fc00001);
    // a register holding a double (not boxed) reads as the canonical NaN
    m.f[3] = 1.0;
    exec(m, 'fmv.x.w', 2, 3);
    expect(m.x[2]).toBe(CANONICAL_NAN_F32);
    exec(m, 'fadd.s', 4, 3, 3);
    expect(m.getF32Bits(4)).toBe(CANONICAL_NAN_F32);
    expect(m.fflags).toBe(0);
  });

  test('flw / fsw round trip through memory', () => {
    const m = new FakeMachine();
    m.x[2] = 0x1000;
    m.setF32(10, -2.5);
    exec(m, 'fsw', 0, 2, 10, 0, 0, -8);
    expect(m.memory.get(0x0ff8)! >>> 0).toBe(0xc0200000);
    exec(m, 'flw', 11, 2, 0, 0, 0, -8);
    expect(m.getF32(11)).toBe(-2.5);
    expect(m.fw[23]).toBe(0xffffffff);
    // loading a signalling NaN pattern keeps it signalling
    m.memory.set(0x1008, 0x7f800001);
    exec(m, 'flw', 12, 2, 0, 0, 0, 8);
    expect(m.getF32Bits(12)).toBe(0x7f800001);
  });
});

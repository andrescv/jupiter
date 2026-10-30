import { describe, expect, test } from 'bun:test';
import {
  bitsToF32,
  byMnemonic,
  CANONICAL_NAN_F32,
  CANONICAL_NAN_F64_HI,
  CANONICAL_NAN_F64_LO,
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
  FF_UF,
  f32ToBits,
  type Machine,
  packA,
  RM_DYN,
  RM_RDN,
  RM_RNE,
  RM_RTZ,
  RM_RUP,
  type TrapKind,
} from '../src/index.ts';

const dis = (w: number) => disassemble(w, { abi: true });

describe('RV32D disassembly', () => {
  test('golden vectors', () => {
    expect(dis(0x0220f053)).toBe('fadd.d ft0, ft1, ft2');
    expect(dis(0x02209053)).toBe('fadd.d ft0, ft1, ft2, rtz');
    expect(dis(0x0a20f053)).toBe('fsub.d ft0, ft1, ft2');
    expect(dis(0x1220f053)).toBe('fmul.d ft0, ft1, ft2');
    expect(dis(0x1a20f053)).toBe('fdiv.d ft0, ft1, ft2');
    expect(dis(0x5a00f053)).toBe('fsqrt.d ft0, ft1');
    expect(dis(0xfeb13827)).toBe('fsd fa1, -16(sp)');
    expect(dis(0x00813507)).toBe('fld fa0, 8(sp)');
    expect(dis(0x6ac5f543)).toBe('fmadd.d fa0, fa1, fa2, fa3');
    expect(dis(0x6ac5f547)).toBe('fmsub.d fa0, fa1, fa2, fa3');
    expect(dis(0x6ac5f54b)).toBe('fnmsub.d fa0, fa1, fa2, fa3');
    expect(dis(0x6ac5f54f)).toBe('fnmadd.d fa0, fa1, fa2, fa3');
    expect(dis(0x22b58553)).toBe('fsgnj.d fa0, fa1, fa1');
    expect(dis(0x22b59553)).toBe('fsgnjn.d fa0, fa1, fa1');
    expect(dis(0x22b5a553)).toBe('fsgnjx.d fa0, fa1, fa1');
    expect(dis(0x2ac58553)).toBe('fmin.d fa0, fa1, fa2');
    expect(dis(0x2ac59553)).toBe('fmax.d fa0, fa1, fa2');
    expect(dis(0x4015f553)).toBe('fcvt.s.d fa0, fa1');
    expect(dis(0x4205f553)).toBe('fcvt.d.s fa0, fa1');
    expect(dis(0xa2c5a553)).toBe('feq.d a0, fa1, fa2');
    expect(dis(0xa2c59553)).toBe('flt.d a0, fa1, fa2');
    expect(dis(0xa2c58553)).toBe('fle.d a0, fa1, fa2');
    expect(dis(0xe2051553)).toBe('fclass.d a0, fa0');
    expect(dis(0xc2051553)).toBe('fcvt.w.d a0, fa0, rtz');
    expect(dis(0xc2157553)).toBe('fcvt.wu.d a0, fa0');
    expect(dis(0xd2057553)).toBe('fcvt.d.w fa0, a0');
    expect(dis(0xd2157553)).toBe('fcvt.d.wu fa0, a0');
  });

  test('fmv.x.d / fmv.d.x do not exist on RV32', () => {
    expect(byMnemonic('fmv.x.d')).toBeUndefined();
    expect(byMnemonic('fmv.d.x')).toBeUndefined();
    expect(dis(0xe2050553)).toBeNull();
    expect(dis(0xf2050553)).toBeNull();
  });

  test('all 26 D instructions are present', () => {
    const names = [
      'fld',
      'fsd',
      'fmadd.d',
      'fmsub.d',
      'fnmsub.d',
      'fnmadd.d',
      'fadd.d',
      'fsub.d',
      'fmul.d',
      'fdiv.d',
      'fsqrt.d',
      'fsgnj.d',
      'fsgnjn.d',
      'fsgnjx.d',
      'fmin.d',
      'fmax.d',
      'fcvt.s.d',
      'fcvt.d.s',
      'feq.d',
      'flt.d',
      'fle.d',
      'fclass.d',
      'fcvt.w.d',
      'fcvt.wu.d',
      'fcvt.d.w',
      'fcvt.d.wu',
    ];
    for (const n of names) expect(byMnemonic(n)?.ext, n).toBe('D');
  });
});

// ------------------------------------------------------------------------------------------

class FakeMachine implements Machine {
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
  /** Raw double bits of register i. */
  bits(i: number): [number, number] {
    return [this.fw[2 * i]!, this.fw[2 * i + 1]!];
  }
  setBits(i: number, lo: number, hi: number): void {
    this.fw[2 * i] = lo >>> 0;
    this.fw[2 * i + 1] = hi >>> 0;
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

function binop(
  mnemonic: string,
  a: number,
  b: number,
  rm = RM_DYN,
): { value: number; flags: number } {
  const m = new FakeMachine();
  m.f[1] = a;
  m.f[2] = b;
  exec(m, mnemonic, 0, 1, 2, 0, rm);
  return { value: m.f[0]!, flags: m.fflags };
}

describe('RV32D semantics', () => {
  test('fadd.d / fsub.d / fmul.d / fdiv.d', () => {
    expect(binop('fadd.d', 1.5, 2.25)).toEqual({ value: 3.75, flags: 0 });
    expect(binop('fadd.d', 0.1, 0.2)).toEqual({ value: 0.30000000000000004, flags: FF_NX });
    expect(binop('fadd.d', 1, 2 ** -53, RM_RUP)).toEqual({ value: 1 + 2 ** -52, flags: FF_NX });
    expect(binop('fadd.d', 1, 2 ** -53, RM_RTZ)).toEqual({ value: 1, flags: FF_NX });
    expect(binop('fsub.d', Infinity, Infinity).flags).toBe(FF_NV);
    expect(binop('fmul.d', 3, 7)).toEqual({ value: 21, flags: 0 });
    expect(binop('fmul.d', Number.MAX_VALUE, 2)).toEqual({ value: Infinity, flags: FF_OF | FF_NX });
    expect(binop('fmul.d', 2 ** -1022, 2 ** -60 * (1 + 2 ** -52)).flags).toBe(FF_UF | FF_NX);
    expect(binop('fdiv.d', 1, 0)).toEqual({ value: Infinity, flags: FF_DZ });
    expect(binop('fdiv.d', 1, 3)).toEqual({ value: 1 / 3, flags: FF_NX });
    expect(binop('fdiv.d', 1, 3, RM_RUP).value).toBe(1 / 3 + 2 ** -54);
    expect(binop('fdiv.d', 1, 3, RM_RDN).value).toBe(1 / 3);
    expect(binop('fdiv.d', -1, 3, RM_RDN).value).toBe(-(1 / 3 + 2 ** -54));
    expect(binop('fdiv.d', 9, 3)).toEqual({ value: 3, flags: 0 });
  });

  test('NaN results are the canonical double NaN', () => {
    const m = new FakeMachine();
    m.setBits(1, 0xdeadbeef, 0x7ff8abcd); // qNaN with payload
    m.f[2] = 1;
    exec(m, 'fadd.d', 0, 1, 2);
    expect(m.bits(0)).toEqual([CANONICAL_NAN_F64_LO, CANONICAL_NAN_F64_HI]);
    expect(m.fflags).toBe(0);
    m.setBits(1, 1, 0x7ff00000); // sNaN
    exec(m, 'fadd.d', 0, 1, 2);
    expect(m.bits(0)).toEqual([CANONICAL_NAN_F64_LO, CANONICAL_NAN_F64_HI]);
    expect(m.fflags).toBe(FF_NV);
  });

  test('fsqrt.d', () => {
    const m = new FakeMachine();
    m.f[1] = 2;
    exec(m, 'fsqrt.d', 0, 1);
    expect(m.f[0]).toBe(Math.SQRT2);
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    // exact squares outside the fast-path range take the BigInt path
    m.f[1] = 2 ** 600;
    exec(m, 'fsqrt.d', 0, 1);
    expect(m.f[0]).toBe(2 ** 300);
    expect(m.fflags).toBe(0);
    m.f[1] = 9 * 2 ** -800;
    exec(m, 'fsqrt.d', 0, 1);
    expect(m.f[0]).toBe(3 * 2 ** -400);
    expect(m.fflags).toBe(0);
    m.f[1] = 2 * 2 ** -800;
    exec(m, 'fsqrt.d', 0, 1);
    expect(m.f[0]).toBe(Math.SQRT2 * 2 ** -400);
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    m.f[1] = 2;
    // Math.SQRT2 lies above the true root, so RUP keeps it and RDN steps down one ulp.
    exec(m, 'fsqrt.d', 0, 1, 0, 0, RM_RUP);
    expect(m.f[0]).toBe(Math.SQRT2);
    exec(m, 'fsqrt.d', 0, 1, 0, 0, RM_RDN);
    expect(m.f[0]).toBe(Math.SQRT2 - 2 ** -52);
    exec(m, 'fsqrt.d', 0, 1, 0, 0, RM_RTZ);
    expect(m.f[0]).toBe(Math.SQRT2 - 2 ** -52);
    m.fflags = 0;
    m.f[1] = -1;
    exec(m, 'fsqrt.d', 0, 1);
    expect(m.bits(0)).toEqual([CANONICAL_NAN_F64_LO, CANONICAL_NAN_F64_HI]);
    expect(m.fflags).toBe(FF_NV);
  });

  test('fmadd.d is fused', () => {
    const m = new FakeMachine();
    m.f[1] = 1 + 2 ** -52;
    m.f[2] = 1 - 2 ** -52;
    m.f[3] = -1;
    exec(m, 'fmadd.d', 0, 1, 2, 3);
    expect(m.f[0]).toBe(-(2 ** -104));
    expect(m.fflags).toBe(0);
    exec(m, 'fmsub.d', 0, 1, 2, 3);
    expect(m.f[0]).toBe(2);
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    exec(m, 'fnmsub.d', 0, 1, 2, 3); // -(a*b) + c = -1 + 2^-104 - 1
    expect(m.f[0]).toBe(-2);
    exec(m, 'fnmadd.d', 0, 1, 2, 3); // -(a*b) - c = -1 + 2^-104 + 1
    expect(m.f[0]).toBe(2 ** -104);
  });

  test('fmin.d / fmax.d / sign injection', () => {
    expect(binop('fmin.d', NaN, 2)).toEqual({ value: 2, flags: 0 });
    expect(binop('fmax.d', -1, -3)).toEqual({ value: -1, flags: 0 });
    expect(Object.is(binop('fmin.d', 0, -0).value, -0)).toBe(true);
    const m = new FakeMachine();
    m.f[1] = 1.5;
    m.f[2] = -2;
    exec(m, 'fsgnj.d', 0, 1, 2);
    expect(m.f[0]).toBe(-1.5);
    exec(m, 'fsgnjn.d', 0, 1, 2);
    expect(m.f[0]).toBe(1.5);
    exec(m, 'fsgnjx.d', 0, 2, 2);
    expect(m.f[0]).toBe(2);
    m.setBits(1, 0x12345678, 0x7ff01234); // sNaN pattern passes through unchanged
    exec(m, 'fsgnjn.d', 0, 1, 1);
    expect(m.bits(0)).toEqual([0x12345678, 0xfff01234]);
    expect(m.fflags).toBe(0);
  });

  test('fcvt.d.s / fcvt.s.d', () => {
    const m = new FakeMachine();
    m.setF32(1, Math.fround(0.1));
    exec(m, 'fcvt.d.s', 0, 1);
    expect(m.f[0]).toBe(Math.fround(0.1));
    expect(m.fflags).toBe(0);
    m.f[2] = 0.1;
    exec(m, 'fcvt.s.d', 3, 2);
    expect(m.getF32(3)).toBe(Math.fround(0.1));
    expect(m.fw[7]).toBe(0xffffffff); // NaN boxed
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    m.f[2] = 1e300;
    exec(m, 'fcvt.s.d', 3, 2);
    expect(m.getF32(3)).toBe(Infinity);
    expect(m.fflags).toBe(FF_OF | FF_NX);
    m.fflags = 0;
    exec(m, 'fcvt.s.d', 3, 2, 0, 0, RM_RTZ);
    expect(m.getF32(3)).toBe(F32_MAX);
    m.fflags = 0;
    m.f[2] = 1e-300;
    exec(m, 'fcvt.s.d', 3, 2);
    expect(m.getF32(3)).toBe(0);
    expect(m.fflags).toBe(FF_UF | FF_NX);
    // NaN conversions give the canonical NaN of the target format
    m.fflags = 0;
    m.setBits(2, 0, 0x7ff80000);
    exec(m, 'fcvt.s.d', 3, 2);
    expect(m.getF32Bits(3)).toBe(CANONICAL_NAN_F32);
    expect(m.fflags).toBe(0);
    m.setF32Bits(1, 0x7f800001); // sNaN single
    exec(m, 'fcvt.d.s', 0, 1);
    expect(m.bits(0)).toEqual([CANONICAL_NAN_F64_LO, CANONICAL_NAN_F64_HI]);
    expect(m.fflags).toBe(FF_NV);
    // a non-boxed single reads as NaN
    m.fflags = 0;
    m.f[4] = 1;
    exec(m, 'fcvt.d.s', 0, 4);
    expect(m.bits(0)).toEqual([CANONICAL_NAN_F64_LO, CANONICAL_NAN_F64_HI]);
    expect(m.fflags).toBe(0);
  });

  test('fcvt.w.d / fcvt.wu.d / fcvt.d.w / fcvt.d.wu', () => {
    const m = new FakeMachine();
    m.f[1] = 3.7;
    exec(m, 'fcvt.w.d', 5, 1, 0, 0, RM_RNE);
    expect(m.x[5]).toBe(4);
    exec(m, 'fcvt.w.d', 5, 1, 0, 0, RM_RTZ);
    expect(m.x[5]).toBe(3);
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    m.f[1] = 2147483648;
    exec(m, 'fcvt.w.d', 5, 1);
    expect(m.x[5]).toBe(0x7fffffff);
    expect(m.fflags).toBe(FF_NV);
    m.fflags = 0;
    m.f[1] = 4294967295;
    exec(m, 'fcvt.wu.d', 5, 1);
    expect(m.x[5]).toBe(-1);
    expect(m.fflags).toBe(0);
    m.f[1] = -0.3;
    exec(m, 'fcvt.wu.d', 5, 1);
    expect(m.x[5]).toBe(0);
    expect(m.fflags).toBe(FF_NX);
    m.fflags = 0;
    m.x[6] = -1;
    exec(m, 'fcvt.d.w', 2, 6);
    expect(m.f[2]).toBe(-1);
    exec(m, 'fcvt.d.wu', 2, 6);
    expect(m.f[2]).toBe(4294967295);
    m.x[6] = 16777217;
    exec(m, 'fcvt.d.w', 2, 6);
    expect(m.f[2]).toBe(16777217);
    expect(m.fflags).toBe(0);
  });

  test('fclass.d of every class', () => {
    const m = new FakeMachine();
    const cases: [number, number, number][] = [
      [0, 0xfff00000, FCLASS_NEG_INF],
      [0, 0xbff00000, FCLASS_NEG_NORMAL],
      [1, 0x80000000, FCLASS_NEG_SUBNORMAL],
      [0, 0x80000000, FCLASS_NEG_ZERO],
      [0, 0, FCLASS_POS_ZERO],
      [0, 0x00080000, FCLASS_POS_SUBNORMAL],
      [0, 0x3ff00000, FCLASS_POS_NORMAL],
      [0, 0x7ff00000, FCLASS_POS_INF],
      [1, 0x7ff00000, FCLASS_SNAN],
      [0, 0x7ff80000, FCLASS_QNAN],
    ];
    for (const [lo, hi, mask] of cases) {
      m.setBits(1, lo, hi);
      exec(m, 'fclass.d', 5, 1);
      expect(m.x[5], hi.toString(16)).toBe(mask);
    }
  });

  test('comparisons', () => {
    const m = new FakeMachine();
    m.f[1] = 1;
    m.f[2] = 2;
    exec(m, 'flt.d', 5, 1, 2);
    expect(m.x[5]).toBe(1);
    exec(m, 'fle.d', 5, 2, 2);
    expect(m.x[5]).toBe(1);
    exec(m, 'feq.d', 5, 1, 2);
    expect(m.x[5]).toBe(0);
    expect(m.fflags).toBe(0);
    m.f[3] = NaN;
    exec(m, 'feq.d', 5, 3, 3);
    expect(m.x[5]).toBe(0);
    expect(m.fflags).toBe(0);
    exec(m, 'fle.d', 5, 3, 1);
    expect(m.fflags).toBe(FF_NV);
  });

  test('fld / fsd round trip through memory', () => {
    const m = new FakeMachine();
    m.x[2] = 0x1000;
    m.f[11] = -0.1;
    exec(m, 'fsd', 0, 2, 11, 0, 0, -16);
    expect(m.memory.get(0x0ff0)! >>> 0).toBe(0x9999999a); // low word of -0.1
    expect(m.memory.get(0x0ff4)! >>> 0).toBe(0xbfb99999); // high word
    exec(m, 'fld', 10, 2, 0, 0, 0, -16);
    expect(m.f[10]).toBe(-0.1);
    // a NaN pattern survives the round trip bit for bit
    m.setBits(12, 0x00000001, 0x7ff00000);
    exec(m, 'fsd', 0, 2, 12, 0, 0, 8);
    exec(m, 'fld', 13, 2, 0, 0, 0, 8);
    expect(m.bits(13)).toEqual([1, 0x7ff00000]);
  });
});

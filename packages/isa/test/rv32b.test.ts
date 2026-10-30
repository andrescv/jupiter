import { describe, expect, test } from 'bun:test';
import { byMnemonic, disassemble, type Machine, packA } from '../src/index.ts';

const dis = (w: number) => disassemble(w, { abi: false });

describe('Zba/Zbb/Zbs disassembly (golden vectors)', () => {
  const vectors: [number, string][] = [
    // Zba
    [0x20b522b3, 'sh1add x5, x10, x11'],
    [0x20d64333, 'sh2add x6, x12, x13'],
    [0x20f763b3, 'sh3add x7, x14, x15'],
    // Zbb
    [0x40c5f533, 'andn x10, x11, x12'],
    [0x40c5e533, 'orn x10, x11, x12'],
    [0x40c5c533, 'xnor x10, x11, x12'],
    [0x60031293, 'clz x5, x6'],
    [0x60131293, 'ctz x5, x6'],
    [0x60231293, 'cpop x5, x6'],
    [0x0a3160b3, 'max x1, x2, x3'],
    [0x0a3170b3, 'maxu x1, x2, x3'],
    [0x0a3140b3, 'min x1, x2, x3'],
    [0x0a3150b3, 'minu x1, x2, x3'],
    [0x60449413, 'sext.b x8, x9'],
    [0x60549413, 'sext.h x8, x9'],
    [0x0804c433, 'zext.h x8, x9'],
    [0x616a9a33, 'rol x20, x21, x22'],
    [0x616ada33, 'ror x20, x21, x22'],
    [0x61fada13, 'rori x20, x21, 31'],
    [0x600ada13, 'rori x20, x21, 0'],
    [0x287f5f93, 'orc.b x31, x30'],
    [0x698f5f93, 'rev8 x31, x30'],
    // Zbs
    [0x48629233, 'bclr x4, x5, x6'],
    [0x4862d233, 'bext x4, x5, x6'],
    [0x68629233, 'binv x4, x5, x6'],
    [0x28629233, 'bset x4, x5, x6'],
    [0x48729213, 'bclri x4, x5, 7'],
    [0x4872d213, 'bexti x4, x5, 7'],
    [0x68729213, 'binvi x4, x5, 7'],
    [0x28729213, 'bseti x4, x5, 7'],
  ];
  for (const [w, text] of vectors) {
    test(text, () => {
      expect(dis(w)).toBe(text);
    });
  }

  test('base patterns with all register fields zero', () => {
    expect(dis(0x60001013)).toBe('clz x0, x0');
    expect(dis(0x08004033)).toBe('zext.h x0, x0');
    expect(dis(0x28705013)).toBe('orc.b x0, x0');
    expect(dis(0x69805013)).toBe('rev8 x0, x0');
  });

  test('unary forms do not match when the rs2 selector differs', () => {
    // imm12 0x603 and 0x606/0x607 are not allocated on RV32.
    expect(dis(0x60301013)).toBeNull();
    expect(dis(0x60601013)).toBeNull();
    // zext.h with rs2 != 0 is pack (not implemented), must not decode as zext.h.
    expect(dis(0x08104033)).toBeNull();
  });

  test('extension tags', () => {
    for (const m of ['sh1add', 'sh2add', 'sh3add']) expect(byMnemonic(m)!.ext).toBe('Zba');
    for (const m of ['andn', 'clz', 'zext.h', 'rori', 'orc.b', 'rev8']) {
      expect(byMnemonic(m)!.ext).toBe('Zbb');
    }
    for (const m of ['bclr', 'bext', 'binv', 'bset', 'bclri', 'bexti', 'binvi', 'bseti']) {
      expect(byMnemonic(m)!.ext).toBe('Zbs');
    }
  });
});

// ---------------------------------------------------------------------------
// Semantics
// ---------------------------------------------------------------------------

let seed = 0x2545f491;
function rnd(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}

const EDGE = [
  0,
  1,
  -1,
  2,
  0x7fffffff,
  -0x80000000,
  0x80000000 | 0,
  0x00ff00ff,
  0xff00ff00 | 0,
  31,
  32,
  0x12345678,
];

function samples(n: number): number[] {
  const out = [...EDGE];
  for (let i = 0; i < n; i++) out.push(rnd() | 0);
  return out;
}

function machine(): Machine {
  return { x: new Int32Array(32) } as unknown as Machine;
}

/** Run `mnemonic rd=x3, rs1=x1, rs2=x2` and return x3. */
function runR(mnemonic: string, rs1: number, rs2: number): number {
  const m = machine();
  m.x[1] = rs1;
  m.x[2] = rs2;
  byMnemonic(mnemonic)!.exec(m, packA(3, 1, 2), 0);
  return m.x[3]!;
}

/** Run `mnemonic rd=x3, rs1=x1, imm` and return x3. */
function runI(mnemonic: string, rs1: number, imm: number): number {
  const m = machine();
  m.x[1] = rs1;
  byMnemonic(mnemonic)!.exec(m, packA(3, 1, 0), imm);
  return m.x[3]!;
}

// Reference implementations via BigInt on the unsigned 32-bit view.
const M32 = 0xffffffffn;
const big = (v: number) => BigInt(v >>> 0);
const low = (v: bigint) => Number(BigInt.asIntN(32, v));

const refRol = (v: number, n: number) =>
  low(((big(v) << BigInt(n)) | (big(v) >> BigInt(32 - n))) & M32);
const refRor = (v: number, n: number) =>
  low(((big(v) >> BigInt(n)) | (big(v) << BigInt(32 - n))) & M32);
const refClz = (v: number) => {
  let n = 0;
  for (let i = 31; i >= 0 && ((v >>> i) & 1) === 0; i--) n++;
  return n;
};
const refCtz = (v: number) => {
  let n = 0;
  for (let i = 0; i < 32 && ((v >>> i) & 1) === 0; i++) n++;
  return n;
};
const refCpop = (v: number) => {
  let n = 0;
  for (let i = 0; i < 32; i++) n += (v >>> i) & 1;
  return n;
};
const refOrcb = (v: number) => {
  let out = 0n;
  for (let i = 0; i < 4; i++) {
    const byte = (big(v) >> BigInt(i * 8)) & 0xffn;
    if (byte !== 0n) out |= 0xffn << BigInt(i * 8);
  }
  return low(out);
};
const refRev8 = (v: number) => {
  let out = 0n;
  for (let i = 0; i < 4; i++) {
    const byte = (big(v) >> BigInt(i * 8)) & 0xffn;
    out |= byte << BigInt((3 - i) * 8);
  }
  return low(out);
};

describe('Zba semantics', () => {
  test('shNadd', () => {
    for (const a of samples(200)) {
      for (const b of samples(5)) {
        for (const n of [1, 2, 3]) {
          const expected = low(((big(a) << BigInt(n)) + big(b)) & M32);
          expect(runR(`sh${n}add`, a, b)).toBe(expected);
        }
      }
    }
  });
});

describe('Zbb semantics', () => {
  test('andn/orn/xnor', () => {
    for (const a of samples(200)) {
      for (const b of samples(5)) {
        expect(runR('andn', a, b)).toBe(low(big(a) & ~big(b) & M32));
        expect(runR('orn', a, b)).toBe(low((big(a) | (~big(b) & M32)) & M32));
        expect(runR('xnor', a, b)).toBe(low(~(big(a) ^ big(b)) & M32));
      }
    }
  });

  test('clz/ctz/cpop', () => {
    expect(runI('clz', 0, 0)).toBe(32);
    expect(runI('ctz', 0, 0)).toBe(32);
    expect(runI('cpop', 0, 0)).toBe(0);
    expect(runI('clz', -1, 0)).toBe(0);
    expect(runI('ctz', -1, 0)).toBe(0);
    expect(runI('cpop', -1, 0)).toBe(32);
    expect(runI('clz', 1, 0)).toBe(31);
    expect(runI('ctz', 0x80000000 | 0, 0)).toBe(31);
    for (const a of samples(300)) {
      expect(runI('clz', a, 0)).toBe(refClz(a));
      expect(runI('ctz', a, 0)).toBe(refCtz(a));
      expect(runI('cpop', a, 0)).toBe(refCpop(a));
    }
    // Every single-bit value.
    for (let i = 0; i < 32; i++) {
      const v = (1 << i) | 0;
      expect(runI('clz', v, 0)).toBe(31 - i);
      expect(runI('ctz', v, 0)).toBe(i);
      expect(runI('cpop', v, 0)).toBe(1);
    }
  });

  test('max/maxu/min/minu', () => {
    for (const a of samples(200)) {
      for (const b of samples(5)) {
        expect(runR('max', a, b)).toBe(Math.max(a, b));
        expect(runR('min', a, b)).toBe(Math.min(a, b));
        expect(runR('maxu', a, b)).toBe(Math.max(a >>> 0, b >>> 0) | 0);
        expect(runR('minu', a, b)).toBe(Math.min(a >>> 0, b >>> 0) | 0);
      }
    }
    expect(runR('max', -1, 0)).toBe(0);
    expect(runR('maxu', -1, 0)).toBe(-1);
    expect(runR('min', -1, 0)).toBe(-1);
    expect(runR('minu', -1, 0)).toBe(0);
    expect(runR('max', -0x80000000, 0x7fffffff)).toBe(0x7fffffff);
    expect(runR('maxu', -0x80000000, 0x7fffffff)).toBe(-0x80000000);
  });

  test('sext.b/sext.h/zext.h', () => {
    for (const a of samples(300)) {
      expect(runI('sext.b', a, 0)).toBe(low(BigInt.asIntN(8, big(a))));
      expect(runI('sext.h', a, 0)).toBe(low(BigInt.asIntN(16, big(a))));
      expect(runI('zext.h', a, 0)).toBe(low(big(a) & 0xffffn));
    }
    expect(runI('sext.b', 0x80, 0)).toBe(-128);
    expect(runI('sext.b', 0x7f, 0)).toBe(127);
    expect(runI('sext.h', 0x8000, 0)).toBe(-32768);
    expect(runI('sext.h', 0xffff7fff | 0, 0)).toBe(32767);
    expect(runI('zext.h', -1, 0)).toBe(0xffff);
    expect(runI('zext.h', 0xffff0000 | 0, 0)).toBe(0);
  });

  test('rol/ror/rori', () => {
    for (const a of samples(200)) {
      for (const n of [0, 1, 5, 16, 31]) {
        expect(runR('rol', a, n)).toBe(refRol(a, n));
        expect(runR('ror', a, n)).toBe(refRor(a, n));
        expect(runI('rori', a, n)).toBe(refRor(a, n));
        // Only the low 5 bits of rs2 are used.
        expect(runR('rol', a, n | 0xffffffe0)).toBe(refRol(a, n));
        expect(runR('ror', a, n + 32)).toBe(refRor(a, n));
      }
      const n = rnd() & 31;
      expect(runR('rol', a, n)).toBe(refRol(a, n));
      expect(runR('ror', a, n)).toBe(refRor(a, n));
      expect(runI('rori', a, n)).toBe(refRor(a, n));
    }
    expect(runR('rol', 0x80000000 | 0, 1)).toBe(1);
    expect(runR('ror', 1, 1)).toBe(0x80000000 | 0);
    expect(runR('rol', 0x12345678, 0)).toBe(0x12345678);
    expect(runR('ror', 0x12345678, 0)).toBe(0x12345678);
  });

  test('orc.b/rev8', () => {
    for (const a of samples(300)) {
      expect(runI('orc.b', a, 0)).toBe(refOrcb(a));
      expect(runI('rev8', a, 0)).toBe(refRev8(a));
    }
    expect(runI('orc.b', 0x01000200, 0)).toBe(0xff00ff00 | 0);
    expect(runI('orc.b', 0, 0)).toBe(0);
    expect(runI('orc.b', -1, 0)).toBe(-1);
    expect(runI('rev8', 0x12345678, 0)).toBe(0x78563412);
    expect(runI('rev8', 0x000000ff, 0)).toBe(0xff000000 | 0);
    expect(runI('rev8', 0x80000000 | 0, 0)).toBe(0x80);
  });
});

describe('Zbs semantics', () => {
  test('bclr/bext/binv/bset and immediate forms', () => {
    for (const a of samples(200)) {
      for (const i of [0, 1, 7, 15, 30, 31, rnd() & 31]) {
        const bit = 1n << BigInt(i);
        const clr = low(big(a) & ~bit & M32);
        const ext = low((big(a) >> BigInt(i)) & 1n);
        const inv = low(big(a) ^ bit);
        const set = low(big(a) | bit);
        expect(runR('bclr', a, i)).toBe(clr);
        expect(runR('bext', a, i)).toBe(ext);
        expect(runR('binv', a, i)).toBe(inv);
        expect(runR('bset', a, i)).toBe(set);
        expect(runI('bclri', a, i)).toBe(clr);
        expect(runI('bexti', a, i)).toBe(ext);
        expect(runI('binvi', a, i)).toBe(inv);
        expect(runI('bseti', a, i)).toBe(set);
        // Register forms use only the low 5 bits of rs2.
        expect(runR('bclr', a, i | 0x7fffffe0)).toBe(clr);
        expect(runR('bext', a, i - 64)).toBe(ext);
        expect(runR('binv', a, i + 32)).toBe(inv);
        expect(runR('bset', a, i | 0xffffffe0)).toBe(set);
      }
    }
    expect(runR('bset', 0, 31)).toBe(0x80000000 | 0);
    expect(runR('bclr', -1, 31)).toBe(0x7fffffff);
    expect(runR('binv', 0x80000000 | 0, 31)).toBe(0);
    expect(runR('bext', 0x80000000 | 0, 31)).toBe(1);
    expect(runR('bext', 0x7fffffff, 31)).toBe(0);
  });
});

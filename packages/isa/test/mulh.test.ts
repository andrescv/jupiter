import { describe, expect, test } from 'bun:test';
import { mulh, mulhsu, mulhu } from '../src/index.ts';

function ref(a: bigint, b: bigint): number {
  return Number(((a * b) >> 32n) & 0xffffffffn) | 0;
}

describe('64-bit multiply high helpers', () => {
  test('match BigInt reference on random inputs', () => {
    let seed = 12345;
    const rnd = () => {
      seed = (Math.imul(seed, 1103515245) + 12345) | 0;
      return seed;
    };
    const special = [0, 1, -1, 0x7fffffff, -0x80000000, 0xffff, 0x10000, 0x12345678, -0x12345678];
    const values = [...special];
    for (let i = 0; i < 2000; i++) values.push(rnd());
    for (const a of values) {
      for (const b of values.slice(0, 40)) {
        const au = BigInt(a >>> 0);
        const bu = BigInt(b >>> 0);
        const as = BigInt(a | 0);
        const bs = BigInt(b | 0);
        expect(mulhu(a >>> 0, b >>> 0) | 0).toBe(ref(au, bu));
        expect(mulh(a | 0, b | 0)).toBe(ref(as, bs));
        expect(mulhsu(a | 0, b | 0)).toBe(ref(as, bu));
      }
    }
  });
});

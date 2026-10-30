import { CSR_FFLAGS } from '@jupitersim/isa';
import type { StepDelta } from '@jupitersim/sim';
import { describe, expect, it } from 'vitest';
import { describeDelta, fflagNames } from '../inspector/whatChanged.ts';

describe('describeDelta', () => {
  it('describes register, memory, csr, heap and pc changes', () => {
    const delta: StepDelta = {
      pc: 0x10010,
      nextPc: 0x10014,
      x: [{ index: 10, old: 0, new: 42 }],
      f: [{ index: 0, oldLo: 0, oldHi: 0, newLo: 0x3f800000, newHi: 0xffffffff }],
      csr: [{ index: CSR_FFLAGS, old: 0, new: 1 }],
      mem: [{ addr: 0x10010000, old: 0, new: 5 }],
      heap: { old: 0x10040000, new: 0x10040010 },
    };
    const text = describeDelta(delta).map((l) => l.text);
    expect(text).toEqual([
      'a0 ← 0x0000002a (was 0x00000000)',
      'ft0 ← 1.0 (0x3f800000) (was 0.0 (0x0000000000000000))',
      'mem[0x10010000] ← 0x00000005 (was 0x00000000)',
      'fflags set: NX',
      'heap: 0x10040010 (was 0x10040000)',
      'pc → 0x00010014',
    ]);
  });

  it('marks taken branches', () => {
    const delta: StepDelta = {
      pc: 0x10010,
      nextPc: 0x10000,
      x: [],
      f: [],
      csr: [],
      mem: [],
      heap: null,
    };
    expect(describeDelta(delta)[0]!.text).toBe('pc → 0x00010000 (branch taken)');
    expect(describeDelta({ ...delta, nextPc: 0x10012 }, 2)[0]!.text).toBe('pc → 0x00010012');
  });

  it('names fflags', () => {
    expect(fflagNames(0b10001)).toEqual(['NX', 'NV']);
  });
});

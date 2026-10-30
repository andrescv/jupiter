import { describe, expect, test } from 'bun:test';
import {
  byMnemonic,
  disassemble,
  encode,
  F_ATOMIC,
  type Machine,
  packA,
  type TrapKind,
} from '../src/index.ts';

const dis = (w: number) => disassemble(w, { abi: true });

describe('RV32A disassembly', () => {
  test('golden vectors', () => {
    expect(dis(0x00b6252f)).toBe('amoadd.w a0, a1, (a2)');
    expect(dis(0x140522af)).toBe('lr.w.aq t0, (a0)');
    expect(dis(0x1a5522af)).toBe('sc.w.rl t0, t0, (a0)');
    expect(dis(0x0eb6252f)).toBe('amoswap.w.aqrl a0, a1, (a2)');
    expect(dis(0x20b6252f)).toBe('amoxor.w a0, a1, (a2)');
    expect(dis(0x60b6252f)).toBe('amoand.w a0, a1, (a2)');
    expect(dis(0x40b6252f)).toBe('amoor.w a0, a1, (a2)');
    expect(dis(0x80b6252f)).toBe('amomin.w a0, a1, (a2)');
    expect(dis(0xa0b6252f)).toBe('amomax.w a0, a1, (a2)');
    expect(dis(0xc0b6252f)).toBe('amominu.w a0, a1, (a2)');
    expect(dis(0xe0b6252f)).toBe('amomaxu.w a0, a1, (a2)');
  });

  test('lr.w requires rs2 = 0', () => {
    expect(dis(0x100522af)).toBe('lr.w t0, (a0)');
    expect(dis(0x101522af)).toBeNull();
  });

  test('every A entry is flagged atomic and encodes aq/rl', () => {
    for (const name of ['lr.w', 'sc.w', 'amoadd.w', 'amomaxu.w']) {
      const ins = byMnemonic(name)!;
      expect(ins.ext).toBe('A');
      expect(ins.flags & F_ATOMIC).toBe(F_ATOMIC);
      const w = encode(ins, { rd: 1, rs1: 2, rs2: 3, aq: 1, rl: 0 });
      expect(w & (1 << 26)).toBe(1 << 26);
      expect(w & (1 << 25)).toBe(0);
    }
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
  memory = new Map<number, number>();
  reservation = -1;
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
  setFflags(): void {}
  roundingMode(rm: number): number {
    return rm;
  }
  ecall(): void {}
  ebreak(): void {}
  fence(): void {}
  fenceI(): void {}
  reserve(addr: number): void {
    this.reservation = addr >>> 0;
  }
  checkReservation(addr: number): boolean {
    const ok = this.reservation === addr >>> 0;
    this.reservation = -1;
    return ok;
  }
  trap(kind: TrapKind): void {
    throw new Error(`trap ${kind}`);
  }
  getF32(): number {
    return 0;
  }
  setF32(): void {}
  getF32Bits(): number {
    return 0;
  }
  setF32Bits(): void {}
}

function run(m: Machine, mnemonic: string, rd: number, rs1: number, rs2: number): void {
  byMnemonic(mnemonic)!.exec(m, packA(rd, rs1, rs2), 0);
}

describe('RV32A semantics', () => {
  test('lr.w / sc.w success and failure', () => {
    const m = new FakeMachine();
    m.x[10] = 0x1000;
    m.memory.set(0x1000, 41);
    run(m, 'lr.w', 5, 10, 0);
    expect(m.x[5]).toBe(41);
    m.x[6] = 42;
    run(m, 'sc.w', 7, 10, 6);
    expect(m.x[7]).toBe(0);
    expect(m.memory.get(0x1000)).toBe(42);
    // The reservation was consumed: a second sc.w fails and does not store.
    m.x[6] = 43;
    run(m, 'sc.w', 7, 10, 6);
    expect(m.x[7]).toBe(1);
    expect(m.memory.get(0x1000)).toBe(42);
    // Reservation on a different address fails too.
    run(m, 'lr.w', 5, 10, 0);
    m.x[11] = 0x2000;
    run(m, 'sc.w', 7, 11, 6);
    expect(m.x[7]).toBe(1);
  });

  test('AMO operations return the old value and update memory', () => {
    const cases: [string, number, number, number][] = [
      ['amoswap.w', 10, 3, 3],
      ['amoadd.w', 10, 3, 13],
      ['amoadd.w', 0x7fffffff, 1, -0x80000000],
      ['amoxor.w', 0b1100, 0b1010, 0b0110],
      ['amoand.w', 0b1100, 0b1010, 0b1000],
      ['amoor.w', 0b1100, 0b1010, 0b1110],
      ['amomin.w', -5, 3, -5],
      ['amomax.w', -5, 3, 3],
      ['amominu.w', -5, 3, 3],
      ['amomaxu.w', -5, 3, -5],
    ];
    for (const [name, old, operand, expected] of cases) {
      const m = new FakeMachine();
      m.x[12] = 0x100;
      m.x[11] = operand;
      m.memory.set(0x100, old);
      run(m, name, 10, 12, 11);
      expect(m.x[10], `${name} old value`).toBe(old);
      expect(m.memory.get(0x100), `${name} new value`).toBe(expected);
    }
  });

  test('rd == rs2 reads rs2 before writing rd', () => {
    const m = new FakeMachine();
    m.x[12] = 0x100;
    m.x[10] = 5;
    m.memory.set(0x100, 100);
    run(m, 'amoadd.w', 10, 12, 10);
    expect(m.x[10]).toBe(100);
    expect(m.memory.get(0x100)).toBe(105);
  });

  test('x0 as destination is harmless for the table (the sim guards writes)', () => {
    const m = new FakeMachine();
    m.x[12] = 0x100;
    m.x[11] = 1;
    m.memory.set(0x100, 7);
    run(m, 'amoadd.w', 0, 12, 11);
    expect(m.memory.get(0x100)).toBe(8);
  });
});

import { describe, expect, test } from 'bun:test';
import {
  byId,
  byMnemonic,
  decode,
  disassemble,
  encode,
  INSTRUCTIONS,
  type Instr,
  type OperandValues,
  packA,
  RD,
  RS1,
  RS2,
} from '../src/index.ts';

const C_ENTRIES: Instr[] = INSTRUCTIONS.filter((i) => i.ext === 'C');

const ALL_RV32C = [
  'c.addi4spn',
  'c.fld',
  'c.lw',
  'c.flw',
  'c.fsd',
  'c.sw',
  'c.fsw',
  'c.nop',
  'c.addi',
  'c.jal',
  'c.li',
  'c.addi16sp',
  'c.lui',
  'c.srli',
  'c.srai',
  'c.andi',
  'c.sub',
  'c.xor',
  'c.or',
  'c.and',
  'c.j',
  'c.beqz',
  'c.bnez',
  'c.slli',
  'c.fldsp',
  'c.lwsp',
  'c.flwsp',
  'c.jr',
  'c.mv',
  'c.ebreak',
  'c.jalr',
  'c.add',
  'c.fsdsp',
  'c.swsp',
  'c.fswsp',
];

const dis = (hw: number) => disassemble(hw, { abi: true });
const disX = (hw: number) => disassemble(hw, { abi: true, compressed: false });

describe('RV32C table shape', () => {
  test('every RV32C instruction is present exactly once with a valid target', () => {
    expect(C_ENTRIES.map((e) => e.mnemonic).sort()).toEqual([...ALL_RV32C].sort());
    for (const e of C_ENTRIES) {
      expect(e.len).toBe(2);
      expect(e.imm).toBe('none');
      expect(e.mask & 0xe003).toBe(0xe003);
      expect(e.expandsTo).toBeDefined();
      expect(byMnemonic(e.expandsTo!)).toBeDefined();
      expect(byMnemonic(e.expandsTo!)!.len).toBe(4);
      expect(e.cdecode).toBeDefined();
      expect(e.cencode).toBeDefined();
      expect(e.doc.spec).toBe('C §27');
      expect(() => e.exec(null as never, 0, 0)).toThrow();
    }
  });
});

describe('RV32C disassembly (golden vectors)', () => {
  test('quadrant 0', () => {
    expect(dis(0x1800)).toBe('c.addi4spn s0, 48');
    expect(dis(0x0040)).toBe('c.addi4spn s0, 4');
    expect(dis(0x1ffc)).toBe('c.addi4spn a5, 1020');
    expect(dis(0x4108)).toBe('c.lw a0, 0(a0)');
    expect(dis(0x4388)).toBe('c.lw a0, 0(a5)');
    expect(dis(0x43c8)).toBe('c.lw a0, 4(a5)');
    expect(dis(0x5fdc)).toBe('c.lw a5, 60(a5)');
    expect(dis(0x5ffc)).toBe('c.lw a5, 124(a5)');
    expect(dis(0xc108)).toBe('c.sw a0, 0(a0)');
    expect(dis(0xc30c)).toBe('c.sw a1, 0(a4)');
    expect(dis(0xc34c)).toBe('c.sw a1, 4(a4)');
    expect(dis(0x2000)).toBe('c.fld fs0, 0(s0)');
    expect(dis(0x3fe0)).toBe('c.fld fs0, 248(a5)');
    expect(dis(0x6000)).toBe('c.flw fs0, 0(s0)');
    expect(dis(0x7e3c)).toBe('c.flw fa5, 120(a2)');
    expect(dis(0x7e7c)).toBe('c.flw fa5, 124(a2)');
    expect(dis(0xa000)).toBe('c.fsd fs0, 0(s0)');
    expect(dis(0xbfe0)).toBe('c.fsd fs0, 248(a5)');
    expect(dis(0xe000)).toBe('c.fsw fs0, 0(s0)');
    expect(dis(0xfe3c)).toBe('c.fsw fa5, 120(a2)');
    expect(dis(0xfe7c)).toBe('c.fsw fa5, 124(a2)');
  });

  test('quadrant 1', () => {
    expect(dis(0x0001)).toBe('c.nop');
    expect(dis(0x1141)).toBe('c.addi sp, -16');
    expect(dis(0x0505)).toBe('c.addi a0, 1');
    expect(dis(0x157d)).toBe('c.addi a0, -1');
    expect(dis(0x2001)).toBe('c.jal 0');
    expect(dis(0x2009)).toBe('c.jal 2');
    expect(dis(0x3ffd)).toBe('c.jal -2');
    expect(dis(0x4501)).toBe('c.li a0, 0');
    expect(dis(0x557d)).toBe('c.li a0, -1');
    expect(dis(0x6141)).toBe('c.addi16sp 16');
    expect(dis(0x7175)).toBe('c.addi16sp -144');
    expect(dis(0x617d)).toBe('c.addi16sp 496');
    expect(dis(0x7101)).toBe('c.addi16sp -512');
    expect(dis(0x6505)).toBe('c.lui a0, 0x1');
    expect(dis(0x75fd)).toBe('c.lui a1, 0xfffff');
    expect(dis(0x8105)).toBe('c.srli a0, 1');
    expect(dis(0x8005)).toBe('c.srli s0, 1');
    expect(dis(0x81fd)).toBe('c.srli a1, 31');
    expect(dis(0x8505)).toBe('c.srai a0, 1');
    expect(dis(0x8905)).toBe('c.andi a0, 1');
    expect(dis(0x8bfd)).toBe('c.andi a5, 31');
    expect(dis(0x9bfd)).toBe('c.andi a5, -1');
    expect(dis(0x8c09)).toBe('c.sub s0, a0');
    expect(dis(0x8c29)).toBe('c.xor s0, a0');
    expect(dis(0x8c49)).toBe('c.or s0, a0');
    expect(dis(0x8c69)).toBe('c.and s0, a0');
    expect(dis(0x8fd1)).toBe('c.or a5, a2');
    expect(dis(0x8ff1)).toBe('c.and a5, a2');
    expect(dis(0xa001)).toBe('c.j 0');
    expect(dis(0xa009)).toBe('c.j 2');
    expect(dis(0xbfe5)).toBe('c.j -8');
    expect(dis(0xc111)).toBe('c.beqz a0, 4');
    expect(dis(0xe111)).toBe('c.bnez a0, 4');
    expect(dis(0xdff5)).toBe('c.beqz a5, -4');
    expect(dis(0xfff5)).toBe('c.bnez a5, -4');
  });

  test('quadrant 2', () => {
    expect(dis(0x0506)).toBe('c.slli a0, 1');
    expect(dis(0x057e)).toBe('c.slli a0, 31');
    expect(dis(0x4502)).toBe('c.lwsp a0, 0(sp)');
    expect(dis(0x4532)).toBe('c.lwsp a0, 12(sp)');
    expect(dis(0x40b2)).toBe('c.lwsp ra, 12(sp)');
    expect(dis(0x2402)).toBe('c.fldsp fs0, 0(sp)');
    expect(dis(0x6002)).toBe('c.flwsp ft0, 0(sp)');
    expect(dis(0x8082)).toBe('c.jr ra');
    expect(dis(0x852e)).toBe('c.mv a0, a1');
    expect(dis(0x9002)).toBe('c.ebreak');
    expect(dis(0x9082)).toBe('c.jalr ra');
    expect(dis(0x9502)).toBe('c.jalr a0');
    expect(dis(0x95ba)).toBe('c.add a1, a4');
    // 0xc602 has rs2 (bits 6:2) = 0; `c.swsp ra, 12(sp)` is 0xc606.
    expect(dis(0xc602)).toBe('c.swsp zero, 12(sp)');
    expect(dis(0xc606)).toBe('c.swsp ra, 12(sp)');
    expect(dis(0xc02a)).toBe('c.swsp a0, 0(sp)');
    expect(dis(0xa022)).toBe('c.fsdsp fs0, 0(sp)');
    expect(dis(0xe02a)).toBe('c.fswsp fa0, 0(sp)');
  });

  test('pc-relative targets', () => {
    expect(disassemble(0xc111, { pc: 0x100 })).toBe('c.beqz a0, 0x00000104');
    expect(disassemble(0xbfe5, { pc: 0x100 })).toBe('c.j 0x000000f8');
  });

  test('compressed: false prints the expanded 32-bit form', () => {
    expect(disX(0x1141)).toBe('addi sp, sp, -16');
    expect(disX(0x0001)).toBe('addi zero, zero, 0');
    expect(disX(0x4501)).toBe('addi a0, zero, 0');
    expect(disX(0x8082)).toBe('jalr zero, 0(ra)');
    expect(disX(0x9082)).toBe('jalr ra, 0(ra)');
    expect(disX(0x852e)).toBe('add a0, zero, a1');
    expect(disX(0x95ba)).toBe('add a1, a1, a4');
    expect(disX(0xc606)).toBe('sw ra, 12(sp)');
    expect(disX(0x4108)).toBe('lw a0, 0(a0)');
    expect(disX(0x6505)).toBe('lui a0, 0x1');
    expect(disX(0xa001)).toBe('jal zero, 0');
    expect(disX(0x2001)).toBe('jal ra, 0');
    expect(disX(0xc111)).toBe('beq a0, zero, 4');
    expect(disX(0xe111)).toBe('bne a0, zero, 4');
    expect(disX(0x1800)).toBe('addi s0, sp, 48');
    expect(disX(0x6141)).toBe('addi sp, sp, 16');
    expect(disX(0x9002)).toBe('ebreak');
    expect(disX(0x0506)).toBe('slli a0, a0, 1');
    expect(disX(0x8105)).toBe('srli a0, a0, 1');
    expect(disX(0x8c09)).toBe('sub s0, s0, a0');
  });

  test('reserved and HINT encodings decode as invalid', () => {
    const invalid = [
      0x0000, // all zeros (c.addi4spn nzuimm = 0)
      0x0005, // c.nop with nzimm != 0 (HINT)
      0x0501, // c.addi a0, 0 (HINT)
      0x4001, // c.li zero (HINT)
      0x6001, // c.lui zero (HINT)
      0x6081, // c.lui ra, 0 (reserved)
      0x6101, // c.addi16sp 0 (reserved)
      0x9001, // c.srli with shamt[5] (reserved on RV32)
      0x8001, // c.srli s0, 0 (HINT)
      0x8401, // c.srai s0, 0 (HINT)
      0x0002, // c.slli zero (HINT)
      0x0502, // c.slli a0, 0 (HINT)
      0x1502, // c.slli a0, 32 (reserved on RV32)
      0x4002, // c.lwsp zero (reserved)
      0x8002, // c.jr zero (reserved)
      0x8006, // c.mv zero, ra (HINT)
      0x9006, // c.add zero, ra (HINT)
    ];
    for (const hw of invalid) {
      expect(decode(hw)).toBeNull();
      expect(dis(hw)).toBeNull();
    }
  });
});

// ---------------------------------------------------------------------------------------
// Random round trips
// ---------------------------------------------------------------------------------------

let seed = 0x9e3779b9;
function rnd(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}
const r = (n: number) => rnd() % n;
const xC = () => 8 + r(8);
const xNZ = () => 1 + r(31);
const sImm = (bits: number) => r(2 ** bits) - 2 ** (bits - 1);
const nz = (f: () => number) => {
  let v = f();
  while (v === 0) v = f();
  return v;
};

type Gen = () => { a: number; imm: number };
const GEN: Record<string, Gen> = {
  'c.addi4spn': () => ({ a: packA(xC(), 2, 0), imm: (1 + r(255)) * 4 }),
  'c.fld': () => ({ a: packA(xC(), xC(), 0), imm: r(32) * 8 }),
  'c.lw': () => ({ a: packA(xC(), xC(), 0), imm: r(32) * 4 }),
  'c.flw': () => ({ a: packA(xC(), xC(), 0), imm: r(32) * 4 }),
  'c.fsd': () => ({ a: packA(0, xC(), xC()), imm: r(32) * 8 }),
  'c.sw': () => ({ a: packA(0, xC(), xC()), imm: r(32) * 4 }),
  'c.fsw': () => ({ a: packA(0, xC(), xC()), imm: r(32) * 4 }),
  'c.nop': () => ({ a: 0, imm: 0 }),
  'c.addi': () => {
    const rd = xNZ();
    return { a: packA(rd, rd, 0), imm: nz(() => sImm(6)) };
  },
  'c.jal': () => ({ a: packA(1, 0, 0), imm: sImm(11) * 2 }),
  'c.li': () => ({ a: packA(xNZ(), 0, 0), imm: sImm(6) }),
  'c.addi16sp': () => ({ a: packA(2, 2, 0), imm: nz(() => sImm(6)) * 16 }),
  'c.lui': () => {
    let rd = xNZ();
    while (rd === 2) rd = xNZ();
    return { a: packA(rd, 0, 0), imm: nz(() => sImm(6)) << 12 };
  },
  'c.srli': () => {
    const rd = xC();
    return { a: packA(rd, rd, 0), imm: 1 + r(31) };
  },
  'c.srai': () => {
    const rd = xC();
    return { a: packA(rd, rd, 0), imm: 1 + r(31) };
  },
  'c.andi': () => {
    const rd = xC();
    return { a: packA(rd, rd, 0), imm: sImm(6) };
  },
  'c.sub': () => {
    const rd = xC();
    return { a: packA(rd, rd, xC()), imm: 0 };
  },
  'c.xor': () => {
    const rd = xC();
    return { a: packA(rd, rd, xC()), imm: 0 };
  },
  'c.or': () => {
    const rd = xC();
    return { a: packA(rd, rd, xC()), imm: 0 };
  },
  'c.and': () => {
    const rd = xC();
    return { a: packA(rd, rd, xC()), imm: 0 };
  },
  'c.j': () => ({ a: 0, imm: sImm(11) * 2 }),
  'c.beqz': () => ({ a: packA(0, xC(), 0), imm: sImm(8) * 2 }),
  'c.bnez': () => ({ a: packA(0, xC(), 0), imm: sImm(8) * 2 }),
  'c.slli': () => {
    const rd = xNZ();
    return { a: packA(rd, rd, 0), imm: 1 + r(31) };
  },
  'c.fldsp': () => ({ a: packA(r(32), 2, 0), imm: r(64) * 8 }),
  'c.lwsp': () => ({ a: packA(xNZ(), 2, 0), imm: r(64) * 4 }),
  'c.flwsp': () => ({ a: packA(r(32), 2, 0), imm: r(64) * 4 }),
  'c.jr': () => ({ a: packA(0, xNZ(), 0), imm: 0 }),
  'c.mv': () => ({ a: packA(xNZ(), 0, xNZ()), imm: 0 }),
  'c.ebreak': () => ({ a: 0, imm: 0 }),
  'c.jalr': () => ({ a: packA(1, xNZ(), 0), imm: 0 }),
  'c.add': () => {
    const rd = xNZ();
    return { a: packA(rd, rd, xNZ()), imm: 0 };
  },
  'c.fsdsp': () => ({ a: packA(0, 2, r(32)), imm: r(64) * 8 }),
  'c.swsp': () => ({ a: packA(0, 2, r(32)), imm: r(64) * 4 }),
  'c.fswsp': () => ({ a: packA(0, 2, r(32)), imm: r(64) * 4 }),
};

describe('RV32C round trips', () => {
  test('cencode -> decode reproduces (a, imm) for random valid operands', () => {
    for (const e of C_ENTRIES) {
      const gen = GEN[e.mnemonic];
      expect(gen).toBeDefined();
      const target = byMnemonic(e.expandsTo!)!;
      for (let i = 0; i < 500; i++) {
        const { a, imm } = gen!();
        const hw = e.cencode!(a, imm);
        if (hw === null) throw new Error(`${e.mnemonic}: cencode(${a}, ${imm}) returned null`);
        expect(hw & 0xffff).toBe(hw);
        expect(hw & 3).not.toBe(3);
        const d = decode(hw);
        if (d === null) throw new Error(`${e.mnemonic}: decode(0x${hw.toString(16)}) is null`);
        expect(d.entryId).toBe(e.id);
        expect(d.id).toBe(target.id);
        expect(d.len).toBe(2);
        expect(d.a).toBe(a);
        expect(d.imm).toBe(imm);
      }
    }
  });

  test('cencode rejects out-of-range and misaligned operands', () => {
    const enc = (m: string, a: number, imm: number) => byMnemonic(m)!.cencode!(a, imm);
    expect(enc('c.addi', packA(5, 5, 0), 32)).toBeNull();
    expect(enc('c.addi', packA(5, 5, 0), -33)).toBeNull();
    expect(enc('c.addi', packA(5, 5, 0), 0)).toBeNull();
    expect(enc('c.addi', packA(5, 6, 0), 1)).toBeNull();
    expect(enc('c.addi', packA(0, 0, 0), 1)).toBeNull();
    expect(enc('c.nop', packA(0, 0, 0), 1)).toBeNull();
    expect(enc('c.li', packA(0, 0, 0), 1)).toBeNull();
    expect(enc('c.li', packA(5, 1, 0), 1)).toBeNull();
    expect(enc('c.lui', packA(2, 0, 0), 0x1000)).toBeNull();
    expect(enc('c.lui', packA(5, 0, 0), 0x20000)).toBeNull();
    expect(enc('c.lui', packA(5, 0, 0), 0x1800)).toBeNull();
    expect(enc('c.lui', packA(5, 0, 0), 0)).toBeNull();
    expect(enc('c.addi16sp', packA(2, 2, 0), 8)).toBeNull();
    expect(enc('c.addi16sp', packA(2, 2, 0), 512)).toBeNull();
    expect(enc('c.addi16sp', packA(3, 3, 0), 16)).toBeNull();
    expect(enc('c.addi4spn', packA(8, 2, 0), 1024)).toBeNull();
    expect(enc('c.addi4spn', packA(8, 2, 0), 2)).toBeNull();
    expect(enc('c.addi4spn', packA(16, 2, 0), 4)).toBeNull();
    expect(enc('c.addi4spn', packA(8, 3, 0), 4)).toBeNull();
    expect(enc('c.lw', packA(8, 8, 0), 128)).toBeNull();
    expect(enc('c.lw', packA(8, 8, 0), 2)).toBeNull();
    expect(enc('c.lw', packA(7, 8, 0), 0)).toBeNull();
    expect(enc('c.fld', packA(8, 8, 0), 4)).toBeNull();
    expect(enc('c.sw', packA(0, 8, 16), 0)).toBeNull();
    expect(enc('c.lwsp', packA(0, 2, 0), 0)).toBeNull();
    expect(enc('c.lwsp', packA(1, 2, 0), 256)).toBeNull();
    expect(enc('c.lwsp', packA(1, 3, 0), 0)).toBeNull();
    expect(enc('c.fldsp', packA(0, 2, 0), 4)).toBeNull();
    expect(enc('c.swsp', packA(0, 2, 1), 256)).toBeNull();
    expect(enc('c.fsdsp', packA(0, 2, 1), 512)).toBeNull();
    expect(enc('c.slli', packA(5, 5, 0), 0)).toBeNull();
    expect(enc('c.slli', packA(5, 5, 0), 32)).toBeNull();
    expect(enc('c.srli', packA(8, 8, 0), 0)).toBeNull();
    expect(enc('c.srai', packA(8, 8, 0), 32)).toBeNull();
    expect(enc('c.srli', packA(16, 16, 0), 1)).toBeNull();
    expect(enc('c.andi', packA(8, 8, 0), 32)).toBeNull();
    expect(enc('c.sub', packA(8, 9, 10), 0)).toBeNull();
    expect(enc('c.sub', packA(8, 8, 16), 0)).toBeNull();
    expect(enc('c.j', packA(0, 0, 0), 1)).toBeNull();
    expect(enc('c.j', packA(0, 0, 0), 2048)).toBeNull();
    expect(enc('c.j', packA(1, 0, 0), 0)).toBeNull();
    expect(enc('c.jal', packA(0, 0, 0), 0)).toBeNull();
    expect(enc('c.jal', packA(1, 0, 0), -2050)).toBeNull();
    expect(enc('c.beqz', packA(0, 8, 1), 0)).toBeNull();
    expect(enc('c.beqz', packA(0, 8, 0), 256)).toBeNull();
    expect(enc('c.beqz', packA(0, 8, 0), 3)).toBeNull();
    expect(enc('c.bnez', packA(0, 7, 0), 0)).toBeNull();
    expect(enc('c.jr', packA(0, 0, 0), 0)).toBeNull();
    expect(enc('c.jr', packA(0, 1, 0), 4)).toBeNull();
    expect(enc('c.jr', packA(1, 1, 0), 0)).toBeNull();
    expect(enc('c.jalr', packA(0, 1, 0), 0)).toBeNull();
    expect(enc('c.jalr', packA(1, 0, 0), 0)).toBeNull();
    expect(enc('c.mv', packA(0, 0, 1), 0)).toBeNull();
    expect(enc('c.mv', packA(1, 0, 0), 0)).toBeNull();
    expect(enc('c.mv', packA(1, 2, 3), 0)).toBeNull();
    expect(enc('c.add', packA(1, 2, 3), 0)).toBeNull();
    expect(enc('c.add', packA(1, 1, 0), 0)).toBeNull();
    expect(enc('c.add', packA(0, 0, 1), 0)).toBeNull();
  });

  test('every decodable halfword re-encodes canonically to itself', () => {
    let decodable = 0;
    for (let hw = 0; hw <= 0xffff; hw++) {
      if ((hw & 3) === 3) continue;
      const d = decode(hw);
      if (d === null) continue;
      decodable++;
      expect(d.len).toBe(2);
      const entry = byId(d.entryId)!;
      expect(entry.ext).toBe('C');
      expect(d.id).toBe(byMnemonic(entry.expandsTo!)!.id);
      const back = entry.cencode!(d.a, d.imm);
      if (back !== hw) {
        throw new Error(
          `${entry.mnemonic}: 0x${hw.toString(16)} re-encodes to ${
            back === null ? 'null' : `0x${back.toString(16)}`
          }`,
        );
      }
    }
    // Sanity: a large share of the 16-bit space is valid.
    expect(decodable).toBeGreaterThan(30000);
  });

  test('no two entries claim the same halfword with different results', () => {
    // Match uniqueness: at most one entry's (mask, match, extraMatch) accepts any halfword.
    for (let hw = 0; hw <= 0xffff; hw += 7) {
      if ((hw & 3) === 3) continue;
      const matching = C_ENTRIES.filter(
        (e) => (hw & e.mask) === e.match && (e.extraMatch === undefined || e.extraMatch(hw)),
      );
      expect(matching.length).toBeLessThanOrEqual(1);
    }
  });
});

// ---------------------------------------------------------------------------------------
// Equivalence with the 32-bit encodings
// ---------------------------------------------------------------------------------------

function usedFields(target: Instr): { rd: boolean; rs1: boolean; rs2: boolean } {
  const ops = target.operands;
  return {
    rd: ops.includes('rd') || ops.includes('fd'),
    rs1: ops.includes('rs1') || ops.includes('fs1') || ops.includes('mem'),
    rs2: ops.includes('rs2') || ops.includes('fs2'),
  };
}

describe('RV32C equivalence with 32-bit encodings', () => {
  const cases: [number, string, OperandValues][] = [
    [0x1141, 'addi', { rd: 2, rs1: 2, imm: -16 }],
    [0x0505, 'addi', { rd: 10, rs1: 10, imm: 1 }],
    [0x0001, 'addi', { rd: 0, rs1: 0, imm: 0 }],
    [0x4501, 'addi', { rd: 10, rs1: 0, imm: 0 }],
    [0x557d, 'addi', { rd: 10, rs1: 0, imm: -1 }],
    [0x6141, 'addi', { rd: 2, rs1: 2, imm: 16 }],
    [0x1800, 'addi', { rd: 8, rs1: 2, imm: 48 }],
    [0x6505, 'lui', { rd: 10, imm: 0x1000 }],
    [0x75fd, 'lui', { rd: 11, imm: -0x1000 }],
    [0x4108, 'lw', { rd: 10, rs1: 10, imm: 0 }],
    [0x5fdc, 'lw', { rd: 15, rs1: 15, imm: 60 }],
    [0x5ffc, 'lw', { rd: 15, rs1: 15, imm: 124 }],
    [0x4532, 'lw', { rd: 10, rs1: 2, imm: 12 }],
    [0xc30c, 'sw', { rs1: 14, rs2: 11, imm: 0 }],
    [0xc34c, 'sw', { rs1: 14, rs2: 11, imm: 4 }],
    [0xc606, 'sw', { rs1: 2, rs2: 1, imm: 12 }],
    [0x3fe0, 'fld', { rd: 8, rs1: 15, imm: 248 }],
    [0x2402, 'fld', { rd: 8, rs1: 2, imm: 0 }],
    [0x7e3c, 'flw', { rd: 15, rs1: 12, imm: 120 }],
    [0x6002, 'flw', { rd: 0, rs1: 2, imm: 0 }],
    [0xbfe0, 'fsd', { rs1: 15, rs2: 8, imm: 248 }],
    [0xa022, 'fsd', { rs1: 2, rs2: 8, imm: 0 }],
    [0xfe3c, 'fsw', { rs1: 12, rs2: 15, imm: 120 }],
    [0xe02a, 'fsw', { rs1: 2, rs2: 10, imm: 0 }],
    [0x2009, 'jal', { rd: 1, imm: 2 }],
    [0x3ffd, 'jal', { rd: 1, imm: -2 }],
    [0xa009, 'jal', { rd: 0, imm: 2 }],
    [0xbfe5, 'jal', { rd: 0, imm: -8 }],
    [0xc111, 'beq', { rs1: 10, rs2: 0, imm: 4 }],
    [0xdff5, 'beq', { rs1: 15, rs2: 0, imm: -4 }],
    [0xe111, 'bne', { rs1: 10, rs2: 0, imm: 4 }],
    [0x8105, 'srli', { rd: 10, rs1: 10, imm: 1 }],
    [0x8505, 'srai', { rd: 10, rs1: 10, imm: 1 }],
    [0x057e, 'slli', { rd: 10, rs1: 10, imm: 31 }],
    [0x8bfd, 'andi', { rd: 15, rs1: 15, imm: 31 }],
    [0x9bfd, 'andi', { rd: 15, rs1: 15, imm: -1 }],
    [0x8c09, 'sub', { rd: 8, rs1: 8, rs2: 10 }],
    [0x8c29, 'xor', { rd: 8, rs1: 8, rs2: 10 }],
    [0x8c49, 'or', { rd: 8, rs1: 8, rs2: 10 }],
    [0x8fd1, 'or', { rd: 15, rs1: 15, rs2: 12 }],
    [0x8ff1, 'and', { rd: 15, rs1: 15, rs2: 12 }],
    [0x8082, 'jalr', { rd: 0, rs1: 1, imm: 0 }],
    [0x9502, 'jalr', { rd: 1, rs1: 10, imm: 0 }],
    [0x852e, 'add', { rd: 10, rs1: 0, rs2: 11 }],
    [0x95ba, 'add', { rd: 11, rs1: 11, rs2: 14 }],
    [0x9002, 'ebreak', {}],
  ];

  test('decode(hw) matches decode(encode(target, values))', () => {
    for (const [hw, mnemonic, values] of cases) {
      const target = byMnemonic(mnemonic)!;
      const c = decode(hw);
      const w = decode(encode(target, values));
      if (c === null || w === null) throw new Error(`0x${hw.toString(16)} / ${mnemonic}`);
      expect(c.id).toBe(target.id);
      expect(w.id).toBe(target.id);
      expect(c.imm).toBe(w.imm);
      const used = usedFields(target);
      if (used.rd) expect(RD(c.a)).toBe(RD(w.a));
      if (used.rs1) expect(RS1(c.a)).toBe(RS1(w.a));
      if (used.rs2) expect(RS2(c.a)).toBe(RS2(w.a));
      // And the assembler path: the 32-bit (a, imm) compresses back to the same halfword.
      expect(byId(c.entryId)!.cencode!(w.a, w.imm)).toBe(hw);
    }
  });
});

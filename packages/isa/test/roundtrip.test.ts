import { describe, expect, test } from 'bun:test';
import {
  AQ,
  decode,
  encode,
  INSTRUCTIONS,
  type Instr,
  type OperandValues,
  RD,
  RL,
  RM,
  RS1,
  RS2,
  RS3,
} from '../src/index.ts';

let seed = 0x9e3779b9;
function rnd(): number {
  seed ^= seed << 13;
  seed ^= seed >>> 17;
  seed ^= seed << 5;
  return seed >>> 0;
}

function randomOperands(ins: Instr): OperandValues {
  const v: OperandValues = {
    rd: rnd() & 31,
    rs1: rnd() & 31,
    rs2: rnd() & 31,
    rs3: rnd() & 31,
    rm: [0, 1, 2, 3, 4, 7][rnd() % 6]!,
    aq: rnd() & 1,
    rl: rnd() & 1,
  };
  switch (ins.imm) {
    case 'I':
      v.imm = ((rnd() & 0xfff) << 20) >> 20;
      break;
    case 'S':
      v.imm = ((rnd() & 0xfff) << 20) >> 20;
      break;
    case 'B':
      v.imm = (((rnd() & 0x1fff) << 19) >> 19) & ~1;
      break;
    case 'U':
      v.imm = (rnd() & 0xfffff) << 12;
      break;
    case 'J':
      v.imm = (((rnd() & 0x1fffff) << 11) >> 11) & ~1;
      break;
    case 'shamt':
      v.imm = rnd() & 31;
      break;
    case 'csr':
      v.imm = rnd() & 0xfff;
      break;
    case 'fence':
      v.imm = rnd() & 0xff;
      break;
    default:
      v.imm = 0;
  }
  return v;
}

describe('encode/decode round trip', () => {
  for (const ins of INSTRUCTIONS) {
    if (ins.len !== 4) continue;
    test(ins.mnemonic, () => {
      for (let i = 0; i < 64; i++) {
        const v = randomOperands(ins);
        const w = encode(ins, v);
        const d = decode(w);
        expect(d, `decode(${w.toString(16)}) for ${ins.mnemonic}`).not.toBeNull();
        expect(d!.id).toBe(ins.id);
        expect(d!.imm).toBe(v.imm!);
        const ops = new Set(ins.operands);
        if (ops.has('rd') || ops.has('fd')) expect(RD(d!.a)).toBe(v.rd!);
        if (
          ops.has('rs1') ||
          ops.has('fs1') ||
          ops.has('mem') ||
          ops.has('amem') ||
          ops.has('zimm5')
        )
          expect(RS1(d!.a)).toBe(v.rs1!);
        if (ops.has('rs2') || ops.has('fs2')) expect(RS2(d!.a)).toBe(v.rs2!);
        if (ops.has('rs3') || ops.has('fs3')) expect(RS3(d!.a)).toBe(v.rs3!);
        if (ops.has('rm')) expect(RM(d!.a)).toBe(v.rm!);
        if (ins.flags & 0x1000) {
          expect(AQ(d!.a)).toBe(v.aq!);
          expect(RL(d!.a)).toBe(v.rl!);
        }
        // Re-encoding the decoded form must give the same word.
        const w2 = encode(ins, {
          rd: RD(d!.a),
          rs1: RS1(d!.a),
          rs2: RS2(d!.a),
          rs3: RS3(d!.a),
          rm: RM(d!.a),
          aq: AQ(d!.a),
          rl: RL(d!.a),
          imm: d!.imm,
        });
        expect(w2 >>> 0).toBe(w >>> 0);
      }
    });
  }
});

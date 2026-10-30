import { describe, expect, test } from 'bun:test';
import { disassemble } from '../src/index.ts';

const dis = (w: number) => disassemble(w, { abi: false });

describe('RV32I disassembly (golden vectors from Jupiter 3 scaffold)', () => {
  test('R-type', () => {
    expect(dis(0x00b502b3)).toBe('add x5, x10, x11');
    expect(dis(0x40b60333)).toBe('sub x6, x12, x11');
    expect(dis(0x00c51e33)).toBe('sll x28, x10, x12');
    expect(dis(0x00c522b3)).toBe('slt x5, x10, x12');
    expect(dis(0x00b533b3)).toBe('sltu x7, x10, x11');
    expect(dis(0x00b2c533)).toBe('xor x10, x5, x11');
    expect(dis(0x00b55533)).toBe('srl x10, x10, x11');
    expect(dis(0x40b55633)).toBe('sra x12, x10, x11');
    expect(dis(0x00b56633)).toBe('or x12, x10, x11');
    expect(dis(0x00b57633)).toBe('and x12, x10, x11');
  });

  test('I-type', () => {
    expect(dis(0x008b0567)).toBe('jalr x10, 8(x22)');
    expect(dis(0xff8a02e7)).toBe('jalr x5, -8(x20)');
    expect(dis(0x00028503)).toBe('lb x10, 0(x5)');
    expect(dis(0xffc30583)).toBe('lb x11, -4(x6)');
    expect(dis(0x00029503)).toBe('lh x10, 0(x5)');
    expect(dis(0xffc31583)).toBe('lh x11, -4(x6)');
    expect(dis(0x8002a503)).toBe('lw x10, -2048(x5)');
    expect(dis(0x7ff44583)).toBe('lbu x11, 2047(x8)');
    expect(dis(0x02095503)).toBe('lhu x10, 32(x18)');
    expect(dis(0xb5058513)).toBe('addi x10, x11, -1200');
    expect(dis(0x4b05a513)).toBe('slti x10, x11, 1200');
    expect(dis(0xed55b413)).toBe('sltiu x8, x11, -299');
    expect(dis(0x19034613)).toBe('xori x12, x6, 400');
    expect(dis(0x19036613)).toBe('ori x12, x6, 400');
    expect(dis(0x04637b93)).toBe('andi x23, x6, 70');
    expect(dis(0x01f59a13)).toBe('slli x20, x11, 31');
    expect(dis(0x01455d93)).toBe('srli x27, x10, 20');
    expect(dis(0x40f85b13)).toBe('srai x22, x16, 15');
    expect(dis(0x00000073)).toBe('ecall');
    expect(dis(0x00100073)).toBe('ebreak');
  });

  test('S-type', () => {
    expect(dis(0x00a58223)).toBe('sb x10, 4(x11)');
    expect(dis(0xc0551023)).toBe('sh x5, -1024(x10)');
    expect(dis(0x7e652e23)).toBe('sw x6, 2044(x10)');
    expect(dis(0x02652fa3)).toBe('sw x6, 63(x10)');
  });

  test('B-type', () => {
    expect(dis(0x7f750fe3)).toBe('beq x10, x23, 4094');
    expect(dis(0xfec51ee3)).toBe('bne x10, x12, -4');
    expect(dis(0x02f5c063)).toBe('blt x11, x15, 32');
    expect(dis(0x031ad463)).toBe('bge x21, x17, 40');
    expect(dis(0x02d4e663)).toBe('bltu x9, x13, 44');
    expect(dis(0x025efa63)).toBe('bgeu x29, x5, 52');
    expect(dis(0x065e8263)).toBe('beq x29, x5, 100');
    expect(dis(0x0e5e9e63)).toBe('bne x29, x5, 252');
    expect(dis(0x325e9c63)).toBe('bne x29, x5, 824');
    expect(dis(0x7fea0863)).toBe('beq x20, x30, 2032');
    expect(dis(0x7d7f4463)).toBe('blt x30, x23, 1992');
  });

  test('U-type', () => {
    expect(dis(0x93f5fab7)).toBe('lui x21, 0x93f5f');
    expect(dis(0xf7f8e597)).toBe('auipc x11, 0xf7f8e');
  });

  test('J-type', () => {
    expect(dis(0x1dbfa56f)).toBe('jal x10, 1026522');
    expect(dis(0x59baf8ef)).toBe('jal x17, 720282');
    expect(dis(0x7ffff0ef)).toBe('jal x1, 1048574');
    expect(dis(0xe260556f)).toBe('jal x10, -1026522');
    expect(dis(0xa66508ef)).toBe('jal x17, -720282');
    expect(dis(0x802000ef)).toBe('jal x1, -1048574');
  });

  test('fence', () => {
    expect(dis(0x0ff0000f)).toBe('fence iorw, iorw');
    expect(dis(0x0330000f)).toBe('fence rw, rw');
    expect(dis(0x8330000f)).toBe('fence.tso');
    expect(dis(0x0000100f)).toBe('fence.i');
  });

  test('ABI names and pc-relative targets', () => {
    expect(disassemble(0x00b502b3)).toBe('add t0, a0, a1');
    expect(disassemble(0xfec51ee3, { pc: 0x10010 })).toBe('bne a0, a2, 0x0001000c');
    expect(disassemble(0x00000013)).toBe('addi zero, zero, 0');
  });

  test('invalid words', () => {
    expect(dis(0x00000000)).toBeNull();
    expect(dis(0xffffffff)).toBeNull();
  });
});

describe('RV32M disassembly', () => {
  test('all eight', () => {
    expect(dis(0x02b502b3)).toBe('mul x5, x10, x11');
    expect(dis(0x02b512b3)).toBe('mulh x5, x10, x11');
    expect(dis(0x02b522b3)).toBe('mulhsu x5, x10, x11');
    expect(dis(0x02b532b3)).toBe('mulhu x5, x10, x11');
    expect(dis(0x02b542b3)).toBe('div x5, x10, x11');
    expect(dis(0x02b552b3)).toBe('divu x5, x10, x11');
    expect(dis(0x02b562b3)).toBe('rem x5, x10, x11');
    expect(dis(0x02b572b3)).toBe('remu x5, x10, x11');
  });
});

describe('Zicsr disassembly', () => {
  test('register and immediate forms', () => {
    expect(dis(0x00151073)).toBe('csrrw x0, fflags, x10');
    expect(dis(0x003522f3)).toBe('csrrs x5, fcsr, x10');
    expect(dis(0xc00020f3)).toBe('csrrs x1, cycle, x0');
    expect(dis(0x0022d2f3)).toBe('csrrwi x5, frm, 5');
    expect(dis(0x0010e2f3)).toBe('csrrsi x5, fflags, 1');
    expect(dis(0x0010f2f3)).toBe('csrrci x5, fflags, 1');
    expect(dis(0x00002073)).toBe('csrrs x0, 0x000, x0');
  });
});

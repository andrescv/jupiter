import { describe, expect, test } from 'bun:test';
import { assemble } from '@jupitersim/asm';
import { disassemble, TEXT_START } from '@jupitersim/isa';
import { dumpCode, link } from '../src/index.ts';

function words(bytes: Uint8Array): number[] {
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const out: number[] = [];
  for (let i = 0; i + 4 <= bytes.length; i += 4) out.push(dv.getUint32(i, true));
  return out;
}

describe('linker', () => {
  test('jupiter layout: text, rodata, bss, data contiguous', () => {
    const o = assemble({
      name: 'a.s',
      text: '.globl __start\n.text\n__start: la a0, msg\n lw a1, val\n ret\n.rodata\nmsg: .asciz "hi"\n.bss\nbuf: .zero 8\n.data\nval: .word 42',
    });
    const p = link([o]);
    expect(p.diagnostics).toEqual([]);
    expect(p.entry).toBe(TEXT_START);
    expect(p.segments.map((s) => [s.name, s.start, s.bytes.length])).toEqual([
      ['text', 0x10000, 20],
      ['rodata', 0x10014, 4],
      ['bss', 0x10018, 8],
      ['data', 0x10020, 4],
    ]);
    expect(p.heapStart).toBe(0x10024);
    const w = words(p.text.bytes);
    expect(disassemble(w[0]!, { pc: 0x10000 })).toBe('auipc a0, 0x0');
    expect(disassemble(w[1]!)).toBe('addi a0, a0, 20');
    expect(disassemble(w[2]!, { pc: 0x10008 })).toBe('auipc a1, 0x0');
    expect(disassemble(w[3]!)).toBe('lw a1, 24(a1)');
    expect(p.symbols.globals.get('__start')).toBe(0x10000);
    expect(p.symbols.locals.get('a.s')?.get('val')).toBe(0x10020);
    expect(p.lines.get(0x10004)?.basic).toBe('addi a0, a0, %pcrel_lo(msg)');
  });

  test('standard layout puts data at 0x10000000', () => {
    const o = assemble({ name: 'a.s', text: '.globl __start\n__start: ret\n.data\nv: .word 1' });
    const p = link([o], { layout: 'standard' });
    expect(p.segments.find((s) => s.name === 'data')?.start).toBe(0x10000000);
  });

  test('multi-file globals, entry file first, undefined symbol error', () => {
    const lib = assemble({ name: 'lib.s', text: '.globl f\nf: ret' });
    const main = assemble({
      name: 'main.s',
      text: '.globl __start\n__start: call f\n li a0, 10\n ecall',
    });
    const p = link([lib, main]);
    expect(p.diagnostics).toEqual([]);
    expect(p.files).toEqual(['main.s', 'lib.s']);
    expect(p.symbols.globals.get('f')).toBe(0x10000 + 16);
    const bad = link([main]);
    expect(bad.diagnostics[0]?.message).toContain("undefined symbol 'f'");
  });

  test('duplicate globals and missing entry', () => {
    const a = assemble({ name: 'a.s', text: '.globl x\nx: ret' });
    const b = assemble({ name: 'b.s', text: '.globl x\nx: ret' });
    const p = link([a, b]);
    expect(p.diagnostics.map((d) => d.message)).toEqual([
      "global symbol 'x' is defined in both a.s and b.s",
      "entry point '__start' not found",
    ]);
  });

  test('%hi/%lo, GNU and legacy %pcrel_lo pairings', () => {
    const o = assemble({
      name: 'a.s',
      text: `.globl __start
__start:
  lui a0, %hi(val)
  addi a0, a0, %lo(val)
L1: auipc a1, %pcrel_hi(val)
  addi a1, a1, %pcrel_lo(L1)
  auipc a2, %pcrel_hi(val)
  addi a2, a2, %pcrel_lo(val)
.data
  .zero 0x800
val: .word 7`,
    });
    const p = link([o]);
    expect(p.diagnostics).toEqual([]);
    const val = 0x10018 + 0x800;
    const w = words(p.text.bytes);
    expect(w[0]).toBe(0x00011537); // lui a0, 0x11 (val = 0x10818, bit 11 set rounds up)
    expect(disassemble(w[1]!)).toBe(`addi a0, a0, ${(val << 20) >> 20}`);
    const hi = ((val - 0x10008 + 0x800) >> 12) & 0xfffff;
    expect(disassemble(w[2]!)).toBe(`auipc a1, 0x${hi.toString(16)}`);
    expect(disassemble(w[3]!)).toBe(`addi a1, a1, ${((val - 0x10008) << 20) >> 20}`);
    expect(disassemble(w[5]!)).toBe(`addi a2, a2, ${((val - 0x10010) << 20) >> 20}`);
  });

  test('branch out of range is reported', () => {
    const o = assemble({
      name: 'a.s',
      text: '.globl __start\n__start: beq a0, a1, far\n.zero 8192\nfar: ret',
    });
    const p = link([o]);
    expect(p.diagnostics[0]?.message).toContain('too far');
  });

  test('entry stub reproduces Jupiter 3 layout', () => {
    const o = assemble({ name: 'a.s', text: 'nop\n.globl __start\n__start: ret' });
    const p = link([o], { entryStub: true });
    expect(p.entry).toBe(TEXT_START);
    const w = words(p.text.bytes);
    expect(disassemble(w[0]!, { pc: TEXT_START })).toBe('auipc t1, 0x0');
    expect(disassemble(w[1]!)).toBe('jalr zero, 12(t1)');
    expect(p.symbols.globals.get('__start')).toBe(TEXT_START + 12);
    expect(dumpCode(p).split('\n')[2]).toBe('0x00000013');
  });

  test('ebreak addresses become initial breakpoints', () => {
    const o = assemble({ name: 'a.s', text: '.globl __start\n__start: nop\nebreak\nret' });
    expect(link([o]).breakpointsFromEbreak).toEqual([0x10004]);
  });
});

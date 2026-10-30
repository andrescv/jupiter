import { describe, expect, test } from 'bun:test';
import { link } from '@jupitersim/link';
import { assemble, formatDiagnostic } from '../src/index.ts';

function words(text: string, opts = {}): number[] {
  const o = assemble({ name: 't.s', text }, opts);
  const errs = o.diagnostics.filter((d) => d.severity === 'error');
  if (errs.length) throw new Error(errs.map((d) => formatDiagnostic(d)).join('\n'));
  // Resolve label references the way the linker would (text starts at 0x10000).
  const p = link([o], { entry: 'none' });
  const b = p.text.bytes;
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  const out: number[] = [];
  for (let i = 0; i + 4 <= b.length; i += 4) out.push(dv.getUint32(i, true));
  return out;
}

function errors(text: string, opts = {}): string[] {
  return assemble({ name: 't.s', text }, opts)
    .diagnostics.filter((d) => d.severity === 'error')
    .map((d) => `${d.span.line}:${d.span.col} ${d.message}`);
}

describe('assembler basics', () => {
  test('encodes base instructions', () => {
    expect(words('add t0, a0, a1')).toEqual([0x00b502b3]);
    expect(words('addi a0, a1, -1200')).toEqual([0xb5058513]);
    expect(words('lw a0, -2048(t0)')).toEqual([0x8002a503]);
    expect(words('lw a0, t0, -2048')).toEqual([0x8002a503]); // Jupiter 3 form
    expect(words('sw t1, 2044(a0)')).toEqual([0x7e652e23]);
    expect(words('lui s5, 0x93f5f')).toEqual([0x93f5fab7]);
    expect(words('jalr a0, 8(s6)')).toEqual([0x008b0567]);
    expect(words('ecall\nebreak')).toEqual([0x00000073, 0x00100073]);
    expect(words('fence\nfence rw, rw\nfence.i')).toEqual([0x0ff0000f, 0x0330000f, 0x0000100f]);
    expect(words('csrrs x1, cycle, x0\ncsrrwi t0, frm, 5')).toEqual([0xc00020f3, 0x0022d2f3]);
    expect(words('amoadd.w.aq a0, a1, (a2)')).toEqual([0x04b6252f]);
  });

  test('commas are optional and case is ignored', () => {
    expect(words('ADD t0 a0 a1')).toEqual([0x00b502b3]);
  });

  test('branches and jumps to labels', () => {
    const w = words(
      'loop:\n  addi a0, a0, -1\n  bne a0, zero, loop\n  j loop\n  jal end\nend:\n  ret',
    );
    expect(w[1]).toBe(0xfe051ee3); // bne a0, zero, -4
    expect(w[2]).toBe(0xff9ff06f); // jal x0, -8
    expect(w[3]).toBe(0x004000ef); // jal ra, +4
    expect(w[4]).toBe(0x00008067);
  });

  test('pseudo-instructions', () => {
    expect(words('nop')).toEqual([0x00000013]);
    expect(words('li a0, 5')).toEqual([0x00500513]);
    expect(words('li a0, 0x12345678')).toEqual([0x12345537, 0x67850513]);
    expect(words('li a0, 0xfffff800')).toEqual([0x80000513]);
    expect(words('li a0, 0x800')).toEqual([0x00001537, 0x80050513]);
    expect(words('li a0, 0x7ff')).toEqual([0x7ff00513]);
    expect(words('li a0, 0x80000000')).toEqual([0x80000537]);
    expect(words('mv a0, a1\nnot a0, a1\nneg a0, a1')).toEqual([
      0x00058513, 0xfff5c513, 0x40b00533,
    ]);
    expect(words('seqz a0, a1\nsnez a0, a1\nsltz a0, a1\nsgtz a0, a1')).toEqual([
      0x0015b513, 0x00b03533, 0x0005a533, 0x00b02533,
    ]);
    expect(words('ret\njr a0\nmv a0, a0\njal end\njalr a0\njalr a1, a0\nend:')).toEqual([
      0x00008067, 0x00050067, 0x00050513, 0x00c000ef, 0x000500e7, 0x000505e7,
    ]);
    expect(words('csrr a0, fcsr\ncsrw fcsr, a0\nfrcsr a0\nrdcycle a0')).toEqual([
      0x00302573, 0x00351073, 0x00302573, 0xc0002573,
    ]);
    expect(words('fmv.s fa0, fa1\nfabs.s fa0, fa1\nfneg.s fa0, fa1')).toEqual([
      0x20b58553, 0x20b5a553, 0x20b59553,
    ]);
    expect(words('beqz a0, 8\nbgt a0, a1, 8\nble a0, a1, 8')).toEqual([
      0x00050463, 0x00a5c463, 0x00a5d463,
    ]);
    expect(words('zext.b a0, a1')).toEqual([0x0ff5f513]);
  });

  test('la/call/tail produce pcrel pairs', () => {
    const o = assemble({ name: 't.s', text: 'la a0, sym\ncall f\ntail g\n.data\nsym: .word 0' });
    expect(o.diagnostics).toEqual([]);
    expect(o.relocs.map((r) => r.kind)).toEqual([
      'PCREL_HI20',
      'PCREL_LO12_I',
      'PCREL_HI20',
      'PCREL_LO12_I',
      'PCREL_HI20',
      'PCREL_LO12_I',
    ]);
    expect(o.relocs[1]!.hiOffset).toBe(0);
    expect(o.relocs[3]!.hiOffset).toBe(8);
    expect(o.externs).toEqual(new Set(['f', 'g']));
    expect(o.lines.map((l) => l.pseudoOf)).toEqual(['la', 'la', 'call', 'call', 'tail', 'tail']);
  });

  test('load/store pseudo forms with symbols', () => {
    const o = assemble({
      name: 't.s',
      text: 'lw a0, sym\nsw a1, sym, t0\nflw fa0, sym, t1\n.data\nsym: .word 0',
    });
    expect(o.diagnostics).toEqual([]);
    expect(o.lines.map((l) => l.basic)).toEqual([
      'auipc a0, %pcrel_hi(sym)',
      'lw a0, %pcrel_lo(sym)(a0)',
      'auipc t0, %pcrel_hi(sym)',
      'sw a1, %pcrel_lo(sym)(t0)',
      'auipc t1, %pcrel_hi(sym)',
      'flw fa0, %pcrel_lo(sym)(t1)',
    ]);
    expect(o.relocs.map((r) => r.kind)).toEqual([
      'PCREL_HI20',
      'PCREL_LO12_I',
      'PCREL_HI20',
      'PCREL_LO12_S',
      'PCREL_HI20',
      'PCREL_LO12_I',
    ]);
  });

  test('data directives', () => {
    const o = assemble({
      name: 't.s',
      text: `.data
v: .byte 1, -1, 'A', 0x7f
  .half 0x1234, -2
  .word 0xdeadbeef, v, 1 + 2 * 3
  .ascii "ab"
  .asciz "cd"
  .string "e\\n"
  .zero 3
  .align 2
  .float 1.5
  .double -2.0
  .dword 1`,
    });
    expect(o.diagnostics).toEqual([]);
    const b = Array.from(o.sections.data.bytes);
    expect(b.slice(0, 4)).toEqual([1, 0xff, 65, 0x7f]);
    expect(b.slice(4, 8)).toEqual([0x34, 0x12, 0xfe, 0xff]);
    expect(b.slice(8, 12)).toEqual([0xef, 0xbe, 0xad, 0xde]);
    expect(b.slice(12, 16)).toEqual([0, 0, 0, 0]); // reloc
    expect(b.slice(16, 20)).toEqual([7, 0, 0, 0]);
    expect(b.slice(20, 28)).toEqual([97, 98, 99, 100, 0, 101, 10, 0]);
    expect(b.slice(28, 31)).toEqual([0, 0, 0]);
    expect(b.slice(32, 36)).toEqual([0, 0, 0xc0, 0x3f]);
    expect(b.slice(36, 44)).toEqual([0, 0, 0, 0, 0, 0, 0, 0xc0]);
    expect(b.slice(44, 52)).toEqual([1, 0, 0, 0, 0, 0, 0, 0]);
    expect(o.relocs).toHaveLength(1);
    expect(o.relocs[0]).toMatchObject({
      section: 'data',
      offset: 12,
      kind: 'ABS32',
      target: { kind: 'local', section: 'data', offset: 0 },
    });
  });

  test('expressions and .equ', () => {
    expect(
      words('.equ N, 3\nSIZE = N * 4 + (1 << 2)\naddi a0, zero, SIZE\naddi a1, zero, -N'),
    ).toEqual([0x01000513, 0xffd00593]);
    expect(words('.set X, 0x10\nori a0, a0, X | 1\nandi a0, a0, ~1 & 0xff')).toEqual([
      0x01156513, 0x0fe57513,
    ]);
    expect(words('a:\nnop\nb:\naddi a0, zero, b - a')).toEqual([0x00000013, 0x00400513]);
    expect(words('addi a0, zero, 10 % 3 ^ 1')).toEqual([0x00000513]);
  });

  test('rounding modes and fp operands', () => {
    expect(words('fadd.s ft0, ft1, ft2\nfadd.s ft0, ft1, ft2, rtz\nfcvt.w.s a0, fa0, rtz')).toEqual(
      [0x0020f053, 0x00209053, 0xc0051553],
    );
    expect(words('flw fa0, 8(sp)\nfsd fa1, -16(sp)')).toEqual([0x00812507, 0xfeb13827]);
  });

  test('mnemonics can be labels', () => {
    expect(words('add:\n  j add')).toEqual([0x0000006f]);
  });

  test('macros and rept', () => {
    expect(words('.macro inc r, n\n  addi \\r, \\r, \\n\n.endm\ninc a0, 1\ninc a1, 2')).toEqual([
      0x00150513, 0x00258593,
    ]);
    expect(words('.rept 2\n  nop\n.endr')).toEqual([0x00000013, 0x00000013]);
  });

  test('compressed emission with rvc', () => {
    const o = assemble(
      { name: 't.s', text: 'addi sp, sp, -16\nmv a0, a1\nlw a0, 0(a0)\nadd a0, a0, a1\nret\nnop' },
      { rvc: true },
    );
    expect(o.diagnostics).toEqual([]);
    expect(o.lines.map((l) => l.len)).toEqual([2, 2, 2, 2, 2, 2]);
    const b = o.sections.text.bytes;
    const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
    expect(dv.getUint16(0, true)).toBe(0x1141);
    expect(dv.getUint16(2, true)).toBe(0x852e);
    expect(dv.getUint16(4, true)).toBe(0x4108);
    expect(dv.getUint16(6, true)).toBe(0x952e);
    expect(dv.getUint16(8, true)).toBe(0x8082);
    expect(dv.getUint16(10, true)).toBe(0x0001);
    expect(b.length).toBe(12);
  });

  test('errors have positions and hints', () => {
    expect(errors('addi a0, a1, 5000')[0]).toContain('out of range');
    expect(errors('addi a0, a1')[0]).toContain('expected an expression');
    expect(errors('lw a0, 4(fa0)')[0]).toContain('floating-point register');
    expect(errors('foo a0, a1')[0]).toContain("unknown instruction 'foo'");
    expect(errors('.text\nx: .word 1\nx: nop')[0]).toContain('already defined');
    expect(errors('.globl g')[0]).toContain('never defined');
    expect(errors('li a0, 1', { bare: true })[0]).toContain('pseudo-instruction');
    expect(errors('.byte 300', { strict: true })[0]).toContain('does not fit');
    expect(errors('.byte 300')).toEqual([]);
    expect(errors('bne a0, a1, 3')[0]).toContain('must be even');
    expect(errors('addi a0, zero, sym')[0]).toContain('%lo');
    expect(errors('.data\naddi a0, a0, 1')[0]).toContain('only allowed in the .text');
    expect(errors('1:\n nop')[0]).toContain('numeric local labels');
    const e = errors('add a0, a1\naddi a0, a1, 1, 2');
    expect(e).toHaveLength(2);
    expect(e[0]).toMatch(/^1:/);
    expect(e[1]).toMatch(/^2:/);
  });

  test('hasEntry and globals', () => {
    const o = assemble({ name: 't.s', text: '.globl __start\n__start: nop' });
    expect(o.hasEntry).toBe(true);
    expect(o.symbols.get('__start')?.global).toBe(true);
    expect(assemble({ name: 't.s', text: 'nop' }).hasEntry).toBe(false);
  });
});

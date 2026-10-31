import { assemble } from '@jupitersim/asm';
import { link } from '@jupitersim/link';
import { ScriptedHost, Session, STOP_BUDGET } from '../src/index.ts';

const N = 20_000_000;
const src = `.globl __start
__start:
  li t0, ${N}
  li t1, 0
  la t2, buf
loop:
  addi t1, t1, 3
  sw t1, 0(t2)
  lw t3, 0(t2)
  xor t1, t1, t3
  addi t0, t0, -1
  bnez t0, loop
  li a7, 10
  ecall
.data
buf: .word 0`;
const p = link([assemble({ name: 'b.s', text: src })]);
for (const [name, opts] of [
  ['journal off', { historySize: 0 }],
  ['journal on', { historySize: 2000 }],
  ['cache on', { historySize: 0, cache: {} }],
] as const) {
  const s = new Session(p, new ScriptedHost(), opts);
  const t0 = performance.now();
  let r = s.run(5_000_000);
  while (r === STOP_BUDGET) r = s.run(5_000_000);
  const ms = performance.now() - t0;
  console.log(
    `${name}: ${(s.steps / 1e6).toFixed(1)}M instr in ${ms.toFixed(0)} ms = ${(s.steps / ms / 1000).toFixed(1)} M instr/s`,
  );
}

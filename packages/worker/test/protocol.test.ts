import { describe, expect, test } from 'bun:test';
import { type PortLike, SimClient, WorkerMain } from '../src/index.ts';

/** Two in-process ports wired together, delivering messages asynchronously. */
function pair(): [PortLike, PortLike] {
  const a: PortLike = {
    postMessage: (m) => queueMicrotask(() => b.onmessage?.({ data: m })),
    onmessage: null,
  };
  const b: PortLike = {
    postMessage: (m) => queueMicrotask(() => a.onmessage?.({ data: m })),
    onmessage: null,
  };
  return [a, b];
}

const FIB = `.globl __start
.data
msg: .asciz "n="
.text
__start:
  li a7, 4
  la a0, msg
  ecall
  li a7, 5
  ecall
  mv t3, a0
  li t0, 0
  li t1, 1
loop:
  beqz t3, done
  add t2, t1, t0
  mv t0, t1
  mv t1, t2
  addi t3, t3, -1
  j loop
done:
  li a7, 1
  mv a0, t0
  ecall
  li a7, 10
  ecall
`;

describe('worker protocol', () => {
  test('assemble, run with input, snapshots and events', async () => {
    const [uiPort, workerPort] = pair();
    new WorkerMain(workerPort, (fn) => queueMicrotask(fn));
    const client = new SimClient(uiPort);
    let out = '';
    client.on('stdout', (e) => {
      out += e.text;
    });
    const stopped: number[] = [];
    client.on('stopped', (e) => stopped.push(e.snapshot.stop));
    const needInput = new Promise<void>((resolve) => client.on('needInput', () => resolve()));

    const r = await client.request('assemble', { files: [{ name: 'fib.s', text: FIB }] });
    expect(r.program).not.toBeNull();
    expect(r.diagnostics).toEqual([]);
    const snap = await client.request('load');
    expect(snap.pc).toBe(0x10000);
    expect(snap.pages.length).toBeGreaterThan(0);

    await client.request('run');
    await needInput;
    expect(out).toBe('n=');
    await client.request('input', { text: '10' });
    await new Promise((r) => setTimeout(r, 20));
    expect(out).toBe('n=55');
    const final = await client.request('snapshot');
    expect(final.halted).toBe(true);
    expect(final.exitCode).toBe(0);
    expect(stopped.at(-1)).toBe(1); // STOP_HALT
  });

  test('step, breakpoints, back-step, decode, delta', async () => {
    const [uiPort, workerPort] = pair();
    new WorkerMain(workerPort, (fn) => queueMicrotask(fn));
    const client = new SimClient(uiPort);
    await client.request('assemble', { files: [{ name: 'fib.s', text: FIB }] });
    let s = await client.request('load');
    s = await client.request('step');
    expect(s.pc).toBe(0x10004);
    expect(s.x[17]).toBe(4);
    const delta = await client.request('delta');
    expect(delta?.x).toEqual([{ index: 17, old: 0, new: 4 }]);
    const d = await client.request('decode', { pc: 0x10000 });
    expect(d?.text).toBe('addi a7, zero, 4');
    expect(d?.source?.pseudoOf).toBe('li');
    s = await client.request('stepBack');
    expect(s.pc).toBe(0x10000);
    expect(s.x[17]).toBe(0);
    s = await client.request('breakpoint', { op: 'add', pc: 0x10010 });
    expect(s.breakpoints).toEqual([0x10010]);
    const stopped = new Promise<number>((resolve) =>
      client.on('stopped', (e) => resolve(e.snapshot.pc)),
    );
    await client.request('run');
    expect(await stopped).toBe(0x10010);
  });

  test('errors are reported as diagnostics or rejections', async () => {
    const [uiPort, workerPort] = pair();
    new WorkerMain(workerPort);
    const client = new SimClient(uiPort);
    const r = await client.request('assemble', {
      files: [{ name: 'bad.s', text: 'addi a0, a0' }],
    });
    expect(r.program).toBeNull();
    expect(r.diagnostics[0]?.message).toContain('expected an expression');
    await expect(client.request('step')).rejects.toThrow('no program loaded');
  });
});

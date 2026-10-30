/**
 * Teaching aid: the classic five phases of an instruction's execution, filled in with the values
 * of the last executed step. Not a pipeline model: every phase is reported after the fact.
 *
 * Source register values are read from the *current* machine state. When a source register is
 * also the destination that the instruction just overwrote, the pre-step value from the delta is
 * used instead, so `addi a0, a0, 1` shows the old a0 as its source.
 */
import { F_ABI, X_ABI, xRegister } from '@jupitersim/isa';
import type { DecodedView, StepDelta } from '@jupitersim/sim';
import { bitsToF32 } from '@jupitersim/sim';
import { useClient } from '../app/context.ts';
import { useDecoded } from '../hooks/useDecoded.ts';
import { useSimTick } from '../hooks/useSim.ts';
import { formatDouble, formatSingle, hex32, isBoxedSingle } from '../panels/format.ts';

type InstrClass = 'branch' | 'jump' | 'load' | 'store' | 'csr' | 'fp' | 'system' | 'alu';

export function classify(d: DecodedView, delta: StepDelta | null): InstrClass {
  const kinds = new Set(d.operands.map((o) => o.kind));
  const m = d.mnemonic;
  if (kinds.has('boff')) return 'branch';
  if (kinds.has('joff') || m === 'jalr' || m === 'c.jr' || m === 'c.jalr') return 'jump';
  if (kinds.has('csr')) return 'csr';
  if (m === 'ecall' || m === 'ebreak' || m === 'fence' || m === 'fence.i' || m === 'c.ebreak')
    return 'system';
  if (kinds.has('mem') || kinds.has('amem') || /^c\.(l|s|f?l|f?s)w/.test(m)) {
    if (delta && delta.mem.length > 0) return 'store';
    if (/^(s|c\.s|c\.fs|fs|sc\.)/.test(m)) return 'store';
    return 'load';
  }
  if (d.ext === 'F' || d.ext === 'D') return 'fp';
  return 'alu';
}

interface Phase {
  name: string;
  lines: string[];
}

function fText(lo: number, hi: number): string {
  if (isBoxedSingle(hi)) return formatSingle(bitsToF32(lo));
  const dv = new DataView(new ArrayBuffer(8));
  dv.setUint32(0, lo >>> 0, true);
  dv.setUint32(4, hi >>> 0, true);
  return formatDouble(dv.getFloat64(0, true));
}

export function buildPhases(
  d: DecodedView,
  delta: StepDelta,
  x: Int32Array,
  fw: Uint32Array,
): Phase[] {
  const cls = classify(d, delta);
  const phases: Phase[] = [];
  phases.push({
    name: 'Fetch',
    lines: [
      `pc = ${hex32(d.pc)}`,
      `word = ${d.len === 2 ? hex32(d.word & 0xffff) : hex32(d.word)}`,
    ],
  });
  phases.push({
    name: 'Decode',
    lines: [
      `${d.mnemonic} (${d.fmt}-type, ${d.ext})`,
      d.fields.map((f) => `${f.name}=${f.value}`).join('  '),
    ],
  });

  // Read registers: x sources, f sources and the memory base register.
  const changedX = new Map(delta.x.map((c) => [c.index, c.old]));
  const changedF = new Map(delta.f.map((c) => [c.index, c]));
  const reads: string[] = [];
  const xValue = (i: number): string => {
    const old = changedX.get(i);
    const v = old !== undefined ? old : x[i]!;
    return `${X_ABI[i] ?? `x${i}`} = ${hex32(v)} (${v | 0})${old !== undefined ? ' [before write]' : ''}`;
  };
  const fValue = (i: number): string => {
    const c = changedF.get(i);
    const lo = c ? c.oldLo : fw[2 * i]!;
    const hi = c ? c.oldHi : fw[2 * i + 1]!;
    return `${F_ABI[i] ?? `f${i}`} = ${fText(lo, hi)}${c ? ' [before write]' : ''}`;
  };
  for (const op of d.operands) {
    if (op.kind === 'rs1' || op.kind === 'rs2' || op.kind === 'rs3') reads.push(xValue(op.value));
    else if (op.kind === 'fs1' || op.kind === 'fs2' || op.kind === 'fs3')
      reads.push(fValue(op.value));
    else if (op.kind === 'mem' || op.kind === 'amem') {
      const m = /\(([a-z0-9]+)\)/.exec(op.text);
      if (m) {
        const base = xRegister(m[1]!);
        if (base >= 0) reads.push(xValue(base));
      }
    }
  }
  if (cls === 'store') {
    // The stored value comes from rs2 (or fs2); make sure it is listed.
    const rs2 = d.fields.find((f) => f.name === 'rs2');
    if (rs2 && !d.operands.some((o) => o.kind === 'rs2' || o.kind === 'fs2'))
      reads.push(d.ext === 'F' || d.ext === 'D' ? fValue(rs2.value) : xValue(rs2.value));
  }
  phases.push({ name: 'Read registers', lines: reads.length ? reads : ['(no register sources)'] });

  // Execute
  const exec: string[] = [];
  const taken = delta.nextPc !== (delta.pc + d.len) >>> 0;
  const rd = delta.x[0];
  const fd = delta.f[0];
  switch (cls) {
    case 'branch': {
      const target = d.operands.find((o) => o.kind === 'boff');
      exec.push(`condition = ${taken ? 'true' : 'false'}`);
      if (target) exec.push(`target = ${hex32(target.value)}`);
      break;
    }
    case 'jump': {
      exec.push(`target = ${hex32(delta.nextPc)}`);
      exec.push(`link = ${hex32((d.pc + d.len) >>> 0)}`);
      break;
    }
    case 'load':
    case 'store': {
      const m = delta.mem[0];
      const memOp = d.operands.find((o) => o.kind === 'mem' || o.kind === 'amem');
      const base = memOp ? /\(([a-z0-9]+)\)/.exec(memOp.text)?.[1] : undefined;
      const baseIdx = base !== undefined ? xRegister(base) : -1;
      const baseVal = baseIdx >= 0 ? (changedX.get(baseIdx) ?? x[baseIdx]!) : undefined;
      if (memOp && baseVal !== undefined) {
        const addr = (baseVal + memOp.value) | 0;
        exec.push(`address = ${hex32(baseVal)} + ${memOp.value} = ${hex32(addr)}`);
      } else if (m) exec.push(`address = ${hex32(m.addr)}`);
      break;
    }
    case 'csr': {
      const csr = d.operands.find((o) => o.kind === 'csr');
      if (csr) exec.push(`csr = ${csr.text}`);
      const c = delta.csr[0];
      if (c) exec.push(`new csr value = ${hex32(c.new)}`);
      break;
    }
    case 'system':
      exec.push(d.mnemonic === 'ecall' ? `ecall a7 = ${x[17]}` : d.mnemonic);
      break;
    default:
      if (rd) exec.push(`result = ${hex32(rd.new)} (${rd.new | 0})`);
      else if (fd) exec.push(`result = ${fText(fd.newLo, fd.newHi)}`);
      else exec.push('result discarded (rd = zero or no destination)');
  }
  phases.push({ name: 'Execute', lines: exec.length ? exec : ['—'] });

  // Memory
  const mem: string[] = [];
  if (cls === 'store')
    for (const m of delta.mem) mem.push(`mem[${hex32(m.addr)}] ← ${hex32(m.new)}`);
  else if (cls === 'load') {
    if (rd) mem.push(`read → ${hex32(rd.new)}`);
    else if (fd) mem.push(`read → ${fText(fd.newLo, fd.newHi)}`);
    else mem.push('read (value discarded)');
  }
  phases.push({ name: 'Memory', lines: mem.length ? mem : ['(no memory access)'] });

  // Write back
  const wb: string[] = [];
  for (const c of delta.x) wb.push(`${X_ABI[c.index] ?? `x${c.index}`} ← ${hex32(c.new)}`);
  for (const c of delta.f)
    wb.push(`${F_ABI[c.index] ?? `f${c.index}`} ← ${fText(c.newLo, c.newHi)}`);
  wb.push(
    `pc ← ${hex32(delta.nextPc)}${taken && (cls === 'branch' || cls === 'jump') ? ' (taken)' : ''}`,
  );
  phases.push({ name: 'Write back', lines: wb });
  return phases;
}

export function DatapathSteps() {
  const client = useClient();
  useSimTick(client);
  const delta = client.lastDelta;
  const decoded = useDecoded(client, delta ? delta.pc : null);
  if (delta === null)
    return (
      <p className="px-2 py-1 text-muted-foreground text-xs italic">
        Step the program to see the datapath phases.
      </p>
    );
  if (decoded === null)
    return <p className="px-2 py-1 text-muted-foreground text-xs italic">Decoding…</p>;
  const phases = buildPhases(decoded, delta, client.x, client.fw);
  return (
    <ol className="select-text space-y-1 px-2 py-1 text-xs">
      {phases.map((p, i) => (
        <li key={p.name} className="grid grid-cols-[1.2rem_6.5rem_1fr] gap-x-1">
          <span className="text-muted-foreground tabular-nums">{i + 1}.</span>
          <span className="font-medium">{p.name}</span>
          <div className="font-mono text-[11px] leading-4">
            {p.lines.map((l) => (
              <div key={l} className="whitespace-pre-wrap break-all">
                {l}
              </div>
            ))}
          </div>
        </li>
      ))}
      <li className="text-[10px] text-muted-foreground italic">
        Sources show their current values; a source that was also written shows its value before the
        write.
      </li>
    </ol>
  );
}

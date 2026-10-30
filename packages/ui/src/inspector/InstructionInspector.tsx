import { X_ABI, xRegister } from '@jupitersim/isa';
import type { DecodedView, FieldView } from '@jupitersim/sim';
import { bitsToF32 } from '@jupitersim/sim';
import { BookOpen, ChevronLeft, ChevronRight, FileCode } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Separator } from '@/components/ui/separator';
import { Switch } from '@/components/ui/switch';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { SPEC_URL } from '../app/actions.ts';
import { useClient, usePlatform } from '../app/context.ts';
import { useDecoded } from '../hooks/useDecoded.ts';
import { baseName, useProgramRows } from '../hooks/useProgram.ts';
import { useSimTick } from '../hooks/useSim.ts';
import {
  bin32,
  formatDouble,
  formatSingle,
  hex16,
  hex32,
  isBoxedSingle,
} from '../panels/format.ts';
import { useUi } from '../stores/ui.ts';
import { useWorkspace } from '../stores/workspace.ts';
import { DatapathSteps } from './DatapathSteps.tsx';
import { WhatChanged } from './WhatChanged.tsx';

const ROLE_BG: Record<FieldView['role'], string> = {
  opcode: 'bg-field-opcode/40',
  reg: 'bg-field-reg/40',
  imm: 'bg-field-imm/40',
  funct: 'bg-field-funct/40',
  other: 'bg-field-other/40',
};
const ROLE_BORDER: Record<FieldView['role'], string> = {
  opcode: 'border-field-opcode',
  reg: 'border-field-reg',
  imm: 'border-field-imm',
  funct: 'border-field-funct',
  other: 'border-field-other',
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="px-2 pt-2">
      <h3 className="mb-1 font-medium text-muted-foreground text-xs uppercase tracking-wide">
        {title}
      </h3>
      {children}
    </section>
  );
}

/** Bit grid: one cell per bit, grouped by field with a colored background per role. */
function BitGrid({ d }: { d: DecodedView }) {
  const bits = d.len === 2 ? 16 : 32;
  const word = d.len === 2 ? d.word & 0xffff : d.word;
  const fieldAt = (bit: number) => d.fields.find((f) => bit <= f.hi && bit >= f.lo);
  const cells: React.ReactNode[] = [];
  for (let bit = bits - 1; bit >= 0; bit--) {
    const f = fieldAt(bit);
    const isHi = f !== undefined && bit === f.hi;
    const isLo = f !== undefined && bit === f.lo;
    cells.push(
      <div key={bit} className={cn('flex flex-col items-center', isHi && 'ml-px', isLo && 'mr-px')}>
        <span
          className={cn(
            'h-3 text-[8px] text-muted-foreground leading-3',
            bit % 4 !== 0 && bit !== bits - 1 && 'invisible',
          )}
        >
          {bit}
        </span>
        <span
          className={cn(
            'flex h-5 w-full items-center justify-center border-b-2 font-mono text-[11px]',
            f ? ROLE_BG[f.role] : 'bg-muted/40',
            f ? ROLE_BORDER[f.role] : 'border-transparent',
            isHi && 'rounded-l-sm',
            isLo && 'rounded-r-sm',
          )}
        >
          {(word >>> bit) & 1}
        </span>
      </div>,
    );
  }
  return (
    <div className="select-text">
      <div
        className="grid gap-px"
        style={{ gridTemplateColumns: `repeat(${bits}, minmax(0, 1fr))` }}
      >
        {cells}
      </div>
      <div className="mt-1 flex flex-wrap gap-1">
        {d.fields.map((f) => (
          <span
            key={`${f.name}-${f.lo}`}
            className={cn('rounded px-1 font-mono text-[10px]', ROLE_BG[f.role])}
            title={`bits ${f.hi}:${f.lo}`}
          >
            {f.name}
            <span className="text-muted-foreground">
              [{f.hi === f.lo ? f.hi : `${f.hi}:${f.lo}`}]
            </span>
            {' = '}
            {f.value}
          </span>
        ))}
      </div>
    </div>
  );
}

function signExtendInfo(value: number, bits: number): string {
  const mask = bits >= 32 ? 0xffffffff : (1 << bits) - 1;
  const raw = (value & mask) >>> 0;
  return `0x${raw.toString(16)} (${bits} bits) → sign-extend → ${hex32(value)} = ${value | 0}`;
}

const SIGNED_KINDS: Partial<Record<string, number>> = { simm12: 12, mem: 12, boff: 13, joff: 21 };

function OperandRows({ d }: { d: DecodedView }) {
  const client = useClient();
  const written = new Set<string>();
  const read = new Set<string>();
  for (const op of d.operands) {
    if (op.kind === 'rd' || op.kind === 'fd') written.add(op.kind);
    else read.add(op.kind);
  }
  const fRegText = (i: number): string => {
    const lo = client.fw[2 * i]!;
    const hi = client.fw[2 * i + 1]!;
    if (isBoxedSingle(hi)) return formatSingle(bitsToF32(lo));
    return formatDouble(client.f[i]!);
  };
  return (
    <table className="w-full select-text text-xs">
      <tbody>
        {d.operands.map((op) => {
          let value: string;
          let note = '';
          switch (op.kind) {
            case 'rd':
            case 'rs1':
            case 'rs2':
            case 'rs3':
              value = hex32(client.x[op.value]!);
              note = op.kind === 'rd' ? 'written' : 'read';
              break;
            case 'fd':
            case 'fs1':
            case 'fs2':
            case 'fs3':
              value = fRegText(op.value);
              note = op.kind === 'fd' ? 'written' : 'read';
              break;
            case 'mem':
            case 'amem': {
              const m = /\(([a-z0-9]+)\)/.exec(op.text);
              const base = m ? xRegister(m[1]!) : -1;
              const addr = base >= 0 ? (client.x[base]! + op.value) | 0 : op.value;
              value = `addr ${hex32(addr)}`;
              note = base >= 0 ? `${X_ABI[base]} read` : '';
              break;
            }
            case 'boff':
            case 'joff':
              value = hex32(op.value);
              note = 'target';
              break;
            case 'uimm20':
              value = hex32(op.value << 12);
              note = 'shifted';
              break;
            default:
              value = String(op.value);
          }
          return (
            <tr key={op.kind} className="border-b last:border-0">
              <td className="w-14 py-0.5 text-muted-foreground">{op.kind}</td>
              <td className="w-20 py-0.5 font-mono">{op.text}</td>
              <td className="py-0.5 font-mono">{value}</td>
              <td className="py-0.5 text-right text-[10px] text-muted-foreground">{note}</td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

export function InstructionInspector() {
  const client = useClient();
  const platform = usePlatform();
  useSimTick(client);
  const inspectPc = useUi((s) => s.inspectPc);
  const set = useUi((s) => s.set);
  const { pcs, program } = useProgramRows(client);
  const pc = inspectPc ?? client.pc;
  const d = useDecoded(client, program ? pc : null);

  const idx = pcs.indexOf(pc);
  const prev = idx > 0 ? pcs[idx - 1] : undefined;
  const next = idx >= 0 && idx < pcs.length - 1 ? pcs[idx + 1] : undefined;

  const goToSource = () => {
    if (!d?.source) return;
    useWorkspace.getState().jumpTo(d.source.file, d.source.span.line, d.source.span.col);
    set({ view: 'editor' });
  };

  const immediate = d?.operands.find((o) => SIGNED_KINDS[o.kind] !== undefined);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex items-center gap-2 border-b px-2 py-1">
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={prev === undefined}
          onClick={() => set({ inspectPc: prev ?? null })}
          aria-label="Previous instruction"
        >
          <ChevronLeft />
        </Button>
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={next === undefined}
          onClick={() => set({ inspectPc: next ?? null })}
          aria-label="Next instruction"
        >
          <ChevronRight />
        </Button>
        <span className="font-mono text-xs">{program ? hex32(pc) : '—'}</span>
        <div className="ml-auto flex items-center gap-1.5">
          <Label htmlFor="follow-pc" className="text-muted-foreground text-xs">
            Follow pc
          </Label>
          <Switch
            id="follow-pc"
            className="scale-75"
            checked={inspectPc === null}
            onCheckedChange={(on) => set({ inspectPc: on ? null : pc })}
          />
        </div>
      </div>
      <div className="min-h-0 flex-1 overflow-auto pb-2">
        {program === null ? (
          <p className="p-3 text-muted-foreground text-xs">
            Assemble a program to inspect instructions.
          </p>
        ) : d === null ? (
          <p className="p-3 text-muted-foreground text-xs">
            {pcs.includes(pc) ? 'Decoding…' : `No instruction at ${hex32(pc)}.`}
          </p>
        ) : (
          <>
            <div className="select-text px-2 pt-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="font-mono font-semibold text-base">{d.mnemonic}</span>
                <Badge variant="secondary" className="h-4 px-1 text-[10px]">
                  {d.ext}
                </Badge>
                <Badge variant="outline" className="h-4 px-1 text-[10px]">
                  {d.fmt}-type
                </Badge>
                {!d.valid && (
                  <Badge variant="destructive" className="h-4 px-1 text-[10px]">
                    invalid
                  </Badge>
                )}
              </div>
              <div className="mt-1 font-mono text-xs">{d.text}</div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground">
                {hex32(d.pc)}: {d.len === 2 ? hex16(d.word) : hex32(d.word)}
              </div>
              <div className="font-mono text-[10px] text-muted-foreground">
                {bin32(d.word, d.len === 2 ? 16 : 32)}
              </div>
            </div>
            {d.fields.length > 0 && (
              <Section title="Encoding">
                <BitGrid d={d} />
              </Section>
            )}
            {d.operands.length > 0 && (
              <Section title="Operands">
                <OperandRows d={d} />
              </Section>
            )}
            {immediate && (
              <Section title="Immediate">
                <div className="select-text font-mono text-[11px]">
                  {immediate.kind === 'boff' || immediate.kind === 'joff'
                    ? `offset ${signExtendInfo((immediate.value - d.pc) | 0, SIGNED_KINDS[immediate.kind]!)} → pc + offset = ${hex32(immediate.value)}`
                    : signExtendInfo(immediate.value, SIGNED_KINDS[immediate.kind]!)}
                </div>
              </Section>
            )}
            {d.expanded !== null && (
              <Section title="Compressed">
                <div className="select-text text-xs">
                  expands to: <span className="font-mono">{d.expanded}</span>
                </div>
              </Section>
            )}
            <Section title="Description">
              <div className="select-text text-xs">
                <div className="font-medium">{d.doc.name}</div>
                <p className="text-muted-foreground">{d.doc.summary}</p>
                {d.doc.pseudocode && (
                  <pre className="mt-1 whitespace-pre-wrap rounded bg-muted px-1.5 py-1 font-mono text-[11px]">
                    {d.doc.pseudocode}
                  </pre>
                )}
                {d.doc.notes && <p className="mt-1 text-muted-foreground">{d.doc.notes}</p>}
                {d.doc.spec && (
                  <div className="mt-1 flex items-center gap-1 text-muted-foreground">
                    <span>Spec: {d.doc.spec}</span>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <Button
                          variant="ghost"
                          size="icon-xs"
                          onClick={() => platform.app.openExternal(SPEC_URL)}
                          aria-label="Open the RISC-V specification"
                        >
                          <BookOpen />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>Open the RISC-V specification</TooltipContent>
                    </Tooltip>
                  </div>
                )}
              </div>
            </Section>
            {d.source && (
              <Section title="Source">
                <div className="flex items-start gap-1 text-xs">
                  <div className="min-w-0 flex-1 select-text">
                    <div className="text-muted-foreground">
                      {baseName(d.source.file)}:{d.source.span.line}
                      {d.source.pseudoOf && (
                        <Badge variant="outline" className="ml-1 h-4 px-1 text-[10px]">
                          {d.source.pseudoOf}
                        </Badge>
                      )}
                    </div>
                    <pre className="whitespace-pre-wrap font-mono">{d.source.source.trim()}</pre>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        onClick={goToSource}
                        aria-label="Go to source"
                      >
                        <FileCode />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>Go to source</TooltipContent>
                  </Tooltip>
                </div>
              </Section>
            )}
            <Separator className="mt-2" />
            <Section title="Datapath (last step)">
              <DatapathSteps />
            </Section>
            <WhatChanged />
          </>
        )}
      </div>
    </div>
  );
}

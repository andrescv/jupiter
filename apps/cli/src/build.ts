/** Shared assemble+link step for the CLI commands. */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { type AssembleOptions, assemble, type Diagnostic, formatDiagnostic } from '@jupitersim/asm';
import type { Ext } from '@jupitersim/isa';
import { ALL_EXTENSIONS } from '@jupitersim/isa';
import { type LinkOptions, link, type Program, programHasErrors } from '@jupitersim/link';
import type { ParsedArgs } from './args.ts';
import { UsageError } from './args.ts';

export function expandInputs(paths: string[]): string[] {
  const out: string[] = [];
  for (const p of paths) {
    let st: ReturnType<typeof statSync>;
    try {
      st = statSync(p);
    } catch {
      throw new UsageError(`file not found: ${p}`);
    }
    if (st.isDirectory()) {
      for (const f of readdirSync(p).sort()) {
        if (f.endsWith('.s') || f.endsWith('.asm') || f.endsWith('.S')) out.push(join(p, f));
      }
    } else out.push(p);
  }
  if (out.length === 0) throw new UsageError('no RISC-V files passed...');
  return out;
}

export function parseExtensions(spec: string | undefined): Ext[] | undefined {
  if (spec === undefined) return undefined;
  const known = new Map(ALL_EXTENSIONS.map((e) => [e.toLowerCase(), e]));
  const out: Ext[] = [];
  for (const part of spec.split(/[,_]/)) {
    const k = part.trim().toLowerCase();
    if (k === '' || k === 'rv32' || k === 'rv32g' || k === 'g') {
      if (k === 'g' || k === 'rv32g') out.push('I', 'M', 'A', 'F', 'D', 'Zicsr', 'Zifencei');
      continue;
    }
    const e = known.get(k);
    if (e === undefined) throw new UsageError(`unknown extension '${part}'`);
    out.push(e);
  }
  return out;
}

export function buildOptions(args: ParsedArgs): { asm: AssembleOptions; link: LinkOptions } {
  const asm: AssembleOptions = {
    bare: args.flags.has('bare'),
    strict: args.flags.has('extrict'),
    rvc: args.flags.has('rvc'),
    resolveInclude: (name, from) => {
      try {
        return readFileSync(resolve(dirname(from), name), 'utf8');
      } catch {
        return undefined;
      }
    },
  };
  const exts = parseExtensions(args.flags.get('isa') as string | undefined);
  if (exts) asm.extensions = exts;
  const start = args.flags.get('start');
  if (typeof start === 'string') asm.entry = start;
  const link: LinkOptions = {};
  if (typeof start === 'string') link.entry = start;
  const layout = args.flags.get('layout');
  if (layout === 'standard' || layout === 'jupiter') link.layout = layout;
  else if (layout !== undefined) throw new UsageError(`unknown layout '${layout}'`);
  return { asm, link };
}

export function printDiagnostics(diags: Diagnostic[], sources: Map<string, string>): void {
  for (const d of diags) {
    const src = sources.get(d.span.file);
    const line = src?.split('\n')[d.span.line - 1];
    process.stderr.write(`${formatDiagnostic(d, line)}\n`);
  }
}

export interface Built {
  program: Program;
  sources: Map<string, string>;
}

/** Assemble and link; returns null (after printing diagnostics) on errors. */
export function build(files: string[], args: ParsedArgs): Built | null {
  const { asm, link: linkOpts } = buildOptions(args);
  const sources = new Map<string, string>();
  const objs = files.map((f) => {
    const text = readFileSync(f, 'utf8');
    sources.set(f, text);
    return assemble({ name: f, text }, asm);
  });
  const program = link(objs, linkOpts);
  printDiagnostics(program.diagnostics, sources);
  if (programHasErrors(program)) return null;
  return { program, sources };
}

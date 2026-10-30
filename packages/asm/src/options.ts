import type { Ext } from '@jupitersim/isa';
import { ALL_EXTENSIONS } from '@jupitersim/isa';

export interface AssembleOptions {
  /** Pseudo-instructions are errors (`--bare`). */
  bare?: boolean;
  /** Lossy conversions and wrapping immediates are errors instead of warnings (`--extrict`). */
  strict?: boolean;
  /** Emit compressed instructions when possible (`.option rvc` also toggles this). */
  rvc?: boolean;
  /** Enabled extensions (default: all). `I` is always enabled. */
  extensions?: readonly Ext[];
  /** Entry symbol used to flag `hasEntry` (default `__start`). */
  entry?: string;
  /** Resolve `.include "name"` to source text, or undefined if not found. */
  resolveInclude?: (name: string, fromFile: string) => string | undefined;
}

export interface ResolvedOptions {
  bare: boolean;
  strict: boolean;
  rvc: boolean;
  extensions: ReadonlySet<Ext>;
  entry: string;
  resolveInclude: ((name: string, fromFile: string) => string | undefined) | undefined;
}

export function resolveOptions(o: AssembleOptions = {}): ResolvedOptions {
  const exts = new Set<Ext>(o.extensions ?? ALL_EXTENSIONS);
  exts.add('I');
  return {
    bare: o.bare ?? false,
    strict: o.strict ?? false,
    rvc: o.rvc ?? false,
    extensions: exts,
    entry: o.entry ?? '__start',
    resolveInclude: o.resolveInclude,
  };
}

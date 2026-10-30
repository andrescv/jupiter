/** Debounced assembler-backed linting: runs `assemble` on the buffer and maps its diagnostics. */
import { type Diagnostic, linter } from '@codemirror/lint';
import type { Extension, Text } from '@codemirror/state';
import { type Diagnostic as AsmDiagnostic, type AssembleOptions, assemble } from '@jupitersim/asm';
import { useSettings } from '../stores/settings.ts';

export function assembleOptionsFromSettings(): AssembleOptions {
  const s = useSettings.getState().settings;
  return { bare: !s.permitPseudos, strict: s.strictWarnings, rvc: s.rvc, entry: s.startLabel };
}

/** Map assembler diagnostics for `file` onto document offsets. */
export function toCmDiagnostics(doc: Text, file: string, diags: AsmDiagnostic[]): Diagnostic[] {
  const out: Diagnostic[] = [];
  for (const d of diags) {
    if (d.span.file !== file) continue;
    const lineNo = Math.min(Math.max(d.span.line, 1), doc.lines);
    const line = doc.line(lineNo);
    const from = Math.min(line.from + Math.max(d.span.col - 1, 0), line.to);
    const endCol = d.span.endCol ?? d.span.col + 1;
    const to = Math.min(Math.max(line.from + endCol - 1, from), line.to);
    out.push({
      from,
      to: to === from && line.to > from ? from + 1 : to,
      severity: d.severity,
      message: d.hint ? `${d.message}\n${d.hint}` : d.message,
      source: 'assembler',
    });
  }
  return out;
}

export function riscvLinter(file: string): Extension {
  return linter(
    (view) => {
      const text = view.state.doc.toString();
      if (text.trim() === '') return [];
      try {
        const obj = assemble({ name: file, text }, assembleOptionsFromSettings());
        return toCmDiagnostics(view.state.doc, file, obj.diagnostics);
      } catch {
        return [];
      }
    },
    { delay: 250 },
  );
}

/** Diagnostics with source spans, formatted like Jupiter 3 (`file:line:col` plus a caret line). */

export type Severity = 'error' | 'warning';

export interface Span {
  file: string;
  /** 1-based line. */
  line: number;
  /** 1-based column. */
  col: number;
  /** Exclusive end column on the same line (defaults to col + 1). */
  endCol?: number;
}

export interface Diagnostic {
  severity: Severity;
  message: string;
  span: Span;
  hint?: string;
}

export class DiagnosticSink {
  readonly items: Diagnostic[] = [];

  error(span: Span, message: string, hint?: string): void {
    const d: Diagnostic = { severity: 'error', message, span };
    if (hint !== undefined) d.hint = hint;
    this.items.push(d);
  }

  warning(span: Span, message: string, hint?: string): void {
    const d: Diagnostic = { severity: 'warning', message, span };
    if (hint !== undefined) d.hint = hint;
    this.items.push(d);
  }

  get hasErrors(): boolean {
    return this.items.some((d) => d.severity === 'error');
  }
}

/** Render one diagnostic with its source line and a caret underline. */
export function formatDiagnostic(d: Diagnostic, sourceLine?: string): string {
  const tag = d.severity === 'error' ? 'ERROR' : 'WARNING';
  let out = `[${tag}] ${d.span.file}:${d.span.line}:${d.span.col}: ${d.message}`;
  if (sourceLine !== undefined) {
    const width = Math.max(1, (d.span.endCol ?? d.span.col + 1) - d.span.col);
    out += `\n  ${sourceLine}\n  ${' '.repeat(Math.max(0, d.span.col - 1))}${'^'.repeat(width)}`;
  }
  if (d.hint !== undefined) out += `\n  hint: ${d.hint}`;
  return out;
}

/** Thrown internally to abort a statement after an error has been recorded. */
export class StatementError extends Error {
  constructor() {
    super('statement error');
    this.name = 'StatementError';
  }
}

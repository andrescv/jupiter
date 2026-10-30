/** Host services the simulator needs for ecalls. Implemented by the worker, the CLI and tests. */

export interface HostFS {
  /** Open a file; returns a host handle (>= 0) or -1. */
  open(path: string, flags: number): number;
  /** Read up to n bytes; returns the bytes read (possibly empty at EOF) or null on error. */
  read(handle: number, n: number): Uint8Array | null;
  /** Write bytes; returns the count written or -1. */
  write(handle: number, data: Uint8Array): number;
  /** Seek; returns the new position or -1. */
  seek(handle: number, offset: number, whence: number): number;
  close(handle: number): void;
}

export interface SimulatorHost {
  stdout(text: string): void;
  stderr(text: string): void;
  /**
   * Read one line of input without the trailing newline. Return undefined when input is not
   * available synchronously; the simulator then suspends and the host later calls
   * `Session.deliverInput(line)`.
   */
  readLine(): string | undefined;
  /** Read one character (as a code point). Same suspension protocol as `readLine`. */
  readChar(): number | undefined;
  /** Sleep for ms. Return true if the host slept synchronously, false to suspend instead. */
  sleep(ms: number): boolean;
  /** Current time in ms since the epoch. */
  now(): number;
  cwd(): string;
  fs?: HostFS | undefined;
  warn(message: string): void;
}

/** A host that buffers output, answers from scripted input, and never blocks. Useful for tests. */
export class ScriptedHost implements SimulatorHost {
  out = '';
  err = '';
  warnings: string[] = [];
  private lines: string[];
  private chars: number[] = [];

  constructor(
    input: string[] = [],
    readonly fs?: HostFS,
  ) {
    this.lines = [...input];
  }

  stdout(text: string): void {
    this.out += text;
  }
  stderr(text: string): void {
    this.err += text;
  }
  readLine(): string | undefined {
    return this.lines.shift();
  }
  readChar(): number | undefined {
    if (this.chars.length === 0) {
      const l = this.lines.shift();
      if (l === undefined) return undefined;
      this.chars = [...(l + '\n')].map((c) => c.codePointAt(0)!);
    }
    return this.chars.shift();
  }
  sleep(): boolean {
    return true;
  }
  now(): number {
    return Date.now();
  }
  cwd(): string {
    return '/';
  }
  warn(message: string): void {
    this.warnings.push(message);
  }
}

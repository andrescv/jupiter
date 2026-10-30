/** Host services backed by Bun/Node: synchronous stdin, stdout and the real file system. */
import { closeSync, fstatSync, openSync, readSync, writeSync } from 'node:fs';
import {
  type HostFS,
  O_APPEND,
  O_CREAT,
  O_RDONLY,
  O_RDWR,
  O_TRUNC,
  O_WRONLY,
  SEEK_CUR,
  SEEK_END,
  SEEK_SET,
  type SimulatorHost,
} from '@jupitersim/sim';

const decoder = new TextDecoder();

/** Blocking line reader on fd 0 (works under Bun and Node). */
export class StdinReader {
  private buf: number[] = [];
  private eof = false;

  private fill(): boolean {
    if (this.eof) return false;
    const chunk = new Uint8Array(4096);
    let n = 0;
    try {
      n = readSync(0, chunk, 0, chunk.length, null);
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === 'EAGAIN') return this.fill();
      if (code === 'EOF') n = 0;
      else throw err;
    }
    if (n === 0) {
      this.eof = true;
      return false;
    }
    for (let i = 0; i < n; i++) this.buf.push(chunk[i]!);
    return true;
  }

  readLine(): string | null {
    for (;;) {
      const nl = this.buf.indexOf(10);
      if (nl !== -1) {
        const bytes = Uint8Array.from(this.buf.splice(0, nl + 1));
        let line = decoder.decode(bytes.subarray(0, nl));
        if (line.endsWith('\r')) line = line.slice(0, -1);
        return line;
      }
      if (!this.fill()) {
        if (this.buf.length === 0) return null;
        const bytes = Uint8Array.from(this.buf.splice(0));
        return decoder.decode(bytes);
      }
    }
  }

  readByte(): number | null {
    if (this.buf.length === 0 && !this.fill()) return null;
    return this.buf.shift()!;
  }
}

class NodeFS implements HostFS {
  private positions = new Map<number, number>();

  open(path: string, flags: number): number {
    let mode: string;
    if (flags & O_RDWR)
      mode = flags & O_CREAT ? (flags & O_TRUNC ? 'w+' : flags & O_APPEND ? 'a+' : 'r+') : 'r+';
    else if (flags & O_WRONLY)
      mode = flags & O_APPEND ? 'a' : flags & O_TRUNC || flags & O_CREAT ? 'w' : 'r+';
    else if (flags & O_RDONLY) mode = 'r';
    else return -1;
    if (flags & O_EXCL_BIT) mode += 'x';
    try {
      const h = openSync(path, mode);
      this.positions.set(h, flags & O_APPEND ? fstatSync(h).size : 0);
      return h;
    } catch {
      return -1;
    }
  }

  read(handle: number, n: number): Uint8Array | null {
    try {
      const buf = new Uint8Array(n);
      const pos = this.positions.get(handle) ?? 0;
      const got = readSync(handle, buf, 0, n, pos);
      this.positions.set(handle, pos + got);
      return buf.subarray(0, got);
    } catch {
      return null;
    }
  }

  write(handle: number, data: Uint8Array): number {
    try {
      const pos = this.positions.get(handle) ?? 0;
      const n = writeSync(handle, data, 0, data.length, pos);
      this.positions.set(handle, pos + n);
      return n;
    } catch {
      return -1;
    }
  }

  seek(handle: number, offset: number, whence: number): number {
    const pos = this.positions.get(handle);
    if (pos === undefined) return -1;
    let next: number;
    if (whence === SEEK_SET) next = offset;
    else if (whence === SEEK_CUR) next = pos + offset;
    else if (whence === SEEK_END) next = fstatSync(handle).size + offset;
    else return -1;
    if (next < 0) return -1;
    this.positions.set(handle, next);
    return next;
  }

  close(handle: number): void {
    try {
      closeSync(handle);
    } catch {
      /* ignore */
    }
    this.positions.delete(handle);
  }
}

const O_EXCL_BIT = 0b1000000;

export class CliHost implements SimulatorHost {
  readonly stdin = new StdinReader();
  readonly fs = new NodeFS();

  stdout(text: string): void {
    writeSync(1, text);
  }
  stderr(text: string): void {
    writeSync(2, text);
  }
  readLine(): string | undefined {
    return this.stdin.readLine() ?? '';
  }
  readChar(): number | undefined {
    const b = this.stdin.readByte();
    return b === null ? 0 : b;
  }
  sleep(ms: number): boolean {
    if (ms > 0) Bun.sleepSync(ms);
    return true;
  }
  now(): number {
    return Date.now();
  }
  cwd(): string {
    return process.cwd();
  }
  warn(message: string): void {
    writeSync(2, `warning: ${message}\n`);
  }
}

/** Environment calls: call number in a7, arguments in a0.., results in a0 (a1 for `time`). */
import { javaFloatToString, parseJavaFloat, parseJavaInt, toBin32, toHex8 } from './format.ts';
import type { SimulatorHost } from './host.ts';
import type { Machine } from './machine.ts';
import { STOP_HALT, STOP_NEED_INPUT, STOP_SLEEP } from './traps.ts';
import { VirtualFS } from './vfs.ts';

export const ECALL = {
  PRINT_INT: 1,
  PRINT_FLOAT: 2,
  PRINT_STRING: 4,
  READ_INT: 5,
  READ_FLOAT: 6,
  READ_STRING: 8,
  SBRK: 9,
  EXIT: 10,
  PRINT_CHAR: 11,
  READ_CHAR: 12,
  OPEN: 13,
  READ: 14,
  WRITE: 15,
  CLOSE: 16,
  EXIT2: 17,
  LSEEK: 18,
  SLEEP: 19,
  CWD: 20,
  TIME: 21,
  PRINT_HEX: 22,
  PRINT_BIN: 23,
  PRINT_USGN: 24,
  SET_SEED: 25,
  RAND_INT: 26,
  RAND_INT_RNG: 27,
  RAND_FLOAT: 28,
} as const;

export const ECALL_NAMES: ReadonlyMap<number, string> = new Map(
  Object.entries(ECALL).map(([k, v]) => [v, k.toLowerCase()]),
);

const A0 = 10;
const A1 = 11;
const A2 = 12;
const A7 = 17;
const FA0 = 10;

/** Mulberry32: small seedable PRNG so programs reproduce across runs. */
export class Rng {
  private s = 0;
  constructor(seed = 0x2545f491) {
    this.seed(seed);
  }
  seed(v: number): void {
    this.s = v >>> 0;
  }
  nextU32(): number {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  }
  nextInt(): number {
    return this.nextU32() | 0;
  }
  /** Uniform in [0, n). */
  nextBounded(n: number): number {
    return Math.floor((this.nextU32() / 4294967296) * n);
  }
  nextFloat(): number {
    return this.nextU32() / 4294967296;
  }
}

export class EcallHandler {
  readonly vfs: VirtualFS;
  readonly rng = new Rng();
  /** Program break (heap pointer). */
  heap = 0;
  exitCode = 0;
  /** Set while waiting for input: the ecall is re-executed after `deliver`. */
  pendingInput: 'line' | 'char' | null = null;
  private pendingLine: string | null = null;
  private pendingChar: number | null = null;
  /** True once the program has printed something (used for CLI spacing like Jupiter 3). */
  printed = false;

  constructor(
    private readonly m: Machine,
    public host: SimulatorHost,
  ) {
    this.vfs = new VirtualFS(host.fs);
  }

  reset(heapStart: number): void {
    this.heap = heapStart;
    this.exitCode = 0;
    this.pendingInput = null;
    this.pendingLine = null;
    this.pendingChar = null;
    this.printed = false;
    this.vfs.reset();
  }

  /** Host supplies the awaited input; the suspended ecall re-runs on the next step. */
  deliverInput(text: string): void {
    if (this.pendingInput === 'char') {
      this.pendingChar = text.length === 0 ? 10 : text.codePointAt(0)!;
    } else {
      this.pendingLine = text;
    }
    this.pendingInput = null;
  }

  private readLine(): string | null {
    if (this.pendingLine !== null) {
      const l = this.pendingLine;
      this.pendingLine = null;
      return l;
    }
    const l = this.host.readLine();
    if (l === undefined) {
      this.pendingInput = 'line';
      this.m.stop = STOP_NEED_INPUT;
      return null;
    }
    return l;
  }

  private readChar(): number | null {
    if (this.pendingChar !== null) {
      const c = this.pendingChar;
      this.pendingChar = null;
      return c;
    }
    const c = this.host.readChar();
    if (c === undefined) {
      this.pendingInput = 'char';
      this.m.stop = STOP_NEED_INPUT;
      return null;
    }
    return c;
  }

  private readCString(addr: number, max = 1 << 20): string {
    let s = '';
    let a = addr;
    for (let i = 0; i < max; i++) {
      const c = this.m.mem.loadByteU(a);
      if (this.m.stop !== 0) return s;
      if (c === 0) break;
      s += String.fromCharCode(c);
      a = (a + 1) | 0;
    }
    return s;
  }

  private print(text: string): void {
    this.printed = true;
    this.host.stdout(text);
  }

  handle(): void {
    const m = this.m;
    const x = m.x;
    const code = x[A7]!;
    switch (code) {
      case ECALL.PRINT_INT:
        this.print(String(x[A0]));
        break;
      case ECALL.PRINT_FLOAT:
        this.print(javaFloatToString(m.getF32(FA0)));
        break;
      case ECALL.PRINT_STRING:
        this.print(this.readCString(x[A0]!));
        break;
      case ECALL.READ_INT: {
        const line = this.readLine();
        if (line === null) return;
        const v = parseJavaInt(line);
        if (v === null) {
          m.runtimeError('ecall: the input is not a valid integer');
          return;
        }
        m.setX(A0, v);
        break;
      }
      case ECALL.READ_FLOAT: {
        const line = this.readLine();
        if (line === null) return;
        const v = parseJavaFloat(line);
        if (v === null) {
          m.runtimeError('ecall: the input is not a valid float');
          return;
        }
        m.setF32(FA0, v);
        break;
      }
      case ECALL.READ_STRING: {
        const line = this.readLine();
        if (line === null) return;
        let buf = x[A0]!;
        const length = Math.max(x[A1]! - 1, 0);
        const n = Math.min(length, line.length);
        for (let i = 0; i < n; i++) {
          m.mem.storeByte(buf, line.charCodeAt(i) & 0xff);
          buf = (buf + 1) | 0;
        }
        m.mem.storeByte(buf, 0);
        break;
      }
      case ECALL.SBRK: {
        const n = x[A0]!;
        if (n < 0) {
          m.runtimeError('ecall: number of bytes should be >= 0');
          return;
        }
        const old = this.heap;
        if (m.journal !== null) m.journal.heap(old);
        this.heap = (old + n + 3) & ~3;
        m.setX(A0, old);
        break;
      }
      case ECALL.EXIT:
        this.exitCode = 0;
        m.stop = STOP_HALT;
        break;
      case ECALL.PRINT_CHAR:
        this.print(String.fromCodePoint(x[A0]! & 0x1fffff));
        break;
      case ECALL.READ_CHAR: {
        const c = this.readChar();
        if (c === null) return;
        m.setX(A0, c);
        break;
      }
      case ECALL.OPEN: {
        const path = this.readCString(x[A0]!);
        m.setX(A0, this.vfs.open(path, x[A1]!));
        break;
      }
      case ECALL.READ: {
        const fd = x[A0]!;
        let buf = x[A1]!;
        const n = x[A2]!;
        if (n <= 0) {
          m.runtimeError('ecall: number of bytes should be > 0');
          return;
        }
        let data: Uint8Array | null;
        if (fd === 0) {
          const line = this.readLine();
          if (line === null) return;
          data = new TextEncoder().encode(`${line}\n`).subarray(0, n);
        } else {
          data = this.vfs.read(fd, n);
        }
        if (data === null) {
          m.setX(A0, -1);
          break;
        }
        for (let i = 0; i < data.length; i++) {
          m.mem.storeByte(buf, data[i]!);
          buf = (buf + 1) | 0;
        }
        m.setX(A0, data.length);
        break;
      }
      case ECALL.WRITE: {
        const fd = x[A0]!;
        const buf = x[A1]!;
        const n = x[A2]!;
        if (n <= 0) {
          m.runtimeError('ecall: number of bytes should be > 0');
          return;
        }
        if (fd === 1 || fd === 2) {
          // Stops at NUL like Jupiter 3.
          let s = '';
          for (let i = 0; i < n; i++) {
            const c = m.mem.loadByteU((buf + i) | 0);
            if (c === 0) break;
            s += String.fromCharCode(c);
          }
          if (fd === 1) this.print(s);
          else this.host.stderr(s);
          m.setX(A0, s.length);
          break;
        }
        const data = m.mem.read(buf, n);
        m.setX(A0, this.vfs.write(fd, data));
        break;
      }
      case ECALL.CLOSE:
        m.setX(A0, this.vfs.close(x[A0]!));
        break;
      case ECALL.EXIT2:
        this.exitCode = x[A0]!;
        m.stop = STOP_HALT;
        break;
      case ECALL.LSEEK:
        m.setX(A0, this.vfs.lseek(x[A0]!, x[A1]!, x[A2]!));
        break;
      case ECALL.SLEEP: {
        const ms = x[A0]!;
        if (ms < 0) {
          m.runtimeError('ecall: milliseconds should be >= 0');
          return;
        }
        if (!this.host.sleep(ms)) m.stop = STOP_SLEEP;
        break;
      }
      case ECALL.CWD: {
        const path = this.host.cwd();
        let buf = x[A0]!;
        for (let i = 0; i < path.length; i++) {
          m.mem.storeByte(buf, path.charCodeAt(i) & 0xff);
          buf = (buf + 1) | 0;
        }
        m.mem.storeByte(buf, 0);
        break;
      }
      case ECALL.TIME: {
        const t = this.host.now();
        m.setX(A1, Math.floor(t / 4294967296) | 0);
        m.setX(A0, t | 0);
        break;
      }
      case ECALL.PRINT_HEX:
        this.print(toHex8(x[A0]!));
        break;
      case ECALL.PRINT_BIN:
        this.print(toBin32(x[A0]!));
        break;
      case ECALL.PRINT_USGN:
        this.print(String(x[A0]! >>> 0));
        break;
      case ECALL.SET_SEED:
        this.rng.seed(x[A0]!);
        break;
      case ECALL.RAND_INT:
        m.setX(A0, this.rng.nextInt());
        break;
      case ECALL.RAND_INT_RNG: {
        const min = x[A0]!;
        const max = x[A1]!;
        const range = (max - min + 1) | 0;
        m.setX(A0, range <= 0 ? min : (min + this.rng.nextBounded(range)) | 0);
        break;
      }
      case ECALL.RAND_FLOAT:
        m.setF32(FA0, Math.fround(this.rng.nextFloat()));
        break;
      default:
        m.runtimeError(`invalid ecall code: ${code}`);
    }
  }
}

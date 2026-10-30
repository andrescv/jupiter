/** Interactive debugger REPL with the Jupiter 3 command set. */
import { F_ABI, toHex32, X_ABI } from '@jupitersim/isa';
import {
  bitsToF32,
  decodeAt,
  type Session,
  STOP_BREAKPOINT,
  STOP_BUDGET,
  STOP_EBREAK,
  STOP_HALT,
  STOP_NONE,
  STOP_TRAP,
} from '@jupitersim/sim';
import type { Built } from '../build.ts';
import type { CliHost } from '../host.ts';
import { finish } from './run.ts';

const HELP = `commands:
  help, ?            show this help
  exit, quit, q      exit the debugger
  step, s [n]        execute n instructions (default 1)
  backstep, b [n]    undo n instructions
  continue, c        run until a breakpoint, ebreak or exit
  reset              reset the program
  break <addr|sym>   set a breakpoint
  delete <addr|sym>  remove a breakpoint
  clear              remove all breakpoints
  list               list breakpoints
  rvi                show integer registers
  rvf                show floating-point registers
  memory [addr] [n]  show n rows of memory (default: sp, 12 rows)
  globals, locals    show symbols
  pc                 show the current instruction
`;

export class Debugger {
  private memAddr: number;

  constructor(
    private readonly session: Session,
    private readonly built: Built,
    private readonly host: CliHost,
  ) {
    this.memAddr = session.m.x[2]! - 4 * 12;
  }

  private print(s: string): void {
    this.host.stdout(s);
  }

  private showPc(): void {
    const d = decodeAt(this.session, this.session.m.pc, this.built.program);
    const src = d?.source ? `    # ${d.source.source}` : '';
    this.print(`${toHex32(this.session.m.pc)}  ${d?.text ?? '<invalid>'}${src}\n`);
  }

  private symbol(name: string): number | null {
    const p = this.built.program;
    if (/^(0x)?[0-9a-fA-F]+$/.test(name) && /^0x/i.test(name)) return Number.parseInt(name, 16);
    if (/^\d+$/.test(name)) return Number.parseInt(name, 10);
    const g = p.symbols.globals.get(name);
    if (g !== undefined) return g;
    for (const loc of p.symbols.locals.values()) {
      const v = loc.get(name);
      if (v !== undefined) return v;
    }
    return null;
  }

  private report(r: number): boolean {
    const s = this.session;
    if (r === STOP_HALT || r === STOP_TRAP) {
      finish(s, r, this.host);
      return true;
    }
    if (r === STOP_BREAKPOINT) this.print('breakpoint hit\n');
    else if (r === STOP_EBREAK) this.print('ebreak\n');
    this.showPc();
    return false;
  }

  /** Returns the process exit code. */
  repl(): number {
    const s = this.session;
    this.print('Jupiter debugger. Type help for a list of commands.\n');
    this.showPc();
    for (;;) {
      this.print('> ');
      const line = this.host.stdin.readLine();
      if (line === null) return 0;
      const [cmd = '', ...rest] = line.trim().split(/\s+/);
      switch (cmd) {
        case '':
          break;
        case 'help':
        case '?':
          this.print(HELP);
          break;
        case 'exit':
        case 'quit':
        case 'q':
          return 0;
        case 'step':
        case 's': {
          const n = rest[0] ? Number.parseInt(rest[0], 10) : 1;
          let r = STOP_NONE as number;
          for (let i = 0; i < n; i++) {
            r = s.step();
            if (r !== STOP_NONE) break;
          }
          if (this.report(r)) return s.exitCode;
          break;
        }
        case 'backstep':
        case 'b': {
          const n = rest[0] ? Number.parseInt(rest[0], 10) : 1;
          let done = 0;
          for (let i = 0; i < n; i++) if (s.stepBack()) done++;
          if (done === 0) this.print('nothing to undo\n');
          this.showPc();
          break;
        }
        case 'continue':
        case 'c': {
          let r = s.run(1_000_000);
          while (r === STOP_BUDGET) r = s.run(1_000_000);
          if (this.report(r)) return s.exitCode;
          break;
        }
        case 'reset':
          s.reset();
          this.showPc();
          break;
        case 'break': {
          const a = rest[0] ? this.symbol(rest[0]) : null;
          if (a === null) this.print('usage: break <address|label>\n');
          else if (!s.breakpoints.add(a)) this.print(`cannot set a breakpoint at ${toHex32(a)}\n`);
          break;
        }
        case 'delete': {
          const a = rest[0] ? this.symbol(rest[0]) : null;
          if (a === null) this.print('usage: delete <address|label>\n');
          else s.breakpoints.remove(a);
          break;
        }
        case 'clear':
          s.breakpoints.clear();
          break;
        case 'list':
          for (const b of s.breakpoints.list()) this.print(`${toHex32(b)}\n`);
          break;
        case 'rvi':
          for (let i = 0; i < 32; i++) {
            const v = s.m.x[i]!;
            this.print(`${`x${i}`.padEnd(4)} ${X_ABI[i]!.padEnd(5)} ${toHex32(v)}  ${v}\n`);
          }
          this.print(`pc        ${toHex32(s.m.pc)}\n`);
          break;
        case 'rvf':
          for (let i = 0; i < 32; i++) {
            this.print(
              `${`f${i}`.padEnd(4)} ${F_ABI[i]!.padEnd(5)} ${toHex32(s.m.getF32Bits(i))}  ${bitsToF32(s.m.getF32Bits(i))}  (d: ${s.m.f[i]})\n`,
            );
          }
          break;
        case 'memory': {
          if (rest[0]) {
            const a = this.symbol(rest[0]);
            if (a !== null) this.memAddr = a & ~3;
          }
          const rows = rest[1] ? Number.parseInt(rest[1], 10) : 12;
          for (let r = 0; r < rows; r++) {
            const addr = (this.memAddr + r * 4) | 0;
            const bytes = s.m.mem.read(addr, 4);
            this.print(
              `${toHex32(addr)}  ${[...bytes].map((b) => b.toString(16).padStart(2, '0')).join(' ')}  ${toHex32(s.m.mem.peekWord(addr))}\n`,
            );
          }
          break;
        }
        case 'globals':
          for (const [n, a] of this.built.program.symbols.globals)
            this.print(`${n.padEnd(24)} ${toHex32(a)}\n`);
          break;
        case 'locals':
          for (const [f, loc] of this.built.program.symbols.locals) {
            this.print(`${f}:\n`);
            for (const [n, a] of loc) this.print(`  ${n.padEnd(22)} ${toHex32(a)}\n`);
          }
          break;
        case 'pc':
          this.showPc();
          break;
        default:
          this.print(`unknown command '${cmd}' (type help)\n`);
      }
    }
  }
}

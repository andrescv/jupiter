<p align="center">
  <a href="https://github.com/andrescv/jupiter/">
    <img src="./.github/jupiter.png" alt="Jupiter" width="400">
  </a>
</p>

<p align="center">
  <a href="https://github.com/andrescv/jupiter/blob/main/LICENSE">
    <img src="https://img.shields.io/badge/License-GPL%20v3-blue.svg" alt="License: GPL v3">
  </a>
  <a href="https://github.com/andrescv/jupiter/actions/workflows/ci.yml">
    <img src="https://github.com/andrescv/jupiter/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI">
  </a>
  <a href="https://github.com/andrescv/jupiter/releases">
    <img src="https://img.shields.io/github/downloads/andrescv/jupiter/total.svg" alt="Downloads">
  </a>
</p>

> **Note**: this is Jupiter 4, a rewrite in TypeScript. The previous Java/JavaFX version (3.x) and its releases live on the [`java`](https://github.com/andrescv/jupiter/tree/java) branch.

**Jupiter** is an open source, education-oriented RISC-V assembler and runtime simulator. It simulates RV32 with the `I`, `M`, `A`, `F`, `D`, `Zicsr`, `Zifencei`, `C`, `Zba`, `Zbb` and `Zbs` extensions, and was built to be used in courses such as _Computer Architecture_, _Compilers_ and _Assembly Programming_.

It ships as a desktop app (macOS, Windows, Linux), a web app that runs entirely in the browser, and a single-file command line tool.

## Features

- **Fast core.** The assembler, linker and simulator are pure TypeScript with no native dependencies; the same core powers the desktop app, the web app and the CLI.
- **Desktop app.** An Electron app with a CodeMirror editor, file tree, native menus, `.s`/`.asm` file associations and update checks.
- **Web app.** The same UI served from GitHub Pages at <https://andrescv.github.io/jupiter/>, with the simulator running in a Web Worker. Nothing is uploaded.
- **CLI.** A standalone binary (no runtime to install) that assembles, runs, dumps, disassembles, tests directories of programs and debugs interactively.
- **Step and back-step.** Execute one instruction at a time, run to a breakpoint, and step backwards through a configurable history to see exactly what changed.
- **Cache simulator.** A configurable data cache (associativity, block size, number of blocks, LRU/FIFO/random) with hit/miss statistics.
- **Instruction inspector.** Encoding fields, pseudo-instruction expansion, the registers and memory each instruction reads and writes, and the datapath steps it takes.
- **Multi-file programs.** Assemble and link several files at once; mark the entry point with a global label.
- **Clear diagnostics.** Errors and warnings point at the file, line and column, both in the editor and on the command line.

## Install

| Platform | Package | Notes |
| --- | --- | --- |
| macOS (Apple Silicon and Intel) | `jupiter-<version>-mac-<arch>.dmg` or `.zip` | See the note on unsigned builds below. |
| Windows (x64 and arm64) | `jupiter-<version>-win-<arch>.exe` (NSIS installer) | Per-user install; the install directory can be changed. |
| Linux (x64) | `jupiter-<version>-linux-x64.AppImage` or `.deb` | `chmod +x` the AppImage, or `sudo dpkg -i` the deb. |
| Web | <https://andrescv.github.io/jupiter/> | Works offline after the first load; files stay in the browser. |
| CLI (macOS, Linux) | `curl -fsSL https://raw.githubusercontent.com/andrescv/jupiter/main/scripts/install.sh \| sh` | Installs `jupiter` into `~/.local/bin` (override with `JUPITER_INSTALL`). |
| CLI (Windows) | `jupiter-windows-x64.exe` | Download from the [releases](https://github.com/andrescv/jupiter/releases) page. |

All packages are on the [releases](https://github.com/andrescv/jupiter/releases) page.

### macOS: "Jupiter is damaged and can't be opened"

Releases are not notarized with an Apple Developer certificate yet, so Gatekeeper refuses to open the app after download. Remove the quarantine attribute once and it opens normally:

```sh
xattr -d com.apple.quarantine /Applications/Jupiter.app
```

## Command line

```text
Jupiter RISC-V Assembler & Runtime Simulator

usage: jupiter [command] [options] <files or directories...>

commands:
  run      assemble, link and run (default)
  asm      assemble and link only (use --dump-code/--dump-data)
  disasm   disassemble hex words or a binary file
  test     run every .s file in a directory and report pass/fail
  debug    run with the interactive debugger (same as -g)

options:
  -h, --help             show this help and exit
  -v, --version          show the version and exit
  -l, --license          show the license and exit
  -b, --bare             bare machine mode (pseudo-instructions are errors)
  -s, --self             allow self-modifying code
  -e, --extrict          strict mode: lossy conversions are errors (alias: --strict)
  -g, --debug            start the interactive debugger
      --start <label>    entry point label (default: __start)
      --hist <n>         back-step history size (default: 2000)
  -c, --cache            enable the cache simulator
      --assoc <n>        cache associativity (default: 1)
      --block-size <n>   cache block size in bytes (default: 16)
      --num-blocks <n>   number of cache blocks (default: 4)
      --policy <p>       cache replacement policy: LRU, FIFO or RAND (default: LRU)
      --dump-code <f>    write the text segment to a file
      --dump-data <f>    write the data segments to a file
      --format <fmt>     dump format: hex (default) or bin
      --rvc              emit compressed instructions
      --layout <l>       memory layout: jupiter (default) or standard
      --isa <ext,...>    enabled extensions (default: all), e.g. I,M,A,F,D,Zicsr,Zifencei,C,Zba,Zbb,Zbs
```

Examples:

```sh
jupiter main.s lib/            # assemble main.s plus every .s under lib/, link and run
jupiter -g fib.s               # same, inside the debugger (help, step, backstep, break, memory, ...)
jupiter asm --dump-code out.hex prog.s
jupiter test tests/riscv-tests # one PASS/FAIL line per file, non-zero exit if any fails
jupiter -c --assoc 2 --num-blocks 8 matrix.s
```

The program's exit code (from `ecall` 10 or 17) is passed through. Jupiter exits with `1` on usage or assembler errors and `2` on runtime exceptions.

## Environment calls

Programs talk to the host through `ecall`, with the call number in `a7` and arguments in `a0`, `a1`, `a2` (or `fa0` for floats), as in RARS, Spike and QEMU. The call numbers are the same as in Jupiter 3, which read the number from `a0` and arguments from `a1` on; move each register down by one when porting old programs.

| `a7` | Name | Arguments | Result |
| ---: | --- | --- | --- |
| 1 | `print_int` | `a0` = integer | |
| 2 | `print_float` | `fa0` = float | |
| 4 | `print_string` | `a0` = address of a NUL-terminated string | |
| 5 | `read_int` | | `a0` = integer read |
| 6 | `read_float` | | `fa0` = float read |
| 8 | `read_string` | `a0` = buffer, `a1` = buffer size | reads up to `a2 - 1` chars and NUL-terminates |
| 9 | `sbrk` | `a0` = bytes (≥ 0) | `a0` = address of the new block (4-byte aligned) |
| 10 | `exit` | | exit code 0 |
| 11 | `print_char` | `a0` = character | |
| 12 | `read_char` | | `a0` = character read |
| 13 | `open` | `a0` = path, `a1` = flags | `a0` = file descriptor or -1 |
| 14 | `read` | `a0` = fd, `a1` = buffer, `a2` = count | `a0` = bytes read or -1 |
| 15 | `write` | `a0` = fd, `a1` = buffer, `a2` = count | `a0` = bytes written or -1 |
| 16 | `close` | `a0` = fd | `a0` = 0 or -1 |
| 17 | `exit2` | `a0` = exit code | |
| 18 | `lseek` | `a0` = fd, `a1` = offset, `a2` = whence | `a0` = new offset or -1 |
| 19 | `sleep` | `a0` = milliseconds | |
| 20 | `cwd` | `a0` = buffer | writes the working directory, NUL-terminated |
| 21 | `time` | | `a0` = low word, `a1` = high word of milliseconds since the epoch |
| 22 | `print_hex` | `a0` = integer | prints `0x` + 8 hex digits |
| 23 | `print_bin` | `a0` = integer | prints `0b` + 32 bits |
| 24 | `print_usgn` | `a0` = integer | prints it unsigned |
| 25 | `set_seed` | `a0` = seed | |
| 26 | `rand_int` | | `a0` = random integer |
| 27 | `rand_int_rng` | `a0` = min, `a1` = max | `a0` = random integer in `[min, max]` |
| 28 | `rand_float` | | `fa0` = random float in `[0, 1)` |

File descriptors 0, 1 and 2 are stdin, stdout and stderr.

## Compatibility with Jupiter 3

Programs written for Jupiter 3.x assemble and run unchanged:

- Same environment calls and the same memory map (`jupiter` layout: the data segment follows the text segment; use `--layout standard` or the Assembler settings for data at `0x10000000`).
- Same directives, pseudo-instructions and relocation functions. `%pcrel_lo` accepts both pairings (the `auipc` label on the same line or on the previous instruction).
- `.float 0x3f800000` stores the raw bit pattern, as in 3.x.
- `fcvt.wu.s` saturates to `2^32 - 1` for out-of-range values, as the specification requires (3.x returned `2^31 - 1`).
- Dumps produced with `--dump-code`/`--dump-data` are byte-identical to 3.x for the `jupiter` layout.

## Development

Jupiter is a [Bun](https://bun.sh) workspace. Node 22+ is also needed for the Vite and electron-builder binaries.

```sh
bun install          # installs dependencies and the Electron binary
bun run dev          # desktop app with hot reload
bun run dev:web      # web app at http://localhost:5173
bun run test         # unit tests and the riscv-tests conformance corpus
bun run check        # lint + typecheck + test
bun run dist:mac     # desktop installers (dist:win, dist:linux); dist:dir for an unpacked app
bun run cli:compile  # standalone CLI binaries for every platform
```

```text
apps/desktop   Electron main, preload and renderer entry (electron-vite + electron-builder)
apps/web       static Vite build of the same UI
apps/cli       command line tool (bun build --compile)
packages/isa   instruction table, encoder, decoder and disassembler
packages/asm   lexer, parser, directives, pseudo-instructions
packages/link  multi-file linker and memory layouts
packages/sim   machine, memory, journal (back-step), ecalls, cache
packages/worker simulator worker protocol and client
packages/ui    React application shared by desktop and web
tests/riscv-tests  conformance programs, one per instruction
```

Releases are built by GitHub Actions from a `v*` tag into a draft release (installers, CLI binaries and the web app). Desktop builds are signed and notarized only when the `CSC_LINK`/`APPLE_API_*` secrets are set.

## Other great simulators

- [Venus](https://github.com/ThaumicMekanism/venusbackend): Berkeley's web-based simulator originally developed by [@kvakil](https://github.com/kvakil) and then updated and improved by [@ThaumicMekanism](https://github.com/ThaumicMekanism).
- [RARS](https://github.com/TheThirdOne/rars): RISC-V Assembler and Runtime Simulator (RARS), based on the original MARS simulator but refactored for the RISC-V architecture by [@TheThirdOne](https://github.com/TheThirdOne).
- [Ripes](https://github.com/mortbopet/Ripes): A graphical 5-stage RISC-V pipeline simulator and assembly editor developed by [@mortbopet](https://github.com/mortbopet).
- [Spike](https://github.com/riscv-software-src/riscv-isa-sim): The original RISC-V ISA simulator that implements a functional model of one or more RISC-V harts.

## Acknowledgments

A big thank you to all the people working on the RISC-V project.

## Resources

- [Unprivileged RISC-V Spec](https://docs.riscv.org/reference/isa/v20260120/unpriv/unpriv-index.html)
- [Privileged RISC-V Spec](https://github.com/riscv/riscv-isa-manual/releases/download/Priv-v1.12/riscv-privileged-20211203.pdf)
- [RISC-V Green Card](https://www.cl.cam.ac.uk/teaching/1617/ECAD+Arch/files/docs/RISCVGreenCardv8-20151013.pdf)
- [RISC-V Reader](http://riscbook.com/)

## Contributors

Pull requests and stars are always welcome. For bugs and feature requests, [please create an issue](https://github.com/andrescv/jupiter/issues/new).

<a href="https://github.com/andrescv/jupiter/graphs/contributors">
  <img src="https://contrib.rocks/image?repo=andrescv/jupiter" alt="Contributors" />
</a>

Made with [contrib.rocks](https://contrib.rocks).

## License

[GPL-3.0](./LICENSE)

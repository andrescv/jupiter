#!/usr/bin/env bun
/** Compiles the CLI into standalone binaries with `bun build --compile`. */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };

const TARGETS: Record<string, string> = {
  'bun-darwin-arm64': 'darwin-arm64',
  'bun-darwin-x64': 'darwin-x64',
  'bun-linux-x64': 'linux-x64',
  'bun-linux-arm64': 'linux-arm64',
  'bun-windows-x64': 'windows-x64',
};

const only = process.argv.slice(2);
const root = join(import.meta.dir, '..');
mkdirSync(join(root, 'dist'), { recursive: true });
let failed = false;
for (const [target, suffix] of Object.entries(TARGETS)) {
  if (only.length > 0 && !only.includes(target) && !only.includes(suffix) && !only.includes('host'))
    continue;
  if (
    only.includes('host') &&
    target !== `bun-${process.platform === 'win32' ? 'windows' : process.platform}-${process.arch}`
  )
    continue;
  const out = join(root, 'dist', `jupiter-${suffix}${suffix.startsWith('windows') ? '.exe' : ''}`);
  const res = Bun.spawnSync(
    [
      'bun',
      'build',
      '--compile',
      '--minify',
      '--sourcemap',
      `--target=${target}`,
      `--define=JUPITER_VERSION="${pkg.version}"`,
      join(root, 'src/main.ts'),
      '--outfile',
      out,
    ],
    { stdio: ['inherit', 'inherit', 'inherit'] },
  );
  if (res.exitCode !== 0) failed = true;
  else console.log(`built ${out}`);
}
process.exit(failed ? 1 : 0);

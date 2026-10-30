#!/usr/bin/env bun
/**
 * Ensures the Electron binary inside node_modules/electron is present and usable.
 *
 * Bun only runs the postinstall of trusted dependencies, and even when it does, Electron's
 * download can fail or leave a half-written `dist/`. This script (modelled on t3code's
 * ensure-electron-runtime) re-runs Electron's own installer when the binary is missing.
 *
 * Skip with CI_SKIP_ELECTRON=1 (web/CLI-only jobs).
 */
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';

if (process.env.CI_SKIP_ELECTRON === '1') {
  process.exit(0);
}

const require = createRequire(import.meta.url);
let electronDir: string;
try {
  electronDir = dirname(require.resolve('electron/package.json'));
} catch {
  // Electron is not installed in this workspace (e.g. a partial install); nothing to do.
  process.exit(0);
}

function platformPath(): string {
  switch (process.platform) {
    case 'darwin':
      return 'Electron.app/Contents/MacOS/Electron';
    case 'win32':
      return 'electron.exe';
    default:
      return 'electron';
  }
}

function isHealthy(): boolean {
  const pathFile = join(electronDir, 'path.txt');
  if (!existsSync(pathFile)) return false;
  const rel = readFileSync(pathFile, 'utf8').trim();
  if (rel !== platformPath()) return false;
  const bin = join(electronDir, 'dist', rel);
  if (!existsSync(bin)) return false;
  if (statSync(bin).size < 1024) return false;
  if (process.platform === 'darwin') {
    const res = Bun.spawnSync(['file', '-b', bin]);
    if (!res.stdout.toString().includes('Mach-O')) return false;
  }
  return true;
}

if (isHealthy()) {
  process.exit(0);
}

console.log('[ensure-electron] Electron runtime missing or corrupt, running electron/install.js…');
const install = Bun.spawnSync(['node', 'install.js'], {
  cwd: electronDir,
  stdio: ['inherit', 'inherit', 'inherit'],
  env: { ...process.env, ELECTRON_SKIP_BINARY_DOWNLOAD: '' },
});

if (install.exitCode !== 0 || !isHealthy()) {
  console.error(
    '[ensure-electron] failed to install the Electron runtime.\n' +
      '  - check network access or set ELECTRON_MIRROR\n' +
      '  - the download cache lives in ~/.cache/electron (Linux), ~/Library/Caches/electron (macOS)\n' +
      '  - rerun with: bun run ensure-electron',
  );
  process.exit(1);
}
console.log('[ensure-electron] ok');

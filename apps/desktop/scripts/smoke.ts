#!/usr/bin/env bun
/** Launches the built app with --smoke-test; exits non-zero if the renderer fails to load.
 *  --screenshot=<file.png> also captures the window before exiting. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const args = process.argv.slice(2);
const packaged = args.find((a) => a.startsWith('--app='))?.slice(6);
const shot = args.find((a) => a.startsWith('--screenshot='));
const extra = shot ? [shot] : [];
// The unpacked Linux build has no setuid chrome-sandbox (installers set that up), so Chromium
// aborts at startup on CI runners unless the sandbox is turned off.
if (process.platform === 'linux') extra.push('--no-sandbox');
let cmd: string[];
if (packaged) {
  cmd = [packaged, '--smoke-test', ...extra];
} else {
  const main = join(root, 'out/main/index.js');
  if (!existsSync(main)) {
    console.error('build the app first: bun run build');
    process.exit(1);
  }
  cmd = [join(root, '../../node_modules/.bin/electron'), main, '--smoke-test', ...extra];
}
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE; // IDE hosts set this; it would run Electron as plain Node
const res = Bun.spawnSync(cmd, { env, stdio: ['inherit', 'inherit', 'inherit'] });
console.log(res.exitCode === 0 ? 'smoke test ok' : `smoke test failed (exit ${res.exitCode})`);
process.exit(res.exitCode ?? 1);

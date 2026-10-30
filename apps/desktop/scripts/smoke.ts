#!/usr/bin/env bun
/** Launches the built app with --smoke-test; exits non-zero if the renderer fails to load. */
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const args = process.argv.slice(2);
const packaged = args.find((a) => a.startsWith('--app='))?.slice(6);
let cmd: string[];
if (packaged) {
  cmd = [packaged, '--smoke-test'];
} else {
  const main = join(root, 'out/main/index.js');
  if (!existsSync(main)) {
    console.error('build the app first: bun run build');
    process.exit(1);
  }
  cmd = [join(root, '../../node_modules/.bin/electron'), main, '--smoke-test'];
}
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE; // IDE hosts set this; it would run Electron as plain Node
const res = Bun.spawnSync(cmd, { env, stdio: ['inherit', 'inherit', 'inherit'] });
console.log(res.exitCode === 0 ? 'smoke test ok' : `smoke test failed (exit ${res.exitCode})`);
process.exit(res.exitCode ?? 1);

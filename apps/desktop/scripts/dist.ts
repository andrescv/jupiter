#!/usr/bin/env bun
/**
 * build, then stage, then electron-builder.
 *
 *   bun scripts/dist.ts mac|win|linux [--publish never|always]
 *   bun scripts/dist.ts dir            (unpacked app for the host platform, for smoke tests)
 *
 * Signing: electron-builder reads CSC_LINK / CSC_KEY_PASSWORD (and APPLE_API_KEY* for notarization)
 * from the environment. Without CSC_LINK the build is unsigned and identity auto-discovery is
 * turned off so a stray keychain certificate never produces a half-signed app.
 */
import { join } from 'node:path';

const root = join(import.meta.dir, '..');
const [target = 'dir', ...rest] = process.argv.slice(2);

const flags: Record<string, string[]> = {
  mac: ['--mac', '--arm64', '--x64'],
  win: ['--win', '--x64', '--arm64'],
  linux: ['--linux', '--x64'],
  dir: ['--dir'],
};
const builderArgs = flags[target];
if (!builderArgs) {
  console.error(`usage: bun scripts/dist.ts <mac|win|linux|dir> [electron-builder args]`);
  process.exit(1);
}
if (target !== 'dir' && !rest.some((a) => a.startsWith('--publish'))) {
  builderArgs.push('--publish', 'never');
}

const env: Record<string, string | undefined> = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
if (!env.CSC_LINK) {
  env.CSC_IDENTITY_AUTO_DISCOVERY = 'false';
  console.warn('warning: CSC_LINK is not set; building an UNSIGNED app');
}

function run(cmd: string[], cwd = root): void {
  console.log(`$ ${cmd.join(' ')}`);
  const res = Bun.spawnSync(cmd, { cwd, env, stdio: ['inherit', 'inherit', 'inherit'] });
  if (res.exitCode !== 0) process.exit(res.exitCode ?? 1);
}

run(['bun', 'run', 'build']);
run(['bun', 'scripts/stage.ts']);
run([
  join(root, '../../node_modules/.bin/electron-builder'),
  ...builderArgs,
  ...rest,
  '--projectDir',
  'release/stage',
  '--config',
  'electron-builder.json',
]);

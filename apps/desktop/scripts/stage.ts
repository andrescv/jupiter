#!/usr/bin/env bun
/**
 * Stages a self-contained electron-builder project under release/stage.
 *
 * The staged package.json has no `dependencies` (everything is bundled by electron-vite into
 * out/), so electron-builder never walks Bun's hoisted node_modules tree and the packaged app
 * ships zero node_modules. electron-builder.json is generated from builder-config.ts so the
 * config lives in TypeScript next to the version it is built from.
 */
import { cpSync, existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import pkg from '../package.json' with { type: 'json' };
import { builderConfig, stagedPackage } from './builder-config.ts';

const root = join(import.meta.dir, '..');
const stage = join(root, 'release/stage');

for (const dir of ['out/main', 'out/preload', 'out/renderer']) {
  if (!existsSync(join(root, dir))) {
    console.error(`missing ${dir}: run \`bun run build\` first`);
    process.exit(1);
  }
}

const stagedPkg = stagedPackage(pkg);
const notarize = Boolean(process.env.APPLE_API_KEY);
const config = builderConfig(stagedPkg.devDependencies.electron, notarize);

rmSync(stage, { recursive: true, force: true });
mkdirSync(stage, { recursive: true });
cpSync(join(root, 'out'), join(stage, 'out'), { recursive: true });
cpSync(join(root, 'build'), join(stage, 'build'), { recursive: true });
writeFileSync(join(stage, 'package.json'), `${JSON.stringify(stagedPkg, null, 2)}\n`);
writeFileSync(join(stage, 'electron-builder.json'), `${JSON.stringify(config, null, 2)}\n`);

console.log(`staged Jupiter ${pkg.version} (electron ${config.electronVersion}) in ${stage}`);
if (!process.env.CSC_LINK) console.log('note: CSC_LINK is unset, the build will be unsigned');
if (!notarize) console.log('note: APPLE_API_KEY is unset, macOS notarization is disabled');

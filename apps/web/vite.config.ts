import { resolve } from 'node:path';
import { sharedConfig } from '@jupitersim/ui/vite';
import { defineConfig } from 'vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  ...sharedConfig(pkg.version),
  base: process.env.BASE_PATH ?? '/',
  resolve: { alias: { '@': resolve(__dirname, '../../packages/ui/src') } },
  build: { ...sharedConfig(pkg.version).build, outDir: 'dist' },
});

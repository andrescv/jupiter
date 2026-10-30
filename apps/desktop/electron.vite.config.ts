import { resolve } from 'node:path';
import { sharedConfig } from '@jupitersim/ui/vite';
import { defineConfig } from 'electron-vite';
import pkg from './package.json' with { type: 'json' };

export default defineConfig({
  main: {
    build: {
      outDir: 'out/main',
      sourcemap: true,
      minify: true,
      // Inline electron-store/electron-updater: the packaged app ships no node_modules (see scripts/stage.ts).
      externalizeDeps: false,
      rollupOptions: { external: ['electron'], output: { format: 'cjs' } },
      lib: { entry: resolve(__dirname, 'src/main/index.ts') },
    },
    resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  },
  preload: {
    build: {
      outDir: 'out/preload',
      sourcemap: true,
      externalizeDeps: false,
      rollupOptions: { external: ['electron'], output: { format: 'cjs' } },
      lib: { entry: resolve(__dirname, 'src/preload/index.ts') },
    },
    resolve: { alias: { '@shared': resolve(__dirname, 'src/shared') } },
  },
  renderer: {
    ...sharedConfig(pkg.version),
    root: resolve(__dirname, 'src/renderer'),
    build: {
      outDir: 'out/renderer',
      target: 'es2022',
      sourcemap: true,
      minify: 'esbuild',
      rollupOptions: { input: resolve(__dirname, 'src/renderer/index.html') },
    },
    resolve: {
      alias: {
        '@': resolve(__dirname, '../../packages/ui/src'),
        '@shared': resolve(__dirname, 'src/shared'),
      },
    },
  },
});

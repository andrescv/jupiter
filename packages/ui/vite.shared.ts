/** Vite settings shared by the Electron renderer and the web app. */
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import type { PluginOption, UserConfig } from 'vite';

export const uiSrc = fileURLToPath(new URL('./src', import.meta.url));

export function sharedPlugins(): PluginOption[] {
  return [react(), tailwindcss()];
}

export function sharedConfig(version: string): UserConfig {
  return {
    plugins: sharedPlugins(),
    resolve: { alias: { '@': uiSrc } },
    define: { __APP_VERSION__: JSON.stringify(version) },
    worker: { format: 'es' },
    build: { target: 'es2022', sourcemap: true, chunkSizeWarningLimit: 1200 },
  };
}

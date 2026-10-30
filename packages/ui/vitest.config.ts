import { defineConfig } from 'vitest/config';
import { sharedConfig } from './vite.shared.ts';

export default defineConfig({
  ...sharedConfig('test'),
  test: {
    environment: 'jsdom',
    include: ['src/**/*.spec.{ts,tsx}'],
    setupFiles: ['./src/test-setup.ts'],
    globals: false,
  },
});

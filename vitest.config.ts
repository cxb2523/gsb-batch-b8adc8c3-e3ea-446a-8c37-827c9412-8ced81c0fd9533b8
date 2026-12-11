import { defineConfig } from 'vitest/config';
import viteConfig from './vite.config';

// Inherit the `three` alias (shim) from vite.config.ts
export default defineConfig({
  ...viteConfig,
  test: {
    include: ['src/**/*.test.ts'],
    environment: 'node',
  },
});

import { defineConfig } from 'vite';

// The tiny stable page uploaded to itch.io. It loads the live client from
// PORTAL_ORIGIN (default https://bashfighter.com); see docs/PORTAL_BUILDS.md.
export default defineConfig({
  root: `${__dirname}/portal-loader`,
  base: './',
  build: { outDir: '../dist-portal-loader', emptyOutDir: true },
  define: { __PORTAL_ORIGIN__: JSON.stringify(process.env.PORTAL_ORIGIN ?? 'https://bashfighter.com') },
});

import { fileURLToPath } from 'node:url';
import { ranlexerReflectExtension } from 'ranlexer/wgsl';
import { defineConfig } from 'vite';
import { staticBuildExtension } from 'wesl-plugin';
import viteWesl from 'wesl-plugin/vite';
import { manualChunks } from './build/chunks';
import { licenseNotices } from './build/license-notices';
import { serviceWorker } from './build/service-worker';

/** Cordon is a single page: the shell in index.html, the engine behind it. PWA and SEO files live in public/. */
export default defineConfig({
  plugins: [
    viteWesl({ extensions: [staticBuildExtension, ranlexerReflectExtension()] }),
    serviceWorker(),
    licenseNotices(),
  ],
  resolve: {
    alias: { three: fileURLToPath(new URL('src/engine/three/shim.ts', import.meta.url)) },
  },
  server: { port: 5174 },
  build: {
    // The engine chunk is large by design (one WebGPU renderer and the game); warn only above 2 MB
    chunkSizeWarningLimit: 2000,
    rollupOptions: { output: { manualChunks } },
  },
});

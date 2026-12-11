import { readFileSync } from 'node:fs';
import { defineConfig } from 'vite';

const takes = process.env.PULSR_TAKES === '1';
const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));

export default defineConfig({
  base: '/',
  // The page, and the desktop app's output-mode desk and projector, each a page of its own.
  input: {
    index: 'index.html',
    desk: 'desk.html',
    projector: 'projector.html',
  },
  server: { port: 8137, strictPort: true },
  preview: { port: 8138, strictPort: true },
  // Each entry of a look is fetched by itself when it is first needed (src/looks/entries.js).
  // The helpers the entries share are small and many, so they go in one file with the page
  // rather than each in a file of its own beside every entry that uses it. three.js is in a
  // file of its own, which stays the same from one release of the page to the next; the few
  // extras of its examples that single entries use stay with those entries.
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three[\\/]build[\\/]/, priority: 2 },
            { name: 'kit', test: /src[\\/]looks[\\/]lib[\\/]/, priority: 1 },
          ],
        },
      },
    },
  },
  // The page says which pulsr it is at the foot of its control list. PULSR_TAKES=1 builds
  // it with portrait and take recording on (the C and shift+C keys); without it they are left out.
  define: {
    __PULSR_VERSION__: JSON.stringify(takes ? `${version}+takes` : version),
    __PULSR_TAKES__: JSON.stringify(takes),
  },
});

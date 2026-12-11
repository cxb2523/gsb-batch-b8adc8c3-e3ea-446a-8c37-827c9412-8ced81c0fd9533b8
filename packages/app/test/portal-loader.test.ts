import test from 'node:test';
import assert from 'node:assert/strict';
import { manifestFromHtml, parseManifest } from '../portal-loader/manifest.ts';
import { loadGame, type LoaderDeps } from '../portal-loader/loader.ts';

const ORIGIN = 'https://bashfighter.com';
const GOOD = { entry: `${ORIGIN}/portal/assets/index-abc.js`, styles: [`${ORIGIN}/portal/assets/index-def.css`] };

const BUILT_HTML = `<!doctype html><html><head>
    <script type="module" crossorigin src="https://bashfighter.com/portal/assets/index-abc.js"></script>
    <link rel="modulepreload" crossorigin href="https://bashfighter.com/portal/assets/chunk-1.js">
    <link rel="stylesheet" crossorigin href="https://bashfighter.com/portal/assets/index-def.css">
  </head><body><div id="app"></div></body></html>`;

test('manifestFromHtml picks the entry script and stylesheets, not preloads', () => {
  assert.deepEqual(manifestFromHtml(BUILT_HTML), GOOD);
});

test('manifestFromHtml fails the build when there is no single entry script', () => {
  assert.throws(() => manifestFromHtml('<html><head></head></html>'), /exactly one module script/);
});

test('parseManifest accepts a manifest under the origin', () => {
  assert.deepEqual(parseManifest(GOOD, ORIGIN), GOOD);
});

test('parseManifest rejects malformed manifests and URLs outside the origin', () => {
  assert.throws(() => parseManifest(null, ORIGIN), /malformed/);
  assert.throws(() => parseManifest({ entry: 1, styles: [] }, ORIGIN), /malformed/);
  assert.throws(() => parseManifest({ ...GOOD, entry: 'https://evil.example/x.js' }, ORIGIN), /outside/);
  assert.throws(() => parseManifest({ ...GOOD, entry: 'https://bashfighter.com.evil.example/x.js' }, ORIGIN), /outside/);
  assert.throws(() => parseManifest({ ...GOOD, styles: ['https://evil.example/x.css'] }, ORIGIN), /outside/);
});

function fakeDeps(fetchJson: LoaderDeps['fetchJson']) {
  const calls: string[] = [];
  const deps: LoaderDeps = {
    fetchJson,
    addStylesheet: (href) => calls.push(`css ${href}`),
    importModule: async (url) => { calls.push(`import ${url}`); },
  };
  return { deps, calls };
}

test('loadGame adds stylesheets then imports the entry from the manifest', async () => {
  const { deps, calls } = fakeDeps(async () => GOOD);
  await loadGame(`${ORIGIN}/portal/manifest.json`, ORIGIN, deps);
  assert.deepEqual(calls, [`css ${GOOD.styles[0]}`, `import ${GOOD.entry}`]);
});

test('loadGame rejects, and loads nothing, when the manifest cannot be fetched', async () => {
  const { deps, calls } = fakeDeps(async () => { throw new Error('network down'); });
  await assert.rejects(loadGame(`${ORIGIN}/portal/manifest.json`, ORIGIN, deps), /network down/);
  assert.deepEqual(calls, []);
});

test('loadGame loads nothing from a manifest pointing off-origin', async () => {
  const { deps, calls } = fakeDeps(async () => ({ entry: 'https://evil.example/x.js', styles: [] }));
  await assert.rejects(loadGame(`${ORIGIN}/portal/manifest.json`, ORIGIN, deps), /outside/);
  assert.deepEqual(calls, []);
});

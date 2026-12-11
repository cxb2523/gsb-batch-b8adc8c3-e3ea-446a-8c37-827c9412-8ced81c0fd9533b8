import { readFileSync, readdirSync } from 'node:fs';
import { expect, test } from 'vitest';
import { GUIDES } from '../src/ui/intro.js';

const page = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const desk = readFileSync(new URL('../desk.html', import.meta.url), 'utf8');

// Modules find their elements by id, so two elements sharing one would cross their wires.
test.each([['index.html', page], ['desk.html', desk]])('every id in %s is used once', (_name, html) => {
  const ids = [...html.matchAll(/\sid="([^"]+)"/g)].map((match) => match[1]);
  expect(ids.length).toBeGreaterThan(20);
  expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
});

// Both ways of sharing hand the page a picture it has no use for, and each says so.
test('every way of sharing says the picture is unused and nothing leaves the computer', () => {
  expect(Object.keys(GUIDES)).toEqual(['tab', 'screen']);
  for (const [route, guide] of Object.entries(GUIDES)) {
    expect(guide.private, route).toMatch(/picture is never used, and nothing you share leaves your computer$/);
    for (const key of ['play', 'other', 'lead', 'row', 'audio']) expect(guide[key], `${route} ${key}`).toEqual(expect.any(String));
    expect(guide.steps.length, route).toBe(3);
  }
  expect(GUIDES.screen.play).toMatch(/any app or player/);
  // The last step, where the share is made, has the place the words go.
  const last = page.slice(page.indexOf('id="step3"'));
  expect(last).toMatch(/id="sharenow"[^]*id="private"/);
});

// The projector shows forwarded frames and nothing else, so it loads none of the visualiser.
test('the projector page loads nothing of the visualiser', () => {
  const projector = readFileSync(new URL('../projector.html', import.meta.url), 'utf8');
  expect([...projector.matchAll(/<script[^>]*src="([^"]+)"/g)].map((match) => match[1])).toEqual(['/src/projector/index.js']);
  const folder = new URL('../src/projector/', import.meta.url);
  const files = readdirSync(folder).filter((file) => file.endsWith('.js'));
  expect(files).toContain('index.js');
  for (const name of files) {
    const source = readFileSync(new URL(name, folder), 'utf8');
    const imports = [...source.matchAll(/(?:from\s+|import\s*\(\s*|import\s+)'([^']+)'/g)].map((match) => match[1]);
    for (const path of imports) expect(path, `${name} imports ${path}`).toMatch(/^\.\/[^/]+$/);
  }
});

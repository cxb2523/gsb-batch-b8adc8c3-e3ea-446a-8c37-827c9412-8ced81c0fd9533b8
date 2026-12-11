import { readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, test } from 'vitest';
import { SLOTS } from '../src/looks/index.js';
import { KINDS } from '../src/looks/filter/index.js';
import { FILTER_KINDS, LISTED, listedAs } from '../src/looks/manifest.js';
import { entryOf, fetchEntries, fetched } from '../src/looks/entries.js';
import { COPIED, MANIFEST, factsOf, manifestText } from '../scripts/looks-manifest.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LOOKS = resolve(HERE, '../src/looks');

test('the manifest is what scripts/looks-manifest.mjs writes from the entries', () => {
  // Out of date: run `node scripts/looks-manifest.mjs`.
  expect(readFileSync(MANIFEST, 'utf8')).toBe(manifestText(SLOTS, KINDS));
});

test('the manifest lists every entry of every slot by name, in the slot\'s own order', () => {
  expect(Object.keys(LISTED)).toEqual(Object.keys(SLOTS));
  for (const [slot, entries] of Object.entries(SLOTS)) {
    expect(LISTED[slot].map((listed) => listed.name), slot).toEqual(entries.map((entry) => entry.name));
  }
  expect(FILTER_KINDS).toEqual(KINDS.map(({ label, entries }) => ({ label, names: entries.map((entry) => entry.name) })));
});

test('every fact the manifest holds is the entry\'s own', () => {
  for (const [slot, entries] of Object.entries(SLOTS)) {
    for (const entry of entries) {
      const listed = listedAs(slot, entry.name);
      expect(listed, `${slot} ${entry.name}`).toEqual(factsOf(slot, entry));
      for (const key of COPIED[slot]) {
        // A function is listed as being there; anything else as it is.
        if (typeof entry[key] === 'function') expect(listed[key], `${entry.name} ${key}`).toBe(true);
        else expect(listed[key], `${entry.name} ${key}`).toEqual(entry[key]);
      }
      // Nothing else of an entry is listed.
      expect(Object.keys(listed).filter((key) => key !== 'name' && !COPIED[slot].includes(key)), entry.name).toEqual([]);
    }
  }
  // A name that is not listed stands for the slot's first.
  expect(listedAs('shape', 'no such shape')).toBe(LISTED.shape[0]);
});

test('every listed entry is fetched from the file of its name, as the entry its slot lists', async () => {
  const pairs = Object.entries(LISTED).flatMap(([slot, entries]) => entries.map((entry) => [slot, entry.name]));
  // Nothing is here until it is asked for.
  expect(fetched([['shape', 'flat']])).toBe(false);
  expect(() => entryOf('shape', 'flat')).toThrow();
  await fetchEntries(pairs);
  expect(fetched(pairs)).toBe(true);
  for (const [slot, entries] of Object.entries(SLOTS)) {
    // The very entry the slot lists: a file is loaded once, however it is reached.
    for (const entry of entries) expect(entryOf(slot, entry.name), `${slot} ${entry.name}`).toBe(entry);
    expect(entryOf(slot, 'no such entry')).toBe(entries[0]);
    const files = readdirSync(resolve(LOOKS, slot)).filter((file) => file.endsWith('.js') && file !== 'index.js');
    for (const entry of entries) expect(files, slot).toContain(`${entry.name}.js`);
  }
});

// Every file that loading `file` loads: what it imports outright, and what those import,
// as paths, with anything from a package by the name it is imported under. An `import()`
// is not followed, since what it names is loaded only when it is reached.
function loadedWith(file, seen = new Set()) {
  if (seen.has(file)) return seen;
  seen.add(file);
  if (!isAbsolute(file)) return seen;
  const source = readFileSync(file, 'utf8');
  const named = [
    ...source.matchAll(/^\s*(?:import|export)\s[^;]*?\sfrom\s+'([^']+)'/gm),
    ...source.matchAll(/^\s*import\s+'([^']+)'/gm),
  ];
  for (const [, from] of named) loadedWith(from.startsWith('.') ? resolve(dirname(file), from) : from, seen);
  return seen;
}

test('the settings, the rolls and the control desk load no entry and no three.js', () => {
  const manifest = resolve(LOOKS, 'manifest.js');
  for (const start of ['src/settings.js', 'src/roll.js', 'src/desk/index.js', 'src/ui/panel.js', 'src/control/targets.js']) {
    const loaded = [...loadedWith(resolve(HERE, '..', start))];
    expect(loaded, start).toContain(manifest);
    expect(loaded.filter((file) => file.startsWith('three')), start).toEqual([]);
    expect(loaded.filter((file) => file.startsWith(LOOKS + sep) && file !== manifest), start).toEqual([]);
  }
  // The manifest itself loads nothing.
  expect([...loadedWith(manifest)]).toEqual([manifest]);
});

test('the page loads the way to fetch an entry, and no entry outright', () => {
  const loaded = [...loadedWith(resolve(HERE, '../src/main.js'))];
  expect(loaded).toContain(resolve(LOOKS, 'entries.js'));
  expect(loaded).not.toContain(resolve(LOOKS, 'index.js'));
  const slots = Object.keys(LISTED).map((slot) => resolve(LOOKS, slot) + sep);
  expect(loaded.filter((file) => slots.some((slot) => file.startsWith(slot)))).toEqual([]);
  // What it does load of three.js is there, so the walk above is not blind to it.
  expect(loaded).toContain('three/webgpu');
});

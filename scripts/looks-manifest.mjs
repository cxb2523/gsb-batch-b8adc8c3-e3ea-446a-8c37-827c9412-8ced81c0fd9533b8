// Writes src/looks/manifest.js: the name of every entry of every slot of a look, in the
// order its slot lists them, with the few facts about each that are read without building
// it. The entries' own files are where those facts are kept; this copies them out, so that
// the settings, rolls and the control desk can be loaded without loading any entry.
//
//   node scripts/looks-manifest.mjs
//
// Run it after adding, removing or reordering an entry, or changing one of the facts below.
// tests/manifest.test.js fails while the file is out of date.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// The facts copied from an entry of each slot, where the entry has them. One that is a
// function (a shape's `faces`) is copied as `true`: what is read is only whether it is there.
export const COPIED = {
  shape: ['layout', 'widens', 'faces'],
  line: [],
  tint: [],
  backdrop: [],
  filter: ['scene'],
  scene: ['shapes', 'lines', 'backdrops', 'sky', 'flat', 'objects', 'layout'],
  object: ['most', 'chance', 'needs', 'weightless'],
};

// What the manifest holds for `entry` of `slot`.
export function factsOf(slot, entry) {
  const facts = { name: entry.name };
  for (const key of COPIED[slot]) {
    if (entry[key] === undefined) continue;
    facts[key] = typeof entry[key] === 'function' ? true : entry[key];
  }
  return facts;
}

// `value` written as JavaScript, on one line.
function written(value) {
  if (Array.isArray(value)) return `[${value.map(written).join(', ')}]`;
  if (value && typeof value === 'object') {
    const pairs = Object.entries(value).map(([key, each]) => `${/^[A-Za-z_$][\w$]*$/.test(key) ? key : written(key)}: ${written(each)}`);
    return pairs.length ? `{ ${pairs.join(', ')} }` : '{}';
  }
  if (typeof value === 'string') return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  if (typeof value === 'boolean' || (typeof value === 'number' && Number.isFinite(value))) return String(value);
  throw new Error(`the manifest cannot hold ${String(value)}`);
}

// The text of the manifest for `slots` (each slot's entries in order) and the filters' `kinds`.
export function manifestText(slots, kinds) {
  const lines = [
    '// Every entry of every slot of a look, by name and in the order its slot lists them, with',
    '// the facts about each that are read without building it. Nothing here loads an entry.',
    '//',
    '// Written by scripts/looks-manifest.mjs from the entries themselves: change those and run',
    '// it again, do not edit this by hand.',
    '',
    'export const LISTED = {',
  ];
  for (const [slot, entries] of Object.entries(slots)) {
    lines.push(`  ${slot}: [`);
    for (const entry of entries) lines.push(`    ${written(factsOf(slot, entry))},`);
    lines.push('  ],');
  }
  lines.push('};', '', '// The filters by kind, as the options set them out: each kind\'s names in its own order.', 'export const FILTER_KINDS = [');
  for (const { label, entries } of kinds) lines.push(`  ${written({ label, names: entries.map((entry) => entry.name) })},`);
  lines.push(
    '];',
    '',
    '// What is listed for the entry of `slot` called `name`, or for the slot\'s first.',
    'export function listedAs(slot, name) {',
    '  return LISTED[slot].find((entry) => entry.name === name) ?? LISTED[slot][0];',
    '}',
    '',
  );
  return lines.join('\n');
}

// Where the manifest is kept.
export const MANIFEST = new URL('../src/looks/manifest.js', import.meta.url);

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { SLOTS } = await import('../src/looks/index.js');
  const { KINDS } = await import('../src/looks/filter/index.js');
  writeFileSync(MANIFEST, manifestText(SLOTS, KINDS));
  console.log(`wrote ${fileURLToPath(MANIFEST)}`);
}

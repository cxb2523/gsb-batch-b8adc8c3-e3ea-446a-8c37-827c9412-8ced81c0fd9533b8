// The entries of a look, each fetched the first time it is asked for. The manifest names
// every entry and holds the facts that are read without building one; an entry's own code
// (its `build` or `colour`, and whatever it does each frame) is in a file of its own, which
// only the page that draws ever fetches, and only for the looks it is asked to draw. An
// entry is fetched once and kept: what it keeps at module level is there for as long as
// the page is.
import { LISTED, listedAs } from './manifest.js';

// Every entry's file, by its path from here: `./<slot>/<name>.js`.
const FILES = import.meta.glob(['./*/*.js', '!./*/index.js', '!./lib/*.js']);

// How many entries are fetched at once while the rest are fetched in the background.
const AT_ONCE = 6;
// The longest the background waits for the page to be idle before it fetches the next, in ms.
const IDLE_WAIT_MS = 400;

// The entries that have come, and those on their way, by `<slot>/<name>`.
const here = new Map();
const coming = new Map();

// A pair's key: an unknown name stands for the slot's first, as it does everywhere else.
const keyOf = ([slot, name]) => `${slot}/${listedAs(slot, name).name}`;

function fetchEntry(key) {
  if (here.has(key)) return Promise.resolve(here.get(key));
  if (!coming.has(key)) {
    const file = FILES[`./${key}.js`];
    const fetched = (file ? file() : Promise.reject(new Error(`there is no file for ${key}`))).then((module) => {
      here.set(key, module.default);
      return module.default;
    }).finally(() => {
      // One that failed is asked for afresh the next time.
      coming.delete(key);
    });
    coming.set(key, fetched);
  }
  return coming.get(key);
}

// The entry of `slot` called `name`, or the slot's first. It has to have been fetched.
export function entryOf(slot, name) {
  const key = keyOf([slot, name]);
  if (!here.has(key)) throw new Error(`${key} has not been fetched`);
  return here.get(key);
}

// Whether every entry in `pairs`, a list of `[slot, name]`, has been fetched.
export function fetched(pairs) {
  return pairs.every((pair) => here.has(keyOf(pair)));
}

// Fetches the entries in `pairs`, a list of `[slot, name]`, together. Settles when all of
// them are here, and fails if any could not be had.
export function fetchEntries(pairs) {
  return Promise.all([...new Set(pairs.map(keyOf))].map(fetchEntry));
}

// A moment when the page has nothing else to do, or soon enough if there is none.
const idle = () => new Promise((resolve) => {
  if (typeof requestIdleCallback === 'function') requestIdleCallback(resolve, { timeout: IDLE_WAIT_MS });
  else setTimeout(resolve, 50);
});

// Fetches every entry not here yet, a few at a time and each in a moment when the page is
// idle, so that a later change of look finds its entries already here. `first` is a list
// of `[slot, name]` to fetch before the rest. One that fails is left for when it is asked
// for. Settles when it has been through them all.
export function fetchRest(first = []) {
  const every = Object.entries(LISTED).flatMap(([slot, entries]) => entries.map((entry) => [slot, entry.name]));
  const queue = [...new Set([...first, ...every].map(keyOf))].filter((key) => !here.has(key));
  const worker = async () => {
    while (queue.length) {
      const key = queue.shift();
      await idle();
      await fetchEntry(key).catch(() => {});
    }
  };
  return Promise.all(Array.from({ length: AT_ONCE }, worker));
}

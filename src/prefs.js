// What the page remembers from one visit to the next on this device: the bank, how a
// random look is rolled, and what a controller's knobs and pads are tied to. Kept in the
// browser's own storage under one key. A browser may refuse the storage (some do in a
// private window); the page then works as before and simply forgets when it closes.
const KEY = 'pulsr';

export function createPrefs(storage, key = KEY) {
  let kept = {};
  try {
    const read = JSON.parse(storage?.getItem(key) ?? '{}');
    if (read && typeof read === 'object' && !Array.isArray(read)) kept = read;
  } catch {
    kept = {};
  }

  // What is kept under `name`, or `fallback` where nothing of the same kind is.
  function get(name, fallback) {
    const value = kept[name];
    if (value === undefined || value === null) return fallback;
    if (Array.isArray(fallback) !== Array.isArray(value) || typeof fallback !== typeof value) return fallback;
    return value;
  }

  function set(name, value) {
    kept[name] = value;
    try {
      storage?.setItem(key, JSON.stringify(kept));
    } catch {
      // Refused or full: the value still holds for this visit.
    }
  }

  return { get, set };
}

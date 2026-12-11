// The desk's own layout, kept between visits: which bank page is shown, how far each column
// is scrolled. It is kept under a key of its own and never touches the page's prefs, which
// only the output page writes.

export const DESK_KEY = 'pulsrDesk';

const isObject = (x) => typeof x === 'object' && x !== null && !Array.isArray(x);

// What was kept, or {} when nothing was, it cannot be read, or the storage refuses. Never throws.
export function readDeskPrefs(storage) {
  try {
    const kept = JSON.parse(storage.getItem(DESK_KEY) ?? '{}');
    return isObject(kept) ? kept : {};
  } catch {
    return {};
  }
}

// Keeps `change` over what was kept, part by part. Never throws.
export function writeDeskPrefs(storage, change) {
  try {
    storage.setItem(DESK_KEY, JSON.stringify({ ...readDeskPrefs(storage), ...change }));
  } catch {
    // Storage that is full or refused leaves the layout unkept, which costs nothing now.
  }
}

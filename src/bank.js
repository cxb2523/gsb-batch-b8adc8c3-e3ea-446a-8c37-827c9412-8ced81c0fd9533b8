// The bank: looks kept under names in numbered slots, to put back on with one key, one pad
// of a controller or one message. A slot holds a look as the text a link to it carries, so
// a bank is plain text all the way down and can be written to a file and read back on
// another machine. Slots are numbered from 1 and keep their numbers: taking one out leaves
// a gap rather than moving the rest up.
import { readLook } from './settings.js';

export const MOST_SLOTS = 64;
const MOST_NAME = 40;
// The longest look a slot holds: as long as a link may carry.
const MOST_LOOK = 2000;
// What a bank's file says it is.
const KIND = 'bank';
const VERSION = 1;

const tidy = (name, n) => (typeof name === 'string' && name.trim() ? name.trim().slice(0, MOST_NAME) : `look ${n}`);

// Text written as a look is, name=value pairs joined by &, after any #, whether or not
// this version knows the names and values in it.
const written = (look) => look.length <= MOST_LOOK && /^\w+=[^&]*(&\w+=[^&]*)*$/.test(look.slice(look.indexOf('#') + 1));

// A slot's entry as it is kept, or null for anything that is not a look under a name. A
// look a bank already held, or a bank's file brings, is kept when it is written as one
// though nothing in it reads here: another version of pulsr kept it, and may read it again.
function entry(given, n, stored = false) {
  if (!given || typeof given !== 'object' || typeof given.look !== 'string') return null;
  const look = given.look.trim();
  if (!readLook(look) && !(stored && written(look))) return null;
  return { name: tidy(given.name, n), look };
}

// `saved` is what slots() returned on an earlier visit; anything else in it is dropped.
export function createBank(saved = []) {
  const held = [];
  if (Array.isArray(saved)) saved.slice(0, MOST_SLOTS).forEach((given, i) => { held[i] = entry(given, i + 1, true); });

  const valid = (n) => Number.isInteger(n) && n >= 1 && n <= MOST_SLOTS;
  const get = (n) => (valid(n) ? held[n - 1] ?? null : null);
  // The numbers of the slots that hold something, in order.
  const filled = () => held.flatMap((kept, i) => (kept ? [i + 1] : []));

  // Every slot up to the last that holds something, the empty ones as null.
  function slots() {
    const last = filled().at(-1) ?? 0;
    return Array.from({ length: last }, (_, i) => held[i] ?? null);
  }

  // Keeps `look` in slot `n` over whatever was there. Without a name the slot keeps the
  // one it had. Returns whether it was kept.
  function put(n, look, name) {
    const kept = valid(n) ? entry({ look, name: name ?? get(n)?.name }, n) : null;
    if (!kept) return false;
    held[n - 1] = kept;
    return true;
  }

  // The lowest empty slot's number, or 0 with the bank full.
  function free() {
    for (let n = 1; n <= MOST_SLOTS; n++) if (!get(n)) return n;
    return 0;
  }

  // Keeps `look` in the lowest empty slot, and returns its number, or 0 if it was not kept.
  function add(look, name) {
    const n = free();
    return n && put(n, look, name) ? n : 0;
  }

  function rename(n, name) {
    if (!get(n)) return false;
    held[n - 1] = { ...held[n - 1], name: tidy(name, n) };
    return true;
  }

  function remove(n) {
    if (!get(n)) return false;
    held[n - 1] = null;
    return true;
  }

  // The filled slot `by` places along from slot `from`, coming round at either end, or 0
  // with nothing kept. `from` need not be filled, or a slot at all.
  function step(from, by) {
    const list = filled();
    if (list.length === 0) return 0;
    const at = list.indexOf(from);
    if (at >= 0) return list[(((at + by) % list.length) + list.length) % list.length];
    // From outside the list, the nearest filled slot in the direction asked for.
    const onwards = by >= 0 ? list.find((n) => n > from) : list.findLast((n) => n < from);
    return onwards ?? (by >= 0 ? list[0] : list.at(-1));
  }

  // Takes in the slots of another bank: first each under its own number where that is
  // free, then the rest in the lowest slots still free. Returns how many were taken in.
  function merge(others) {
    const given = (Array.isArray(others) ? others : []).slice(0, MOST_SLOTS).map((other, i) => entry(other, i + 1, true));
    const displaced = [];
    let taken = 0;
    given.forEach((kept, i) => {
      if (!kept) return;
      if (get(i + 1)) displaced.push(kept);
      else {
        held[i] = kept;
        taken += 1;
      }
    });
    for (const kept of displaced) {
      const n = free();
      if (!n) break;
      held[n - 1] = kept;
      taken += 1;
    }
    return taken;
  }

  return { get, filled, slots, put, add, rename, remove, step, merge };
}

// A bank's slots as the text of a file.
export function writeBank(slots) {
  return JSON.stringify({ pulsr: KIND, version: VERSION, slots }, null, 2);
}

// The slots written in the text of a bank's file, or null where it is not one.
export function readBank(text) {
  try {
    const file = JSON.parse(text);
    return file?.pulsr === KIND && Array.isArray(file.slots) ? file.slots : null;
  } catch {
    return null;
  }
}

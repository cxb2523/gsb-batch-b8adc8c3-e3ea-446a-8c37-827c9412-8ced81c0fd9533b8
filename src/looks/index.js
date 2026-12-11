// A look is one entry from each slot. Every slot lists its entries in its own folder.
//
// This is every entry at once, which is for the tests and for scripts/looks-manifest.mjs.
// The page does not import it: it reads names and facts from manifest.js, and fetches the
// entries a look is made from through entries.js.
import shape from './shape/index.js';
import line from './line/index.js';
import tint from './tint/index.js';
import backdrop from './backdrop/index.js';
import filter from './filter/index.js';
// A look may also stand the ridge in a scene, with objects in it.
import scene from './scene/index.js';
import object from './object/index.js';

export const SLOTS = { shape, line, tint, backdrop, filter, scene, object };

// The entry of `slot` called `name`, or the slot's first.
export function findEntry(slot, name) {
  return SLOTS[slot].find((entry) => entry.name === name) ?? SLOTS[slot][0];
}

// The whole ridge as one sheet of moon dust: every row joined to the next in a single
// matte grey surface, pocked with small craters, under one low hard light with no air to
// soften it, so that each peak is lit on one side, black on the other, and throws a long
// clean shadow along its row. The tint dyes its peaks a little.
import { DUST, SUN_SIDE, browShadow, dust } from '../lib/dust.js';
import { flockSkin } from '../lib/line-flock.js';
import { SHEET_SURFACE } from '../lib/line-sheet.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;
// How much of the rows' colour the peaks take.
const TINTED = 0.3;
// The shadows the peaks throw: looked for over this share of a row towards the light.
const CAST = { side: SUN_SIDE, reach: 0.5, shadow: browShadow };

export default {
  name: 'dust',
  build: (c) => flockSkin(c, DUST, { step: STEP, finish: dust, tinted: TINTED, cast: CAST }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

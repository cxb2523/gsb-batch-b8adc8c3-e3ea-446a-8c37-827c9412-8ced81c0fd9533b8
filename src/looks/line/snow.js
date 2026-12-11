// The whole ridge as one sheet of snow: every row joined to the next in a single white
// surface, pale under any sky and glinting here and there, its peaks rounded into drifts.
// The tint dyes its peaks, as coloured light on snow does.
import { SNOW } from '../lib/flock.js';
import { flockSkin } from '../lib/line-flock.js';
import { SHEET_SURFACE } from '../lib/line-sheet.js';
import { snow } from '../lib/snow.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;
// The peaks take this much of the rows' colour.
const TINTED = 0.25;

export default {
  name: 'snow',
  build: (c) => flockSkin(c, SNOW, { step: STEP, finish: snow, tinted: TINTED }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

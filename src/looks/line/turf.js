// The whole ridge as one sheet of turf, as a model landscape has it: every row joined to
// the next in a single surface dusted with short green fibres, matte, lit by the sky, its
// peaks rounded into hills. The tint dyes its peaks.
import { GRASS } from '../lib/flock.js';
import { flockSkin } from '../lib/line-flock.js';
import { SHEET_SURFACE } from '../lib/line-sheet.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;

export default {
  name: 'turf',
  build: (c) => flockSkin(c, GRASS, { step: STEP }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

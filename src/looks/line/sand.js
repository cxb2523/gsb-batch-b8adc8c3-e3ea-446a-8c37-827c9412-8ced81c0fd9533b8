// The whole ridge as one sheet of sand, as a model landscape has it: every row joined to
// the next in a single matte surface of fine grains, lit by the sky, its peaks rounded
// into dunes. The tint dyes its peaks.
import { SAND } from '../lib/flock.js';
import { flockSkin } from '../lib/line-flock.js';
import { SHEET_SURFACE } from '../lib/line-sheet.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;

export default {
  name: 'sand',
  build: (c) => flockSkin(c, SAND, { step: STEP }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

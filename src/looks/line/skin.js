// The whole ridge as one drum skin: every row joined to the next in a single coated head,
// white and matte, that the music swells and the tint dyes at its peaks.
import { COATING } from '../lib/flock.js';
import { flockSkin } from '../lib/line-flock.js';
import { SHEET_SURFACE } from '../lib/line-sheet.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;
// The peaks take this much of the rows' colour.
const TINTED = 0.6;

export default {
  name: 'skin',
  build: (c) => flockSkin(c, COATING, { step: STEP, tinted: TINTED }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

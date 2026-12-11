// The whole ridge as one sheet of dirt, as a model landscape has it: every row joined to
// the next in a single matte surface of packed earth, lit by the sky, its peaks rounded
// into jumps. The tint dyes its peaks.
import { DIRT } from '../lib/flock.js';
import { flockSkin } from '../lib/line-flock.js';
import { SHEET_SURFACE } from '../lib/line-sheet.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;
// The peaks take this much of the rows' colour.
const TINTED = 0.3;

export default {
  name: 'dirt',
  build: (c) => flockSkin(c, DIRT, { step: STEP, tinted: TINTED }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

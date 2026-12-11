// The whole ridge as one sheet of polished tiles, laid in checks: every row joined to the
// next in a single floor that the music heaves up into hills, mirroring the sky and
// whatever stands on it. The tint colours its peaks.
import { SHEET_SURFACE } from '../lib/line-sheet.js';
import { tileSkin } from '../lib/line-tiles.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;

export default {
  name: 'tiles',
  build: (c) => tileSkin(c, { step: STEP }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

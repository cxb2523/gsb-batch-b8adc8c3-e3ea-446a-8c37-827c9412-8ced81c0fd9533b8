// The whole ridge as one sheet of lava: every row joined to the next in a single river of
// molten rock under a crust of dark plates, glowing through the cracks between them. Where
// the music raises it the crust breaks up and the rock beneath pours out hotter, so the
// peaks burn brightest. The tint dyes the glow of its peaks.
import { float, mix, smoothstep, vec3 } from 'three/tsl';
import { flockColour } from '../lib/flock.js';
import { BASALT, molten } from '../lib/lava.js';
import { signal } from '../lib/line-kit.js';
import { SHEET_SURFACE, sheetSkin } from '../lib/line-sheet.js';

// How many points apart the levels a point is smoothed with are along its row.
const STEP = 3;
// The music lifts the lava's heat from none at this level to all of it at that one.
const LIFTED = [0.15, 0.95];
// The peaks' glow takes this much of the rows' colour.
const TINTED = 0.2;
// How dark the sheet's cut face is at its top, as a share of the rock's dark colour, and
// how much of that is left at its foot.
const CUT = 0.55;
const CUT_FOOT = 0.4;

export default {
  name: 'lava',
  build: (c) => sheetSkin(c, ({ normal, world, height, fade, tint, ebb }) => {
    const { sky = null, shade = null, haze = null, stir = null } = c.scene ?? {};
    const lift = smoothstep(LIFTED[0], LIFTED[1], height);
    const lit = molten({
      world, normal, colour: flockColour(BASALT, world), sky, shadow: shade ? shade(world) : null, stir: stir ? stir(world) : null,
      heat: float(1), lift, time: c.time, bass: signal(c, 'bass'), tint, tinted: lift.mul(TINTED),
    });
    const seen = haze ? haze(lit) : lit;
    const cut = vec3(...BASALT.thick).mul(mix(CUT_FOOT, 1, c.up)).mul(CUT);
    return {
      colour: ebb > 0 ? seen : mix(c.ground, seen, fade),
      curtain: { colour: mix(c.ground, cut, c.fade) },
    };
  }, { step: STEP }),
  surface: { ...SHEET_SURFACE, step: STEP },
};

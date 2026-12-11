// The ridge as one sheet of flock, for line styles: the ridge's sheet (line-sheet.js) in the
// matte finish of lib/flock.js, dyed with the rows' own colours towards its peaks.
import { max, mix, smoothstep, vec3 } from 'three/tsl';
import { flock, flockColour } from './flock.js';
import { sheetSkin } from './line-sheet.js';

// The peaks take this much of the rows' colour: none of it at this level and under, and all
// of it at that level and over.
const TINTED = 0.45;
const TINTED_FROM = 0.12;
const TINTED_BY = 0.7;
// How dark the sheet's cut face is at its top, where it has one, as a share of the flock's
// thick colour.
const CUT = 0.55;
// And how much of that is left at the cut face's foot.
const CUT_FOOT = 0.4;

// What a line style gives back to be flock of the kind `fibre` (see lib/flock.js), its
// rows smoothed over points `step` apart (see line-sheet.js). `finish`, if given, is
// another matte finish to put the same sheet in, called as `flock` is; `tinted` how much
// of the rows' colour its peaks take; and `cast` (`{ shadow, ...brow }`) has what stands
// on the sheet throw shadows along its rows: the sheet's brow is asked for (see
// line-sheet.js), and `shadow(brow)` says how much of the light that keeps off a point.
// Only the flat shape's rows lie straight along a light, so only on it are shadows cast.
//
// In a scene, `c.scene` may change it, besides the sheet's form (each is optional):
// - `sky(d, blur)`: what the scene's sky shows along the direction `d`, which lights it.
// - `shade(position)`: how much, 0 to 1, of the key light is kept off a world point.
// - `stir(position)`: how far, -1 to 1, a wind brushes the fibres over at a world point.
// - `haze(colour)`: the sheet's colour as the air between shows it, far from the camera.
// Where the scene has an ebb the rows sink into the ground at the far end instead of
// fading with age.
export const flockSkin = (c, fibre, { step = 1, finish = flock, tinted = TINTED, cast = null } = {}) => sheetSkin(c, ({ normal, world, height, fade, tint, ebb, brow }) => {
  const { sky = null, shade = null, haze = null, stir = null } = c.scene ?? {};
  const colour = flockColour(fibre, world, { tint, tinted: smoothstep(TINTED_FROM, TINTED_BY, height).mul(tinted) });
  const under = shade ? shade(world) : null;
  const thrown = brow ? cast.shadow(brow) : null;
  const shadow = under && thrown ? max(under, thrown) : (under ?? thrown);
  const lit = finish({ world, normal, colour, sky, shadow, stir: stir ? stir(world) : null });
  const seen = haze ? haze(lit) : lit;
  // Under the sheet the rows' curtains still stand; the one at the camera's end of the
  // ridge is the sheet's cut face, the flock's thick colour in shadow.
  const cut = vec3(...fibre.thick).mul(mix(CUT_FOOT, 1, c.up)).mul(CUT);
  return {
    colour: ebb > 0 ? seen : mix(c.ground, seen, fade),
    curtain: { colour: mix(c.ground, cut, c.fade) },
  };
}, { step, brow: c.shape === 'flat' ? cast : null });

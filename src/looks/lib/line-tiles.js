// The ridge as one sheet of polished tiles, for line styles: the ridge's sheet
// (line-sheet.js) in the checks of lib/tiles.js, its peaks taking the rows' own colours.
import { cameraPosition, cross, dFdx, dFdy, dot, float, mix, modelWorldMatrix, select, smoothstep, vec4 } from 'three/tsl';
import { studio } from './line-metal.js';
import { sheetSkin } from './line-sheet.js';
import { checks, polished, tileColours } from './tiles.js';

// The peaks take the rows' colour: none of it at this level and under, and the most of it
// at that level and over. A pale tile takes this much of it at the most, and a dark tile
// becomes this much of it, so that the checks still show on a peak.
const TINTED_FROM = 0.06;
const TINTED_BY = 0.55;
const PALE_TINTED = 0.7;
const DARK_TINTED = 0.4;
// For pictures of its surroundings the sheet is drawn only where it stands higher than
// this level: the rest lies flat on the scene's floor, which is in no picture either.
const LEVEL = 0.012;
// How dark the sheet's cut face is at its top, as a share of the pale tile's colour, and
// how much of that is left at its foot.
const CUT = 0.3;
const CUT_FOOT = 0.4;

// What a line style gives back to be the tiles, its rows smoothed over points `step`
// apart (see line-sheet.js).
//
// In a scene, `c.scene` may change it, besides the sheet's form (each is optional):
// - `sky(d, blur, from)`: what the scene shows along the direction `d` from the world
//   point `from`: what lights the tiles, and what they mirror.
// - `mirror({ n, room })`: what the sheet shows of what stands over it where it lies
//   level, from its normal `n` and what it would show otherwise, `room`; the sheet's
//   `plain` material is then the same sheet without it, and `reader(mesh, plain)` is told
//   of each sheet that reads it.
// - `shade(position)`: how much, 0 to 1, of the key light is kept off a world point.
// - `haze(colour)`: the sheet's colour as the air between shows it, far from the camera.
// Where the scene has an ebb the rows sink into the floor at the far end instead of
// fading with age.
export const tileSkin = (c, { step = 1 } = {}) => sheetSkin(c, ({ normal, world, height, fade, tint, ebb }) => {
  const { sky = null, mirror = null, shade = null, haze = null } = c.scene ?? {};
  const { pale, dark } = tileColours(c);
  const risen = smoothstep(TINTED_FROM, TINTED_BY, height);
  const colour = mix(mix(dark, tint.mul(DARK_TINTED), risen), mix(pale, tint, risen.mul(PALE_TINTED)), checks(world));
  const shadow = shade ? shade(world) : null;
  // What the tiles mirror with nothing standing over them: the scene, or a studio.
  const room = ({ bounce }) => (sky ? sky(bounce, null, world) : studio(c, bounce));
  const seenFrom = (from, show) => polished({ colour, world, normal, from, show, sky, shadow });

  // Under the sheet the rows' curtains still stand; the one at the camera's end of the
  // ridge is the sheet's cut face, a pale tile's edge in shadow.
  const curtain = { colour: mix(c.ground, pale.mul(mix(CUT_FOOT, 1, c.up)).mul(CUT), c.fade) };
  const drawn = (seen) => (ebb > 0 ? seen : mix(c.ground, seen, fade));
  if (!mirror) return { colour: drawn(seenFrom(c.camera.position, room)), curtain };

  const sheet = seenFrom(c.camera.position, ({ n, bounce }) => mirror({ n, room: room({ bounce }) }));
  // The sheet is solid below its surface. Seen from under the floor's level, as its mirror
  // sees it, only faces turned towards the eye are drawn, not the surface's underside:
  // each face's own normal, from how the point moves across the pixel, turned upwards,
  // says which way it faces.
  const facing = cross(dFdx(world), dFdy(world));
  const outward = select(facing.y.lessThan(0), facing.negate(), facing);
  // The curtains stand inside the solid sheet, where only an eye under the ridge's floor,
  // as the floor's mirror has, would see them.
  const floor = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).y;
  Object.assign(curtain, { opacity: select(cameraPosition.y.lessThan(floor), float(0), float(1)), transparent: false, alphaTest: 0.5 });
  return {
    colour: haze ? haze(drawn(sheet)) : drawn(sheet),
    plain: {
      colour: seenFrom(cameraPosition, room),
      opacity: select(dot(outward, cameraPosition.sub(world)).lessThan(0).or(height.lessThan(LEVEL)), float(0), float(1)),
    },
    curtain,
  };
}, { step });

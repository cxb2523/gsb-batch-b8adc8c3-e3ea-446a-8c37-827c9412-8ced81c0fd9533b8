// Snow: flock's matte finish (lib/flock.js) with what marks snow out. It throws back so
// much of what little light there is that it stays pale under a dark sky, and takes that
// sky's colour as it does; and here and there a crystal lying at the right angle flashes
// the light back at the eye, in other places as the eye moves.
import { cameraPosition, dFdx, dFdy, floor, fract, length, max, mix, normalize, smoothstep, vec3 } from 'three/tsl';
import { hash21 } from './backdrop-kit.js';
import { daylight, flock } from './flock.js';

// Under a sky this dim or dimmer snow is `NIGHT_LIFT` times as bright as flock would be,
// and under one this bright or brighter no brighter than it.
const NIGHT = [0.04, 0.4];
const NIGHT_LIFT = 1.9;
// Its brightest is eased towards white and never reaches it, so that its slopes still
// show in full light: the more steeply the higher this is.
const EASED = 1.2;
// Light gets about inside snow, so a slope turned from the light is never as dark as a
// matte thing's would be: all of it has this much of the key light, however it is turned.
const SCATTER = 0.3;
// The crystals that flash: how many cells that may hold one lie along a world unit, the
// share of them that are lit from any one place, and how bright a flash is.
const CRYSTALS = 9;
const LIT = 0.06;
const FLASH = 1.3;
// Which crystals are lit changes as the eye moves: by this many whole turns of them for
// each unit the direction to the eye changes.
const TURNS = 23;
// A crystal smaller than a pixel is left out, fading between these shares of a pixel.
const CRYSTAL_LOST = [0.5, 1.4];

// Snow of the colour `colour`, called as `flock` is.
export function snow(given) {
  const { world, colour, sky = null, shadow = null } = given;
  const { above, sun } = daylight(sky);
  const bright = max(above.r, max(above.g, above.b));
  const lit = flock(given).add(colour.mul(sun).mul(SCATTER)).mul(mix(NIGHT_LIFT, 1, smoothstep(NIGHT[0], NIGHT[1], bright)));
  const matte = lit.mul(-EASED).exp().oneMinus();

  // Each cell of the space the snow lies in holds one crystal, lit while the direction to
  // the eye, as the crystal's own chance turns it, falls in a narrow part of a turn.
  const eye = normalize(cameraPosition.sub(world));
  const cell = floor(world.mul(CRYSTALS));
  const chance = hash21(cell.xz.add(cell.y.mul(17.31)));
  const turned = fract(chance.add(eye.x.add(eye.z.mul(1.7)).add(eye.y.mul(0.6)).mul(TURNS)));
  const pixel = max(length(dFdx(world)), length(dFdy(world)));
  const seen = smoothstep(CRYSTAL_LOST[1], CRYSTAL_LOST[0], pixel.mul(CRYSTALS));
  // A crystal is a point in the middle of its cell, not the whole of it.
  const middle = length(fract(world.mul(CRYSTALS)).sub(vec3(0.5)));
  const point = smoothstep(0.45, 0.1, middle);
  const kept = shadow ? shadow.oneMinus() : 1;
  const flash = smoothstep(LIT, 0, turned).mul(point).mul(seen).mul(kept).mul(FLASH);
  return matte.add(mix(sun, vec3(1), 0.5).mul(flash));
}

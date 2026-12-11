// Polished tiles, laid in checks: the floor of an early ray-traced picture. Two flat
// colours, a polish that mirrors what is over it, more at a glance than head on, and a
// hard glint of the key light. The checks are read from a point's place in the world, so
// that whatever is tiled, a floor or the ridge's sheet lying on it, shares one pattern.
import { abs, cameraPosition, clamp, dFdx, dFdy, dot, float, fract, max, mix, normalize, reflect, select, vec2, vec3 } from 'three/tsl';
import { KEY, daylight } from './flock.js';

// A tile's side, in world units.
export const TILE = 3;
// The two colours: the pale tile, a warm white mixed this far towards the palette's
// highest colour, and the dark, nearly black, mixed this far towards its lowest.
const PALE = [0.95, 0.93, 0.9];
const DARK = [0.02, 0.02, 0.025];
const PALE_TINTED = 0.1;
const DARK_TINTED = 0.12;
// The polish: how much of what it mirrors a tile shows head on, and at a glance.
const MIRRORED = [0.22, 0.8];
// The key light's glint: how tight it is, and how bright.
const GLINT_POWER = 180;
const GLINT = 1.6;
// How far the key light wraps round a slope turned from it (0 is a hard edge of shadow),
// and how bright it is on a tile that faces it, as a share of the scene's key light.
const WRAP = 0.4;
const KEY_LIGHT = 1.25;
// How much of the sky's own light falls on a tile, and the least light there is.
const SKY_LIGHT = 0.5;
const LEAST = 0.03;
// Things standing over a tile take this much of the key light.
const SHADED = 0.8;

// Which tile the world point `world` is on: 0 on a dark one and 1 on a pale. Where tiles
// are smaller than a pixel it is the share of the pixel that is pale, so that the checks
// grey out towards the horizon instead of glittering. For the fragment stage.
export function checks(world) {
  const p = vec2(world.x, world.z).div(TILE);
  const wide = max(abs(dFdx(p)), abs(dFdy(p))).add(1e-4);
  // A pixel's share of each stripe, from the integral of a square wave across it.
  const waved = (x) => abs(fract(x.mul(0.5)).sub(0.5));
  const share = waved(p.sub(wide.mul(0.5))).sub(waved(p.add(wide.mul(0.5)))).mul(2).div(wide);
  return share.x.mul(share.y).mul(-0.5).add(0.5);
}

// The tiles' two colours under the palette of `c`.
export const tileColours = (c) => ({
  pale: mix(vec3(...PALE), c.stops[2], PALE_TINTED),
  dark: mix(vec3(...DARK), c.stops[0], DARK_TINTED),
});

// A polished tile of the colour `colour` at the world point `world`, whose normal is
// `normal`, as an eye at `from` sees it (the camera that is drawing, unless given), or
// one that looks towards it from the direction `eye`, where the two may be one point.
// `show({ n, bounce, world })` is what it mirrors, from its normal and the way the eye's
// ray leaves it. `sky(d, blur)`, if there is one, is the scene's sky along a direction,
// which lights it; `shadow`, if given, is how much of the key light is kept off this
// point, 0 to 1. For the fragment stage.
export function polished({ colour, world, normal, from = cameraPosition, eye = normalize(from.sub(world)), show, sky = null, shadow = null }) {
  const facing = normalize(normal);
  const n = select(dot(facing, eye).lessThan(0), facing.negate(), facing);
  const bounce = reflect(eye.negate(), n);
  const key = normalize(vec3(...KEY));
  const { above, sun } = daylight(sky);
  const kept = shadow ? float(1).sub(shadow.mul(SHADED)) : float(1);
  const light = sun.mul(clamp(dot(n, key).add(WRAP).div(1 + WRAP), 0, 1)).mul(kept.mul(KEY_LIGHT)).add(above.mul(SKY_LIGHT)).add(LEAST);
  const glance = float(1).sub(clamp(dot(n, eye), 0, 1)).pow(5);
  const glint = dot(bounce, key).max(0).pow(GLINT_POWER).mul(GLINT);
  return mix(colour.mul(light), show({ n, bounce, world }), mix(MIRRORED[0], MIRRORED[1], glance)).add(sun.mul(glint).mul(kept));
}

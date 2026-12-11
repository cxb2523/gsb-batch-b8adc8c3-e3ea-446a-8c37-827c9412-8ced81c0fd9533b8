// Flock: a matte finish of very short fibres standing on end, as model landscapes are
// dusted with to make their grass. It has no shine at all. What marks it out is its grain,
// the fibres seen as a fine speckle, uneven where they lie thicker or thinner; a soft
// light that wraps round its slopes; and a pale bloom along whatever is seen edge on, where
// the eye looks through the fibres' tips.
import { Color } from 'three/webgpu';
import { cameraPosition, clamp, dFdx, dFdy, dot, float, length, max, mix, mx_noise_float, normalize, select, smoothstep, vec3 } from 'three/tsl';

// Where the key light stands, in the world: as the metal's (see line-metal.js).
export const KEY = [-0.3, 0.85, -0.45];
// The fibres, as a speckle: how many of its grains lie along a world unit, finest first, and
// how much each lightens or darkens the flock. A grain smaller than a pixel is left out,
// fading between these shares of a pixel, or it would glitter.
const GRAINS = [[21, 0.2], [6.5, 0.14]];
const GRAIN_LOST = [0.35, 0.9];
// The patches where the flock lies thicker or thinner: how many lie along a world unit, and
// how far each moves the colour between the flock's two colours.
const PATCHES = [[0.42, 0.22], [0.07, 0.3]];
// How far the light wraps round a slope turned from it (0 is a hard edge of shadow).
const WRAP = 0.45;
// The bloom along what is seen edge on: how tightly it keeps to the edge, and how bright.
const BLOOM_POWER = 3.5;
const BLOOM = 0.16;
// The bloom's colour is the flock's own mixed this far towards white.
const BLOOM_PALE = 0.5;
// How much of the sky's light a slope turned wholly from the sky still has.
const UNDER = 0.45;
// The key light is the sky's own colour mixed this far towards white, and as strong as the
// sky is bright: at its least under a sky this dim, and at its full under one this bright.
const KEY_WHITE = 0.85;
const DIM = [0.04, 0.4];
const KEY_LEAST = 0.3;
const KEY_MOST = 0.9;
// How much of the sky's own light falls on everything, and the least light there is.
const SKY_LIGHT = 0.38;
const LEAST = 0.035;
// With no sky to be lit by: the light of a plain studio.
const STUDIO = 0.8;
// The sky's light is read this many sizes down the sky's smaller copies: its colour
// overhead, without what is in it.
const SKY_BLUR = 7;
// Fibres brushed all the way over are this much lighter, or darker the other way.
const BRUSHED = 0.28;
// Things standing over it, and cloud, take this much of the key light.
const SHADED = 0.75;

const rgb = (hex) => {
  const c = new Color(hex);
  return [c.r, c.g, c.b];
};

// The flocks: each the colour where it lies thick and where it lies thin.
export const GRASS = { thick: rgb('#2a7012'), thin: rgb('#6cb81e') };
export const LEAF = { thick: rgb('#1d5617'), thin: rgb('#558f2c') };
export const BARK = { thick: rgb('#33241a'), thin: rgb('#6a5038') };
export const SAND = { thick: rgb('#b9792f'), thin: rgb('#e8b76a') };
export const HIDE = { thick: rgb('#4a3526'), thin: rgb('#8a6a4c') };
export const COATING = { thick: rgb('#cfcabf'), thin: rgb('#f4f1ea') };
export const DIRT = { thick: rgb('#5b3a20'), thin: rgb('#a06f3e') };
export const SNOW = { thick: rgb('#c3d0e2'), thin: rgb('#fbfcff') };
export const FIR = { thick: rgb('#0f3a1c'), thin: rgb('#2c6a34') };

// The colour of the flock `fibre` (one of the flocks above) at the world point `world`,
// before any light: uneven in patches. `tint` and `tinted`, if given, are a colour the
// flock is dyed with and how far, 0 to 1.
export function flockColour(fibre, world, { tint = null, tinted = 0 } = {}) {
  const grain = pixelOf(world);
  let lie = float(0.5);
  for (const [fine, far] of PATCHES) lie = lie.add(band(world, fine, grain).mul(far));
  const own = mix(vec3(...fibre.thick), vec3(...fibre.thin), clamp(lie, 0, 1));
  return tint ? mix(own, tint, tinted) : own;
}

// How many world units a pixel covers at `world`, the longer way.
const pixelOf = (world) => max(length(dFdx(world)), length(dFdy(world)));

// Noise of `fine` grains to a world unit, -1 to 1, fading out as a grain nears a pixel's size.
const band = (world, fine, pixel) => mx_noise_float(world.mul(fine)).mul(smoothstep(GRAIN_LOST[1], GRAIN_LOST[0], pixel.mul(fine)));

// The light a scene's sky gives what stands under it: `above`, the sky's own colour
// overhead, and `sun`, the key light, as bright as the sky is. `sky(d, blur)` is the
// scene's sky along a direction; with none, it is the light of a plain studio.
export function daylight(sky = null) {
  const above = sky ? sky(vec3(0, 1, 0), SKY_BLUR) : vec3(STUDIO);
  const bright = max(above.r, max(above.g, above.b));
  const sun = mix(above.div(bright.max(1e-3)), vec3(1), KEY_WHITE).mul(mix(KEY_LEAST, KEY_MOST, smoothstep(DIM[0], DIM[1], bright)));
  return { above, sun };
}

// Flock of the colour `colour` (from `flockColour`) at the world point `world`, whose
// normal is `normal`, as the camera that is drawing sees it. `sky(d, blur)`, if there is
// one, is the scene's sky along a direction, which lights it; `shadow`, if given, is how
// much of the key light is kept off this point, 0 to 1; `stir`, if given, how far the fibres
// here are brushed over, -1 to 1, as a wind lays them, which lightens or darkens them. For
// the fragment stage.
export function flock({ world, normal, colour, sky = null, shadow = null, stir = null }) {
  const eye = normalize(cameraPosition.sub(world));
  const facing = normalize(normal);
  const n = select(dot(facing, eye).lessThan(0), facing.negate(), facing);
  const key = normalize(vec3(...KEY));

  // The fibres: a speckle of lighter and darker grains.
  const pixel = pixelOf(world);
  let speckle = float(1);
  for (const [fine, far] of GRAINS) speckle = speckle.add(band(world, fine, pixel).mul(far));
  if (stir) speckle = speckle.mul(stir.mul(BRUSHED).add(1));

  // The light: the key, as bright as the sky is, wrapped round the slopes; and the sky's
  // own, most on what faces up.
  const { above, sun } = daylight(sky);
  const turned = clamp(dot(n, key).add(WRAP).div(1 + WRAP), 0, 1);
  const kept = shadow ? float(1).sub(shadow.mul(SHADED)) : float(1);
  const light = sun.mul(turned).mul(kept).add(above.mul(SKY_LIGHT).mul(mix(UNDER, 1, n.y.mul(0.5).add(0.5)))).add(LEAST);

  // The bloom: pale, in the light's colour, along what is seen edge on.
  const edge = float(1).sub(clamp(dot(n, eye), 0, 1)).pow(BLOOM_POWER).mul(BLOOM);
  return colour.mul(speckle).mul(light).add(mix(colour, vec3(1), BLOOM_PALE).mul(sun.mul(kept).add(above.mul(SKY_LIGHT))).mul(edge));
}

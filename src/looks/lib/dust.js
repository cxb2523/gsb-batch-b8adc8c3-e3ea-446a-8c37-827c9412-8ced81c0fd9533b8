// Moon dust: a matte finish under one hard light and no air. There is nothing soft in it:
// a slope is lit or it is not, a shadow is black with a clean edge, and what light there
// is in the shadows is the little the sky gives. Dust throws light back the way it came,
// so a slope the light only grazes is nearly as bright as one that faces it, as the full
// moon is as bright at its rim as at its middle. The ground is pocked with small craters,
// which are only seen by the light and shadow in them.
import { cameraPosition, clamp, dFdx, dFdy, dot, float, floor, fract, length, max, mix, mx_noise_float, normalize, select, smoothstep, step, vec2, vec3 } from 'three/tsl';
import { hash22 } from './backdrop-kit.js';
import { daylight } from './flock.js';

// The light stands low to one side, square to the ridge's rows, so that every peak throws
// a long shadow along its own row: this many degrees over the horizon, on the side of
// world x that `SUN_SIDE` says (-1 is the left as the scene is first seen).
const SUN_HIGH = 24;
export const SUN_SIDE = -1;
// How steeply the light comes down, as a rise over a run, and the way to it.
export const SUN_RISE = Math.tan((SUN_HIGH * Math.PI) / 180);
export const SUN = [SUN_SIDE * Math.cos((SUN_HIGH * Math.PI) / 180), Math.sin((SUN_HIGH * Math.PI) / 180), 0];
// How bright the light is, and how soft the edge between a lit slope and an unlit one is,
// as a part of the slope's facing the light.
const SUNLIGHT = 1.1;
const TERMINATOR = 0.05;
// How much of the light dust throws back whatever way it is turned, against how much it
// gives as any matte thing does, by how squarely it faces the light.
const THROWN_BACK = 0.6;
// The edge of a shadow that something casts: it is this soft, as a share of the light's
// own steepness.
const SHADOW_EDGE = 0.08;
// What light the shadows have: this much of the sky's own, and the least there is.
const SKY_LIGHT = 0.1;
const LEAST = 0.012;
// The dust's grain, as a speckle: how many grains lie along a world unit, and how much each
// lightens or darkens it. A grain smaller than a pixel is left out, fading between these
// shares of a pixel.
const GRAINS = [[17, 0.16], [4.5, 0.1]];
const GRAIN_LOST = [0.35, 0.9];
// The small craters, in sizes: each how many world units a cell that may hold one crater
// is across, how many of the cells do, the crater's radius as a share of the cell, at its
// least and at its most, and how steep its sides are.
const CRATERS = [
  { cell: 9, share: 0.45, radius: [0.1, 0.34], steep: 0.75 },
  { cell: 2.9, share: 0.5, radius: [0.08, 0.3], steep: 0.5 },
  { cell: 0.9, share: 0.5, radius: [0.1, 0.3], steep: 0.35 },
];
// A crater's rim stands this far outside its bowl, as a share of its radius.
const RIM = 0.45;

// The dust's two colours, as a flock's (see lib/flock.js): where it lies dark and where pale.
const grey = (level) => [level * 1.02, level, level * 0.97];
export const DUST = { thick: grey(0.26), thin: grey(0.56) };

// How many world units a pixel covers at `world`, the longer way.
const pixelOf = (world) => max(length(dFdx(world)), length(dFdy(world)));

// The way a small crater's side leans at the world point `world`, as a slope along world
// x and z, for craters of one size.
function pocked(world, { cell, share, radius, steep }, pixel) {
  const p = vec2(world.x, world.z).div(cell);
  const id = floor(p);
  const chance = hash22(id);
  const size = mix(radius[0], radius[1], chance.x.mul(chance.x));
  // The crater keeps clear of its cell's edges, so that none is cut off.
  const middle = mix(vec2(size.mul(1 + RIM)), vec2(size.mul(1 + RIM).oneMinus()), hash22(id.add(31.7)));
  const out = fract(p).sub(middle);
  const far = length(out).div(size);
  // Rising outwards across the bowl, then falling away outside the rim.
  const bowl = far.mul(smoothstep(1.05, 0.85, far));
  const rim = smoothstep(0.9, 1.05, far).mul(smoothstep(1 + RIM, 1.05, far));
  const lean = bowl.sub(rim.mul(0.6)).mul(steep);
  // Lost where a crater is only a few pixels across.
  const kept = smoothstep(0.5, 0.15, pixel.div(size.mul(cell)));
  const there = step(hash22(id.add(57.3)).x, share);
  return out.div(length(out).max(1e-4)).mul(lean).mul(kept).mul(there);
}

// The normal `normal` as the small craters at the world point `world` turn it.
export function pockedNormal(world, normal) {
  const pixel = pixelOf(world);
  let lean = vec2(0);
  for (const crater of CRATERS) lean = lean.add(pocked(world, crater, pixel));
  return normalize(normalize(normal).sub(vec3(lean.x, 0, lean.y)));
}

// How much of the light is kept off a point whose line of sight towards the light clears
// what stands in the way only above the steepness `brow` (a rise over a run): 0 where the
// light clears it, 1 where it does not.
export const browShadow = (brow) => smoothstep(SUN_RISE * (1 - SHADOW_EDGE), SUN_RISE * (1 + SHADOW_EDGE), brow);

// Dust of the colour `colour` at the world point `world`, whose normal is `normal`, as the
// eye at `from` sees it (the camera that is drawing, unless given). `sky(d, blur)`, if there is one, is the scene's sky along a
// direction, which gives the shadows what light they have; `shadow`, if given, is how
// much of the light is kept off this point, 0 to 1. For the fragment stage.
export function dust({ world, normal, colour, sky = null, shadow = null, from = cameraPosition }) {
  const eye = normalize(from.sub(world));
  const facing = normalize(normal);
  const up = select(dot(facing, eye).lessThan(0), facing.negate(), facing);
  const n = pockedNormal(world, up);
  const key = normalize(vec3(...SUN));

  const pixel = pixelOf(world);
  let speckle = float(1);
  for (const [fine, far] of GRAINS) speckle = speckle.add(mx_noise_float(world.mul(fine)).mul(smoothstep(GRAIN_LOST[1], GRAIN_LOST[0], pixel.mul(fine))).mul(far));

  const towards = dot(n, key);
  const seen = clamp(dot(n, eye), 0, 1);
  const matte = clamp(towards, 0, 1);
  const thrown = matte.mul(2).div(matte.add(seen).max(1e-3)).min(1.5);
  const lit = smoothstep(0, TERMINATOR, towards).mul(mix(matte, thrown, THROWN_BACK));
  const kept = shadow ? float(1).sub(shadow) : float(1);
  const { above } = daylight(sky);
  const light = vec3(SUNLIGHT).mul(lit).mul(kept).add(above.mul(SKY_LIGHT)).add(LEAST);
  return colour.mul(speckle).mul(light);
}

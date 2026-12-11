/**
 * Noise used to generate textures and height fields: integer hashing, gradient noise (optional tiling by period), stacking.
 * Common to world/apron-field.ts (height fields) and world/apron-maps.ts (tiled detail maps).
 */

/** Integer hash (final mix of murmur3). */
export const hashInt = (x: number, z: number, seed: number) => {
  let h = (Math.imul(x, 0x85ebca6b) ^ Math.imul(z, 0xc2b2ae35) ^ Math.imul(seed, 0x27d4eb2f)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d) >>> 0;
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
};
/** 0–1 hash. */
export const hash01 = (x: number, z: number, seed: number) => hashInt(x, z, seed) / 4_294_967_296;

/** 256 uniformly distributed unit directions (the gradient of the grid points is taken by hashing, without having to calculate the trigonometric function each time: a map needs to be calculated millions of times). */
const GRAD = Float32Array.from({ length: 512 }, (_, i) =>
  (i & 1 ? Math.sin : Math.cos)(((i >> 1) / 256) * 2 * Math.PI),
);
const wrap = (i: number, n: number) => (n > 0 ? ((i % n) + n) % n : i);
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** Gradient noise (a random direction for each grid point, five interpolations), about −0.5 to 0.5; repeated once per period grid when period > 0 (for tile mapping). */
export const gradient = (x: number, z: number, seed: number, period = 0) => {
  const ix = Math.floor(x),
    iz = Math.floor(z),
    fx = x - ix,
    fz = z - iz,
    corner = (cx: number, cz: number) => {
      const g = (hashInt(wrap(ix + cx, period), wrap(iz + cz, period), seed) & 255) * 2;
      return GRAD[g]! * (fx - cx) + GRAD[g + 1]! * (fz - cz);
    },
    u = fade(fx),
    v = fade(fz),
    top = corner(0, 0) + (corner(1, 0) - corner(0, 0)) * u,
    bottom = corner(0, 1) + (corner(1, 1) - corner(0, 1)) * u;
  return top + (bottom - top) * v;
};

/** Stack several layers of gradient noise. The frequency of each layer is doubled and the amplitude is halved. The result is about −0.5 to 0.5; when period > 0, the first layer is repeated every period grid. */
export const layered = (x: number, z: number, seed: number, layers: number, period = 0) => {
  let sum = 0,
    amp = 1,
    norm = 0,
    f = 1;
  for (let i = 0; i < layers; i += 1) {
    sum += gradient(x * f, z * f, seed + i * 101, period * f) * amp;
    norm += amp;
    amp *= 0.5;
    f *= 2;
  }
  return sum / norm;
};

/** 0–1 Clamp and multiply by 255 (one channel of the RGBA8 map). */
export const byte = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * 255);

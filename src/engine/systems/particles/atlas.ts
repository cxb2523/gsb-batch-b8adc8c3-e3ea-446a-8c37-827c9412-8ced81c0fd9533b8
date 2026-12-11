/**
 * Particle shape atlas: The program generates 4 x 4 grids, each cell T Execute pixel.
 * Four channels per grid: R, G is the x, y (0.5 is positive to camera, y is up), B is thick (the thicker the light), A is the coverage.
 * 241 on the ball, eight on the side.
 * - 8 Dust: a group of fine particles formed and the edges broken;
 * - 9 drops: a little ball;
 * - 10 light spots: mid-light, out-press Gauss decay (fire, flash);
 * - 11 bellows: a coyote (spreading on the surface with a surface painting);
 * - 12-15 empty.
 */
import {
  DataTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  NoColorSpace,
  RGBAFormat,
  UnsignedByteType,
} from '../../three/binds';
import { smoothstep } from '../../core/prelude';
import { byte, hash01, layered } from '../../world/noise';

export const ATLAS = { cols: 4, rows: 4 } as const;
export const Frame = {
  Smoke: 0,
  SmokeVariants: 8,
  Grit: 8,
  Drop: 9,
  Glow: 10,
  Ripple: 11,
  Line: 12,
} as const;
/** One pixel: The smoke pack is one or two metres large, 96 pixels can see a drum pack, 16 graphs only 384 x 384.*/
const TILE = 96;
/** A bunch of smoke from how many balls.*/
const LOBES = 9;

/** A grid of heights (u, v in Formation - 1.1.1 v up): returns [heat 0-1, spherical x, spherical y].*/
type Sample = readonly [number, number, number];

/** Smokeballs: LOBES balls, big, small in the middle, take the top of each dot to the surface (like the ball slams together) and add a little bit of a bump to the surface.*/
const billow = (variant: number, u: number, v: number): Sample => {
  let top = 0,
    nx = 0,
    ny = 0;
  for (let k = 0; k < LOBES; k += 1) {
    const ang = hash01(variant, k, 3) * 2 * Math.PI,
      out = k === 0 ? 0 : 0.25 + 0.4 * hash01(variant, k, 5),
      cx = Math.cos(ang) * out,
      cy = Math.sin(ang) * out,
      r = (k === 0 ? 0.55 : 0.22 + 0.25 * hash01(variant, k, 7)) * (1 - out * 0.35),
      dx = (u - cx) / r,
      dy = (v - cy) / r,
      d2 = dx * dx + dy * dy;
    if (d2 >= 1) continue;
    const h = Math.sqrt(1 - d2) * r;
    if (h > top) {
      top = h;
      nx = dx;
      ny = dy;
    }
  }
  const fine = layered(u * 6 + variant * 2.3, v * 6, 301 + variant, 2) * 0.12;
  return [Math.min(1, Math.max(0, top / 0.55 + fine)), nx, ny];
};

const sample = (tile: number, u: number, v: number): Sample => {
  const r = Math.hypot(u, v);
  if (tile < Frame.SmokeVariants) return billow(tile, u, v);
  if (tile === Frame.Grit) {
    const cloud = 1 - smoothstep(0.2, 1, r + layered(u * 2, v * 2, 211, 2) * 0.4),
      grains = smoothstep(0.05, 0.35, layered(u * 12, v * 12, 223, 2));
    return [cloud * (0.35 + 0.65 * grains), u * 0.4, v * 0.4];
  }
  if (tile === Frame.Drop)
    return r < 0.8 ? [Math.sqrt(1 - (r / 0.8) ** 2), u / 0.8, v / 0.8] : [0, 0, 0];
  if (tile === Frame.Glow) return [Math.exp(-r * r * 6), 0, 0];
  // Line: Horizontal is Goss Documentation, vertically full up to two ends (a few tails in one line, and the seams remain dark)
  if (tile === Frame.Line) return [Math.exp(-v * v * 6), 0, 0];
  if (tile === Frame.Ripple) {
    // The wave is ahead of the radius 0.82, followed by a weaker one; the Assets Line is leaning towards both sides of the peak.
    const s = (r - 0.82) / 0.06,
      ring = Math.exp(-s * s) + 0.35 * Math.exp(-(((r - 0.62) / 0.05) ** 2)),
      tilt = -2 * s * Math.exp(-s * s) * 0.5;
    return [ring, r > 1e-3 ? (u / r) * tilt : 0, r > 1e-3 ? (v / r) * tilt : 0];
  }
  return [0, 0, 0];
};

/** Build Atlas (RGBA8 data sticker, with mip).*/
export const makeParticleAtlas = () => {
  const w = TILE * ATLAS.cols,
    h = TILE * ATLAS.rows,
    data = new Uint8Array(w * h * 4);
  for (let tile = 0; tile < ATLAS.cols * ATLAS.rows; tile += 1) {
    const ox = (tile % ATLAS.cols) * TILE,
      oy = Math.floor(tile / ATLAS.cols) * TILE;
    for (let y = 0; y < TILE; y += 1)
      for (let x = 0; x < TILE; x += 1) {
        // Paste line 0 to lower of diamonds (v = - 1), v up
        const [d, nx, ny] = sample(tile, ((x + 0.5) / TILE) * 2 - 1, ((y + 0.5) / TILE) * 2 - 1),
          len = Math.hypot(nx, ny, 1),
          i = ((oy + y) * w + ox + x) * 4;
        data[i] = byte(0.5 + (0.5 * nx) / len);
        data[i + 1] = byte(0.5 + (0.5 * ny) / len);
        data[i + 2] = byte(d);
        data[i + 3] = byte(tile === Frame.Drop ? (d > 0 ? 1 : 0) : Math.min(1, d * 1.5));
      }
  }
  const tex = new DataTexture(data, w, h, RGBAFormat, UnsignedByteType);
  tex.magFilter = LinearFilter;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.colorSpace = NoColorSpace;
  tex.needsUpdate = true;
  return tex;
};

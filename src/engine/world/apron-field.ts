/**
 * Height field (meters), ponding water level and ponding water query on the wharf ground.
 *
 * - Height: settlement caused by heavy boxes, unevenness left by paving, drainage ditches every other section (water accumulates first on the edge of the ditch), and puddles and ruts added to the Berth 4 yard
 * (world/berth4-ground.ts); The last 1.5 m of the front edge of the pier slopes down towards the drainage outlet of the parapet, so that the water flows into the sea without accumulating water;
 * - Water level: The water stored on the ground (mm) comes in according to the intensity of rain, and flows out according to drainage and seepage. The water level rises and falls with the stored water: puddles in heavy rains obviously become larger and connected within one minute.
 * The rain stopped and slowly dried up;
 * - Places above PUDDLE_DEPTH below the water level are puddles: footsteps, impact points, rain splashes (gpu/wgsl/custom/rain-splash.wgsl),
 * The ground shader (gpu/wgsl/water/apron.wgsl) is judged based on the same water level and the same threshold.
 * What the shader gets is the mask map (fillMask: R height, G wheel polish, B oil) and the water level at this moment.
 */
import { smoothstep } from '../core/prelude';
import { yardHeight } from './berth4-ground';
import { YARD_LANES, YARD_PUDDLES, YARD_STACKS } from './levels/berth4-yard';
import { byte, layered } from './noise';

/** Height map storage range (meters): R 0 is HEIGHT_MIN, 1 is HEIGHT_MIN + HEIGHT_SPAN (8 bits, each level is about 0.5 mm). */
export const HEIGHT_MIN = -0.07;
export const HEIGHT_SPAN = 0.12;
/** How much lower than the water level is a puddle (meters): Water thinner than 2 mm is just wet and makes no sound when stepped on. */
export const PUDDLE_DEPTH = 0.002;
/** The yard data (puddle depth in levels/berth4-yard.ts, ruts in berth4-ground.ts) is measured in meters: pits are about 3 cm, ruts are about 2 cm. */
const YARD_UNIT = 0.15;
/** Drainage ditches in the yard: parallel to the shoreline, every DRAIN_SPACING; 1 m on each side of the ditch and DRAIN_DEPTH lower into the ditch. */
const DRAIN_SPACING = 24;
const DRAIN_DEPTH = 0.012;

/** Where the height map covers: w × h starting from x0 and z0 (world/ground-setup.ts is determined according to the level's site range). */
export interface FieldRect {
  x0: number;
  z0: number;
  w: number;
  h: number;
}
export interface FieldOpts {
  rect: FieldRect;
  /** shoreline x. */
  quayX: number;
  /** Plus puddles and ruts in the Berth 4 yard. */
  yard: boolean;
}

/**
 * The road surface itself (excluding yard):
 * - Settlement: about 11 m per piece, ±1.8 cm up and down (due to heavy boxes and trucks being pressed over the years);
 * - Unevenness: about 1.5 m in one wave, ±0.4 cm up and down (left during paving);
 * - Drainage ditch: Every DRAIN_SPACING from the shoreline to the land, the ditch edge goes down within 1 m;
 * - The last 1.5 m of the front edge of the pier slopes down 2 cm toward the parapet, and beyond that is the drainage outlet of the parapet (this section is treated as "no water accumulation": lift it above the water level).
 */
const baseHeight = (x: number, z: number, opts: FieldOpts) => {
  const fromQuay = opts.quayX - x,
    toDrain = Math.abs(fromQuay - Math.round(fromQuay / DRAIN_SPACING) * DRAIN_SPACING);
  return (
    layered(x / 11, z / 11, 13, 2) * 0.06 +
    layered(x / 1.5, z / 1.5, 29, 2) * 0.012 -
    DRAIN_DEPTH * (1 - smoothstep(0, 1, toDrain)) * (fromQuay > DRAIN_SPACING / 2 ? 1 : 0) +
    0.02 * Math.min(1, Math.max(0, (x - (opts.quayX - 1.5)) / 1.5))
  );
};
/** The area covered by puddles and driveways (including ruts): There are no pits or ruts outside. Most of the millions of pixels in the height map do not need to be compared one by one. */
const YARD_BOUNDS = (() => {
  const xs: number[] = [],
    zs: number[] = [];
  for (const [x, z, rx, rz] of YARD_PUDDLES) {
    xs.push(x - 2 * rx, x + 2 * rx);
    zs.push(z - 2 * rz, z + 2 * rz);
  }
  for (const lane of Object.values(YARD_LANES))
    for (const [x, z] of [lane.from, lane.to]) {
      xs.push(x - 3, x + 3);
      zs.push(z - 3, z + 3);
    }
  return { x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
})();
/** Puddles and ruts in stockyards (meters, negative numbers go downwards). */
const yardAt = (x: number, z: number) =>
  x < YARD_BOUNDS.x0 || x > YARD_BOUNDS.x1 || z < YARD_BOUNDS.z0 || z > YARD_BOUNDS.z1
    ? 0
    : yardHeight(x, z, (u, v) => layered(u, v, 47, 2) + 0.5) * YARD_UNIT;

/** The height of the road surface at (x, z) (meters, relative to the design elevation). */
export const heightAt = (x: number, z: number, opts: FieldOpts) =>
  baseHeight(x, z, opts) + (opts.yard ? yardAt(x, z) : 0);

/**
 * The place where the truck is parked (both ends of the lane) and the two ends of the box block (where the straddle carrier and reach stacker operate): the most oil leakage. Everywhere [x, z, radius m, shade].
 * Only Berth 4 has yard data; the other levels only have sporadic leaks (noise in fillMask).
 */
const OIL_SPOTS: ReadonlyArray<readonly [number, number, number, number]> = [
  ...Object.values(YARD_LANES).flatMap((l) => [
    [l.from[0], l.from[1], 2.5, 0.8] as const,
    [l.to[0], l.to[1], 2.5, 0.8] as const,
  ]),
  ...YARD_STACKS.map((s) => [s.at[0], s.at[1], 4, 0.4] as const),
];
const oilAt = (x: number, z: number, yard: boolean) => {
  const drip = smoothstep(0.2, 0.35, layered(x / 2.5, z / 2.5, 61, 2)) * 0.3;
  if (!yard) return drip;
  let spot = 0;
  for (const [ox, oz, r, k] of OIL_SPOTS) {
    const d2 = ((x - ox) ** 2 + (z - oz) ** 2) / (r * r);
    if (d2 < 1) spot = Math.max(spot, k * (1 - d2));
  }
  // The edges of the plaque are opened by the tires and are not round.
  return Math.max(drip, spot * smoothstep(-0.2, 0.2, layered(x / 1.2, z / 1.2, 67, 2)));
};

/**
 * Mask map for shader (w × h pixels, RGBA8, cells meters per pixel):
 * - R: height (from HEIGHT_MIN, one full HEIGHT_SPAN);
 * - G: The wheels are polished (the rutted area of the yard, both sides of the quayside bridge track: the places where the steel wheels and trucks have been repeatedly pressed become brighter and lighter);
 * - B: Oil stain.
 */
export const fillMask = (cell: number, opts: FieldOpts, rails: readonly number[]) => {
  const w = Math.round(opts.rect.w / cell),
    hgt = Math.round(opts.rect.h / cell),
    out = new Uint8Array(w * hgt * 4);
  for (let r = 0; r < hgt; r += 1) {
    const z = opts.rect.z0 + ((r + 0.5) * opts.rect.h) / hgt;
    for (let c = 0; c < w; c += 1) {
      const x = opts.rect.x0 + ((c + 0.5) * opts.rect.w) / w,
        i = (r * w + c) * 4,
        yard = opts.yard ? yardAt(x, z) : 0;
      let nearRail = 0;
      for (const rx of rails)
        nearRail = Math.max(nearRail, 1 - smoothstep(0.4, 1.5, Math.abs(x - rx)));
      out[i] = byte((baseHeight(x, z, opts) + yard - HEIGHT_MIN) / HEIGHT_SPAN);
      // The deeper the rut, the more it will be compressed (water puddles are also included, and the bottom of the pit will also be compressed to the surface).
      out[i + 1] = byte(
        Math.max((-yard / YARD_UNIT) * 5, nearRail * 0.7) + layered(x / 5, z / 5, 79, 2) * 0.25,
      );
      out[i + 2] = byte(oilAt(x, z, opts.yard));
      out[i + 3] = 255;
    }
  }
  return { data: out, w, h: hgt };
};

/** Rain intensity (mm/h): The shader's rain amount 0–1 corresponds to 1–40 mm/h (MAX_RATE of world/rain.ts, rain-shared.wgsl); no rain is 0. */
const rateOf = (rain: number) => (rain > 0.01 ? 1 + 39 * rain : 0);
/** The discharge time constant (s) of ground water: the rainwater outlet and infiltration drain the water. */
const DRAIN_S = 60;
/**
 * Replace water storage (mm) with water level (m): the water level is DRY_LEVEL when there is no rain. For every 1 mm more water stored, the water level rises LEVEL_PER_MM (water only accumulates in depressions and rises faster than spreading out).
 * According to the height field here (check apron-field.test.ts): During light rain, only the puddles and ditch edges of the stockyard have water. At the beginning (25 mm/h), there are puddles on the ground for a few percent.
 * Heavy rains of 40 mm/h can reach more than 10% and form continuous patches.
 */
const DRY_LEVEL = -0.0285;
const LEVEL_PER_MM = 0.0286;

/** Accumulated water on the ground: update(dt, rain) advances each frame according to the amount of rain; level is the water level at this moment (m). The game starts with rain's balanced water storage. */
export const createWater = (rain: number) => {
  // dS/dt = R / 3600 − S / τ, at equilibrium S = R·τ / 3600
  let stored = (rateOf(rain) * DRAIN_S) / 3600;
  return {
    update(dt: number, rainNow: number): void {
      const k = Math.min(1, dt / DRAIN_S);
      stored += ((rateOf(rainNow) * DRAIN_S) / 3600 - stored) * k;
    },
    get level() {
      return DRY_LEVEL + stored * LEVEL_PER_MM;
    },
  };
};

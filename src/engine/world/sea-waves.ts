/**
 * Waves: wave spectrum sampling, weights of three groups of wave positions, and sea surface displacement at a certain point.
 *
 * The waves are arranged according to the real ports (gpu/wgsl/water/sea.wgsl is drawn according to the same wave table and the same set of constants. The constants are passed through uniform and are only set here once):
 * - Inside the port: The wind zone is about 330 meters from the breakwater to the pier. According to JONSWAP’s limited wind zone formula, the wind and waves are only about ten centimeters and have a period of about one second;
 * - Outside the embankment: long-period swells, plus fully developed wind waves in the open sea;
 * - Entrance: The swell penetrates into the harbor from the entrance of the breakwater. There is more water directly opposite the entrance, and there are few shelter areas on both sides. The waves become weaker as they go into the harbor.
 * Each wave is a Gerstner wave, sampled from the wave spectrum in frequency segments. There are no breakwaters and swells at the riverbank pass, just wind and waves.
 */
import { smoothstep } from '../core/prelude';
import { SKYLINE } from './harbour-skyline';

const G = 9.81;
/** There are three groups of waves: swell outside the embankment, wind waves outside the embankment, and breaking waves in the harbor. */
export const Group = { Swell: 0, OpenSea: 1, Harbour: 2 } as const;
export type Group = (typeof Group)[keyof typeof Group];
export interface Wave {
  dir: readonly [number, number];
  amp: number;
  k: number;
  omega: number;
  phase: number;
  /** Gerstner's horizontal displacement coefficient (wave crest multi-crest). */
  q: number;
  group: Group;
}

/** Wind: 10 m/s (force 6, heavy rain), in the same direction as the rain (WIND from world/rain.ts), blowing from the sea to the pier. */
export const WIND_SPEED = 10;
const unit = (x: number, z: number) => [x / Math.hypot(x, z), z / Math.hypot(x, z)] as const;
export const WIND_DIR = unit(-2.4, 1.0);
/** The swell comes from the southeastern outer sea and goes towards the pier. */
const SWELL_DIR = unit(-1, 0.25);
/** Wind area in the harbor: pier to breakwater (m). */
const HARBOUR_FETCH = SKYLINE.breakwater.x - 30;
/** Wind area outside the embankment (m): about 20 km of open water outside the sea. */
const OPEN_FETCH = 20_000;
/** Surge outside the embankment: effective wave height (m), spectrum peak period (s). */
const SWELL = { hs: 1.2, tp: 9 };
/** The slot of the wave table in the shader (WAVES in sea.wgsl). */
export const WAVE_SLOTS = 14;

/**
 * Wave penetration at the mouth (sea.wgsl obtained the same set of numbers through uGate and uBreakwater): Transition within edge m on both sides of the embankment line; leave lit + shadow in the water area directly opposite the mouth.
 * Leave a shadow in the cover area on both sides of the entrance (soft m outside the end of the entrance and transition inside); from the embankment line to the harbor, every decay m decays to 1/e.
 * The magnitude is based on the diffraction coefficient of port workers: about 0.2–0.5 a few hundred meters behind the entrance, and about 0.1–0.2 in the shelter area.
 */
export const GATE = { edge: 15, soft: 40, shadow: 0.15, lit: 0.35, decay: 600 } as const;

/**
 * The grid of the sea surface grid (the seaGeometry of world/sea.ts is laid out according to it, the shader estimates the grid size according to it, and the sea surface height of the CPU is also used to filter out short waves that cannot be drawn by the grid):
 * Towards the sea, towards the land, and along z, there is a coordinate starting from first, magnifying grow times for each grid, and ending at cap.
 */
export const GRID = {
  sea: { first: 0.6, grow: 1.06, cap: 40 },
  land: { first: 4, grow: 1.12, cap: 60 },
  z: { first: 0.8, grow: 1.06, cap: 40 },
} as const;
/** The side length of the grid at (x, z) (m): The geometric sequence of the grid at a distance d is approximately first + (grow − 1)·d. */
export const cellAt = (x: number, z: number, quayX: number) => {
  const along = x >= quayX ? GRID.sea : GRID.land,
    cx = Math.min(along.cap, along.first + (along.grow - 1) * Math.abs(x - quayX)),
    cz = Math.min(GRID.z.cap, GRID.z.first + (GRID.z.grow - 1) * Math.abs(z));
  return Math.max(cx, cz);
};
/** How much displacement can a wave of wavelength lambda do on the grid cell: no displacement if it is shorter than four grids, and all displacements of eight grids or more will be done (to avoid jagged edges). */
export const shownOnGrid = (lambda: number, cell: number) => smoothstep(4 * cell, 8 * cell, lambda);

/** JONSWAP finite wind region: significant wave height and spectral peak period (Hasselmann et al. 1973, fit to CERC). */
const fetchLimited = (u: number, fetch: number) => {
  const x = (G * fetch) / (u * u);
  return { hs: (0.0016 * Math.sqrt(x) * u * u) / G, tp: (0.286 * Math.cbrt(x) * u) / G };
};

/** 0-1 random numbers with seeds (xorshift32), the wave table is built the same every time. */
const seeded = (seed: number) => {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return (s >>> 0) / 4_294_967_296;
  };
};

/** The shape of the JONSWAP spectrum (γ = 3.3) at the angular frequency w (not multiplied by a constant, corrected according to the effective wave height after sampling). */
const jonswap = (w: number, wp: number) => {
  const sigma = w <= wp ? 0.07 : 0.09,
    r = Math.exp(-((w - wp) ** 2) / (2 * sigma * sigma * wp * wp));
  return w ** -5 * Math.exp(-1.25 * (wp / w) ** 4) * 3.3 ** r;
};

/**
 * Take n waves from the JONSWAP spectrum: the frequency is equally divided from 0.75 times to 2.5 times of the spectrum peak. The energy of each segment is given to a wave, and the direction is spread out according to cos² distribution on both sides of the main direction.
 * (within spread radians). The wave height is corrected according to Hs = 4√m0, and the sum of the extracted waves is exactly this effective wave height.
 * Three groups of waves may be stacked together (outside the gate), and the wave crest steepness q·k·a of each wave does not exceed 0.3 / n: the three groups are stacked together and are less than 0.9, and the wave crest will not roll over.
 */
const sampleSpectrum = (
  sea: { hs: number; tp: number },
  dir: readonly [number, number],
  spread: number,
  n: number,
  group: Group,
  rand: () => number,
): Wave[] => {
  const wp = (2 * Math.PI) / sea.tp,
    w0 = wp * 0.75,
    dw = (wp * 2.5 - w0) / n,
    energy = Array.from({ length: n }, (_, i) => jonswap(w0 + (i + 0.5) * dw, wp) * dw),
    scale = (sea.hs / 4) ** 2 / energy.reduce((a, b) => a + b, 0);
  return energy.map((e, i) => {
    const omega = w0 + (i + rand()) * dw,
      k = (omega * omega) / G,
      amp = Math.sqrt(2 * e * scale),
      // Inverse function approximation of cos² direction distribution: declination angles mostly fall in the middle
      turn = spread * Math.asin(2 * rand() - 1) * (2 / Math.PI),
      c = Math.cos(turn),
      s = Math.sin(turn);
    return {
      dir: [dir[0] * c - dir[1] * s, dir[0] * s + dir[1] * c] as const,
      amp,
      k,
      omega,
      phase: rand() * 2 * Math.PI,
      q: Math.min(1, 0.3 / (n * Math.max(1e-6, k * amp))),
      group,
    };
  });
};

/** Wave table: 4 swells outside the embankment, 4 wind waves outside the embankment, and 6 breaking waves in the harbor (only breaking waves at riverbank checkpoints). */
export const buildWaves = (swell: boolean): Wave[] => {
  const rand = seeded(7_301);
  return [
    ...(swell ? sampleSpectrum(SWELL, SWELL_DIR, 0.25, 4, Group.Swell, rand) : []),
    ...(swell
      ? sampleSpectrum(fetchLimited(WIND_SPEED, OPEN_FETCH), WIND_DIR, 0.6, 4, Group.OpenSea, rand)
      : []),
    ...sampleSpectrum(
      fetchLimited(WIND_SPEED, HARBOUR_FETCH),
      WIND_DIR,
      0.7,
      6,
      Group.Harbour,
      rand,
    ),
  ].slice(0, WAVE_SLOTS);
};

/** The weights of three groups of waves at (x, z): [swell waves, wind waves outside the embankment, and breaking waves in the harbor]. groupWeights of sea.wgsl is the same formula. */
export const groupWeights = (x: number, z: number, swell: boolean): [number, number, number] => {
  if (!swell) return [0, 0, 1];
  const { x: bx, gap } = SKYLINE.breakwater,
    out = smoothstep(bx - GATE.edge, bx + GATE.edge, x),
    lit = smoothstep(gap[0] - GATE.soft, gap[0], z) * smoothstep(gap[1] + GATE.soft, gap[1], z),
    through = (GATE.shadow + GATE.lit * lit) * Math.exp(-Math.max(0, bx - x) / GATE.decay);
  return [out + (1 - out) * through, out, 1 - out];
};

/**
 * Displacement of the sea surface at a certain moment (x, z) [dx, dy, dz]: Like the vertex displacement of the shader, short waves that cannot be drawn by the mesh are not counted (the boat follows the visible water surface).
 */
export const surfaceAt = (
  waves: readonly Wave[],
  x: number,
  z: number,
  t: number,
  opts: { swell: boolean; quayX: number },
): [number, number, number] => {
  const w = groupWeights(x, z, opts.swell),
    cell = cellAt(x, z, opts.quayX),
    d: [number, number, number] = [0, 0, 0];
  for (const wave of waves) {
    const g = w[wave.group] * shownOnGrid((2 * Math.PI) / wave.k, cell),
      th = wave.k * (wave.dir[0] * x + wave.dir[1] * z) - wave.omega * t + wave.phase,
      h = wave.q * wave.amp * Math.cos(th) * g;
    d[0] += wave.dir[0] * h;
    d[1] += wave.amp * Math.sin(th) * g;
    d[2] += wave.dir[1] * h;
  }
  return d;
};

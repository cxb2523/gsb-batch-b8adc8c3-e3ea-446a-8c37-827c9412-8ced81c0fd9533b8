// The height of the moon scene's land as plain arithmetic, one step at a time, with nothing
// worked out ahead: what `moonAt` in src/looks/scene/moon.js must agree with (see
// land-heights.test.js). A change to the scene's land is made here as well.
import { beyond, ease } from './kit.js';

const GROUND = 0;

// The plain: the level dust the ridge stands on and things roll about on, in world x and
// z. The ground begins to rise and fall `RISE[0]` beyond it and has all its height
// `RISE[1]` beyond.
const PLAIN = { left: -24, right: 24, near: 16, far: -158 };

const RISE = [14, 110];

// The craters, set out for the scene's own view: each a bowl `deep` at its middle and
// `radius` across at `at` (world x, z), inside a rim `rim` high.
const CRATERS = [
  { at: [-135, -120], radius: 58, deep: 15, rim: 7 },
  { at: [150, -250], radius: 84, deep: 20, rim: 9 },
  { at: [-40, -560], radius: 150, deep: 30, rim: 15 },
  { at: [330, -70], radius: 50, deep: 13, rim: 6 },
  { at: [-360, -400], radius: 120, deep: 26, rim: 13 },
  { at: [470, -620], radius: 170, deep: 34, rim: 17 },
  { at: [-110, 230], radius: 80, deep: 18, rim: 9 },
  { at: [-700, -820], radius: 230, deep: 40, rim: 22 },
  { at: [230, 300], radius: 110, deep: 22, rim: 11 },
  { at: [60, -1050], radius: 260, deep: 42, rim: 24 },
];

// A crater's rim falls away over this share of its radius, outside and in.
const RIM_WIDE = 0.3;

// The mountains: each a rounded massif, `high` at `at`, falling away over `size` along and
// across it, turned `turn` radians.
const MOUNTAINS = [
  { at: [-620, -1050], size: [300, 170], turn: 0.3, high: 62 },
  { at: [560, -1250], size: [380, 200], turn: -0.25, high: 74 },
  { at: [-1250, -500], size: [300, 260], turn: 0.9, high: 90 },
  { at: [1200, -420], size: [280, 300], turn: -0.7, high: 84 },
  { at: [-20, -1900], size: [600, 260], turn: 0.05, high: 96 },
  { at: [-600, 560], size: [300, 240], turn: 0.4, high: 60 },
  { at: [650, 680], size: [320, 260], turn: -0.5, high: 66 },
];

// Between them the ground swells in long low waves: each `[x, z, phase]`, the world x and
// z of one wave's length and where in it the wave starts, `SWELL` high together.
const WAVES = [[230, 90, 0.7], [-120, 310, 2.6], [170, -260, 4.1]];

const SWELL = 7;

// The ground's height at the world x, z: level on the plain, and beyond it the craters,
// the mountains and the swell.
export function moonAt(x, z) {
  const out = beyond(PLAIN, x, z);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise <= 0) return GROUND;
  let high = 0;
  for (const crater of CRATERS) {
    const far = Math.hypot(x - crater.at[0], z - crater.at[1]) / crater.radius;
    if (far > 3) continue;
    if (far < 1) high -= crater.deep * (1 - far * far);
    high += crater.rim * Math.exp(-(((far - 1) / RIM_WIDE) ** 2));
  }
  for (const mountain of MOUNTAINS) {
    const dx = x - mountain.at[0];
    const dz = z - mountain.at[1];
    const along = (dx * Math.cos(mountain.turn) + dz * Math.sin(mountain.turn)) / mountain.size[0];
    const across = (dz * Math.cos(mountain.turn) - dx * Math.sin(mountain.turn)) / mountain.size[1];
    high += mountain.high * Math.exp(-(along * along + across * across));
  }
  let swell = 0;
  for (const [wx, wz, phase] of WAVES) swell += Math.sin(((x * wx + z * wz) / (wx * wx + wz * wz)) * 2 * Math.PI + phase);
  high += SWELL * (swell / WAVES.length);
  return GROUND + high * rise;
}

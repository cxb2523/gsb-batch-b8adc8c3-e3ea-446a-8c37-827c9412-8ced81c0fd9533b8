// The height of the hills scene's land as plain arithmetic, one step at a time, with nothing
// worked out ahead: what `landAt` in src/looks/scene/hills.js must agree with (see
// land-heights.test.js). A change to the scene's land is made here as well.
import { beyond, ease } from './kit.js';

const GROUND = 0;

// The lawn: the level ground the ridge stands on and things roll about on, in world x and
// z. The land begins to rise `RISE[0]` beyond it and has all its height `RISE[1]` beyond.
const LAWN = { left: -24, right: 24, near: 16, far: -158 };

const RISE = [26, 190];

// The downs, set out for the scene's own view: each a long rounded hill, `high` at `at`
// (world x, z), falling away over `size` along and across it, turned `turn` radians.
const DOWNS = [
  { at: [-210, -330], size: [170, 80], turn: 0.25, high: 30 },
  { at: [150, -420], size: [190, 90], turn: -0.2, high: 22 },
  { at: [-40, -700], size: [300, 120], turn: 0.05, high: 30 },
  { at: [-520, -560], size: [220, 130], turn: 0.5, high: 60 },
  { at: [480, -700], size: [260, 140], turn: -0.4, high: 62 },
  { at: [-230, 40], size: [90, 150], turn: 0.1, high: 24 },
  { at: [250, 10], size: [100, 160], turn: -0.15, high: 26 },
  { at: [20, 360], size: [260, 110], turn: 0, high: 40 },
];

// Past the downs the land rolls on in long waves: each `[x, z, phase]`, the world x and z
// of one wave's length and where in it the wave starts. `ROLL` is how high they stand,
// from none `ROLL_FROM[0]` beyond the lawn to all of it `ROLL_FROM[1]` beyond.
const WAVES = [[410, 130, 0.4], [-170, 520, 2.1], [260, -330, 4.4], [700, 60, 1.3]];

const ROLL = 16;

const ROLL_FROM = [150, 600];

// The land's height at the world x, z: level on the lawn, the downs and the rolling waves
// beyond it.
export function landAt(x, z) {
  const out = beyond(LAWN, x, z);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise <= 0) return GROUND;
  let high = 0;
  for (const down of DOWNS) {
    const dx = x - down.at[0];
    const dz = z - down.at[1];
    const along = (dx * Math.cos(down.turn) + dz * Math.sin(down.turn)) / down.size[0];
    const across = (dz * Math.cos(down.turn) - dx * Math.sin(down.turn)) / down.size[1];
    high += down.high * Math.exp(-(along * along + across * across));
  }
  let roll = 0;
  for (const [wx, wz, phase] of WAVES) roll += Math.sin(((x * wx + z * wz) / (wx * wx + wz * wz)) * 2 * Math.PI + phase);
  high += ROLL * (roll / WAVES.length * 0.5 + 0.5) * ease(ROLL_FROM[0], ROLL_FROM[1], out);
  return GROUND + high * rise;
}

// The height of the motocross scene's land as plain arithmetic, one step at a time, with nothing
// worked out ahead: what `trackAt` in src/looks/scene/motocross.js must agree with (see
// land-heights.test.js). A change to the scene's land is made here as well.
import { ease } from './kit.js';

const GROUND = 0;

// The track is dirt between two fences, each this far from its middle line, in world units.
const HALF = 19;

// Where the ridge can be, and in front of it, the track runs straight along world z. Past
// `from` it winds: as far as `sway` to either side of where it was, once each way in
// `long`, and not at all at first, easing into its bends over `over`.
const BENDS = { from: -190, sway: 70, long: 640, over: 260 };

// The track's own jumps, past where the ridge can reach: each a hump across it, `high` at
// the world z `at` and `long` from foot to foot.
const JUMPS = [
  { at: -208, long: 44, high: 5 },
  { at: -292, long: 60, high: 8 },
  { at: -404, long: 50, high: 6 },
  { at: -530, long: 72, high: 9 },
];

// A jump is lost in the bank beside it over this far beyond a fence.
const JUMP_ENDS = 9;

// Beyond each fence the grass rises in a bank to watch from: this high, from the first of
// these distances beyond the fence to the second.
const BANK = 3.4;

const BANK_OVER = [3, 22];

// The hills begin to rise `RISE[0]` beyond a fence and have all their height `RISE[1]`
// beyond, so that the track always lies in a valley of its own.
const RISE = [26, 210];

// The hills, set out for the scene's own view: each long and rounded, `high` at `at`
// (world x, z), falling away over `size` along and across it, turned `turn` radians.
const HILLS = [
  { at: [-230, -300], size: [180, 90], turn: 0.3, high: 34 },
  { at: [190, -380], size: [200, 90], turn: -0.25, high: 28 },
  { at: [-20, -780], size: [320, 130], turn: 0.05, high: 44 },
  { at: [-560, -600], size: [240, 140], turn: 0.5, high: 66 },
  { at: [520, -720], size: [270, 150], turn: -0.4, high: 70 },
  { at: [-250, 50], size: [100, 160], turn: 0.1, high: 26 },
  { at: [260, 20], size: [110, 170], turn: -0.15, high: 28 },
  { at: [30, 380], size: [260, 110], turn: 0, high: 40 },
];

// Past the hills the land rolls on in long waves: each `[x, z, phase]`, the world x and z
// of one wave's length and where in it the wave starts. `ROLL` is how high they stand,
// from none `ROLL_FROM[0]` beyond a fence to all of it `ROLL_FROM[1]` beyond.
const WAVES = [[390, 150, 0.9], [-190, 480, 2.6], [280, -310, 4.1], [660, 80, 1.7]];

const ROLL = 15;

const ROLL_FROM = [140, 580];

// How far the track's middle line is from world x 0 at the world z.
export const middleAt = (z) => {
  const past = BENDS.from - z;
  if (past <= 0) return 0;
  return BENDS.sway * ease(0, BENDS.over, past) * Math.sin((past / BENDS.long) * 2 * Math.PI);
};

// How high the track's own jumps stand at the world z.
const jumpAt = (z) => {
  let high = 0;
  for (const jump of JUMPS) {
    const t = Math.abs(z - jump.at) / (jump.long / 2);
    if (t < 1) high += jump.high * (0.5 + 0.5 * Math.cos(t * Math.PI));
  }
  return high;
};

// The land's height at the world x, z: the track, level where the ridge can be and with
// jumps of its own past that, the banks beside it, and the hills beyond them.
export function trackAt(x, z) {
  const out = Math.abs(x - middleAt(z)) - HALF;
  const jump = jumpAt(z);
  if (out <= 0) return GROUND + jump;
  let high = BANK * ease(BANK_OVER[0], BANK_OVER[1], out);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise > 0) {
    let hills = 0;
    for (const hill of HILLS) {
      const dx = x - hill.at[0];
      const dz = z - hill.at[1];
      const along = (dx * Math.cos(hill.turn) + dz * Math.sin(hill.turn)) / hill.size[0];
      const across = (dz * Math.cos(hill.turn) - dx * Math.sin(hill.turn)) / hill.size[1];
      hills += hill.high * Math.exp(-(along * along + across * across));
    }
    let roll = 0;
    for (const [wx, wz, phase] of WAVES) roll += Math.sin(((x * wx + z * wz) / (wx * wx + wz * wz)) * 2 * Math.PI + phase);
    hills += ROLL * (roll / WAVES.length * 0.5 + 0.5) * ease(ROLL_FROM[0], ROLL_FROM[1], out);
    high += hills * rise;
  }
  return GROUND + jump * (1 - ease(0, JUMP_ENDS, out)) + high;
}

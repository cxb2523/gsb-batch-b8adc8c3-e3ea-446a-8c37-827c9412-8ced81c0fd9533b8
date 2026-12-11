// The height of the northpole scene's land as plain arithmetic, one step at a time, with nothing
// worked out ahead: what `snowAt` in src/looks/scene/northpole.js must agree with (see
// land-heights.test.js). A change to the scene's land is made here as well.
import { beyond, ease } from './kit.js';

const GROUND = 0;

// The field: the level ground the ridge stands on and things roll about on, in world x
// and z. The land begins to rise `RISE[0]` beyond it and has all its height `RISE[1]` beyond.
const FIELD = { left: -24, right: 24, near: 16, far: -158 };

const RISE = [22, 190];

// The banks of snow, set out for the scene's own view: each long and rounded, `high` at
// `at` (world x, z), falling away over `size` along and across it, turned `turn` radians.
const BANKS = [
  { at: [-190, -300], size: [150, 80], turn: 0.3, high: 20 },
  { at: [170, -330], size: [160, 90], turn: -0.25, high: 18 },
  { at: [-10, -520], size: [280, 110], turn: 0.05, high: 24 },
  { at: [-230, 40], size: [90, 150], turn: 0.1, high: 22 },
  { at: [250, 10], size: [100, 160], turn: -0.15, high: 24 },
  { at: [20, 360], size: [260, 110], turn: 0, high: 36 },
];

// The mountains beyond them: each a point `high` over `at`, with its foot `wide` from it.
const PEAKS = [
  { at: [-760, -1250], wide: 430, high: 150, turn: 0.4 },
  { at: [-330, -1500], wide: 400, high: 125, turn: 2.2 },
  { at: [130, -1380], wide: 460, high: 175, turn: 4.1 },
  { at: [820, -1100], wide: 410, high: 140, turn: 1.3 },
  { at: [1150, -700], wide: 380, high: 120, turn: 3.0 },
  { at: [-1200, -620], wide: 400, high: 125, turn: 5.2 },
  { at: [-800, 620], wide: 420, high: 150, turn: 0.9 },
  { at: [760, 700], wide: 420, high: 140, turn: 2.6 },
];

// A mountain's foot runs out in spurs: this many round it, each this share of its width
// further out than the hollows between them.
const SPURS = { count: 5, deep: 0.16 };

// How far a mountain's point is rounded off, as a share of its width.
const BLUNT = 0.14;

// Between them the snow lies in long waves: each `[x, z, phase]`, the world x and z of one
// wave's length and where in it the wave starts. `ROLL` is how high they stand, from none
// `ROLL_FROM[0]` beyond the field to all of it `ROLL_FROM[1]` beyond.
const WAVES = [[410, 130, 0.4], [-170, 520, 2.1], [260, -330, 4.4], [700, 60, 1.3]];

const ROLL = 12;

const ROLL_FROM = [150, 600];

// The pole: where it stands, in world x and z, on a mound of snow this high and this far
// across; how high it is and how thick; how far up it one turn of its stripe takes; and
// the radius of the gilt ball on top of it, which sits on a collar this high.
const POLE = { at: [31, -212], mound: [2.6, 13], high: 30, thick: 1.25, pitch: 7, ball: 2.3, collar: 0.7 };

// The land's height at the world x, z: level on the field, then banks of snow and the
// long waves between them, the mound the pole stands on, and the mountains far off.
export function snowAt(x, z) {
  const out = beyond(FIELD, x, z);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise <= 0) return GROUND;
  let high = 0;
  for (const bank of BANKS) {
    const dx = x - bank.at[0];
    const dz = z - bank.at[1];
    const along = (dx * Math.cos(bank.turn) + dz * Math.sin(bank.turn)) / bank.size[0];
    const across = (dz * Math.cos(bank.turn) - dx * Math.sin(bank.turn)) / bank.size[1];
    high += bank.high * Math.exp(-(along * along + across * across));
  }
  for (const peak of PEAKS) {
    const dx = x - peak.at[0];
    const dz = z - peak.at[1];
    const foot = peak.wide * (1 + SPURS.deep * Math.sin(Math.atan2(dz, dx) * SPURS.count + peak.turn));
    // Its point is rounded off, or the land's coarse mesh out there would chip it.
    const far = Math.hypot(Math.hypot(dx, dz) / foot, BLUNT);
    if (far < 1) high += peak.high * ((1 - far) / (1 - BLUNT)) ** 2;
  }
  let roll = 0;
  for (const [wx, wz, phase] of WAVES) roll += Math.sin(((x * wx + z * wz) / (wx * wx + wz * wz)) * 2 * Math.PI + phase);
  high += ROLL * (roll / WAVES.length * 0.5 + 0.5) * ease(ROLL_FROM[0], ROLL_FROM[1], out);
  const [mound, across] = POLE.mound;
  const from = Math.hypot(x - POLE.at[0], z - POLE.at[1]) / across;
  return GROUND + high * rise + mound * Math.exp(-from * from * 4);
}

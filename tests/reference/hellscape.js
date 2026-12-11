// The height of the hellscape scene's land as plain arithmetic, one step at a time, with nothing
// worked out ahead: what `hellAt` in src/looks/scene/hellscape.js must agree with (see
// land-heights.test.js). A change to the scene's land is made here as well.
import { ease } from './kit.js';

const GROUND = 0;

// The river is lava between two cliffs, each this far from its middle line, in world units.
const HALF = 22;

// The volcano: where it stands in world x and z, how far its foot reaches, how high its
// rim stands and how far its foot sinks under the land, the crater's radius and depth,
// and how deep its flanks are cut by gullies, in this many round it.
const VOLCANO = { at: [-58, -640], foot: 330, high: 64, sunk: 4, crater: 22, deep: 9, gully: 0.09, gullies: 11 };

// Where the ridge can be, and in front of it, the river runs straight along world z. Past
// `from` it bends away to the volcano's foot, swinging `sway` to either side of the
// straight way there once each way in `long`, easing into its bends over `over`.
const BENDS = { from: -170, sway: 34, long: 300, over: 160 };

const RUN = BENDS.from - VOLCANO.at[1];

// Beyond the river a cliff rises this high, from the first of these distances beyond its
// edge to the second, and the crags begin to rise `RISE[0]` beyond and have all their
// height `RISE[1]` beyond.
const CLIFF = 7;

const CLIFF_OVER = [0.4, 4.5];

const RISE = [9, 170];

// The crags: each a long sharp ridge, `[x, z, phase, high]`, the world x and z of one
// ridge's length and where in it the ridge starts, and how high it stands.
const CRAGS = [[97, 41, 0.6, 26], [-53, 131, 2.4, 22], [161, -74, 4.1, 15], [-211, -117, 1.3, 18], [37, -61, 5.2, 7]];

// Sharp peaks further off: each a point `high` over `at`, with its foot `wide` from it.
const PEAKS = [
  { at: [-520, -820], wide: 300, high: 140 },
  { at: [380, -900], wide: 360, high: 170 },
  { at: [760, -420], wide: 300, high: 120 },
  { at: [-880, -300], wide: 320, high: 130 },
  { at: [-600, 520], wide: 360, high: 150 },
  { at: [620, 560], wide: 360, high: 140 },
];

// The crags give way to a plain round the volcano's foot, from this share of its reach to
// this one.
const PLAIN = [0.95, 1.4];

// How far the river's middle line is from world x 0 at the world z: numbers in, a number
// out, or nodes in, a node out.
export const middleAt = (z) => {
  const past = BENDS.from - z;
  if (past <= 0) return 0;
  const toward = ease(0, RUN, past);
  return VOLCANO.at[0] * toward + BENDS.sway * ease(0, BENDS.over, past) * (1 - ease(RUN * 0.6, RUN, past)) * Math.sin((past / BENDS.long) * 2 * Math.PI);
};

// The land's height at the world x, z: level along the river, cliffs beside it, the crags
// beyond them, easing down to a plain round the volcano, and the peaks far off. The volcano
// itself is drawn apart from the land, more finely.
export function hellAt(x, z) {
  const out = Math.abs(x - middleAt(z)) - HALF;
  if (out <= 0) return GROUND;
  let high = CLIFF * ease(CLIFF_OVER[0], CLIFF_OVER[1], out);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise > 0) {
    let crags = 0;
    for (const [wx, wz, phase, tall] of CRAGS) {
      const ridge = 1 - Math.abs(Math.sin(((x * wx + z * wz) / (wx * wx + wz * wz)) * Math.PI + phase));
      crags += tall * ridge * ridge;
    }
    for (const peak of PEAKS) {
      const far = Math.hypot(x - peak.at[0], z - peak.at[1]) / peak.wide;
      if (far < 1) crags += peak.high * (1 - far) ** 1.6;
    }
    const plain = ease(VOLCANO.foot * PLAIN[0], VOLCANO.foot * PLAIN[1], Math.hypot(x - VOLCANO.at[0], z - VOLCANO.at[1]));
    high += crags * rise * plain;
  }
  return GROUND + high;
}

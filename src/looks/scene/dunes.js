// A desert of dunes, as a model landscape has it: the ridge's sheet is a floor of sand that
// the music raises into dunes, and round it the sand runs away to the horizon in long
// crested waves, each with a gentle side to the wind and a steep one in its lee. The ground
// is solid, so what is dropped on it bounces and rolls down into the hollows, and is thrown
// out again as they rise.
//
// What a scene takes is listed by slot, as in sea.js.
import { SAND } from '../lib/flock.js';
import { LEAST, SEEN, beyond, ease, land, landRules } from '../lib/land-kit.js';

const GROUND = 0;
// The air over the sand is dusty: clear nearer than `from`, in world units from the
// camera, then paling with distance, to all but `left` of what it will ever be in `reach`
// further.
const HAZE = { from: 220, reach: 1700, left: 1 / Math.E };
// The floor: the level sand the ridge stands on and things roll about on, in world x and
// z. The land begins to rise `RISE[0]` beyond it and has all its height `RISE[1]` beyond.
const FLOOR = { left: -24, right: 24, near: 16, far: -158 };
const RISE = [22, 150];
// A dune's side in the lee of the wind is this many times steeper than its side to the
// wind, and a wave of sand has its crest this share of the way from one trough to the next.
const LEE = 2.8;
const BRINK = 0.74;
// The great dunes, set out for the scene's own view: each a long crest, `high` at `at`
// (world x, z), reaching `size[0]` along the crest and `size[1]` down its side to the
// wind, turned `turn` radians (at 0 its lee faces the camera), and its ends swept
// downwind by `bend` of its width, as the wind bends a dune into a crescent.
const DUNES = [
  { at: [-250, -300], size: [200, 90], turn: 0.5, high: 46, bend: 0.5 },
  { at: [210, -380], size: [230, 100], turn: -0.25, high: 40, bend: 0.4 },
  { at: [-30, -760], size: [380, 150], turn: 0.1, high: 62, bend: 0.3 },
  { at: [-640, -620], size: [300, 160], turn: 0.7, high: 90, bend: 0.3 },
  { at: [600, -780], size: [320, 170], turn: -0.5, high: 96, bend: 0.3 },
  { at: [-250, 70], size: [120, 140], turn: 1.2, high: 30, bend: 0.2 },
  { at: [270, 40], size: [120, 150], turn: -1.1, high: 32, bend: 0.2 },
  { at: [30, 420], size: [300, 120], turn: 0.1, high: 50, bend: 0.3 },
];
// Between the great dunes the sand lies in waves: each `[x, z, phase]`, the world x and z
// of one wave's length, pointing downwind, and where in it the wave starts. `SWELL` is how
// high they stand, from none `SWELL_FROM[0]` beyond the floor to all of it `SWELL_FROM[1]`
// beyond. They stand taller in some places than others, over this many world units.
const WAVES = [[70, 150, 0.4], [-60, 190, 2.1], [120, 90, 4.4]];
const SWELL = 15;
const SWELL_FROM = [60, 420];
const PATCHY = 520;

// One wave of sand, 0 to 1, at `p` of the way from one trough to the next (any number): a
// rounded rise to the wind, a brink, and a steep fall in the lee.
const wave = (p) => {
  const t = p - Math.floor(p);
  return t < BRINK ? Math.sin((t / BRINK) * Math.PI * 0.5) ** 2 : (1 - (t - BRINK) / (1 - BRINK)) ** 2;
};

// The great dunes as the land's height reads them: each one's middle, what turns a step in
// world x and z into steps along its crest and down its side to the wind, in its own
// sizes, and how far off it still adds `LEAST` to the land, in those sizes, squared.
const CRESTS = DUNES.map(({ at, size, turn, high, bend }) => ({
  x: at[0],
  z: at[1],
  alongX: Math.cos(turn) / size[0],
  alongZ: Math.sin(turn) / size[0],
  acrossX: -Math.sin(turn) / size[1],
  acrossZ: Math.cos(turn) / size[1],
  reach: Math.log(high / LEAST),
  high,
  bend,
}));
// How far through each wave of sand a step in world x and z goes, in waves, and its phase.
const SETS = WAVES.map(([wx, wz, phase]) => [wx / (wx * wx + wz * wz), wz / (wx * wx + wz * wz), phase]);

// The land's height at the world x, z: level on the floor, the dunes and the waves of sand
// beyond it.
export function duneAt(x, z) {
  const out = beyond(FLOOR, x, z);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise <= 0) return GROUND;
  let high = 0;
  for (let i = 0; i < CRESTS.length; i++) {
    const dune = CRESTS[i];
    const dx = x - dune.x;
    const dz = z - dune.z;
    const along = dx * dune.alongX + dz * dune.alongZ;
    const across = dx * dune.acrossX + dz * dune.acrossZ - dune.bend * along * along;
    const side = across > 0 ? across * LEE : across;
    const off = along * along + side * side;
    if (off < dune.reach) high += dune.high * Math.exp(-off);
  }
  let swell = 0;
  for (let i = 0; i < SETS.length; i++) swell += wave(x * SETS[i][0] + z * SETS[i][1] + SETS[i][2]);
  const patch = 0.6 + 0.4 * Math.sin((x * 0.83 + z * 0.56) / PATCHY * 2 * Math.PI) * Math.sin((z * 0.9 - x * 0.44) / PATCHY * 2 * Math.PI);
  high += SWELL * (swell / WAVES.length) * patch * ease(SWELL_FROM[0], SWELL_FROM[1], out);
  return GROUND + high * rise;
}

export default {
  name: 'dunes',
  shapes: ['flat'],
  lines: ['sand'],
  objects: ['balls', 'cubes', 'worms', 'torus', 'tubecube'],
  backdrops: ['moons', 'dusk', 'plain', 'summer', 'daydream', 'retrosun', 'smokies', 'gasgiant', 'eclipse', 'aurora', 'stargazer', 'nebula', 'glyphfall', 'cinders'],
  rules: landRules(GROUND),
  // Seen from low over the floor and a little to one side, close enough that the ridge fills
  // about half the picture, with the horizon in the upper part of it and the dunes along it.
  layout: { sleeve: false, azimuth: 9.1, tilt: 4, framing: 19.05, target: [-0.4, 5.4, -4.24], reach: SEEN, orbit: { azimuth: [-70, 70], polar: [55, 88] } },
  // Gusts of wind brush the sand with the treble.
  build: (s) => land(s, { heightAt: duneAt, ground: GROUND, fibre: SAND, haze: HAZE }),
};

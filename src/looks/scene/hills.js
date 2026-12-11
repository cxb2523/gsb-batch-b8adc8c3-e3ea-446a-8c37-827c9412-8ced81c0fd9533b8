// Green downs under an open sky, as a model landscape has them: the ridge's sheet is a lawn
// of flock that the music raises into hills, and round it the land rolls away to the
// horizon. The ground is solid, so what is dropped on it bounces and rolls down into the
// hollows, and is thrown out again as they rise.
//
// What a scene takes is listed by slot, as in sea.js.
import { GRASS } from '../lib/flock.js';
import { SEEN, beyond, ease, land, landRules, rolling, rounded } from '../lib/land-kit.js';

const GROUND = 0;
// The air over the land: clear nearer than `from`, in world units from the camera, then
// paling with distance, to all but `left` of what it will ever be in `reach` further.
const HAZE = { from: 400, reach: 2800, left: 1 / Math.E };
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

const downs = rounded(DOWNS);
const waves = rolling(WAVES);

// The land's height at the world x, z: level on the lawn, the downs and the rolling waves
// beyond it.
export function landAt(x, z) {
  const out = beyond(LAWN, x, z);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise <= 0) return GROUND;
  const high = downs(x, z) + ROLL * (waves(x, z) / WAVES.length * 0.5 + 0.5) * ease(ROLL_FROM[0], ROLL_FROM[1], out);
  return GROUND + high * rise;
}

export default {
  name: 'hills',
  shapes: ['flat'],
  lines: ['turf'],
  objects: ['balls', 'cubes', 'trees', 'torus', 'tubecube'],
  backdrops: ['summer', 'daydream', 'plain', 'dusk', 'retrosun', 'smokies', 'gasgiant', 'eclipse', 'aurora', 'stargazer', 'nebula', 'glyphfall', 'cinders', 'moons'],
  rules: landRules(GROUND),
  // Seen from low over the lawn and a little to one side, close enough that the ridge fills
  // about half the picture, with the horizon in the upper part of it and the downs along it.
  layout: { sleeve: false, azimuth: 9.1, tilt: 5, framing: 19.05, target: [-0.4, 4.4, -4.24], reach: SEEN, orbit: { azimuth: [-70, 70], polar: [55, 88] } },
  // Cloud shadows drift over the land, and gusts of wind brush it with the treble.
  build: (s) => land(s, { heightAt: landAt, ground: GROUND, fibre: GRASS, haze: HAZE, clouds: true }),
};

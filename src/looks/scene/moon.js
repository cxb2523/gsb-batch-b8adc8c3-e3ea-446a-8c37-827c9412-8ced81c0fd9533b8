// The surface of a moon: grey dust under a black sky, with no air, so that nothing pales
// with distance and the one low light is hard. The ridge's sheet is a plain of dust that
// the music raises into peaks, each throwing a long clean shadow, and round it the ground
// runs away to the horizon, pitted with craters and rising into rounded mountains. Things
// weigh little here: what is dropped falls slowly and bounces high.
//
// What a scene takes is listed by slot, as in sea.js.
import { DUST, SUN, SUN_SIDE, browShadow, dust } from '../lib/dust.js';
import { LEAST, SEEN, beyond, ease, land, landRules, rolling, rounded } from '../lib/land-kit.js';

const GROUND = 0;
// How heavy things are, in world units a second squared: about a third of what they are
// on the other lands.
const GRAVITY = 9;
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

// The craters as the ground's height reads them: each one's middle, one over its radius,
// and how far from its middle its rim still adds `LEAST` to the ground, in world units,
// squared.
const BOWLS = CRATERS.map(({ at, radius, deep, rim }) => {
  const reach = Math.min(3, 1 + RIM_WIDE * Math.sqrt(Math.log(rim / LEAST)));
  return { x: at[0], z: at[1], per: 1 / radius, reach: (reach * radius) ** 2, deep, rim };
});
const mountains = rounded(MOUNTAINS);
const waves = rolling(WAVES);

// The ground's height at the world x, z: level on the plain, and beyond it the craters,
// the mountains and the swell.
export function moonAt(x, z) {
  const rise = ease(RISE[0], RISE[1], beyond(PLAIN, x, z));
  if (rise <= 0) return GROUND;
  let high = mountains(x, z) + SWELL * (waves(x, z) / WAVES.length);
  for (let i = 0; i < BOWLS.length; i++) {
    const bowl = BOWLS[i];
    const dx = x - bowl.x;
    const dz = z - bowl.z;
    const square = dx * dx + dz * dz;
    if (square > bowl.reach) continue;
    const far = Math.sqrt(square) * bowl.per;
    if (far < 1) high -= bowl.deep * (1 - far * far);
    const off = (far - 1) / RIM_WIDE;
    high += bowl.rim * Math.exp(-(off * off));
  }
  return GROUND + high * rise;
}

export default {
  name: 'moon',
  shapes: ['flat'],
  lines: ['dust'],
  objects: ['balls', 'cubes', 'teapots', 'ships', 'landers', 'torus', 'tubecube'],
  backdrops: ['earthrise', 'stargazer', 'nebula', 'gasgiant', 'eclipse', 'moons', 'aurora', 'plain', 'dusk', 'retrosun', 'glyphfall', 'cinders', 'smokies', 'daydream', 'summer'],
  rules: landRules(GROUND, { gravity: GRAVITY }),
  // Seen from low over the plain, almost level and almost straight on, with the horizon
  // across the middle of the picture and as much sky over it as ground under it.
  layout: { sleeve: false, azimuth: -2.8, tilt: 1.99, framing: 19.05, target: [0, 6.38, -4.55], reach: SEEN, orbit: { azimuth: [-70, 70], polar: [55, 88] } },
  build: (s) => land(s, { heightAt: moonAt, ground: GROUND, fibre: DUST, finish: dust, hard: { sun: SUN, side: SUN_SIDE, shadow: browShadow } }),
};

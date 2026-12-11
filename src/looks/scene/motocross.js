// A motocross track through green hills, as a model landscape has it: the ridge's sheet is
// the packed dirt of the track, which the music raises into jumps, and the track runs on
// from it between two fences, over jumps of its own, and winds away into the hills. Along
// the fences are boards in the palette's colours, straw bales, pennants on poles and an
// arch over the track. The ground is solid, so what is dropped on it bounces and rolls
// down into the hollows, and is thrown out again as they rise.
//
// What a scene takes is listed by slot, as in sea.js.
import { BoxGeometry, BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, Quaternion, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, floor, fract, mix, mx_noise_float, positionLocal, positionWorld, select, sin, smoothstep, step, vec3 } from 'three/tsl';
import { DIRT, GRASS, flockColour } from '../lib/flock.js';
import { SEEN, ease, land, landRules, rolling, rounded } from '../lib/land-kit.js';
import { shiny } from '../lib/object-kit.js';

const GROUND = 0;
// The air over the land: clear nearer than `from`, in world units from the camera, then
// paling with distance, to all but `left` of what it will ever be in `reach` further.
const HAZE = { from: 320, reach: 2400, left: 1 / Math.E };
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
// The dirt gives way to grass between these distances beyond a fence, along an edge that
// wanders this far either way, in patches this many to a world unit.
const VERGE = [0.8, 3.4];
const RAGGED = 1.3;
const PATCHES = 0.3;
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

// The fences: from this far in front of the ridge to this far behind it, in world z, in
// boards this long. A board is this high and this thick and stands this far clear of the
// ground, between posts this thick that stand this much higher.
const FENCED = [150, -930];
const BOARD = { long: 7, high: 1.7, thick: 0.16, clear: 0.25 };
const POST = { thick: 0.34, over: 0.35 };
// Straw bales lie along the foot of each fence, on the track's side of it, as far back as
// this world z: each this long, deep and high, this far apart, and every so many of them
// has another on top of it.
const BALES_TO = -196;
const BALE = { long: 2.3, deep: 1.15, high: 1.05, gap: 0.12, stacked: 5 };
// A bale's straw, and how much darker or paler one bale is than the next.
const STRAW = [0.86, 0.7, 0.36];
const STRAW_UNEVEN = 0.14;
// Every so many posts is a pole this high with a pennant on it, this long and this deep at
// the pole. A pennant flaps this far at its tip, in world units, this many times a second,
// in this many waves along it.
const POLE = { every: 4, high: 6.2, thick: 0.1 };
const PENNANT = { long: 2.6, deep: 1.25 };
const FLAPS = { far: 0.32, rate: 1.4, waves: 0.9 };
// The arch over the track, at this world z: two legs this thick outside the fences, and
// across them a beam whose foot is this high, in three bands this high in all and this
// thick; the middle band is chequered in squares this big.
const ARCH = { at: -176, leg: 1.5, foot: 10.5, high: 3.3, thick: 1.3, check: 0.55 };
// The paint: white, and the grey of the poles.
const WHITE = [0.93, 0.93, 0.9];
const GREY = [0.34, 0.34, 0.36];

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

const hillsAt = rounded(HILLS);
const waves = rolling(WAVES);

// The land's height at the world x, z: the track, level where the ridge can be and with
// jumps of its own past that, the banks beside it, and the hills beyond them.
export function trackAt(x, z) {
  const out = Math.abs(x - middleAt(z)) - HALF;
  const jump = jumpAt(z);
  if (out <= 0) return GROUND + jump;
  let high = BANK * ease(BANK_OVER[0], BANK_OVER[1], out);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise > 0) {
    const hills = hillsAt(x, z) + ROLL * (waves(x, z) / WAVES.length * 0.5 + 0.5) * ease(ROLL_FROM[0], ROLL_FROM[1], out);
    high += hills * rise;
  }
  return GROUND + jump * (1 - ease(0, JUMP_ENDS, out)) + high;
}

// The geometry `geometry` in flat faces, painted the paint number `tone`, `lit` times as
// bright as the paint is.
function as(tone, geometry, lit = 1) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  flat.computeVertexNormals();
  const count = flat.getAttribute('position').count;
  flat.setAttribute('tone', new BufferAttribute(new Float32Array(count).fill(tone), 1));
  flat.setAttribute('lit', new BufferAttribute(new Float32Array(count).fill(lit), 1));
  return flat;
}

const AHEAD = new Vector3(0, 0, 1);

// A slab `wide` across and `high` tall whose length lies from the point `from` to the
// point `to`, both at its foot.
function slab(from, to, wide, high) {
  const way = new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const long = way.length();
  return new BoxGeometry(wide, high, long)
    .translate(0, high / 2, 0)
    .applyQuaternion(new Quaternion().setFromUnitVectors(AHEAD, way.normalize()))
    .translate((from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2);
}

// A box standing on the point `at`, turned `turn` radians about its upright.
const box = (at, [wide, high, deep], turn = 0) => new BoxGeometry(wide, high, deep).translate(0, high / 2, 0).rotateY(turn).translate(...at);

// What stands still beside the track, as one geometry: the boards and posts of the two
// fences, the bales at their feet, the poles and the arch. Its paints are numbered: 0 to
// 2 the palette's three colours, 3 white, 4 straw, 5 grey, 6 chequers.
function trackside() {
  const parts = [];
  const boards = Math.ceil((FENCED[0] - FENCED[1]) / BOARD.long);
  for (const side of [-1, 1]) {
    // Where the fence stands at the world z, at its foot.
    const foot = (z) => {
      const x = middleAt(z) + side * HALF;
      return [x, trackAt(x, z), z];
    };
    for (let n = 0; n < boards; n++) {
      const from = foot(FENCED[0] - n * BOARD.long);
      const to = foot(FENCED[0] - (n + 1) * BOARD.long);
      const lift = ([x, y, z]) => [x, y + BOARD.clear, z];
      parts.push(as((n + (side > 0 ? 2 : 0)) % 4, slab(lift(from), lift(to), BOARD.thick, BOARD.high)));
      const pole = n % POLE.every === 0;
      parts.push(as(pole ? 5 : 3, box(from, pole ? [POLE.thick * 2, POLE.high, POLE.thick * 2] : [POST.thick, BOARD.clear + BOARD.high + POST.over, POST.thick])));
    }
    // The bales, end to end on the track's side of the fence.
    const reach = BALE.long + BALE.gap;
    const bales = Math.floor((FENCED[0] - BALES_TO) / reach);
    for (let n = 0; n < bales; n++) {
      const z = FENCED[0] - (n + 0.5) * reach;
      const x = side * (HALF - BOARD.thick - BALE.deep * 0.5 - 0.1);
      // Each lies a little askew, and is a little paler or darker than the next.
      const wobble = Math.sin(n * 12.9898 + side * 4.1) * 43758.5453;
      const uneven = wobble - Math.floor(wobble);
      const turn = (uneven - 0.5) * 0.14;
      const lit = 1 + (uneven - 0.5) * 2 * STRAW_UNEVEN;
      parts.push(as(4, box([x, trackAt(x, z), z], [BALE.deep, BALE.high, BALE.long], turn), lit));
      if (n % BALE.stacked === 2) parts.push(as(4, box([x + side * 0.08, trackAt(x, z) + BALE.high, z + reach * 0.5], [BALE.deep, BALE.high, BALE.long], -turn * 2), 2 - lit));
    }
  }
  // The arch: a leg outside each fence, and the beam across them in three bands.
  const out = HALF + POST.thick + ARCH.leg / 2;
  for (const side of [-1, 1]) parts.push(as(3, box([side * out, trackAt(side * out, ARCH.at), ARCH.at], [ARCH.leg, ARCH.foot + ARCH.high, ARCH.leg])));
  const band = ARCH.high / 3;
  [0, 6, 2].forEach((tone, n) => parts.push(as(tone, box([0, ARCH.foot + n * band, ARCH.at], [out * 2 - ARCH.leg, band, ARCH.thick + (tone === 6 ? 0.1 : 0)]))));
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

// The pennants on the poles, as one geometry: each a triangle flying downwind from its
// pole's top, with `tone`, its paint, and `tip`, how far each point is from the pole, 0 to 1.
function pennants() {
  const position = [];
  const tone = [];
  const tip = [];
  const boards = Math.ceil((FENCED[0] - FENCED[1]) / BOARD.long);
  for (const side of [-1, 1]) {
    for (let n = 0; n < boards; n += POLE.every) {
      const z = FENCED[0] - n * BOARD.long;
      const x = middleAt(z) + side * HALF;
      const top = trackAt(x, z) + POLE.high;
      position.push(x, top, z, x, top - PENNANT.deep, z, x, top - PENNANT.deep / 2, z - PENNANT.long);
      const paint = (n / POLE.every + (side > 0 ? 1 : 0)) % 3;
      tone.push(paint, paint, paint);
      tip.push(0, 0, 1);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('tone', new BufferAttribute(new Float32Array(tone), 1));
  geometry.setAttribute('tip', new BufferAttribute(new Float32Array(tip), 1));
  geometry.computeVertexNormals();
  return geometry;
}

export default {
  name: 'motocross',
  shapes: ['flat'],
  lines: ['dirt'],
  objects: ['riders', 'balls', 'cubes', 'torus', 'tubecube'],
  backdrops: ['summer', 'daydream', 'plain', 'dusk', 'retrosun', 'smokies', 'gasgiant', 'eclipse', 'aurora', 'stargazer', 'nebula', 'glyphfall', 'cinders', 'moons'],
  rules: landRules(GROUND),
  // Seen from low over the track and a little to one side, close enough that the ridge
  // fills about half the picture, with the fences running away to either side of it.
  layout: { sleeve: false, azimuth: 17, tilt: 7.5, framing: 19.05, target: [-0.4, 4.6, -6], reach: SEEN, orbit: { azimuth: [-70, 70], polar: [55, 88] } },
  // Cloud shadows drift over the land, and gusts of wind brush it with the treble.
  build: (s) => {
    // The land is dirt between the fences and grass outside them.
    const colour = (world) => {
      const past = float(BENDS.from).sub(world.z).max(0);
      const middle = smoothstep(0, BENDS.over, past).mul(sin(past.mul((2 * Math.PI) / BENDS.long))).mul(BENDS.sway);
      const wander = mx_noise_float(vec3(world.x.mul(PATCHES), 0, world.z.mul(PATCHES))).mul(RAGGED);
      const out = world.x.sub(middle).abs().sub(HALF).add(wander);
      return mix(flockColour(DIRT, world), flockColour(GRASS, world), smoothstep(VERGE[0], VERGE[1], out));
    };
    const made = land(s, { heightAt: trackAt, ground: GROUND, fibre: GRASS, haze: HAZE, clouds: true, colour });

    // What stands beside the track is painted, and pales with distance as the land does.
    const o = { shared: s, light: made.ridge.light, sky: made.ridge.sky, air: made.ridge.air, rules: { ground: GROUND } };
    const tone = attribute('tone', 'float');
    const is = (n) => tone.greaterThan(n - 0.5).and(tone.lessThan(n + 0.5));
    const squares = floor(positionWorld.x.div(ARCH.check)).add(floor(positionWorld.y.div(ARCH.check)));
    const chequers = mix(vec3(0.04), vec3(...WHITE), step(0.5, fract(squares.mul(0.5))));
    const palette = select(is(0), s.stops[0], select(is(1), s.stops[1], s.stops[2]));
    const paint = select(tone.lessThan(2.5), palette, select(is(3), vec3(...WHITE), select(is(4), vec3(...STRAW), select(is(5), vec3(...GREY), chequers))));
    const painted = shiny(o, { colour: paint.mul(attribute('lit', 'float')), gloss: 0, afar: true });
    const beside = new Mesh(trackside(), painted.material);

    const cloth = shiny(o, { colour: palette, gloss: 0, afar: true });
    const flap = sin(s.time.mul(FLAPS.rate * 2 * Math.PI).sub(attribute('tip', 'float').mul(FLAPS.waves * 2 * Math.PI)).add(positionLocal.z.mul(0.37)));
    cloth.material.positionNode = positionLocal.add(vec3(flap.mul(attribute('tip', 'float')).mul(FLAPS.far), 0, 0));
    cloth.material.side = DoubleSide;
    const flying = new Mesh(pennants(), cloth.material);
    flying.frustumCulled = false;

    const object = new Group();
    object.add(made.object, beside, flying);
    return {
      ...made,
      object,
      dispose() {
        made.dispose();
        for (const mesh of [beside, flying]) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
      },
    };
  },
};

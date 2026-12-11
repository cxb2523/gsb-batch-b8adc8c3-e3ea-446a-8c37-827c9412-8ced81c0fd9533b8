// The North Pole at Christmas, as a model landscape has it: the ridge's sheet is a field
// of snow that the music raises into drifts, and round it the snow runs away in banks to
// pointed mountains on the horizon. Behind the ridge stands the pole itself, striped red
// and white under a gilt ball, with its name on a board, and beside it a log cabin with
// lit windows and a string of lamps along its eaves. The ground is solid, so what is
// dropped on it bounces and rolls down into the hollows, and is thrown out again as they
// rise.
//
// What a scene takes is listed by slot, as in sea.js.
import { BoxGeometry, BufferAttribute, BufferGeometry, CylinderGeometry, Group, Mesh, MeshBasicNodeMaterial, OctahedronGeometry, SphereGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atan, attribute, fract, mix, normalWorld, positionWorld, select, sin, smoothstep, vec3 } from 'three/tsl';
import { signal } from '../lib/backdrop-kit.js';
import { SNOW, flockColour } from '../lib/flock.js';
import { LEAST, SEEN, beyond, ease, land, landRules, rolling, rounded } from '../lib/land-kit.js';
import { shiny } from '../lib/object-kit.js';
import { snow } from '../lib/snow.js';

const GROUND = 0;
// The air over the land: clear nearer than `from`, in world units from the camera, then
// paling with distance, to all but `left` of what it will ever be in `reach` further.
const HAZE = { from: 320, reach: 2400, left: 1 / Math.E };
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
// Its board: this wide, high and thick, its middle this high up the pole, turned this many
// radians to face the scene's own view. Its letters are in squares this big, standing
// this far proud of it, inside a rim this wide.
const BOARD = { wide: 14.5, high: 7.4, thick: 0.5, up: 13.5, turn: 0.12, square: 0.42, proud: 0.12, rim: 0.35 };
// What the board says, a line at a time, and the letters, each five squares by five.
const SAYS = ['NORTH', 'POLE'];
const LETTERS = {
  N: ['10001', '11001', '10101', '10011', '10001'],
  O: ['01110', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '11110', '10010', '10001'],
  T: ['11111', '00100', '00100', '00100', '00100'],
  H: ['10001', '10001', '11111', '10001', '10001'],
  P: ['11110', '10001', '11110', '10000', '10000'],
  L: ['10000', '10000', '10000', '10000', '11111'],
  E: ['11111', '10000', '11110', '10000', '11111'],
};
// The cabin: where it stands and how far it is turned; how wide, high to its eaves and
// deep it is; how steep its roof is, in radians, how far the roof overhangs the walls and
// how thick the snow on it lies; and how high one log of its walls is.
const CABIN = { at: [-96, -236], turn: 0.5, wide: 24, high: 8.4, deep: 16, pitch: 0.66, over: 1.7, snow: 1.2, log: 1 };
// Its door and its windows, as wide and high: the door in the middle of the front, a
// window to either side of it and one in each end wall, their sills this high.
const DOOR = [3.1, 5.8];
const WINDOW = [3.4, 3];
const SILL = 3;
// Its chimney: how wide and deep, how far along the roof from the middle, and how far its
// top stands over the roof's ridge.
const CHIMNEY = { wide: 2.6, along: 6.4, over: 2.2 };
// The lamps along the eaves at the front: this many, each this big, hanging this far
// under the eave. A lamp is at its brightest and at its dimmest this bright, and goes
// from one to the other and back this many times a second.
const LAMPS = { count: 15, size: 0.44, under: 0.6 };
const LAMP_LIT = [1.9, 0.5];
const LAMP_RATE = 0.45;
// The paint: the pole's red and white, the logs, stone, the light in the windows, and
// the lamps' colours in turn.
const RED = [0.74, 0.05, 0.07];
const WHITE = [0.93, 0.93, 0.92];
const LOG = [0.36, 0.2, 0.1];
const STONE = [0.3, 0.3, 0.32];
const GLOW = [1.5, 1.02, 0.42];
const GILT = [1, 0.74, 0.3];
// How much of what is round it the gilt shows.
const GILDED = 0.45;
const LAMP_COLOURS = [[1, 0.12, 0.1], [1, 0.72, 0.18], [0.12, 0.9, 0.3], [0.2, 0.45, 1]];
// The windows' light is this much brighter at the bass's fullest.
const GLOW_BEATS = 0.35;

const banks = rounded(BANKS);
const waves = rolling(WAVES);
// A mountain adds nothing to the land further from its middle than the end of its longest
// spur, short of where its rounded point would bring it down to nothing: in world units,
// squared.
const FEET = PEAKS.map(({ wide }) => (wide * (1 + SPURS.deep)) ** 2 * (1 - BLUNT * BLUNT));
// The pole's mound: how fast it falls away, over a world unit squared, and how far from
// the pole it still adds `LEAST` to the land, in world units, squared.
const MOUND_FALLS = 4 / POLE.mound[1] ** 2;
const MOUND_REACH = Math.log(POLE.mound[0] / LEAST) / MOUND_FALLS;

// The land's height at the world x, z: level on the field, then banks of snow and the
// long waves between them, the mound the pole stands on, and the mountains far off.
export function snowAt(x, z) {
  const out = beyond(FIELD, x, z);
  const rise = ease(RISE[0], RISE[1], out);
  if (rise <= 0) return GROUND;
  let high = banks(x, z) + ROLL * (waves(x, z) / WAVES.length * 0.5 + 0.5) * ease(ROLL_FROM[0], ROLL_FROM[1], out);
  for (let i = 0; i < PEAKS.length; i++) {
    const peak = PEAKS[i];
    const dx = x - peak.at[0];
    const dz = z - peak.at[1];
    const square = dx * dx + dz * dz;
    if (square >= FEET[i]) continue;
    const foot = peak.wide * (1 + SPURS.deep * Math.sin(Math.atan2(dz, dx) * SPURS.count + peak.turn));
    // Its point is rounded off, or the land's coarse mesh out there would chip it.
    const far = Math.sqrt(square / (foot * foot) + BLUNT * BLUNT);
    if (far < 1) high += peak.high * ((1 - far) / (1 - BLUNT)) ** 2;
  }
  const px = x - POLE.at[0];
  const pz = z - POLE.at[1];
  const from = px * px + pz * pz;
  const mound = from < MOUND_REACH ? POLE.mound[0] * Math.exp(-from * MOUND_FALLS) : 0;
  return GROUND + high * rise + mound;
}

// The geometry `geometry` painted the paint number `tone`, with `lit` at every point: how
// many times as bright as the paint it is, or which of the lamps' colours a lamp is. In
// flat faces, unless it is `round`.
function as(tone, geometry, { lit = 1, round = false } = {}) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  if (!round) flat.computeVertexNormals();
  const count = flat.getAttribute('position').count;
  flat.setAttribute('tone', new BufferAttribute(new Float32Array(count).fill(tone), 1));
  flat.setAttribute('lit', new BufferAttribute(new Float32Array(count).fill(lit), 1));
  return flat;
}

// A box `wide`, `high` and `deep` whose middle is at `at`.
const box = (at, [wide, high, deep]) => new BoxGeometry(wide, high, deep).translate(...at);

// The parts in `parts` as one geometry, turned `turn` radians about the upright and
// standing on the land at the world x, z in `at`, `sunk` into it.
function stood(parts, at, turn, sunk = 0) {
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole.rotateY(turn).translate(at[0], snowAt(at[0], at[1]) - sunk, at[1]);
}

// The pole's board, about the pole's foot: a red board in a white rim, lettered on both
// faces. Its paints are numbered as the scenery's are.
function board() {
  const { wide, high, thick, up, square, proud, rim } = BOARD;
  const out = POLE.thick + thick / 2;
  const parts = [as(1, box([0, up, out], [wide, high, thick]))];
  for (const side of [-1, 1]) {
    parts.push(as(2, box([0, up + side * (high - rim) / 2, out], [wide + rim, rim, thick + proud])));
    parts.push(as(2, box([side * (wide - rim) / 2, up, out], [rim, high, thick + proud])));
  }
  // A line's letters are five squares wide with one between them; the lines are a square
  // and a half apart.
  const lines = SAYS.length * 5 + (SAYS.length - 1) * 1.5;
  SAYS.forEach((line, row) => {
    const across = line.length * 6 - 1;
    [...line].forEach((letter, n) => {
      LETTERS[letter].forEach((squares, down) => {
        [...squares].forEach((on, along) => {
          if (on !== '1') return;
          const x = (n * 6 + along + 0.5 - across / 2) * square;
          const y = up + (lines / 2 - row * 6.5 - down - 0.5) * square;
          // On the back the letters run the other way, so that they read from there too.
          for (const face of [-1, 1]) parts.push(as(2, box([face * x, y, out + face * (thick + proud) / 2], [square, square, proud])));
        });
      });
    });
  });
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  // Turned about the pole, to face the scene's own view.
  return whole.rotateY(BOARD.turn);
}

// What stands still behind the ridge and is painted, as one geometry: the pole and its
// board, and the cabin's walls, door, windows, chimney and lamps. Its paints are
// numbered: 0 the pole's stripes, 1 red, 2 white, 3 logs, 4 stone, 5 a lit window, 6 a
// lamp.
function painted() {
  const pole = [
    as(0, new CylinderGeometry(POLE.thick, POLE.thick, POLE.high + 2, 28, 1, true).translate(0, POLE.high / 2 - 1, 0), { round: true }),
    board(),
  ];
  const { wide, high, deep, pitch } = CABIN;
  const ridge = (deep / 2) * Math.tan(pitch);
  const cabin = [as(3, box([0, high / 2 - 1, 0], [wide, high + 2, deep]))];
  // The gables: the end walls run up to the roof's ridge.
  for (const side of [-1, 1]) {
    const x = (side * wide) / 2;
    const gable = new BufferGeometry();
    const corners = [[x, high, -deep / 2], [x, high, deep / 2], [x, high + ridge, 0]];
    gable.setAttribute('position', new BufferAttribute(new Float32Array((side > 0 ? [0, 2, 1] : [0, 1, 2]).flatMap((n) => corners[n])), 3));
    gable.computeVertexNormals();
    cabin.push(as(3, gable));
    cabin.push(as(5, box([x, SILL + WINDOW[1] / 2, 0], [0.12, WINDOW[1], WINDOW[0]])));
  }
  const front = deep / 2;
  cabin.push(as(1, box([0, DOOR[1] / 2, front], [DOOR[0], DOOR[1], 0.12])));
  for (const side of [-1, 1]) cabin.push(as(5, box([side * wide * 0.3, SILL + WINDOW[1] / 2, front], [WINDOW[0], WINDOW[1], 0.12])));
  cabin.push(as(4, box([CHIMNEY.along, high + (ridge + CHIMNEY.over) / 2, -deep * 0.18], [CHIMNEY.wide, ridge + CHIMNEY.over, CHIMNEY.wide])));
  // The lamps hang in a row under the front eave, their colours in turn.
  const eave = front + CABIN.over * Math.cos(pitch);
  const under = high - CABIN.over * Math.sin(pitch) - LAMPS.under;
  for (let n = 0; n < LAMPS.count; n++) {
    const x = ((n + 0.5) / LAMPS.count - 0.5) * (wide + CABIN.over);
    cabin.push(as(6, new OctahedronGeometry(LAMPS.size, 1).translate(x, under, eave), { lit: n % LAMP_COLOURS.length }));
  }
  const parts = [stood(pole, POLE.at, 0), stood(cabin, CABIN.at, CABIN.turn)];
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

// What lies under snow: the two slopes of the cabin's roof, the cap on its chimney, and
// what has settled along the top of the pole's board.
function snowed() {
  const { wide, high, deep, pitch, over } = CABIN;
  const ridge = (deep / 2) * Math.tan(pitch);
  const reach = deep / 2 + over * Math.cos(pitch);
  const long = reach / Math.cos(pitch);
  const cabin = [];
  for (const side of [-1, 1]) {
    cabin.push(new BoxGeometry(wide + over * 2, CABIN.snow, long).rotateX(side * pitch).translate(0, high + ridge - (reach / 2) * Math.tan(pitch) + CABIN.snow / 2, (side * reach) / 2));
  }
  cabin.push(box([CHIMNEY.along, high + ridge + CHIMNEY.over + 0.2, -deep * 0.18], [CHIMNEY.wide + 0.5, 0.4, CHIMNEY.wide + 0.5]));
  const lying = box([0, BOARD.up + BOARD.high / 2 + 0.22, POLE.thick + BOARD.thick / 2], [BOARD.wide + BOARD.rim, 0.44, BOARD.thick + 0.5]).rotateY(BOARD.turn);
  const parts = [stood(cabin, CABIN.at, CABIN.turn), stood([lying], POLE.at, 0)].map((part) => {
    const flat = part.toNonIndexed();
    part.dispose();
    flat.deleteAttribute('uv');
    flat.computeVertexNormals();
    return flat;
  });
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

// The gilt ball on top of the pole, on its collar.
function gilded() {
  const foot = snowAt(POLE.at[0], POLE.at[1]);
  const parts = [
    new SphereGeometry(POLE.ball, 40, 24).translate(0, POLE.high + POLE.collar + POLE.ball * 0.9, 0),
    new CylinderGeometry(POLE.thick * 1.35, POLE.thick * 1.5, POLE.collar, 28).translate(0, POLE.high + POLE.collar / 2, 0),
  ].map((part) => {
    part.deleteAttribute('uv');
    return part.translate(POLE.at[0], foot, POLE.at[1]);
  });
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'northpole',
  shapes: ['flat'],
  lines: ['snow'],
  objects: ['baubles', 'presents', 'candycanes', 'firs', 'snowmen', 'sleigh', 'balls', 'cubes', 'torus', 'tubecube'],
  backdrops: ['aurora', 'stargazer', 'nebula', 'moons', 'dusk', 'summer', 'daydream', 'plain', 'retrosun', 'smokies', 'gasgiant', 'eclipse', 'glyphfall', 'cinders'],
  rules: landRules(GROUND),
  // Seen from low over the snow and a little to one side, close enough that the ridge
  // fills about half the picture, with the pole and the cabin behind it.
  layout: { sleeve: false, azimuth: 9.1, tilt: 5, framing: 19.05, target: [-0.4, 4.4, -4.24], reach: SEEN, orbit: { azimuth: [-70, 70], polar: [55, 88] } },
  // The wind brushes the snow with the treble.
  build: (s) => {
    const made = land(s, { heightAt: snowAt, ground: GROUND, fibre: SNOW, haze: HAZE, finish: snow });

    // What stands behind the ridge is painted, and pales with distance as the land does.
    const o = { shared: s, light: made.ridge.light, sky: made.ridge.sky, air: made.ridge.air, rules: { ground: GROUND } };
    const tone = attribute('tone', 'float');
    const lit = attribute('lit', 'float');
    const is = (n) => tone.greaterThan(n - 0.5).and(tone.lessThan(n + 0.5));
    // The pole's stripe winds up it, once round in each `pitch` of its height.
    const round = atan(positionWorld.z.sub(POLE.at[1]), positionWorld.x.sub(POLE.at[0])).div(2 * Math.PI);
    const wound = fract(round.add(positionWorld.y.div(POLE.pitch))).sub(0.5).abs();
    const striped = mix(vec3(...RED), vec3(...WHITE), smoothstep(0.24, 0.26, wound));
    // The cabin's walls are logs, each a little darker towards where it meets the next.
    const logs = vec3(...LOG).mul(mix(0.55, 1.1, smoothstep(0, 0.3, fract(positionWorld.y.div(CABIN.log)).sub(0.5).abs().oneMinus().sub(0.5))));
    const paint = select(is(0), striped, select(is(1), vec3(...RED), select(is(2), vec3(...WHITE), select(is(3), logs, vec3(...STONE)))));
    const finish = shiny(o, { colour: paint, gloss: 0, afar: true });
    // The windows and the lamps give light of their own: the windows warmer with the
    // bass, the lamps each brightening and dimming in its own time.
    const glow = vec3(...GLOW).mul(signal(s.signals, 'bass').mul(GLOW_BEATS).add(1));
    const which = (n) => lit.greaterThan(n - 0.5).and(lit.lessThan(n + 0.5));
    const lamp = select(which(0), vec3(...LAMP_COLOURS[0]), select(which(1), vec3(...LAMP_COLOURS[1]), select(which(2), vec3(...LAMP_COLOURS[2]), vec3(...LAMP_COLOURS[3]))));
    const twinkle = sin(s.time.mul(LAMP_RATE * 2 * Math.PI).add(positionWorld.x.mul(1.9)).add(lit.mul(1.7))).mul(0.5).add(0.5);
    const lamps = lamp.mul(mix(LAMP_LIT[1], LAMP_LIT[0], twinkle));
    finish.material.colorNode = select(tone.greaterThan(4.5), made.ridge.air(select(is(5), glow, lamps)), finish.material.colorNode);
    const scenery = new Mesh(painted(), finish.material);

    const gilt = shiny(o, { colour: vec3(...GILT), gloss: GILDED, afar: true });
    const ball = new Mesh(gilded(), gilt.material);

    const lying = new MeshBasicNodeMaterial();
    lying.colorNode = made.ridge.air(snow({ world: positionWorld, normal: normalWorld, colour: flockColour(SNOW, positionWorld), sky: made.ridge.sky }));
    const snows = new Mesh(snowed(), lying);

    const object = new Group();
    object.add(made.object, scenery, ball, snows);
    return {
      ...made,
      object,
      dispose() {
        made.dispose();
        for (const mesh of [scenery, ball, snows]) {
          mesh.geometry.dispose();
          mesh.material.dispose();
        }
      },
    };
  },
};

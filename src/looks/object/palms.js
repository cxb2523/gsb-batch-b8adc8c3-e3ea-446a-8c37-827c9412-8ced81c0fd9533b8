// Palm trees standing straight out of the scene's ground beside the ridge and back into
// the haze: a leaning, ringed trunk under a crown of arching fronds. They have no weight
// and touch nothing.
import { BufferAttribute, BufferGeometry, DoubleSide } from 'three/webgpu';
import { attribute, mix, vec3 } from 'three/tsl';
import { randomFrom } from '../lib/random.js';
import { shiny, standing } from '../lib/object-kit.js';

// A palm 1 tall to the top of its trunk's lean: how high the trunk reaches, how far its
// top leans over, and its radius at the foot and at the top.
const TRUNK = 0.8;
const LEAN = 0.09;
const THICK = [0.03, 0.017];
// The crown: fronds that arch out and hang, and shorter ones that stand more upright;
// each kind's number, length, rise and droop (as shares of its length), and a frond's
// greatest width.
const FRONDS = [
  { count: 11, long: 0.46, rise: 0.4, droop: 0.95 },
  { count: 6, long: 0.34, rise: 0.95, droop: 0.75 },
];
const WIDE = 0.05;
// The frond's green and the trunk's brown, and how far each takes a colour of the palette.
const GREEN = [0.06, 0.4, 0.22];
const BROWN = [0.3, 0.2, 0.12];
const TINTED = 0.4;
// The number the crown's chance is drawn from: the same palm every time.
const SEED = 11;
// Each palm: where it stands, its height in world units and how far it is turned.
const PLACES = [
  { at: [-24, 0, -40], size: 12, turn: 0.3 },
  { at: [24, 0, -56], size: 12, turn: 2.6 },
  { at: [-48, 0, -80], size: 15, turn: 1.4 },
  { at: [19, 0, -140], size: 15, turn: 3.6 },
  { at: [-104, 0, -135], size: 17, turn: 5.1 },
  { at: [-24, 0, -160], size: 16, turn: 4.2 },
];

// The palm's shape, standing on the origin, with `part` at each point: 0 on the trunk, 1
// on a frond.
function palm() {
  const random = randomFrom(SEED);
  const points = [];
  const parts = [];
  const index = [];
  const point = (x, y, z, part) => {
    points.push(x, y, z);
    parts.push(part);
    return points.length / 3 - 1;
  };
  // The trunk: rings of points up a line that leans further the higher it goes.
  const SIDES = 10;
  const STEPS = 36;
  for (let step = 0; step <= STEPS; step++) {
    const t = step / STEPS;
    // Ringed, where old fronds were shed.
    const radius = (THICK[0] + (THICK[1] - THICK[0]) * t) * (1 + 0.1 * Math.sin(t * 70));
    for (let side = 0; side < SIDES; side++) {
      const turn = (side / SIDES) * Math.PI * 2;
      point(LEAN * t * t + Math.cos(turn) * radius, TRUNK * t - 0.01, Math.sin(turn) * radius, 0);
      if (step === STEPS) continue;
      const a = step * SIDES + side;
      const b = step * SIDES + ((side + 1) % SIDES);
      index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
    }
  }
  // The fronds: each a strip folded along its rib, wider in the middle and ragged at the
  // edges, arching out from the top of the trunk.
  const ALONG = 22;
  for (const { count, long, rise, droop } of FRONDS) {
    for (let k = 0; k < count; k++) {
      const turn = ((k + random() * 0.6) / count) * Math.PI * 2;
      const length = long * (0.85 + random() * 0.3);
      const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
      const first = points.length / 3;
      for (let step = 0; step <= ALONG; step++) {
        const s = step / ALONG;
        const out = length * s;
        const y = TRUNK + length * (rise * s - droop * s * s);
        const width = WIDE * Math.sin(Math.PI * s ** 0.7) * (step % 2 ? 1 : 0.72);
        const [ribX, ribZ] = [LEAN + cos * out, sin * out];
        point(ribX - sin * width, y - width * 0.6, ribZ + cos * width, 1);
        point(ribX, y, ribZ, 1);
        point(ribX + sin * width, y - width * 0.6, ribZ - cos * width, 1);
        if (step === ALONG) continue;
        const a = first + step * 3;
        index.push(a, a + 3, a + 1, a + 1, a + 3, a + 4, a + 1, a + 4, a + 2, a + 2, a + 4, a + 5);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(parts), 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

export default {
  name: 'palms',
  most: PLACES.length,
  weightless: true,
  chance: 0.3,
  build: (o) => {
    const trunk = mix(vec3(...BROWN), o.stops[0], TINTED);
    const frond = mix(vec3(...GREEN), o.stops[1], TINTED);
    const shine = shiny(o, { colour: mix(trunk, frond, attribute('part', 'float')), gloss: 0, afar: true });
    // A frond is one sheet, seen from both sides.
    shine.material.side = DoubleSide;
    return standing(o, palm(), shine, PLACES);
  },
};

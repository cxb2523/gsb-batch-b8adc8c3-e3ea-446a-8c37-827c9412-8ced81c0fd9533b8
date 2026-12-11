// Trees as a model landscape has them: a short trunk under a crown of lumps of flock,
// standing beside the lawn and out on the downs. They have no weight and touch nothing.
import { BufferAttribute, BufferGeometry, Group, MeshBasicNodeMaterial, SphereGeometry } from 'three/webgpu';
import { attribute, mix, normalWorld, positionWorld } from 'three/tsl';
import { BARK, LEAF, flock, flockColour } from '../lib/flock.js';
import { standing } from '../lib/object-kit.js';
import { randomFrom } from '../lib/random.js';
import { shadeOvals } from '../lib/shade-oval.js';
import { landAt } from '../scene/hills.js';

// A tree 1 tall: how high its trunk reaches into the crown, and the trunk's radius at the
// foot, where it spreads, a little way up, and at the top.
const TRUNK = 0.5;
const THICK = [0.06, 0.032, 0.02];
// The share of the trunk's height over which its foot spreads, how finely the trunk is
// drawn (points round it and steps up it), and how far its surface is taken to lean
// back, so that it catches a little of the light from above.
const SPREAD = 0.25;
const TRUNK_FINE = [10, 10];
const TRUNK_LEAN = 0.15;
// The crown's lumps: where each one's middle is and its radius.
const LUMPS = [
  { at: [0, 0.68, 0], radius: 0.29 },
  { at: [0.19, 0.56, 0.05], radius: 0.2 },
  { at: [-0.16, 0.58, -0.09], radius: 0.21 },
  { at: [0.02, 0.86, 0.03], radius: 0.17 },
  { at: [-0.05, 0.6, 0.18], radius: 0.19 },
  { at: [0.07, 0.62, -0.19], radius: 0.18 },
];
// How far a lump's surface swells and dips, as a share of its radius, and how finely a
// lump is drawn: points round it and from top to bottom.
const SWELL = 0.14;
const FINE = [28, 18];
// The swells are two sets of waves crossing one another, each wave this many to a unit
// along the directions it runs in, and each lump's set off from the others' by a chance
// amount up to this (about a whole turn).
const SWELLS = { one: [5.3, 4.1], other: [6.2, 3.4, 2.9] };
const SET_OFF = 6;
// A lump's slopes are read from its surface this far to either side, as a share of its radius.
const SLOPE_READ = 0.02;
// How far the crown takes a colour of the palette.
const TINTED = 0.15;
// The number the lumps' chance is drawn from: the same tree every time.
const SEED = 23;
// Each tree: where it stands in world x and z, on the land, its height in world units and
// how far it is turned.
const PLACES = [
  { at: [21, -64], size: 9, turn: 0.4 },
  { at: [-22, -28], size: 7.5, turn: 2.1 },
  { at: [-58, -118], size: 12, turn: 4.0 },
  { at: [50, -150], size: 11, turn: 1.2 },
  { at: [-112, -205], size: 14, turn: 5.2 },
  { at: [96, -262], size: 15, turn: 3.1 },
  { at: [-206, -322], size: 19, turn: 0.9 },
  { at: [-226, -340], size: 16, turn: 2.7 },
  { at: [162, -410], size: 18, turn: 4.6 },
];
// A tree stands this share of its height into the land, so that its foot never shows on a slope.
const SUNK = 0.02;
// The shadow a tree lays on the land, as shares of its height: how high in the tree what
// casts it is, and its half-length away from the light and its half-width.
const CAST_FROM = 0.66;
const SHADOW = [0.5, 0.4];

// The tree's shape, standing on the origin, with `part` at each point: 0 on the trunk, 1 on
// the crown.
function tree() {
  const random = randomFrom(SEED);
  const points = [];
  const normals = [];
  const parts = [];
  const index = [];
  // The trunk: rings of points up it, spread at the foot.
  const [SIDES, STEPS] = TRUNK_FINE;
  const thick = (t) => (t < SPREAD ? THICK[0] + (THICK[1] - THICK[0]) * Math.sin((t / SPREAD) * Math.PI * 0.5) : THICK[1] + (THICK[2] - THICK[1]) * ((t - SPREAD) / (1 - SPREAD)));
  for (let step = 0; step <= STEPS; step++) {
    const t = step / STEPS;
    for (let side = 0; side < SIDES; side++) {
      const turn = (side / SIDES) * Math.PI * 2;
      points.push(Math.cos(turn) * thick(t), TRUNK * t - SUNK, Math.sin(turn) * thick(t));
      normals.push(Math.cos(turn), TRUNK_LEAN, Math.sin(turn));
      parts.push(0);
      if (step === STEPS) continue;
      const a = step * SIDES + side;
      const b = step * SIDES + ((side + 1) % SIDES);
      index.push(a, a + SIDES, b, b, a + SIDES, b + SIDES);
    }
  }
  // The crown: each lump a ball whose surface swells and dips, its slopes read from how
  // far the surface stands out a little to either side.
  for (const { at, radius } of LUMPS) {
    const off = [random() * SET_OFF, random() * SET_OFF, random() * SET_OFF];
    const { one, other } = SWELLS;
    const out = (x, y, z) => radius * (1 + SWELL * (Math.sin(x * one[0] + off[0]) * Math.sin(y * one[1] + off[1]) + Math.sin(z * other[0] + off[2]) * Math.sin(x * other[1] + y * other[2] + off[0])));
    const on = (x, y, z) => {
      const size = Math.hypot(x, y, z);
      const reach = out(x / size, y / size, z / size) / size;
      return [x * reach, y * reach, z * reach];
    };
    const ball = new SphereGeometry(1, FINE[0], FINE[1]);
    const from = ball.getAttribute('position');
    const first = points.length / 3;
    for (let i = 0; i < from.count; i++) {
      const d = [from.getX(i), from.getY(i), from.getZ(i)];
      // Two directions along the ball's surface at this point, worked out from whichever
      // of two fixed directions the point does not lie along.
      const side = Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0];
      const u = [d[1] * side[2] - d[2] * side[1], d[2] * side[0] - d[0] * side[2], d[0] * side[1] - d[1] * side[0]];
      const v = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
      const p = on(...d);
      const pu = on(d[0] + u[0] * SLOPE_READ, d[1] + u[1] * SLOPE_READ, d[2] + u[2] * SLOPE_READ).map((x, k) => x - p[k]);
      const pv = on(d[0] + v[0] * SLOPE_READ, d[1] + v[1] * SLOPE_READ, d[2] + v[2] * SLOPE_READ).map((x, k) => x - p[k]);
      let n = [pu[1] * pv[2] - pu[2] * pv[1], pu[2] * pv[0] - pu[0] * pv[2], pu[0] * pv[1] - pu[1] * pv[0]];
      if (n[0] * d[0] + n[1] * d[1] + n[2] * d[2] < 0) n = n.map((x) => -x);
      const size = Math.hypot(...n) || 1;
      points.push(at[0] + p[0], at[1] + p[1], at[2] + p[2]);
      normals.push(n[0] / size, n[1] / size, n[2] / size);
      parts.push(1);
    }
    for (const i of ball.getIndex().array) index.push(first + i);
    ball.dispose();
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(parts), 1));
  geometry.setIndex(index);
  return geometry;
}

export default {
  name: 'trees',
  most: PLACES.length,
  weightless: true,
  chance: 0.6,
  build: (o) => {
    const crown = flockColour(LEAF, positionWorld, { tint: o.stops[1], tinted: TINTED });
    const lit = flock({ world: positionWorld, normal: normalWorld, colour: mix(flockColour(BARK, positionWorld), crown, attribute('part', 'float')), sky: o.sky });
    const material = new MeshBasicNodeMaterial();
    material.colorNode = o.air ? o.air(lit) : lit;
    const places = PLACES.map(({ at, size, turn }) => ({ at: [at[0], landAt(at[0], at[1]), at[1]], size, turn }));
    const stood = standing(o, tree(), { material, plain: material }, places);

    // Each tree's shadow lies along the land where it falls.
    const cast = shadeOvals(o, places, landAt, { from: CAST_FROM, reach: SHADOW });

    const object = new Group();
    object.add(cast.object, stood.object);
    return {
      object,
      setCount(n) {
        stood.setCount(n);
        cast.setCount(n);
      },
      leaving: () => stood.leaving() || cast.leaving(),
      frame(tick) {
        stood.frame(tick);
        cast.frame(tick);
      },
      dispose() {
        stood.dispose();
        cast.dispose();
      },
    };
  },
};

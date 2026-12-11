// Islands rising out of the scene's ground far off towards the horizon: worn ranges of
// rock, each raised from layers of ridged noise, darker low down and paler at their
// peaks, half lost in the haze. They have no weight and touch nothing.
import { BufferAttribute, BufferGeometry, Group, Mesh } from 'three/webgpu';
import { mix, normalWorld, positionLocal, smoothstep, vec3 } from 'three/tsl';
import { randomFrom } from '../lib/random.js';
import { shiny } from '../lib/object-kit.js';

// An island of radius 1: how high its highest peak can stand, and how far its foot is
// sunk under the ground.
const HIGH = 0.42;
const SUNK = 0.02;
// The grid it is raised on: rings out from the middle, and points round each ring.
const RINGS = 64;
const ROUND = 144;
// The noise: how many times across the island its broadest layer runs, and its layers.
const BROAD = 2.2;
const LAYERS = 5;
// How quickly an island grows into the scene and sinks out of it, as a share of the way a
// second.
const GROWS = 1.2;
// Each island: where it stands, its radius in world units, how far it is turned, and the
// number its shape is made from.
const PLACES = [
  { at: [-176, 0, -480], size: 85, turn: 0.4, seed: 3 },
  { at: [129, 0, -576], size: 110, turn: 2.2, seed: 8 },
  { at: [221, 0, -339], size: 70, turn: 4.0, seed: 21 },
  { at: [-276, 0, -350], size: 80, turn: 1.1, seed: 34 },
  { at: [-27, 0, -640], size: 60, turn: 5.3, seed: 55 },
];

// Smooth noise from 0 to 1 over the plane, the same for the same `seed`.
function noiseFrom(seed) {
  const random = randomFrom(seed);
  const SIZE = 64;
  const lattice = Float32Array.from({ length: SIZE * SIZE }, () => random());
  const at = (x, y) => lattice[(((y % SIZE) + SIZE) % SIZE) * SIZE + (((x % SIZE) + SIZE) % SIZE)];
  const ease = (t) => t * t * (3 - 2 * t);
  return (x, y) => {
    const [x0, y0] = [Math.floor(x), Math.floor(y)];
    const [tx, ty] = [ease(x - x0), ease(y - y0)];
    const low = at(x0, y0) + (at(x0 + 1, y0) - at(x0, y0)) * tx;
    const high = at(x0, y0 + 1) + (at(x0 + 1, y0 + 1) - at(x0, y0 + 1)) * tx;
    return low + (high - low) * ty;
  };
}

// The island's shape, standing on the origin.
function island(seed) {
  const noise = noiseFrom(seed);
  // Ridged: each layer is sharpest where its noise crosses the middle, as worn ranges are.
  const ridged = (x, z) => {
    let sum = 0;
    let weight = 0;
    for (let layer = 0; layer < LAYERS; layer++) {
      const times = BROAD * 2 ** layer;
      const share = 0.5 ** layer;
      sum += (1 - Math.abs(noise(x * times + layer * 17.3, z * times + layer * 9.1) * 2 - 1)) ** 2 * share;
      weight += share;
    }
    return sum / weight;
  };
  const points = new Float32Array((RINGS + 1) * ROUND * 3);
  const index = [];
  for (let ring = 0; ring <= RINGS; ring++) {
    // Rings crowd towards the middle, where the peaks are.
    const r = (ring / RINGS) ** 0.85;
    for (let step = 0; step < ROUND; step++) {
      const turn = (step / ROUND) * Math.PI * 2;
      // The shore wanders in and out.
      const reach = 0.72 + 0.28 * noise(Math.cos(turn) * 1.6 + 30, Math.sin(turn) * 1.6 + 30);
      const [x, z] = [Math.cos(turn) * r, Math.sin(turn) * r];
      const mass = Math.max(1 - (r / reach) ** 2, 0) ** 1.4;
      const i = (ring * ROUND + step) * 3;
      points[i] = x;
      points[i + 1] = HIGH * mass * (0.25 + 0.75 * ridged(x, z)) - SUNK;
      points[i + 2] = z;
      if (ring === RINGS) continue;
      const a = ring * ROUND + step;
      const b = ring * ROUND + ((step + 1) % ROUND);
      index.push(a, b, a + ROUND, b, b + ROUND, a + ROUND);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(points, 3));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  // The innermost ring is one point, the island's middle: it faces straight up.
  const normals = geometry.attributes.normal;
  for (let step = 0; step < ROUND; step++) normals.setXYZ(step, 0, 1, 0);
  return geometry;
}

export default {
  name: 'islands',
  most: PLACES.length,
  weightless: true,
  chance: 0.35,
  build: (o) => {
    // Rock, paler towards the peaks and on ground that lies level enough to hold what
    // settles there; on a light background, ink wash.
    const dark = mix(mix(o.stops[0], o.background, 0.5).mul(0.5), mix(o.background, o.ink, 0.55), o.shared.light);
    const pale = mix(mix(o.stops[2], vec3(1), 0.45), mix(o.background, vec3(1), 0.6), o.shared.light);
    const height = positionLocal.y.div(HIGH);
    const rock = mix(dark, pale, smoothstep(0.3, 0.8, height.add(normalWorld.y.sub(0.75).mul(0.5))));
    const shine = shiny(o, { colour: rock, gloss: 0, afar: true });
    const group = new Group();
    const lands = PLACES.map(({ at, turn, seed }) => {
      const mesh = new Mesh(island(seed), shine.material);
      mesh.position.set(...at);
      mesh.rotation.y = turn;
      mesh.frustumCulled = false;
      // Flat until its first frame, but there to be drawn: a look made ahead of time is
      // compiled with its islands in it.
      mesh.scale.set(1, 0, 1);
      group.add(mesh);
      return { mesh, shown: 0 };
    });
    let count = 0;
    return {
      object: group,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), PLACES.length);
      },
      leaving: () => lands.some((land) => land.shown > 0),
      // An island rises out of the ground to its height, and sinks back into it.
      frame({ dt }) {
        lands.forEach((land, i) => {
          const want = i < count ? 1 : 0;
          land.shown += (want - land.shown) * Math.min(Math.max(dt, 0) * GROWS, 1);
          if (Math.abs(want - land.shown) < 1e-3) land.shown = want;
          land.mesh.visible = land.shown > 0;
          const size = PLACES[i].size;
          land.mesh.scale.set(size, size * land.shown, size);
        });
      },
      dispose() {
        for (const { mesh } of lands) mesh.geometry.dispose();
        shine.material.dispose();
      },
    };
  },
};

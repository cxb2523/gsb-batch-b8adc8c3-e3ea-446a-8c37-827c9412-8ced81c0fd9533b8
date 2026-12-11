// Father Christmas crossing the sky every so often, small and low in polygons: a red
// sleigh on gilt runners with a sack of presents in the back, drawn by three pairs of
// reindeer at a gallop behind one whose nose glows red, and a trail of sparks left
// hanging in the air behind it. It keeps to a few courses in turn, and is gone a while
// between them. It has no weight and touches nothing.
import { BoxGeometry, BufferAttribute, BufferGeometry, ConeGeometry, CylinderGeometry, DoubleSide, Group, IcosahedronGeometry, Mesh, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, cos, floor, fract, length, mix, positionLocal, select, sin, smoothstep, step, uniform, uv, vec2, vec3 } from 'three/tsl';
import { hash21 } from '../lib/backdrop-kit.js';
import { shiny } from '../lib/object-kit.js';

// The whole team is set out along z in units of its own, this many long from the back of
// the sleigh to the leader's nose, and is then made 1 long.
const LONG = 12;
// Where each pair of reindeer runs, along z, how far either side of the middle, and where
// the one in front of them all runs.
const PAIRS = [-1.6, 0.6, 2.8];
const APART = 0.7;
const LEADER = 5;
// A reindeer's stride: how many it takes in a second, how far its legs swing, in radians,
// and how far it rises and falls with each. Each pair is this far out of step with the
// pair behind it, in radians.
const GALLOP = 2.3;
const SWING = 0.75;
const BOUND = 0.13;
const OUT_OF_STEP = 1.3;
// The paint, by number: 0 red, 1 white, 2 gilt, 3 hide, 4 black, 5 skin, 6 antler, 7 the
// sack, 8 the leader's nose, 9 and 10 the palette's lowest and highest colours.
const PAINT = [[0.78, 0.05, 0.07], [0.94, 0.94, 0.92], [1, 0.72, 0.22], [0.42, 0.27, 0.15], [0.05, 0.05, 0.06], [0.9, 0.62, 0.48], [0.8, 0.72, 0.56], [0.2, 0.36, 0.2]];
// How brightly the leader's nose glows.
const NOSE = [2.6, 0.18, 0.1];
// The trail: how many of the team's lengths long it is, how wide at the sleigh and at its
// end, how many places for a spark lie along it and across it, the share of them that
// hold one, and how many times a second a spark twinkles.
const TRAIL = { long: 2.4, wide: [0.08, 0.36], along: 30, across: 3, share: 0.6, rate: 1.6 };
const SPARK = [1.6, 1.25, 0.6];
// Each course: where it starts and ends, in world units, the seconds it takes, the team's
// length, and how far the team rises and falls along the way, in this many waves.
const COURSES = [
  { from: [-560, 44, -560], to: [520, 70, -520], takes: 15, size: 62, swoop: 9, waves: 1.5 },
  { from: [330, 30, -320], to: [-420, 44, -350], takes: 13, size: 42, swoop: 6, waves: 1 },
  { from: [-420, 120, -1250], to: [300, 30, -150], takes: 16, size: 46, swoop: 7, waves: 2 },
];
// The seconds it is gone between one course and the next, and before the first.
const AWAY = 15;
const BEGINS = 4;
// How quickly it grows into the scene and shrinks out of it, as a share of the way a second.
const GROWS = 2.5;

const UP = new Vector3(0, 1, 0);

// The geometry `geometry` painted the paint number `tone`, in flat faces. A leg has a
// `hinge`, the point it swings about, and `step`, how far through a stride it is; `bound`
// is how far through its stride the animal it is part of is, for what rises and falls
// with one.
function as(tone, geometry, { hinge = null, step = 0, bound = null } = {}) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  flat.computeVertexNormals();
  const count = flat.getAttribute('position').count;
  const fill = (size, values) => new BufferAttribute(Float32Array.from({ length: count * size }, (_, i) => values[i % size]), size);
  flat.setAttribute('tone', fill(1, [tone]));
  flat.setAttribute('hinge', fill(3, hinge ?? [0, 0, 0]));
  flat.setAttribute('gait', fill(4, [hinge ? SWING : 0, step, bound === null ? 0 : BOUND, bound ?? 0]));
  return flat;
}

// A box `wide`, `high` and `deep` whose middle is at `at`, tipped `tip` radians about x.
const box = (at, [wide, high, deep], tip = 0) => new BoxGeometry(wide, high, deep).rotateX(tip).translate(...at);

// A rod `thick` through from the point `from` to the point `to`.
function rod(from, to, thick) {
  const a = new Vector3(...from);
  const way = new Vector3(...to).sub(a);
  const long = way.length();
  return new CylinderGeometry(thick, thick, long, 5)
    .applyQuaternion(new Quaternion().setFromUnitVectors(UP, way.clone().normalize()))
    .translate(a.x + way.x / 2, a.y + way.y / 2, a.z + way.z / 2);
}

// A reindeer whose middle is at x, z, `bound` through its stride, facing along z. The
// leader's nose glows.
function reindeer(x, z, bound, leader) {
  const on = ([px, py, pz]) => [x + px, py, z + pz];
  const whole = { bound };
  const parts = [
    as(3, box(on([0, 0, 0]), [0.5, 0.55, 1.25]), whole),
    as(3, box(on([0, 0.42, 0.6]), [0.3, 0.62, 0.3], 0.6), whole),
    as(3, box(on([0, 0.78, 0.92]), [0.28, 0.28, 0.5]), whole),
    as(leader ? 8 : 4, leader ? new IcosahedronGeometry(0.11, 1).translate(...on([0, 0.76, 1.22])) : box(on([0, 0.74, 1.19]), [0.13, 0.11, 0.08]), whole),
    as(1, box(on([0, 0.22, -0.68]), [0.13, 0.16, 0.13]), whole),
    as(0, box(on([0, 0.26, 0.5]), [0.36, 0.13, 0.36], 0.6), whole),
    as(2, new IcosahedronGeometry(0.07, 0).translate(...on([0, 0.1, 0.66])), whole),
  ];
  for (const side of [-1, 1]) {
    parts.push(as(3, box(on([side * 0.17, 0.93, 0.74]), [0.07, 0.15, 0.1]), whole));
    // An antler: a beam and two tines.
    const beam = [[side * 0.1, 0.9, 0.78], [side * 0.3, 1.42, 0.6]];
    parts.push(as(6, rod(on(beam[0]), on(beam[1]), 0.03), whole));
    parts.push(as(6, rod(on([side * 0.2, 1.16, 0.69]), on([side * 0.4, 1.34, 0.9]), 0.025), whole));
    parts.push(as(6, rod(on([side * 0.26, 1.32, 0.63]), on([side * 0.18, 1.62, 0.76]), 0.025), whole));
    // Its legs on this side: the fore and the hind half a stride apart.
    for (const end of [-1, 1]) {
      const hinge = on([side * 0.17, -0.2, end * 0.45]);
      const leg = { hinge, step: bound + (end > 0 ? 0 : Math.PI) + side * 0.35, bound };
      parts.push(as(3, box(on([side * 0.17, -0.6, end * 0.45]), [0.13, 0.8, 0.13]), leg));
      parts.push(as(4, box(on([side * 0.17, -1.05, end * 0.45]), [0.15, 0.13, 0.15]), leg));
    }
  }
  return parts;
}

// The sleigh, and who sits in it.
function sleigh() {
  const parts = [
    as(0, box([0, 0, -4.6], [1.5, 0.7, 2.4])),
    as(0, box([0, 0.72, -5.72], [1.5, 0.95, 0.24], -0.15)),
    as(0, box([0, 0.42, -3.3], [1.5, 0.9, 0.2], 0.5)),
    // The sack, and what shows at its mouth.
    as(7, new IcosahedronGeometry(0.66, 1).scale(1, 1.1, 1).translate(0, 0.85, -5.1)),
    as(9, box([0.24, 1.5, -5], [0.32, 0.32, 0.32], 0.4)),
    as(2, box([-0.22, 1.46, -5.28], [0.28, 0.28, 0.28], -0.3)),
    as(10, box([0.05, 1.55, -5.4], [0.22, 0.3, 0.22], 0.2)),
    // Father Christmas: his coat and its fur, his belt, his head and beard, and his hat.
    as(0, box([0, 0.8, -4.1], [0.78, 0.9, 0.62])),
    as(1, box([0, 0.4, -4.1], [0.84, 0.15, 0.68])),
    as(4, box([0, 0.72, -4.1], [0.81, 0.12, 0.65])),
    as(2, box([0, 0.72, -3.77], [0.17, 0.15, 0.04])),
    as(5, new IcosahedronGeometry(0.25, 1).translate(0, 1.44, -4.05)),
    as(1, new ConeGeometry(0.26, 0.48, 7).rotateX(Math.PI).translate(0, 1.2, -3.9)),
    as(1, new CylinderGeometry(0.28, 0.28, 0.11, 9).translate(0, 1.6, -4.05)),
    as(0, new ConeGeometry(0.25, 0.6, 7).rotateX(-0.6).translate(0, 1.86, -4.2)),
    as(1, new IcosahedronGeometry(0.1, 0).translate(0, 2.08, -4.4)),
  ];
  for (const side of [-1, 1]) {
    parts.push(as(2, box([side * 0.75, 0.38, -4.6], [0.09, 0.09, 2.45])));
    // A runner, turned up at the front, and the two struts the sleigh stands on it by.
    parts.push(as(2, box([side * 0.6, -0.78, -4.7], [0.1, 0.08, 3])));
    parts.push(as(2, box([side * 0.6, -0.56, -2.98], [0.1, 0.08, 0.7], -0.75)));
    for (const z of [-5.4, -3.9]) parts.push(as(2, box([side * 0.6, -0.56, z], [0.07, 0.42, 0.07])));
    // His arms and mittens, and the reins from them to the front pair.
    parts.push(as(0, box([side * 0.44, 0.98, -3.72], [0.2, 0.2, 0.62], 0.25)));
    parts.push(as(4, box([side * 0.44, 0.9, -3.38], [0.21, 0.21, 0.2])));
    parts.push(as(4, rod([side * 0.44, 0.9, -3.3], [side * APART, 0.34, PAIRS.at(-1) + 0.5], 0.02)));
  }
  // The trace the team pulls by, from the sleigh to the leader.
  parts.push(as(4, rod([0, -0.1, -3.3], [0, -0.05, LEADER - 0.6], 0.025)));
  return parts;
}

// The whole team, 1 long, its middle on the origin, flying along z.
function team() {
  const parts = sleigh();
  PAIRS.forEach((z, pair) => {
    for (const side of [-1, 1]) parts.push(...reindeer(side * APART, z, pair * OUT_OF_STEP + (side > 0 ? 0.5 : 0), false));
  });
  parts.push(...reindeer(0, LEADER, PAIRS.length * OUT_OF_STEP, true));
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  whole.scale(1 / LONG, 1 / LONG, 1 / LONG);
  // What is measured in the team's own units is made to the same scale.
  const hinge = whole.getAttribute('hinge');
  const gait = whole.getAttribute('gait');
  for (let i = 0; i < hinge.count; i++) {
    hinge.setXYZ(i, hinge.getX(i) / LONG, hinge.getY(i) / LONG, hinge.getZ(i) / LONG);
    gait.setZ(i, gait.getZ(i) / LONG);
  }
  return whole;
}

// The trail, behind a team 1 long: two ribbons crossing along its middle line, running
// back from the sleigh. `uv.x` runs from the sleigh to the trail's end and `uv.y` across.
function trail() {
  const position = [];
  const at = [];
  const back = -0.5;
  for (const [x, y] of [[1, 0], [0, 1]]) {
    const corners = [[0, 0], [1, 0], [0, 1], [1, 0], [1, 1], [0, 1]];
    for (const [along, across] of corners) {
      const half = (TRAIL.wide[0] + (TRAIL.wide[1] - TRAIL.wide[0]) * along) * (across - 0.5);
      position.push(x * half, y * half, back - along * TRAIL.long);
      at.push(along, across);
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('uv', new BufferAttribute(new Float32Array(at), 2));
  return geometry;
}

export default {
  name: 'sleigh',
  most: 1,
  weightless: true,
  build: (o) => {
    const tone = attribute('tone', 'float');
    const is = (n) => tone.greaterThan(n - 0.5).and(tone.lessThan(n + 0.5));
    const paint = PAINT.slice(0, -1).reduceRight((rest, colour, n) => select(is(n), vec3(...colour), rest), select(is(7), vec3(...PAINT.at(-1)), select(is(9), o.stops[0], o.stops[2])));
    const finish = shiny(o, { colour: paint, gloss: 0, afar: true });
    const nose = vec3(...NOSE);
    finish.material.colorNode = select(is(8), o.air ? o.air(nose) : nose, finish.material.colorNode);
    // The gallop: each leg swings about its hinge, and each animal rises and falls.
    const stride = o.time.mul(GALLOP * 2 * Math.PI);
    const hinge = attribute('hinge', 'vec3');
    const gait = attribute('gait', 'vec4');
    const swing = sin(stride.add(gait.y)).mul(gait.x);
    const from = positionLocal.sub(hinge);
    const swung = vec3(from.x, from.y.mul(cos(swing)).sub(from.z.mul(sin(swing))), from.y.mul(sin(swing)).add(from.z.mul(cos(swing)))).add(hinge);
    finish.material.positionNode = swung.add(vec3(0, sin(stride.add(gait.w)).mul(gait.z), 0));
    const drawn = new Mesh(team(), finish.material);
    drawn.frustumCulled = false;

    // The trail's sparks stay where they were left as the team flies on: `flown` is how
    // far it has gone, in places for a spark.
    const flown = uniform(0);
    const along = uv().x.mul(TRAIL.along).negate().add(flown);
    const place = vec2(along, uv().y.mul(TRAIL.across));
    const cell = floor(place);
    const chance = hash21(cell);
    const big = hash21(cell.add(7.7));
    const point = smoothstep(big.mul(0.3).add(0.12), 0, length(fract(place).sub(vec2(0.5))));
    const twinkle = sin(o.time.mul(TRAIL.rate * 2 * Math.PI).add(chance.mul(40))).mul(0.5).add(0.5);
    const fades = uv().x.oneMinus().pow(1.6).mul(smoothstep(0, 0.04, uv().x));
    const sparks = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: DoubleSide });
    sparks.colorNode = mix(vec3(...SPARK), o.stops[2].mul(1.5), big);
    sparks.opacityNode = point.mul(step(chance, TRAIL.share)).mul(twinkle.mul(0.75).add(0.25)).mul(fades);
    const left = new Mesh(trail(), sparks);
    left.frustumCulled = false;

    const object = new Group();
    object.add(drawn, left);
    object.scale.setScalar(0);

    const ahead = new Vector3(0, 0, 1);
    const ways = COURSES.map(({ from, to }) => new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]));
    const heading = new Vector3();
    const round = COURSES.reduce((sum, course) => sum + course.takes + AWAY, 0);
    let count = 0;
    let shown = 0;
    let clock = 0;

    return {
      object,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), 1);
      },
      leaving: () => shown > 0,
      frame({ dt }) {
        const step = Math.max(dt, 0);
        clock += step;
        shown += (count - shown) * Math.min(step * GROWS, 1);
        if (Math.abs(count - shown) < 1e-3) shown = count;
        // Which course it is on, and how far along it: gone between one and the next.
        let since = (((clock - BEGINS) % round) + round) % round;
        let on = 0;
        while (since > COURSES[on].takes + AWAY) since -= COURSES[on++].takes + AWAY;
        const course = COURSES[on];
        const way = ways[on];
        const along = since / course.takes;
        if (clock < BEGINS || along >= 1 || shown <= 0) {
          object.scale.setScalar(0);
          return;
        }
        // It rises and falls along its way, its nose following the rise and the fall.
        const wave = course.waves * 2 * Math.PI;
        object.position.set(course.from[0] + way.x * along, course.from[1] + way.y * along + Math.sin(along * wave) * course.swoop, course.from[2] + way.z * along);
        heading.set(way.x, way.y + Math.cos(along * wave) * course.swoop * wave, way.z).normalize();
        object.quaternion.setFromUnitVectors(ahead, heading);
        object.scale.setScalar(course.size * shown * shown * (3 - 2 * shown));
        flown.value = ((along * way.length()) / (course.size * TRAIL.long)) * TRAIL.along;
      },
      dispose() {
        drawn.geometry.dispose();
        finish.material.dispose();
        left.geometry.dispose();
        sparks.dispose();
      },
    };
  },
};

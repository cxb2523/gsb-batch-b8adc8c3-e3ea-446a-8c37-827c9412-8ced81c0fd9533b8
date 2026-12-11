// Ships passing overhead, far off over the scene: rockets under power, each a bright
// hull with swept fins and a flame at its tail that beats with the bass, and saucers
// that glide by slowly, banking into their way, a ring of lights running round the rim.
// Each keeps to a course of its own, crosses the sky, and is gone a while before it
// comes again. They have no weight and touch nothing.
import { BufferAttribute, BufferGeometry, ConeGeometry, Group, LatheGeometry, Matrix4, MeshBasicNodeMaterial, Quaternion, Vector2, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atan, float, fract, length, mix, positionGeometry, sin, smoothstep, vec3 } from 'three/tsl';
import { copies, shiny } from '../lib/object-kit.js';

// A rocket 1 long, flying along z: its hull's radius at each place along it, from its
// engine's bell at the tail to its nose.
const HULL = [[0, -0.5], [0.075, -0.5], [0.1, -0.43], [0.07, -0.41], [0.12, -0.32], [0.142, -0.12], [0.138, 0.1], [0.11, 0.28], [0.06, 0.42], [0, 0.5]];
// Its fins, three of them: each a thin slab, its outline as how far out from the hull's
// middle and how far along it, and how thick it is.
const FIN = [[0.1, -0.12], [0.34, -0.5], [0.34, -0.6], [0.1, -0.42]];
const FIN_THICK = 0.014;
const FINS = 3;
// Its paint: the nose from here forward, a band between these places, and whatever stands
// further out from the hull's middle than this, the fins, are in the palette's colours.
const NOSE_FROM = 0.3;
const BAND = [-0.06, 0.02];
const FINS_FROM = 0.16;
// Its flame: how long and how wide it is at rest, how much longer at the bass's fullest,
// and how fast it flickers, in turns a second.
const FLAME = [0.55, 0.085];
const FLAME_GROWS = 0.6;
const FLICKER = 9;
// A saucer 1 across, upright: its radius at each height, from the middle of its underside
// round its rim to the top of its dome.
const DISC = [[0, -0.06], [0.2, -0.07], [0.5, -0.008], [0.5, 0.008], [0.21, 0.07], [0.17, 0.09], [0.15, 0.14], [0.08, 0.185], [0, 0.195]];
// Its dome is whatever is above this height, and its lights sit under the rim between
// these radii: this many of them, running round it at this many turns a second.
const DOME_FROM = 0.088;
const LIGHTS = [0.33, 0.43];
const LIGHT_COUNT = 14;
const LIGHTS_RUN = 0.25;
// How far a saucer banks into its way and how far it rocks, in radians, and the seconds a
// rock takes.
const BANK = 0.16;
const ROCK = 0.07;
const ROCKS_IN = 5.5;
// How finely the round shapes are made: steps round them.
const ROUND = 40;
// How quickly a ship grows into the scene and shrinks out of it, as a share of the way a
// second.
const GROWS = 2.5;
// Each ship: what it is, where its course starts and ends, in world units, the seconds it
// takes over it, the seconds it is gone before it comes again, how far into that round it
// begins, and its length or its width.
const COURSES = [
  { kind: 'rocket', from: [-520, 62, -420], to: [560, 128, -520], takes: 17, away: 10, begins: 4, size: 46 },
  { kind: 'saucer', from: [400, 44, -270], to: [-430, 58, -340], takes: 24, away: 12, begins: 15, size: 34 },
  { kind: 'rocket', from: [330, 215, -900], to: [-720, 120, -700], takes: 23, away: 15, begins: 0, size: 64 },
  { kind: 'saucer', from: [-270, 27, -170], to: [250, 33, -215], takes: 15, away: 21, begins: 9, size: 17 },
];

// A thin slab with the outline `outline` (points of x and y, in order round it) and the
// thickness `thick`, lying in the plane of x and y.
function slab(outline, thick) {
  const corners = [];
  const faces = [];
  for (const side of [1, -1]) for (const [x, y] of outline) corners.push([x, y, (side * thick) / 2]);
  const n = outline.length;
  for (let i = 1; i < n - 1; i++) faces.push([0, i, i + 1], [n, n + i + 1, n + i]);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    faces.push([i, n + i, j], [j, n + i, n + j]);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(faces.flat().flatMap((corner) => corners[corner])), 3));
  geometry.computeVertexNormals();
  return geometry;
}

// A shape turned about the upright from `profile`, points of radius and height, with
// nothing but its points and normals.
function turnedShape(profile) {
  const geometry = new LatheGeometry(profile.map(([radius, height]) => new Vector2(radius, height)), ROUND).toNonIndexed();
  geometry.deleteAttribute('uv');
  return geometry;
}

// The rocket, its nose along z.
function rocket() {
  const parts = [turnedShape(HULL)];
  for (let fin = 0; fin < FINS; fin++) parts.push(slab(FIN, FIN_THICK).rotateY((fin / FINS) * Math.PI * 2));
  const whole = mergeGeometries(parts).rotateX(Math.PI / 2);
  for (const part of parts) part.dispose();
  return whole;
}

// The rocket's flame, 1 long and 1 wide at its root, streaming back along z from the origin.
function flame() {
  return new ConeGeometry(0.5, 1, 20, 1, true).rotateX(-Math.PI / 2).translate(0, 0, -0.5);
}

export default {
  name: 'ships',
  most: COURSES.length,
  weightless: true,
  chance: 0.5,
  build: (o) => {
    const white = vec3(0.9, 0.91, 0.93);
    // The rocket's paint, read from a point's place in the rocket itself.
    const at = positionGeometry;
    const painted = smoothstep(NOSE_FROM - 0.004, NOSE_FROM + 0.004, at.z)
      .max(smoothstep(BAND[0] - 0.004, BAND[0] + 0.004, at.z).mul(smoothstep(BAND[1] + 0.004, BAND[1] - 0.004, at.z)))
      .max(smoothstep(FINS_FROM - 0.004, FINS_FROM + 0.004, length(at.xy)));
    const rockets = copies(o, rocket(), shiny(o, { colour: mix(white, o.stops[1], painted), gloss: 0, afar: true }), COURSES.length);

    // The flame: the palette's highest colour, white at its root, thinning to nothing at
    // its tip, and flickering.
    const bass = o.signals.bass ?? float(0.4);
    const back = at.z.negate();
    const flicker = sin(o.time.mul(FLICKER * 2 * Math.PI).add(back.mul(9))).mul(0.12).add(0.88);
    const burning = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    burning.colorNode = mix(vec3(1), o.stops[2], smoothstep(0, 0.35, back)).mul(1.4);
    burning.opacityNode = back.oneMinus().pow(1.6).mul(flicker).mul(bass.mul(0.5).add(0.5));
    const flames = copies(o, flame(), { material: burning, plain: burning }, COURSES.length);

    // The saucer: a grey hull, a dome in the palette's lowest colour, and its lights.
    const round = atan(at.z, at.x).div(2 * Math.PI);
    const out = length(at.xz);
    const lamp = smoothstep(0.3, 0.12, fract(round.mul(LIGHT_COUNT)).sub(0.5).abs())
      .mul(smoothstep(LIGHTS[0], LIGHTS[0] + 0.02, out)).mul(smoothstep(LIGHTS[1], LIGHTS[1] - 0.02, out)).mul(smoothstep(0, -0.01, at.y));
    const running = sin(round.sub(o.time.mul(LIGHTS_RUN)).mul(2 * Math.PI * 2)).mul(0.5).add(0.5).pow(2);
    const body = mix(vec3(0.6, 0.62, 0.66), mix(o.stops[0], vec3(1), 0.25), smoothstep(DOME_FROM - 0.004, DOME_FROM + 0.004, at.y));
    const hull = shiny(o, { colour: body, gloss: 0, afar: true });
    hull.material.colorNode = hull.material.colorNode.add(mix(o.stops[2], vec3(1), 0.35).mul(lamp).mul(running.mul(0.85).add(0.15)).mul(1.6));
    const saucers = copies(o, turnedShape(DISC), hull, COURSES.length);

    const object = new Group();
    object.add(rockets.mesh, flames.mesh, saucers.mesh);

    const ahead = new Vector3(0, 0, 1);
    const upright = new Vector3(0, 1, 0);
    const ways = COURSES.map(({ from, to }) => new Vector3(to[0] - from[0], to[1] - from[1], to[2] - from[2]));
    // A rocket points along its way; a saucer stays upright, tipped a little into its way.
    const headings = ways.map((way) => new Quaternion().setFromUnitVectors(ahead, way.clone().normalize()));
    const leans = ways.map((way) => new Vector3(way.z, 0, -way.x).normalize());
    const turn = new Quaternion();
    const matrix = new Matrix4();
    const scale = new Vector3();
    const where = { x: 0, y: 0, z: 0 };
    const tail = { x: 0, y: 0, z: 0 };
    const shown = COURSES.map(() => 0);
    let count = 0;
    let clock = 0;
    let beat = 0.4;

    return {
      object,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), COURSES.length);
      },
      leaving: () => shown.some((share) => share > 0),
      frame({ dt }) {
        const step = Math.max(dt, 0);
        clock += step;
        beat += ((o.signals.bass?.value ?? 0.4) - beat) * Math.min(step * 8, 1);
        COURSES.forEach((course, i) => {
          const want = i < count ? 1 : 0;
          shown[i] += (want - shown[i]) * Math.min(step * GROWS, 1);
          if (Math.abs(want - shown[i]) < 1e-3) shown[i] = want;
          const round = (clock + course.begins) % (course.takes + course.away);
          const along = round / course.takes;
          // Gone between passes, and while it is not wanted.
          const size = along < 1 ? course.size * shown[i] * shown[i] * (3 - 2 * shown[i]) : 0;
          where.x = course.from[0] + ways[i].x * along;
          where.y = course.from[1] + ways[i].y * along;
          where.z = course.from[2] + ways[i].z * along;
          if (course.kind === 'rocket') {
            rockets.put(i, where, headings[i], size);
            const reach = ways[i].length();
            const behind = (-0.5 * size) / reach;
            tail.x = where.x + ways[i].x * behind;
            tail.y = where.y + ways[i].y * behind;
            tail.z = where.z + ways[i].z * behind;
            // Its flame is as long as the bass is strong.
            const long = size * FLAME[0] * (1 + beat * FLAME_GROWS);
            flames.put(i, tail, headings[i], long);
            flames.mesh.getMatrixAt(i, matrix);
            matrix.scale(scale.set((size * FLAME[1] * 2) / Math.max(long, 1e-6), (size * FLAME[1] * 2) / Math.max(long, 1e-6), 1));
            flames.mesh.setMatrixAt(i, matrix);
            saucers.put(i, where, headings[i], 0);
          } else {
            turn.setFromAxisAngle(leans[i], BANK + Math.sin((clock / ROCKS_IN) * 2 * Math.PI + i) * ROCK);
            where.y += Math.sin((clock / ROCKS_IN) * 2 * Math.PI * 0.7 + i * 2) * course.size * 0.04;
            saucers.put(i, where, turn, size);
            rockets.put(i, where, turn, 0);
            flames.put(i, where, turn, 0);
          }
        });
        rockets.show(COURSES.length);
        flames.show(COURSES.length);
        saucers.show(COURSES.length);
      },
      dispose() {
        rockets.dispose();
        flames.dispose();
        saucers.dispose();
      },
    };
  },
};

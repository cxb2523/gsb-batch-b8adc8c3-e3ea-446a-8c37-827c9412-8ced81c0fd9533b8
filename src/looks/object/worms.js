// Great worms of the desert, far off among the dunes: each a long body of overlapping
// plates that swims through the sand as a sea serpent does through water, rising out of
// it in an arc and diving back in, round and round a course of its own, with the sand
// heaped up where it breaks the surface. They have no weight and touch nothing.
import { BufferAttribute, DoubleSide, Group, LatheGeometry, MeshBasicNodeMaterial, Quaternion, SphereGeometry, Vector2, Vector3 } from 'three/webgpu';
import { attribute, mix, normalWorld, positionGeometry, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { HIDE, SAND, flock, flockColour } from '../lib/flock.js';
import { copies } from '../lib/object-kit.js';
import { duneAt } from '../scene/dunes.js';

// A worm's body: how many plates it has, how far apart they sit, as a share of the body's
// radius there, and the plate's own shape, for a body of radius 1: its radius at each
// place along it, from its back edge to its front, which is tucked under the plate ahead.
const PLATES = 38;
const APART = 0.5;
const PLATE = [[0.88, -0.36], [1, -0.26], [0.97, 0.12], [0.86, 0.36]];
// How finely a plate and the head are made: steps round them.
const ROUND = 28;
// How thick the body is along its length, as a share of its radius: this at the mouth,
// all of it from `FULL_BY` of the way back, and tapering from `TAIL_FROM` of the way back
// to this at the tail's tip.
const MOUTH = 0.84;
const FULL_BY = 0.08;
const TAIL_FROM = 0.55;
const TIP = 0.2;
// The head, for a body of radius 1: the throat's radius at each place along it from deep
// inside to the lip, then the outside from the lip back. The lip is cut into this many
// teeth, each this long.
const THROAT = [[0, -0.9], [0.5, -0.5], [0.78, 0.1], [0.93, 0.5]];
const OUTSIDE = [[1, 0.28], [0.98, -0.4]];
const TEETH = 14;
const TOOTH = 0.16;
// How dark the throat is, as a share of the hide's colour.
const MAW = 0.12;
// A plate is the hide's thick colour at its back edge and its thin colour from this far
// along it, in the plate's own units.
const BANDED = [-0.36, 0.1];
// A worm's way through the sand, as its height over the ground along its course: a wave
// `high` tall, of which this share lies under the ground, so that the worm is out of the
// sand for a little over a third of each wave: less than its own length, so that its
// head is under again before its tail is out.
const SUNK = 0.4;
// The ground a worm's wave is measured from is the land's along its course, smoothed over
// this share of a wave, so that the worm does not bend over every crest it passes; read
// at this many places round the course.
const SMOOTHED = 0.4;
const READ = 360;
// The sand heaped where a worm breaks the surface: a low mound this many times the body's
// radius there across and this share of that high, growing over the first plates through
// it and sinking with the last. A worm has at most this many at once.
const MOUND = 2.1;
const MOUND_HIGH = 0.36;
const MOUND_OVER = 5;
const MOUNDS = 4;
// How quickly a worm grows into the scene and shrinks out of it, as a share of the way a
// second, and how much faster it swims at the music's fullest than at rest.
const GROWS = 1.2;
const SPURRED = 0.8;
// Each worm: the middle of the oval course it swims round and how far the course reaches
// each way, in world x and z; its body's radius; how fast it swims, in world units a
// second (backwards round the course if less than 0); the length of one wave of its way
// and how tall the wave is; and where on its course it starts, in waves.
const COURSES = [
  { centre: [-130, -400], reach: [190, 70], size: 6.5, speed: 26, wave: 210, high: 30, start: 0.2 },
  { centre: [260, -640], reach: [250, 95], size: 9.5, speed: -30, wave: 300, high: 42, start: 1.4 },
  { centre: [-10, -265], reach: [135, 42], size: 4.2, speed: 20, wave: 140, high: 19, start: 2.7 },
];

const UP = new Vector3(0, 1, 0);

// How thick the body is at `u` of the way from mouth to tail, as a share of its radius.
const thick = (u) => {
  const front = MOUTH + (1 - MOUTH) * Math.min(u / FULL_BY, 1);
  const t = Math.min(Math.max((u - TAIL_FROM) / (1 - TAIL_FROM), 0), 1);
  return front * (1 - (1 - TIP) * t * t);
};

// How far back from the mouth each plate sits, for a body of radius 1, and how thick the
// body is there.
const BODY = (() => {
  const plates = [];
  let back = 0;
  for (let i = 0; i < PLATES; i++) {
    const wide = thick(i / (PLATES - 1));
    plates.push({ back, wide });
    back += APART * wide;
  }
  return plates;
})();

// A shape turned about its long axis from `profile`, its radius at each place along it.
const lathe = (profile) => new LatheGeometry(profile.map(([radius, along]) => new Vector2(radius, along)), ROUND);

// The head: an open mouth with a toothed lip, with `inside` at each point, 1 in the throat
// and 0 outside.
function head() {
  const profile = [...THROAT, ...OUTSIDE];
  const geometry = lathe(profile);
  const position = geometry.getAttribute('position');
  const inside = new Float32Array(position.count);
  // The lathe lays its points out profile by profile, round the axis.
  for (let i = 0; i < position.count; i++) {
    const place = i % profile.length;
    inside[i] = place < THROAT.length - 1 ? 1 : 0;
    if (place !== THROAT.length - 1) continue;
    const round = Math.atan2(position.getZ(i), position.getX(i));
    position.setY(i, position.getY(i) + TOOTH * Math.abs(Math.sin(round * TEETH * 0.5)));
  }
  geometry.setAttribute('inside', new BufferAttribute(inside, 1));
  return geometry;
}

// A mound of sand 1 across, lying on the origin.
function mound() {
  const geometry = new SphereGeometry(0.5, 24, 10, 0, Math.PI * 2, 0, Math.PI * 0.5);
  geometry.scale(1, MOUND_HIGH * 2, 1);
  geometry.computeVertexNormals();
  return geometry;
}

// A worm's course: where it is and how high the smoothed ground under it is, `along` world
// units round it (any number).
function course({ centre, reach, wave }) {
  // An oval's length round, nearly.
  const round = Math.PI * (3 * (reach[0] + reach[1]) - Math.sqrt((3 * reach[0] + reach[1]) * (reach[0] + 3 * reach[1])));
  const at = (along) => {
    const turn = (along / round) * Math.PI * 2;
    return [centre[0] + Math.cos(turn) * reach[0], centre[1] + Math.sin(turn) * reach[1]];
  };
  const raw = Array.from({ length: READ }, (_, i) => duneAt(...at((i / READ) * round)));
  const half = Math.max(Math.round((SMOOTHED * wave) / (round / READ) / 2), 1);
  const smooth = raw.map((_, i) => {
    let sum = 0;
    for (let k = -half; k <= half; k++) sum += raw[(i + k + READ * 8) % READ];
    return sum / (2 * half + 1);
  });
  const ground = (along) => {
    const place = ((((along / round) % 1) + 1) % 1) * READ;
    const i = Math.floor(place);
    const t = place - i;
    return smooth[i % READ] * (1 - t) + smooth[(i + 1) % READ] * t;
  };
  return { at, ground };
}

export default {
  name: 'worms',
  most: COURSES.length,
  weightless: true,
  chance: 0.6,
  build: (o) => {
    // The hide: matte, as the sand is, banded along each plate, and the throat dark.
    const lit = (colour) => {
      const seen = flock({ world: positionWorld, normal: normalWorld, colour, sky: o.sky });
      return o.air ? o.air(seen) : seen;
    };
    const banded = mix(vec3(...HIDE.thick), vec3(...HIDE.thin), smoothstep(BANDED[0], BANDED[1], positionGeometry.y));
    const made = (colour) => {
      const material = new MeshBasicNodeMaterial({ side: DoubleSide });
      material.colorNode = lit(colour);
      return { material, plain: material };
    };
    const plates = copies(o, lathe(PLATE), made(banded), COURSES.length * PLATES);
    const heads = copies(o, head(), made(mix(banded, vec3(...HIDE.thick).mul(MAW), attribute('inside', 'float'))), COURSES.length);
    const mounds = copies(o, mound(), made(flockColour(SAND, positionWorld)), COURSES.length * MOUNDS);

    const courses = COURSES.map(course);
    const along = COURSES.map(({ start, wave }) => start * wave);
    const shown = COURSES.map(() => 0);
    let count = 0;

    const turn = new Quaternion();
    const level = new Quaternion();
    const tangent = new Vector3();
    const none = { x: 0, y: -1000, z: 0 };
    // Where a worm's way is, `s` world units round its course: on the course, the wave
    // over the smoothed ground under it.
    const way = (i, s, into) => {
      const worm = COURSES[i];
      const [x, z] = courses[i].at(s);
      const y = courses[i].ground(s) + worm.high * (Math.sin((s / worm.wave) * Math.PI * 2) - SUNK);
      return into.set(x, y, z);
    };
    const here = new Vector3();
    const ahead = new Vector3();
    const behind = new Vector3();
    const last = new Vector3();

    function place(i) {
      const worm = COURSES[i];
      const size = worm.size * shown[i] * shown[i] * (3 - 2 * shown[i]);
      const forward = Math.sign(worm.speed) || 1;
      let heaped = 0;
      let wasOver = null;
      BODY.forEach((plate, n) => {
        const s = along[i] - forward * plate.back * worm.size;
        const step = worm.size * 0.25 * forward;
        way(i, s, here);
        tangent.copy(way(i, s + step, ahead)).sub(way(i, s - step, behind)).normalize();
        turn.setFromUnitVectors(UP, tangent);
        plates.put(i * PLATES + n, here, turn, size * plate.wide);
        if (n === 0) heads.put(i, ahead.copy(here).addScaledVector(tangent, worm.size * plate.wide * 0.3), turn, size * plate.wide);
        // Where the body passes through the ground, between this plate and the last, the
        // sand is heaped.
        const ground = duneAt(here.x, here.z);
        const over = here.y - ground;
        if (wasOver !== null && over * wasOver < 0 && heaped < MOUNDS) {
          const t = wasOver / (wasOver - over);
          const grown = Math.min(n / MOUND_OVER, (PLATES - 1 - n) / MOUND_OVER, 1);
          const x = last.x + (here.x - last.x) * t;
          const z = last.z + (here.z - last.z) * t;
          mounds.put(i * MOUNDS + heaped++, { x, y: duneAt(x, z), z }, level, size * plate.wide * MOUND * Math.max(grown, 0));
        }
        wasOver = over;
        last.copy(here);
      });
      for (let k = heaped; k < MOUNDS; k++) mounds.put(i * MOUNDS + k, none, level, 0);
    }

    const object = new Group();
    object.add(mounds.mesh, plates.mesh, heads.mesh);
    return {
      object,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), COURSES.length);
      },
      leaving: () => shown.some((share) => share > 0),
      frame({ dt }) {
        const step = Math.max(dt, 0);
        const spur = 1 + SPURRED * (o.signals?.energy?.value ?? 0);
        let seen = 0;
        COURSES.forEach((worm, i) => {
          const want = i < count ? 1 : 0;
          shown[i] += (want - shown[i]) * Math.min(step * GROWS, 1);
          if (Math.abs(want - shown[i]) < 1e-3) shown[i] = want;
          if (shown[i] <= 0) return;
          seen = i + 1;
          along[i] += worm.speed * spur * step;
          place(i);
        });
        plates.show(seen * PLATES);
        heads.show(seen);
        mounds.show(seen * MOUNDS);
      },
      dispose() {
        plates.dispose();
        heads.dispose();
        mounds.dispose();
      },
    };
  },
};

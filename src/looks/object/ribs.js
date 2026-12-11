// The ribcage of something huge, sunk on its belly: a backbone half under the ground and
// ribs arching up from it either side, curving in over where its body was, each thicker at
// the root and thinning to a point. Old bone, charred where it meets the ground. They have
// no weight and touch nothing.
import { CatmullRomCurve3, TubeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mix, positionGeometry, smoothstep, vec3 } from 'three/tsl';
import { shiny, standing } from '../lib/object-kit.js';
import { hellAt } from '../scene/hellscape.js';

// A ribcage 1 long along z: how many pairs of ribs, between these shares of its length,
// how high the longest rises and how far out, with the ribs shortening towards each end
// by this share; how thick a rib is at its root, as a share of the length, and at its tip.
const PAIRS = 7;
const RIBBED = [-0.38, 0.32];
const RISE = 0.56;
const OUT = 0.3;
const SHORTER = 0.45;
const ROOT = 0.026;
const TIP = 0.006;
// The backbone: how thick it is, how its knuckles swell it, how many there are, and how
// far below the ground its middle lies.
const SPINE = 0.034;
const KNUCKLES = 0.35;
const BONES = 22;
const SUNK = 0.012;
// How finely it is drawn: steps along a rib and points round it.
const FINE = [28, 8];
// Bone, and the char it takes on near the ground, below this share of the cage's height.
const BONE = [0.7, 0.62, 0.5];
const CHAR = [0.06, 0.045, 0.04];
const CHARRED = 0.12;
// Each ribcage: where it lies in world x and z, its length in world units, and which way
// its backbone runs (radians about the upright).
const PLACES = [
  { at: [17, -132], size: 30, turn: 1.25 },
  { at: [-74, -206], size: 46, turn: 1.95 },
];

// A tube along `points` that thins from `root` to `tip` thick, or swells and thins in
// knuckles as `knuckled` says.
function tapered(points, root, tip, knuckled = null) {
  const curve = new CatmullRomCurve3(points);
  const [steps, round] = FINE;
  const tube = new TubeGeometry(curve, knuckled ? BONES * 4 : steps, 1, round, false);
  const position = tube.getAttribute('position');
  const middle = new Vector3();
  const at = new Vector3();
  for (let i = 0; i < position.count; i++) {
    const t = Math.floor(i / (round + 1)) / (knuckled ? BONES * 4 : steps);
    curve.getPointAt(t, middle);
    const thick = knuckled ? knuckled(t) : root + (tip - root) * t ** 1.3;
    at.fromBufferAttribute(position, i).sub(middle).multiplyScalar(thick).add(middle);
    position.setXYZ(i, at.x, at.y, at.z);
  }
  tube.deleteAttribute('uv');
  tube.computeVertexNormals();
  return tube;
}

// The ribcage, its backbone along z at the ground.
function ribcage() {
  const parts = [];
  const spine = [new Vector3(0, -SUNK * 2, -0.5), new Vector3(0, -SUNK, -0.2), new Vector3(0, -SUNK * 0.5, 0.2), new Vector3(0, -SUNK * 2, 0.5)];
  parts.push(tapered(spine, 0, 0, (t) => SPINE * (1 - KNUCKLES * 0.5 + KNUCKLES * Math.abs(Math.cos(t * BONES * Math.PI))) * (1 - 0.5 * Math.abs(t - 0.5))));
  for (let pair = 0; pair < PAIRS; pair++) {
    const share = pair / (PAIRS - 1);
    const z = RIBBED[0] + (RIBBED[1] - RIBBED[0]) * share;
    const long = 1 - SHORTER * Math.abs(share - 0.4) * 1.6;
    const rise = RISE * long;
    const out = OUT * (0.7 + 0.3 * long);
    for (const side of [-1, 1]) {
      // Out from the backbone, up and over, the tip curving back towards the middle and a
      // little back along the body.
      const points = [
        [0.02, 0, 0],
        [out * 0.75, rise * 0.22, 0.01],
        [out, rise * 0.55, 0.03],
        [out * 0.8, rise * 0.85, 0.05],
        [out * 0.5, rise, 0.07],
      ].map(([x, y, back]) => new Vector3(side * x, y, z + back));
      parts.push(tapered(points, ROOT, TIP));
    }
  }
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'ribs',
  most: PLACES.length,
  weightless: true,
  build: (o) => {
    const charred = smoothstep(CHARRED, 0, positionGeometry.y);
    const colour = mix(vec3(...BONE), vec3(...CHAR), charred);
    const places = PLACES.map(({ at, size, turn }) => ({ at: [at[0], hellAt(at[0], at[1]), at[1]], size, turn }));
    return standing(o, ribcage(), shiny(o, { colour, gloss: 0 }), places);
  },
};

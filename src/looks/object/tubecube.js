// A cube drawn by one chrome tube: a single closed pipe bent eighteen times, so that it
// runs along every edge of a cube and comes back to where it began, after the old
// workstation maker's emblem. It hangs in the sky far beyond the ridge and turns slowly
// about its long diagonal. It has no weight and touches nothing.
import { CubicBezierCurve3, CurvePath, LineCurve3, Quaternion, TubeGeometry, Vector3 } from 'three/webgpu';
import { mix, vec3 } from 'three/tsl';
import { shiny, standing } from '../lib/object-kit.js';

// The pipe's radius, for a cube whose long runs are 1 from bend to bend; its short runs,
// shorter by the pipe's width and a gap, so that two runs along one edge lie side by side;
// and the radius its middle line bends at.
const PIPE = 0.15;
const SHORT = 1 - PIPE * 2 - 0.03;
const BEND = PIPE * 1.2;
// How finely the pipe is made: steps along it for each run and its bend, and round it.
const FINE = [28, 20];
// The path: the way each run goes and whether it is a long one.
const X = [1, 0, 0];
const Y = [0, 1, 0];
const Z = [0, 0, 1];
const back = ([x, y, z]) => [-x, -y, -z];
const RUNS = [
  [Y, 1], [back(X), 0], [back(Z), 1], [X, 1], [Z, 0], [back(Y), 1],
  [back(Z), 1], [Y, 0], [back(X), 1], [back(Y), 1], [X, 0], [Z, 1],
  [back(X), 1], [back(Z), 0], [Y, 1], [Z, 1], [back(Y), 0], [X, 1],
];
// How far chrome takes the colour of the palette's middle colour.
const TINTED = 0.15;
// Each cube: where it hangs and the length of its long runs, in world units, the seconds
// a turn takes, and how far it wanders each way over how many seconds.
const PLACES = [
  { at: [48, 25, -235], size: 12, period: 70, wander: [9, 1.5, 7], round: 180 },
  { at: [-52, 48, -450], size: 19, period: 95, wander: [16, 2.5, 12], round: 240 },
];

// The pipe as one closed tube, its middle at the origin.
function pipe() {
  const corners = [];
  const at = new Vector3();
  for (const [way, long] of RUNS) {
    at.addScaledVector(new Vector3(...way), long ? 1 : SHORT);
    corners.push(at.clone());
  }
  const middle = corners.reduce((sum, corner) => sum.add(corner), new Vector3()).divideScalar(corners.length);
  for (const corner of corners) corner.sub(middle);
  // Each corner is rounded: the runs stop short of it, and a quarter turn joins them.
  const path = new CurvePath();
  const n = corners.length;
  const towards = (from, to) => to.clone().sub(from).normalize().multiplyScalar(BEND).add(from);
  // A quarter circle as a cubic curve keeps its handles this share of the way to the corner.
  const HANDLE = 0.5523;
  for (let i = 0; i < n; i++) {
    const corner = corners[i];
    const next = corners[(i + 1) % n];
    const after = corners[(i + 2) % n];
    path.add(new LineCurve3(towards(corner, next), towards(next, corner)));
    const into = towards(next, corner);
    const out = towards(next, after);
    path.add(new CubicBezierCurve3(into, into.clone().lerp(next, HANDLE), out.clone().lerp(next, HANDLE), out));
  }
  return new TubeGeometry(path, n * FINE[0], PIPE, FINE[1], true);
}

export default {
  name: 'tubecube',
  most: PLACES.length,
  weightless: true,
  chance: 0.2,
  build: (o) => {
    // Stood on a corner, so that it turns about the diagonal that runs up through it.
    const diagonal = new Vector3(1, 1, 1).normalize();
    const upright = new Vector3(0, 1, 0);
    const stood = new Quaternion().setFromUnitVectors(diagonal, upright);
    const turn = new Quaternion();
    const at = { x: 0, y: 0, z: 0 };
    const move = (place, clock, i) => {
      const round = (clock / place.round) * Math.PI * 2 + i * 1.7;
      at.x = place.at[0] + Math.cos(round) * place.wander[0];
      at.y = place.at[1] + Math.sin(round * 2) * place.wander[1];
      at.z = place.at[2] + Math.sin(round) * place.wander[2];
      turn.setFromAxisAngle(upright, (clock / place.period) * Math.PI * 2 + i * 0.9).multiply(stood);
      return { at, turn };
    };
    const colour = mix(vec3(0.9), o.stops[1], TINTED);
    return standing(o, pipe(), shiny(o, { colour, gloss: 1, afar: true }), PLACES, { move });
  },
};

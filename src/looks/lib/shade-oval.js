// The soft shadows that things standing on a scene's land lay on it: each a dark oval,
// longer the way shadows fall, lying along the land under it.
import { BufferAttribute, BufferGeometry, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { attribute, cameraPosition, exp, float, length, positionWorld, smoothstep, vec3 } from 'three/tsl';
import { KEY } from './flock.js';
import { standing } from './object-kit.js';

// A shadow is lifted this far clear of the land, as a share of its thing's height. It is
// this dark at its middle, soft from this share of the way out to its edge, and is lost
// in the air over this many world units.
const LIFT = 0.012;
const DARK = 0.6;
const SOFT = 0.25;
const LOST = 700;
const SIDES = 28;
// A shadow is laid along the land under it, whose heights are read round rings at these
// shares of the way out from its middle to its rim.
const READ = [0.5, 1];
// Which way a shadow falls over level ground, away from the key light, and how far it
// falls for each unit of height that casts it.
const AWAY = Math.hypot(KEY[0], KEY[2]);
const FALLS = [-KEY[0] / AWAY, -KEY[2] / AWAY];
const FALLS_FAR = AWAY / KEY[1];
const UPRIGHT = new Vector3(0, 1, 0);

// A point of the oval `reach` (its half-length away from the light and its half-width),
// `turn` round it and `share` of the way out to its rim: its x and z from the oval's
// middle, then how far that is along the way shadows fall and across it.
const ovalAt = (reach, turn, share = 1) => {
  const [along, across] = [Math.cos(turn) * reach[0] * share, Math.sin(turn) * reach[1] * share];
  return [FALLS[0] * along - FALLS[1] * across, FALLS[1] * along + FALLS[0] * across, along, across];
};

// Where the shadow of a thing `size` tall at x, z lies: its middle, and the turn that tips
// it from level onto the land there. The land under an oval is rarely flat, so the oval
// takes the slope that fits the land's heights best over its whole reach, and is then
// raised by as much as the land anywhere stands above that slope: it may hang a little
// clear where the land curves, and never sinks into it.
function lying(heightAt, x, z, size, from, reach) {
  const [mx, mz] = [x + FALLS[0] * FALLS_FAR * from * size, z + FALLS[1] * FALLS_FAR * from * size];
  const read = [{ along: 0, across: 0, high: heightAt(mx, mz) }];
  for (const share of READ) {
    for (let side = 0; side < SIDES; side++) {
      const [dx, dz, along, across] = ovalAt(reach, (side / SIDES) * Math.PI * 2, share).map((d) => d * size);
      read.push({ along, across, high: heightAt(mx + dx, mz + dz) });
    }
  }
  // The points read lie evenly about the middle, so the best fit's height there is their
  // mean and its slope each way is worked out on its own.
  const sum = (of) => read.reduce((total, point) => total + of(point), 0);
  const mean = sum((p) => p.high) / read.length;
  const rise = [sum((p) => p.along * p.high) / sum((p) => p.along * p.along), sum((p) => p.across * p.high) / sum((p) => p.across * p.across)];
  const over = Math.max(...read.map((p) => p.high - (mean + rise[0] * p.along + rise[1] * p.across)));
  const slope = new Vector3(-(FALLS[0] * rise[0] - FALLS[1] * rise[1]), 1, -(FALLS[1] * rise[0] + FALLS[0] * rise[1])).normalize();
  return { at: { x: mx, y: mean + over + LIFT * size, z: mz }, turn: new Quaternion().setFromUnitVectors(UPRIGHT, slope) };
}

// A shadow lying level about the origin, for a thing 1 tall: a soft oval with `edge` at
// each point, 0 at its middle and 1 round its rim.
function oval(reach) {
  const points = [0, 0, 0];
  const edges = [0];
  const index = [];
  for (let side = 0; side < SIDES; side++) {
    const [x, z] = ovalAt(reach, (side / SIDES) * Math.PI * 2);
    points.push(x, 0, z);
    edges.push(1);
    index.push(0, 1 + ((side + 1) % SIDES), 1 + side);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(points), 3));
  geometry.setAttribute('edge', new BufferAttribute(new Float32Array(edges), 1));
  geometry.setIndex(index);
  return geometry;
}

// The shadows of the things at `places` (each `{ at: [x, y, z], size }`, as `standing`
// takes them, `size` the thing's height) on land that stands `heightAt(x, z)` high. As
// shares of a thing's height, `from` is how high in it what casts the shadow is, and
// `reach` the shadow's half-length away from the light and its half-width. Gives back
// what `standing` gives: the first `n` are shown.
export function shadeOvals(o, places, heightAt, { from, reach }) {
  const dark = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  dark.colorNode = vec3(0);
  dark.opacityNode = float(1).sub(smoothstep(SOFT, 1, attribute('edge', 'float'))).mul(DARK).mul(exp(length(positionWorld.sub(cameraPosition)).div(-LOST)));
  const lies = places.map(({ at: [x, , z], size }) => lying(heightAt, x, z, size, from, reach));
  return standing(o, oval(reach), { material: dark, plain: dark }, places, { move: (_place, _clock, i) => lies[i] });
}

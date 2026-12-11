// Marble columns standing out of the scene's ground to either side of the ridge, a loose
// colonnade running back into the haze: a square plinth, a fluted shaft that narrows a
// little towards the top, and a plain capital. They have no weight and touch nothing.
import { BoxGeometry, CylinderGeometry, LatheGeometry, Vector2 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mix, vec3 } from 'three/tsl';
import { shiny, standing } from '../lib/object-kit.js';

// A column 1 tall: how wide its plinth and its capital's slab are and how thick; where
// the shaft begins and ends; its radius at the foot and at the top; and its flutes, how
// many and how deep.
const PLINTH = [0.19, 0.03];
const SLAB = [0.2, 0.035];
const SHAFT = [0.075, 0.905];
const FOOT = 0.064;
const TOP = 0.053;
const FLUTES = 20;
const FLUTED = 0.0055;
// How far the marble takes the palette's lowest colour.
const TINTED = 0.12;
// Each column: where it stands, its height in world units and how far it is turned.
const PLACES = [
  { at: [-33, 0, -41], size: 16, turn: 0.2 },
  { at: [22, 0, -100], size: 17, turn: -0.4 },
  { at: [-73, 0, -100], size: 18, turn: 0.7 },
  { at: [-56, 0, -152], size: 20, turn: 0.1 },
  { at: [75, 0, -215], size: 21, turn: -0.2 },
  { at: [-109, 0, -235], size: 23, turn: 0.5 },
];

// The column's shape, standing on the origin.
function column() {
  const [from, to] = SHAFT;
  const shaft = new CylinderGeometry(TOP, FOOT, to - from, FLUTES * 8, 12, true);
  shaft.translate(0, (from + to) / 2, 0);
  const at = shaft.attributes.position;
  for (let i = 0; i < at.count; i++) {
    const [x, z] = [at.getX(i), at.getZ(i)];
    const radius = Math.hypot(x, z);
    // Each flute is a round hollow between two sharp edges.
    const less = FLUTED * Math.abs(Math.sin((Math.atan2(z, x) * FLUTES) / 2));
    at.setX(i, (x / radius) * (radius - less));
    at.setZ(i, (z / radius) * (radius - less));
  }
  shaft.computeVertexNormals();
  // Turned on a lathe: the mouldings of the base, and the capital's swell under its slab.
  const turned = (profile) => new LatheGeometry(profile.map(([r, y]) => new Vector2(r, y)), 64);
  const base = turned([[0.088, PLINTH[1]], [0.092, 0.042], [0.08, 0.052], [0.084, 0.062], [0.07, 0.07], [FOOT, from]]);
  const capital = turned([[TOP, to], [0.058, 0.915], [0.07, 0.94], [0.09, 1 - SLAB[1]]]);
  const plinth = new BoxGeometry(PLINTH[0], PLINTH[1], PLINTH[0]);
  plinth.translate(0, PLINTH[1] / 2, 0);
  const slab = new BoxGeometry(SLAB[0], SLAB[1], SLAB[0]);
  slab.translate(0, 1 - SLAB[1] / 2, 0);
  const parts = [plinth, base, shaft, capital, slab];
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'columns',
  most: PLACES.length,
  weightless: true,
  chance: 0.3,
  build: (o) => {
    const marble = mix(vec3(0.93, 0.92, 0.9), o.stops[0], TINTED);
    return standing(o, column(), shiny(o, { colour: marble, gloss: 0, afar: true }), PLACES);
  },
};

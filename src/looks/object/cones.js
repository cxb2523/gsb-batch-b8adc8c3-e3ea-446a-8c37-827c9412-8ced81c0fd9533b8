// Tall polished cones standing out of the scene's ground, far beyond the ridge and well
// to either side of it. They have no weight and touch nothing.
import { ConeGeometry } from 'three/webgpu';
import { mix, vec3 } from 'three/tsl';
import { shiny, standing } from '../lib/object-kit.js';

// A cone's height, for a base of radius 1, and how far its base is sunk under the ground.
const TALL = 2.7;
const SUNK = 0.03;
// How many flat sides its round is made of.
const SIDES = 96;
// How far the finish is chrome, and how far its colour is the palette's middle colour.
const GLOSS = 0.6;
const TINTED = 0.55;
// Each cone: where it stands and the radius of its base, in world units.
const PLACES = [
  { at: [-63, 0, -275], size: 9 },
  { at: [4, 0, -260], size: 7.5 },
  { at: [-185, 0, -264], size: 12 },
  { at: [105, 0, -380], size: 14 },
];

export default {
  name: 'cones',
  most: PLACES.length,
  weightless: true,
  chance: 0.3,
  build: (o) => {
    const geometry = new ConeGeometry(1, TALL, SIDES, 1, true);
    geometry.translate(0, TALL / 2 - SUNK, 0);
    const colour = mix(vec3(0.9), o.stops[1], TINTED);
    return standing(o, geometry, shiny(o, { colour, gloss: GLOSS, afar: true }), PLACES);
  },
};

// Chrome balls of a few sizes, dropped on the beat to bounce and roll, mirroring the ridge,
// the sky and everything else round them. One that rolls off into the liquid goes under
// and is dropped again. Without a solid surface to land on, a shape has none.
import { SphereGeometry } from 'three/webgpu';
import { vec3 } from 'three/tsl';
import { dropped, shiny } from '../lib/object-kit.js';

// Each ball's radius, in the order they are shown.
const SIZES = [0.8, 0.55, 0.7, 0.5, 0.65, 0.6];
const BOUNCE = 0.55;
// What chrome deepens what it mirrors to, head on.
const CHROME = 0.85;

export default {
  name: 'balls',
  most: SIZES.length,
  needs: 'surface',
  build: (o) => dropped(o, new SphereGeometry(1, 40, 24), shiny(o, { colour: vec3(CHROME), gloss: 1 }), SIZES, { bounce: BOUNCE }),
};

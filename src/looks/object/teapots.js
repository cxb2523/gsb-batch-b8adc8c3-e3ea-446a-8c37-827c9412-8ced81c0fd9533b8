// Chrome teapots, dropped on the beat to bounce and tumble: the teapot that computer
// graphics has drawn since 1975, whenever a new way of drawing wanted something to show
// itself on. Each is a ball to the world, so it rolls as it tumbles. Without a solid
// surface to land on, a shape has none.
import { mix, vec3 } from 'three/tsl';
import { TeapotGeometry } from 'three/addons/geometries/TeapotGeometry.js';
import { dropped, shiny } from '../lib/object-kit.js';

// Each teapot's size, in the order they are shown: half its width from spout to handle,
// about. And the radius of the ball it is to the world, as a share of that.
const SIZES = [2, 1.5, 1.75];
const BALL = 0.62;
const BOUNCE = 0.4;
// How finely its curved patches are made.
const FINE = 12;
// What chrome deepens what it mirrors to, head on, and how far it takes the palette's
// highest colour.
const CHROME = 0.88;
const TINTED = 0.12;

// The teapot, its middle at the origin and half its width about 1.
function teapot() {
  const geometry = new TeapotGeometry(1, FINE);
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  geometry.translate(-(min.x + max.x) / 2, -(min.y + max.y) / 2, -(min.z + max.z) / 2);
  const wide = (max.x - min.x) / 2;
  geometry.scale(1 / wide, 1 / wide, 1 / wide);
  return geometry;
}

export default {
  name: 'teapots',
  most: SIZES.length,
  needs: 'surface',
  chance: 0.4,
  build: (o) => dropped(o, teapot(), shiny(o, { colour: mix(vec3(CHROME), o.stops[2], TINTED), gloss: 1 }), SIZES, { radiusOf: (size) => size * BALL, bounce: BOUNCE }),
};

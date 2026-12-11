// Plectrums dropped on the beat: thin rounded triangles of celluloid, each a colour of its
// own, that tumble as they fall and come to lie flat on whatever they land on, sliding
// about as it heaves under them. Each is a small ball to the world. Without a solid
// surface to land on, a shape has none.
import { ExtrudeGeometry, Shape } from 'three/webgpu';
import { float, instanceIndex, mix, mx_noise_float, positionGeometry, select, smoothstep, varying, vec3 } from 'three/tsl';
import { laid, shiny } from '../lib/object-kit.js';

// Each plectrum's width, in world units, in the order they are shown, and the radius of
// the ball it is to the world, as a share of that.
const SIZES = [2.6, 2.3, 2.8, 2.4, 2.7, 2.2];
const BALL = 0.3;
const BOUNCE = 0.3;
// A plectrum 1 wide: how thick it is, and how far its edge is rounded off.
const THICK = 0.035;
const ROUNDED = 0.012;
// How much of what is round it the celluloid shows.
const GLOSS = 0.25;
// The marbling in the celluloid: how many swirls cross a plectrum, and how far they take
// its colour towards dark and towards pale.
const SWIRLS = 3.2;
const MARBLED = [0.78, 1.18];
// The two that are not the palette's: pearl, and tortoiseshell from amber to dark.
const PEARL = [0.93, 0.91, 0.86];
const SHELL = [[0.78, 0.44, 0.1], [0.15, 0.06, 0.03]];

// The plectrum, 1 wide, lying flat with its tip along z: a triangle with three rounded
// corners, the two at its shoulders broad and the one at its tip tight.
function plectrum() {
  const outline = new Shape();
  outline.moveTo(0, 0.46);
  outline.bezierCurveTo(0.3, 0.47, 0.5, 0.42, 0.5, 0.2);
  outline.bezierCurveTo(0.5, -0.05, 0.22, -0.48, 0.07, -0.6);
  outline.quadraticCurveTo(0, -0.655, -0.07, -0.6);
  outline.bezierCurveTo(-0.22, -0.48, -0.5, -0.05, -0.5, 0.2);
  outline.bezierCurveTo(-0.5, 0.42, -0.3, 0.47, 0, 0.46);
  const geometry = new ExtrudeGeometry(outline, { depth: THICK - ROUNDED * 2, bevelEnabled: true, bevelThickness: ROUNDED, bevelSize: ROUNDED, bevelSegments: 3, curveSegments: 18 });
  geometry.rotateX(-Math.PI / 2).translate(0, -(THICK - ROUNDED * 2) / 2, 0);
  geometry.deleteAttribute('uv');
  return geometry;
}

export default {
  name: 'plectrums',
  most: SIZES.length,
  needs: 'surface',
  build: (o) => {
    // Which plectrum a point is of, and where on it the point is.
    const which = varying(float(instanceIndex));
    const at = positionGeometry;
    const is = (i) => which.greaterThan(i - 0.5).and(which.lessThan(i + 0.5));
    const swirl = mx_noise_float(vec3(at.x.mul(SWIRLS), at.z.mul(SWIRLS), which.mul(7.3))).mul(0.5).add(0.5);
    const shell = mix(vec3(...SHELL[0]), vec3(...SHELL[1]), smoothstep(0.42, 0.6, mx_noise_float(vec3(at.x.mul(2.2), at.z.mul(2.2), 3.1)).mul(0.5).add(0.5)));
    const plain = select(is(0), o.stops[2], select(is(1), vec3(...PEARL), select(is(2), o.stops[0], select(is(4), o.stops[1], mix(o.stops[1], o.stops[2], 0.5)))));
    const colour = select(is(3), shell, plain.mul(mix(MARBLED[0], MARBLED[1], swirl)));
    return laid(o, plectrum(), shiny(o, { colour, gloss: GLOSS }), SIZES, { radiusOf: (size) => size * BALL, bounce: BOUNCE, thick: THICK });
  },
};

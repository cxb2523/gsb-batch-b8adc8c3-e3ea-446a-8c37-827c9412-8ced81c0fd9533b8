// A drum key, dropped on the beat: the plated key a drum is tuned with, a short shaft with
// a socket at its foot for the head of a tension rod, under a flat handle of two wings.
// It tumbles as it falls and comes to lie flat on whatever it lands on. It is a small
// ball to the world. Without a solid surface to land on, a shape has none.
import { CylinderGeometry, ExtrudeGeometry, Path, Shape } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { mix, vec3 } from 'three/tsl';
import { laid, shiny } from '../lib/object-kit.js';

// Each key's length, in world units, in the order they are shown, and the radius of the
// ball it is to the world, as a share of that.
const SIZES = [5, 4.2];
const BALL = 0.2;
const BOUNCE = 0.3;
// A key 1 long, lying flat along z, its socket at -0.5 and the top of its handle at 0.5.
// Its shaft: how thick, and where it ends inside the handle; its socket, a collar on the
// shaft's foot: how thick and how long.
const SHAFT = { thick: 0.085, to: 0.22 };
const SOCKET = { thick: 0.115, long: 0.2 };
// Its handle: how thick the plate is, how far its edge is rounded off, and the hole in one
// wing for a ring: where, and how wide.
const PLATE = 0.075;
const ROUNDED = 0.014;
const HOLE = { at: [0.27, 0.3], radius: 0.055 };
// Its plating: its own colour, how far that takes the palette's highest colour, and how
// much of what is round it it mirrors. Less than all, or lying flat under a dark sky it
// would show as dark as the sky.
const PLATING = 0.8;
const TINTED = 0.08;
const GLOSS = 0.55;

// The key, lying flat.
function key() {
  const wings = new Shape();
  wings.moveTo(0.07, 0.1);
  wings.bezierCurveTo(0.2, 0.06, 0.42, 0.04, 0.44, 0.22);
  wings.bezierCurveTo(0.46, 0.4, 0.34, 0.5, 0.2, 0.5);
  wings.bezierCurveTo(0.1, 0.5, 0.06, 0.42, 0, 0.42);
  wings.bezierCurveTo(-0.06, 0.42, -0.1, 0.5, -0.2, 0.5);
  wings.bezierCurveTo(-0.34, 0.5, -0.46, 0.4, -0.44, 0.22);
  wings.bezierCurveTo(-0.42, 0.04, -0.2, 0.06, -0.07, 0.1);
  wings.closePath();
  wings.holes.push(new Path().absarc(HOLE.at[0], HOLE.at[1], HOLE.radius, 0, Math.PI * 2, true));
  const deep = PLATE - ROUNDED * 2;
  const parts = [
    new ExtrudeGeometry(wings, { depth: deep, bevelEnabled: true, bevelThickness: ROUNDED, bevelSize: ROUNDED, bevelSegments: 3, curveSegments: 16 }).rotateX(Math.PI / 2).translate(0, deep / 2, 0),
    new CylinderGeometry(SHAFT.thick, SHAFT.thick, 0.5 + SHAFT.to, 24).rotateX(Math.PI / 2).translate(0, 0, (SHAFT.to - 0.5) / 2),
    new CylinderGeometry(SOCKET.thick, SOCKET.thick, SOCKET.long, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5 + SOCKET.long / 2),
    new CylinderGeometry(SHAFT.thick, SOCKET.thick, 0.05, 6).rotateX(Math.PI / 2).translate(0, 0, -0.5 + SOCKET.long + 0.025),
  ];
  const whole = mergeGeometries(parts.map((part) => {
    const plain = part.index ? part.toNonIndexed() : part;
    plain.deleteAttribute('uv');
    return plain;
  }));
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'drumkey',
  most: SIZES.length,
  needs: 'surface',
  chance: 0.4,
  build: (o) => laid(o, key(), shiny(o, { colour: mix(vec3(PLATING), o.stops[2], TINTED), gloss: GLOSS }), SIZES, { radiusOf: (size) => size * BALL, bounce: BOUNCE, thick: SHAFT.thick * 2 }),
};

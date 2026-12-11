// Skulls dropped on the beat to bounce and tumble about: bone, sun-bleached and stained,
// with deep sockets where embers glow brighter with the bass, a hole for the nose, a row of
// teeth and a jaw. Without a solid surface to land on, a shape has none.
import { BufferAttribute, SphereGeometry, TorusGeometry } from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, instanceIndex, mix, sin, vec3 } from 'three/tsl';
import { glowAt } from '../lib/lava.js';
import { signal } from '../lib/line-kit.js';
import { dropped, shiny } from '../lib/object-kit.js';

// Each skull's size, in the order they are shown: about its half-length front to back.
const SIZES = [1.3, 1.1, 1.5, 1.2, 1.0, 1.4, 1.15, 1.25];
const BOUNCE = 0.45;
// The ball it is to the world, as a share of its size.
const BALL = 0.85;
// A skull of size 1, shaped from a ball: its width and height as shares of its length,
// how much its face narrows towards the jaw, and how flat its underside is.
const WIDE = 0.8;
const HIGH = 0.88;
const NARROWS = 0.42;
const FLOOR = -0.72;
// The brow stands out this far, at this height, the cheekbones this much wider than the
// face, and the back of the skull this much longer than the front.
const BROW = 0.07;
const BROW_AT = 0.24;
const CHEEKS = 0.14;
const BACK = 1.12;
// The face stands this far forward of the middle, and runs this much further down.
const FACE = 0.8;
const LONGER = 0.18;
// The eye sockets: where they look out (a direction from the middle), how wide they are
// (radians) and how deep. The nose: between these heights, this wide at its foot, and
// this deep.
const EYES = [0.43, 0.02, 0.88];
const SOCKET = 0.4;
const SOCKET_DEEP = 0.3;
const NOSE = [-0.44, -0.14];
const NOSE_WIDE = 0.13;
const NOSE_DEEP = 0.13;
// The teeth: between these heights on the face, this many to a unit across, and the dark
// line between the upper and lower row.
const TEETH = [-0.64, -0.46];
const TOOTH = 9;
const BITE = -0.55;
// The jaw, a half-ring under the face rising towards the back of it: its radius,
// thickness, how far it is tipped (radians), and the height and how far forward its ends are.
const JAW = { radius: 0.36, thick: 0.12, tipped: 0.5, at: -0.55, forward: 0.3 };
// Bone, and the dark of its hollows.
const BONE = [0.86, 0.8, 0.66];
const STAIN = [0.45, 0.36, 0.26];
const HOLLOW = [0.04, 0.025, 0.02];
// The embers in its sockets: how hot they glow, 0 to 1, and how much brighter with the bass.
const EMBER = 0.62;
const EMBER_BASS = 0.9;

const ease = (from, to, x) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// The skull, its face along z and its crown along y. Each point has `hollow`, how far in
// a hollow it is, and `ember`, how deep in a socket.
function skull() {
  const ball = new SphereGeometry(1, 80, 60);
  ball.deleteAttribute('uv');
  ball.deleteAttribute('normal');
  const head = mergeVertices(ball);
  ball.dispose();
  const position = head.getAttribute('position');
  const hollow = new Float32Array(position.count);
  const ember = new Float32Array(position.count);
  const eyes = [[EYES[0], EYES[1], EYES[2]], [-EYES[0], EYES[1], EYES[2]]].map(([x, y, z]) => {
    const length = Math.hypot(x, y, z);
    return [x / length, y / length, z / length];
  });
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    let radius = 1;
    let dark = 0;
    let glow = 0;
    // The sockets.
    for (const [ex, ey, ez] of eyes) {
      const apart = Math.acos(Math.min(x * ex + y * ey + z * ez, 1));
      if (apart < SOCKET) {
        const t = 1 - (apart / SOCKET) ** 2;
        radius -= SOCKET_DEEP * t;
        dark = Math.max(dark, ease(0, 0.3, t));
        glow = Math.max(glow, ease(0.3, 0.9, t));
      }
    }
    // The nose, narrow at the top and wider at its foot.
    if (z > 0.75 && y > NOSE[0] && y < NOSE[1]) {
      const wide = NOSE_WIDE * ease(NOSE[1], NOSE[0], y);
      const t = ease(wide, wide * 0.4, Math.abs(x)) * ease(NOSE[0], NOSE[0] + 0.05, y) * ease(NOSE[1], NOSE[1] - 0.05, y);
      radius -= NOSE_DEEP * t;
      dark = Math.max(dark, t);
    }
    // The teeth, with a dark gap between each and between the rows.
    if (z > 0.5 && y > TEETH[0] && y < TEETH[1]) {
      const edge = Math.min(y - TEETH[0], TEETH[1] - y) / 0.03;
      const gap = Math.abs((((x * TOOTH) % 1) + 1) % 1 - 0.5) * 2;
      const between = Math.max(ease(0.25, 0.05, gap), ease(0.025, 0.008, Math.abs(y - BITE)));
      dark = Math.max(dark, between * Math.min(edge, 1) * ease(0.5, 0.65, z));
      radius -= 0.02 * between;
    }
    // The brow juts out over the sockets.
    radius += BROW * ease(0.5, 0.85, z) * Math.max(0, 1 - Math.abs(y - BROW_AT) / 0.12) * (1 - dark);
    // A ball shaped into a skull: narrower than long and longer behind, the face drawn in
    // towards the jaw under cheekbones that stand out, the underside flattened.
    let px = x * radius * WIDE;
    let py = y * radius * HIGH;
    let pz = z * radius * (z < 0 ? BACK : 1);
    px *= 1 - NARROWS * ease(0, -0.9, y) * ease(-0.2, 0.6, z);
    px *= 1 + CHEEKS * ease(0.2, 0.55, z) * Math.max(0, 1 - Math.abs(y + 0.26) / 0.16);
    // The face is flattened into a front, and runs further down than the back of the head.
    const front = ease(0.2, 0.7, z);
    if (pz > FACE) pz = FACE + (pz - FACE) * 0.3;
    if (y < 0) py *= 1 + LONGER * front;
    const floor = FLOOR - LONGER * front;
    if (py < floor) py = floor + (py - floor) * 0.25;
    position.setXYZ(i, px, py, pz);
    hollow[i] = dark;
    ember[i] = glow;
  }
  const jaw = new TorusGeometry(JAW.radius, JAW.thick, 8, 20, Math.PI).rotateX(Math.PI / 2).rotateX(JAW.tipped).scale(WIDE * 1.05, 1, 1).translate(0, JAW.at, JAW.forward);
  jaw.deleteAttribute('uv');
  const jawNone = new Float32Array(jaw.getAttribute('position').count);
  jaw.setAttribute('hollow', new BufferAttribute(jawNone, 1));
  jaw.setAttribute('ember', new BufferAttribute(jawNone.slice(), 1));
  head.setAttribute('hollow', new BufferAttribute(hollow, 1));
  head.setAttribute('ember', new BufferAttribute(ember, 1));
  head.computeVertexNormals();
  const whole = mergeGeometries([head, jaw]);
  head.dispose();
  jaw.dispose();
  return whole;
}

export default {
  name: 'skulls',
  most: SIZES.length,
  needs: 'surface',
  build: (o) => {
    const hollow = attribute('hollow', 'float');
    const ember = attribute('ember', 'float');
    // Each skull is stained a little differently.
    const stained = sin(float(instanceIndex).mul(2.7)).mul(0.25).add(0.3);
    const colour = mix(mix(vec3(...BONE), vec3(...STAIN), stained), vec3(...HOLLOW), hollow);
    const shine = shiny(o, { colour, gloss: 0 });
    // The embers glow of themselves, unlit, flickering each at its own pace.
    const flicker = sin(o.time.mul(9).add(float(instanceIndex).mul(1.9))).mul(0.15).add(0.85);
    const bass = signal(o, 'bass');
    shine.material.colorNode = shine.material.colorNode.add(glowAt(float(EMBER)).mul(ember).mul(flicker).mul(bass.mul(EMBER_BASS).add(1)));
    return dropped(o, skull(), shine, SIZES, { radiusOf: (size) => size * BALL, bounce: BOUNCE });
  },
};

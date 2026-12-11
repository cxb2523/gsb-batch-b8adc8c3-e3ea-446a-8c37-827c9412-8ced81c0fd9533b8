// Snowmen beside the ridge: three balls of snow, coal for eyes, mouth and buttons, a
// carrot for a nose, sticks for arms, a top hat and a scarf in the palette's colours. They
// have no weight and touch nothing.
import { BoxGeometry, BufferAttribute, ConeGeometry, CylinderGeometry, Group, Quaternion, SphereGeometry, TorusGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, normalWorld, positionWorld, select, vec3 } from 'three/tsl';
import { SNOW, flockColour } from '../lib/flock.js';
import { shiny, standing } from '../lib/object-kit.js';
import { shadeOvals } from '../lib/shade-oval.js';
import { snow } from '../lib/snow.js';
import { snowAt } from '../scene/northpole.js';

// A snowman 1 tall, facing along z. Its three balls, lowest first: how high each one's
// middle is, and its radius.
const BALLS = [[0.2, 0.24], [0.51, 0.17], [0.73, 0.12]];
// Its coals: how big, and where each is on the head (eyes, then the mouth) and down its
// front (buttons), as how far across and how high.
const COAL = 0.016;
const FACE = [[-0.045, 0.765], [0.045, 0.765], [-0.05, 0.705], [-0.027, 0.69], [0, 0.685], [0.027, 0.69], [0.05, 0.705]];
const BUTTONS = [0.45, 0.52, 0.59];
// Its nose: how long and how thick, and how high on the head.
const NOSE = [0.11, 0.022, 0.735];
// Its arms: each a stick from the middle ball's side out to `to` (across and up from its
// start), this thick, with two twigs at its end.
const ARM = { from: [0.14, 0.55], to: [0.24, 0.14], thick: 0.009 };
// Its hat: the brim's radius and height on the head, the crown's radius and height, and
// how high the band round the crown is.
const HAT = { brim: 0.135, at: 0.825, crown: 0.085, high: 0.15, band: 0.035 };
// Its scarf: the radius of the ring round its neck, how thick it is and how high, and the
// end that hangs down its front, as wide, long and thick.
const SCARF = { round: 0.115, thick: 0.028, at: 0.635, end: [0.055, 0.17, 0.02] };
// The colours of what is not snow or the palette's: coal, carrot, stick, and the hat.
const BLACK = [0.03, 0.03, 0.035];
const CARROT = [0.95, 0.42, 0.06];
const STICK = [0.24, 0.15, 0.08];
const FELT = [0.06, 0.06, 0.07];
// A snowman's snow is this many times as bright as the snow it stands on, so that its
// sides, which the sky lights less, do not look grey against it.
const PACKED = 1.12;
// Each snowman: where it stands in world x and z, its height in world units and how far
// it is turned from facing down the ridge.
const PLACES = [
  { at: [-25, -44], size: 6.5, turn: 0.45 },
  { at: [21.5, -150], size: 9, turn: -0.2 },
  { at: [-40, -119], size: 9.5, turn: 0.3 },
];
// A snowman's shadow, as shares of its height: how high in it what casts the shadow is,
// and the shadow's half-length away from the light and its half-width.
const CAST_FROM = 0.45;
const SHADOW = [0.42, 0.3];

// The geometry `geometry` as part number `part` of the snowman: 0 snow, 1 coal, 2 carrot,
// 3 stick, 4 the hat, 5 its band, 6 the scarf.
function as(part, geometry) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  flat.setAttribute('part', new BufferAttribute(new Float32Array(flat.getAttribute('position').count).fill(part), 1));
  return flat;
}

// A stick `thick` through from the point `from` to the point `to`.
function stick(from, to, thick) {
  const a = new Vector3(...from);
  const way = new Vector3(...to).sub(a);
  const long = way.length();
  return new CylinderGeometry(thick * 0.7, thick, long, 6)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize()))
    .translate(a.x + way.x / 2, a.y + way.y / 2, a.z + way.z / 2);
}

// The snowman, standing on the origin.
function snowman() {
  const parts = BALLS.map(([high, radius]) => as(0, new SphereGeometry(radius, 28, 18).translate(0, high, 0)));
  // Where the front of the ball `ball` is, `across` from its middle at the height `high`.
  const front = (ball, across, high) => {
    const [middle, radius] = BALLS[ball];
    return [across, high, Math.sqrt(Math.max(radius * radius - across * across - (high - middle) ** 2, 0))];
  };
  for (const [across, high] of FACE) parts.push(as(1, new SphereGeometry(COAL, 8, 6).translate(...front(2, across, high))));
  for (const high of BUTTONS) parts.push(as(1, new SphereGeometry(COAL * 1.2, 8, 6).translate(...front(1, 0, high))));
  const [long, thick, high] = NOSE;
  parts.push(as(2, new ConeGeometry(thick, long, 10).rotateX(Math.PI / 2).translate(0, high, BALLS[2][1] + long / 2 - 0.01)));
  for (const side of [-1, 1]) {
    const from = [side * ARM.from[0], ARM.from[1], 0];
    const to = [side * (ARM.from[0] + ARM.to[0]), ARM.from[1] + ARM.to[1], 0.03];
    parts.push(as(3, stick(from, to, ARM.thick)));
    for (const twig of [-1, 1]) parts.push(as(3, stick(to.map((p, n) => p - (to[n] - from[n]) * 0.25), [to[0] + side * 0.03, to[1] + 0.02 + twig * 0.05, to[2] + twig * 0.04], ARM.thick * 0.7)));
  }
  parts.push(as(4, new CylinderGeometry(HAT.brim, HAT.brim, 0.014, 24).translate(0, HAT.at, 0)));
  parts.push(as(4, new CylinderGeometry(HAT.crown * 1.06, HAT.crown, HAT.high, 24).translate(0, HAT.at + HAT.high / 2, 0)));
  parts.push(as(5, new CylinderGeometry(HAT.crown * 1.04, HAT.crown * 1.04, HAT.band, 24).translate(0, HAT.at + 0.007 + HAT.band / 2, 0)));
  parts.push(as(6, new TorusGeometry(SCARF.round, SCARF.thick, 10, 28).rotateX(Math.PI / 2).translate(0, SCARF.at, 0)));
  parts.push(as(6, new BoxGeometry(...SCARF.end).rotateZ(0.12).translate(0.06, SCARF.at - SCARF.end[1] / 2, SCARF.round + 0.012)));
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'snowmen',
  most: PLACES.length,
  weightless: true,
  build: (o) => {
    const part = attribute('part', 'float');
    const is = (n) => part.greaterThan(n - 0.5).and(part.lessThan(n + 0.5));
    const paint = select(is(1), vec3(...BLACK), select(is(2), vec3(...CARROT), select(is(3), vec3(...STICK), select(is(4), vec3(...FELT), select(is(5), o.stops[2], o.stops[0])))));
    const finish = shiny(o, { colour: paint, gloss: 0 });
    const packed = snow({ world: positionWorld, normal: normalWorld, colour: flockColour(SNOW, positionWorld), sky: o.sky }).mul(PACKED);
    const colour = select(part.lessThan(0.5), packed, finish.material.colorNode);
    finish.material.colorNode = o.air ? o.air(colour) : colour;

    const places = PLACES.map(({ at, size, turn }) => ({ at: [at[0], snowAt(at[0], at[1]), at[1]], size, turn }));
    const stood = standing(o, snowman(), finish, places);
    const cast = shadeOvals(o, places, snowAt, { from: CAST_FROM, reach: SHADOW });

    const object = new Group();
    object.add(cast.object, stood.object);
    return {
      object,
      setCount(n) {
        stood.setCount(n);
        cast.setCount(n);
      },
      leaving: () => stood.leaving() || cast.leaving(),
      frame(tick) {
        stood.frame(tick);
        cast.frame(tick);
      },
      dispose() {
        stood.dispose();
        cast.dispose();
      },
    };
  },
};

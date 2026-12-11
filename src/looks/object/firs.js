// Christmas trees out in the snow: firs in tiers, each tier's boughs laden with snow, hung
// with coloured lamps that brighten with the music, a gilt star at the top. They have no
// weight and touch nothing.
import { BufferAttribute, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, MeshBasicNodeMaterial, OctahedronGeometry, Shape } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, instanceIndex, mix, mx_noise_float, normalWorld, positionWorld, select, sin, smoothstep, varying, vec3 } from 'three/tsl';
import { signal } from '../lib/backdrop-kit.js';
import { BARK, FIR, SNOW, flockColour } from '../lib/flock.js';
import { standing } from '../lib/object-kit.js';
import { shadeOvals } from '../lib/shade-oval.js';
import { snow } from '../lib/snow.js';
import { snowAt } from '../scene/northpole.js';

// A fir 1 tall. Its trunk: how high it reaches and how thick it is.
const TRUNK = [0.2, 0.035];
// Its tiers, lowest first: each a cone from the height `foot` to its point at `top`, this
// `wide` at its foot.
const TIERS = [
  { foot: 0.13, top: 0.52, wide: 0.3 },
  { foot: 0.33, top: 0.7, wide: 0.235 },
  { foot: 0.51, top: 0.86, wide: 0.17 },
  { foot: 0.68, top: 0.975, wide: 0.105 },
];
// How finely a tier is drawn: points round it.
const ROUND = 18;
// Snow lies on a tier from its point down to this share of the way up it, along an edge
// that wanders this far either way, in patches this many to a world unit.
const SNOW_TO = 0.2;
const RAGGED = 0.16;
const PATCHES = 0.9;
// The lamps: how many hang round each tier, lowest first, at these two shares of the way
// up it in turn, each this big and standing this far proud of the boughs.
const LAMPS = [10, 8, 6, 4];
const LAMPS_AT = [0.07, 0.26];
const LAMP = 0.02;
const LAMP_PROUD = 0.006;
// The lamps' colours in turn; the last is the palette's highest colour. A lamp of each
// follows one part of the music (bass, mid, treble, and the beat): it is this bright with
// none of it and this much brighter with all of it, and each flickers by this much.
const LAMP_COLOURS = [[1, 0.1, 0.08], [1, 0.7, 0.16], [0.1, 0.95, 0.3]];
const LAMP_LIT = [0.7, 1.9];
const FLICKER = 0.18;
const FLICKER_RATE = 0.7;
// The star: how far its points and its hollows stand from its middle, and how thick it is.
const STAR = { points: 0.062, hollows: 0.026, thick: 0.014, at: 1.0 };
const GILT = [1.5, 1.05, 0.35];
// How much brighter the star is on a beat.
const STAR_BEATS = 0.6;
// Each fir: where it stands in world x and z, on the land, its height in world units and
// how far it is turned.
const PLACES = [
  { at: [-44, -64], size: 12, turn: 0.4 },
  { at: [29, -89], size: 13, turn: 2.1 },
  { at: [-44, -159], size: 15, turn: 4.0 },
  { at: [52, -184], size: 17, turn: 1.2 },
  { at: [-9, -250], size: 19, turn: 5.2 },
  { at: [-145, -270], size: 22, turn: 3.1 },
  { at: [61, -300], size: 21, turn: 0.9 },
  { at: [-71, -350], size: 24, turn: 2.7 },
  { at: [13, -370], size: 24, turn: 4.6 },
  { at: [-133, -390], size: 26, turn: 1.7 },
];
// A fir stands this share of its height into the snow.
const SUNK = 0.02;
// A fir's shadow, as shares of its height: how high in it what casts the shadow is, and
// the shadow's half-length away from the light and its half-width.
const CAST_FROM = 0.5;
const SHADOW = [0.42, 0.3];

// The geometry `geometry` as part number `part` of the fir (0 its trunk, 1 a tier, 2 a
// lamp, 3 the star), with `laden` and `hue` at every point: how far up its tier it is,
// and which of the lamps' colours it has.
function as(part, geometry, { laden = null, hue = 0 } = {}) {
  const flat = geometry.index ? geometry.toNonIndexed() : geometry;
  if (flat !== geometry) geometry.dispose();
  flat.deleteAttribute('uv');
  const count = flat.getAttribute('position').count;
  flat.setAttribute('part', new BufferAttribute(new Float32Array(count).fill(part), 1));
  flat.setAttribute('laden', new BufferAttribute(laden ? Float32Array.from({ length: count }, (_, i) => laden(flat.getAttribute('position').getY(i))) : new Float32Array(count), 1));
  flat.setAttribute('hue', new BufferAttribute(new Float32Array(count).fill(hue), 1));
  return flat;
}

// The fir's shape, standing on the origin.
function fir() {
  const parts = [as(0, new CylinderGeometry(TRUNK[1], TRUNK[1] * 1.3, TRUNK[0] + SUNK, 8).translate(0, (TRUNK[0] - SUNK) / 2, 0))];
  let hung = 0;
  TIERS.forEach(({ foot, top, wide }, tier) => {
    const high = top - foot;
    parts.push(as(1, new ConeGeometry(wide, high, ROUND, 4).translate(0, foot + high / 2, 0), { laden: (y) => (y - foot) / high }));
    for (let n = 0; n < LAMPS[tier]; n++) {
      const up = LAMPS_AT[n % 2];
      const round = ((n + tier * 0.37) / LAMPS[tier]) * 2 * Math.PI;
      const out = wide * (1 - up) + LAMP_PROUD;
      parts.push(as(2, new OctahedronGeometry(LAMP, 1).translate(Math.cos(round) * out, foot + high * up, Math.sin(round) * out), { hue: hung++ % 4 }));
    }
  });
  const outline = new Shape();
  for (let n = 0; n < 10; n++) {
    const far = n % 2 ? STAR.hollows : STAR.points;
    const round = (n / 10) * 2 * Math.PI + Math.PI / 2;
    outline[n ? 'lineTo' : 'moveTo'](Math.cos(round) * far, Math.sin(round) * far);
  }
  parts.push(as(3, new ExtrudeGeometry(outline, { depth: STAR.thick, bevelEnabled: false }).translate(0, STAR.at + STAR.points * 0.6, -STAR.thick / 2)));
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'firs',
  most: PLACES.length,
  weightless: true,
  build: (o) => {
    const part = attribute('part', 'float');
    const hue = attribute('hue', 'float');
    const is = (of, n) => of.greaterThan(n - 0.5).and(of.lessThan(n + 0.5));
    // The boughs, with snow lying on the upper part of each tier.
    const edge = mx_noise_float(positionWorld.mul(PATCHES)).mul(RAGGED);
    const lain = smoothstep(SNOW_TO, SNOW_TO + 0.06, attribute('laden', 'float').add(edge)).mul(is(part, 1));
    const boughs = mix(flockColour(BARK, positionWorld), flockColour(FIR, positionWorld), smoothstep(0.5, 0.51, part));
    const lit = snow({ world: positionWorld, normal: normalWorld, colour: mix(boughs, flockColour(SNOW, positionWorld), lain), sky: o.sky });
    // The lamps: each colour follows its own part of the music, every lamp flickering in
    // its own time.
    const which = varying(float(instanceIndex));
    const heard = select(is(hue, 0), signal(o.signals, 'bass'), select(is(hue, 1), signal(o.signals, 'mid'), select(is(hue, 2), signal(o.signals, 'treble'), signal(o.signals, 'beat'))));
    const lampColour = select(is(hue, 0), vec3(...LAMP_COLOURS[0]), select(is(hue, 1), vec3(...LAMP_COLOURS[1]), select(is(hue, 2), vec3(...LAMP_COLOURS[2]), o.stops[2])));
    const flicker = sin(o.time.mul(FLICKER_RATE * 2 * Math.PI).add(which.mul(1.7)).add(positionWorld.y.mul(3.1)).add(hue.mul(1.57))).mul(FLICKER).add(1);
    const lamps = lampColour.mul(heard.mul(LAMP_LIT[1]).add(LAMP_LIT[0])).mul(flicker);
    const star = vec3(...GILT).mul(signal(o.signals, 'beat').mul(STAR_BEATS).add(1));
    const colour = select(part.lessThan(1.5), lit, select(part.lessThan(2.5), lamps, star));
    const material = new MeshBasicNodeMaterial();
    material.colorNode = o.air ? o.air(colour) : colour;

    const places = PLACES.map(({ at, size, turn }) => ({ at: [at[0], snowAt(at[0], at[1]), at[1]], size, turn }));
    const stood = standing(o, fir(), { material, plain: material }, places);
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

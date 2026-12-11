// Spires of black rock standing on the land beside the river of lava: a tall jagged spike
// with two lesser ones leaning off it, split by veins that glow hot near the foot and
// cooler further up. They have no weight and touch nothing.
import { BufferAttribute, BufferGeometry, Group } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, float, mix, mx_noise_float, positionGeometry, smoothstep, vec3 } from 'three/tsl';
import { BASALT, glowAt } from '../lib/lava.js';
import { signal } from '../lib/line-kit.js';
import { shiny, standing } from '../lib/object-kit.js';
import { shadeOvals } from '../lib/shade-oval.js';
import { hellAt } from '../scene/hellscape.js';

// A spike of height 1: how wide its foot is, how its width falls off going up (a power),
// how far its edges are broken in and out, as a share of its width there, and how much of
// it is under the land.
const FOOT = 0.16;
const TAPER = 1.25;
const BROKEN = 0.35;
const SUNK = 0.08;
// How finely it is drawn: rings up it and points round it.
const FINE = [14, 7];
// The lesser spikes: how far from the middle each stands, which way, how tall as a share
// of the spire, and how far it leans out (radians).
const LESSER = [
  { out: 0.12, towards: 0.9, tall: 0.55, lean: 0.32 },
  { out: 0.1, towards: 3.6, tall: 0.38, lean: 0.42 },
];
// The veins: this many to a unit of the spire's height, this narrow, and as hot as this at
// its foot and this at its tip.
const VEINS = 3.2;
const VEIN = 0.045;
const VEIN_HEAT = [0.62, 0.28];
// How much brighter the veins glow with the bass.
const VEIN_BASS = 0.6;
// Each spire: where it stands in world x and z, its height in world units, and its turn
// about the upright (radians).
const PLACES = [
  { at: [-27, -48], size: 16, turn: 0.4 },
  { at: [29, -62], size: 13, turn: 2.2 },
  { at: [-34, -86], size: 22, turn: 4.1 },
  { at: [36, -112], size: 19, turn: 1.3 },
  { at: [-42, -138], size: 27, turn: 5.3 },
  { at: [27, -150], size: 14, turn: 3.0 },
  { at: [-30, -178], size: 18, turn: 2.6 },
  { at: [52, -196], size: 26, turn: 0.2 },
  { at: [-60, -224], size: 32, turn: 3.9 },
  { at: [70, -262], size: 30, turn: 1.8 },
];
// A spire's shadow, as shares of its height: how high in it what casts the shadow is, and
// the shadow's half-length away from the light and its half-width.
const CAST_FROM = 0.3;
const SHADOW = [0.3, 0.14];

// A number from 0 to 1 that is always the same for the same `n`.
const chance = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

// One jagged spike `tall` high, its foot at the origin, leaning `lean` radians towards
// `towards`, its edges broken by the chances from `seed`.
function spike(tall, lean, towards, seed) {
  const [rings, round] = FINE;
  const position = [];
  const index = [];
  for (let ring = 0; ring <= rings; ring++) {
    const t = ring / rings;
    const y = (t * (1 + SUNK) - SUNK) * tall;
    const wide = FOOT * tall * (1 - t) ** TAPER;
    const off = Math.sin(lean) * (y + SUNK * tall) * t;
    for (let step = 0; step < round; step++) {
      const angle = (step / round) * 2 * Math.PI + chance(seed + ring * 3.1) * 0.6;
      const r = wide * (1 + BROKEN * (chance(seed + ring * 17 + step * 5.3) - 0.5) * 2);
      position.push(Math.cos(towards) * off + Math.cos(angle) * r, y, Math.sin(towards) * off + Math.sin(angle) * r);
    }
  }
  const tip = position.length / 3;
  const top = Math.sin(lean) * tall;
  position.push(Math.cos(towards) * top, tall, Math.sin(towards) * top);
  for (let ring = 0; ring < rings; ring++) {
    for (let step = 0; step < round; step++) {
      const a = ring * round + step;
      const b = ring * round + ((step + 1) % round);
      index.push(a, a + round, b + round, a, b + round, b);
    }
  }
  for (let step = 0; step < round; step++) index.push(rings * round + step, tip, rings * round + ((step + 1) % round));
  // Drawn faceted: each face its own points, so that the rock looks split and sharp.
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setIndex(index);
  const faceted = geometry.toNonIndexed();
  geometry.dispose();
  faceted.computeVertexNormals();
  return faceted;
}

// The spire: the tall spike and its lesser ones.
function spire() {
  const parts = [spike(1, 0.04, 0, 1)];
  LESSER.forEach(({ out, towards, tall, lean }, i) => {
    parts.push(spike(tall, lean, towards, 20 + i * 9).translate(Math.cos(towards) * out, 0, Math.sin(towards) * out));
  });
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'spires',
  most: PLACES.length,
  weightless: true,
  build: (o) => {
    const at = positionGeometry;
    const vein = smoothstep(VEIN, VEIN * 0.3, abs(mx_noise_float(vec3(at.x.mul(VEINS * 1.6), at.y.mul(VEINS), at.z.mul(VEINS * 1.6)))));
    const heat = mix(float(VEIN_HEAT[0]), float(VEIN_HEAT[1]), at.y.clamp(0, 1));
    const shine = shiny(o, { colour: vec3(...BASALT.thin), gloss: 0 });
    // The veins glow of themselves, unlit.
    shine.material.colorNode = mix(shine.material.colorNode, glowAt(heat).mul(signal(o, 'bass').mul(VEIN_BASS).add(1)), vein);
    const places = PLACES.map(({ at, size, turn }) => ({ at: [at[0], hellAt(at[0], at[1]), at[1]], size, turn }));
    const stood = standing(o, spire(), shine, places);
    const cast = shadeOvals(o, places, hellAt, { from: CAST_FROM, reach: SHADOW });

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

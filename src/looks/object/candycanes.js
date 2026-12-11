// Candy canes stuck in the snow beside the ridge, each leaning its own way: a stick of
// rock bent over into a crook at the top, white with a broad red stripe and two fine green
// ones wound round it. They have no weight and touch nothing.
import { Curve, Group, Quaternion, SphereGeometry, TubeGeometry, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { fract, mix, smoothstep, uv, vec3 } from 'three/tsl';
import { shiny, standing } from '../lib/object-kit.js';
import { shadeOvals } from '../lib/shade-oval.js';
import { snowAt } from '../scene/northpole.js';

// A cane 1 tall: how high its straight part reaches, the radius of its crook, how far the
// crook's end hangs down again, how thick the stick is, and how much of it is under the snow.
const SHAFT = 0.8;
const CROOK = 0.15;
const END = 0.1;
const THICK = 0.05;
const SUNK = 0.1;
// How finely it is drawn: steps along it and points round it.
const FINE = [72, 12];
// Its stripes wind round it this many times from foot to tip. Across one winding: the
// broad stripe's share, and where each fine stripe starts and ends.
const WOUND = 9;
const BROAD = 0.3;
const FINE_STRIPES = [[0.46, 0.53], [0.66, 0.73]];
// The sugar's colours.
const WHITE = [0.95, 0.94, 0.92];
const RED = [0.8, 0.04, 0.07];
const GREEN = [0.05, 0.5, 0.2];
// Each cane: where it stands in world x and z, its height in world units, which way its
// crook hangs (radians about the upright), and how far it leans and which way.
const PLACES = [
  { at: [-21, 4], size: 5.4, turn: 0.5, lean: 0.14, towards: 2.4 },
  { at: [22.5, -7], size: 5, turn: 2.9, lean: 0.2, towards: 0.3 },
  { at: [-24, -24], size: 6.2, turn: -0.4, lean: 0.1, towards: 4.4 },
  { at: [25, -34], size: 6.6, turn: 3.6, lean: 0.17, towards: 5.6 },
  { at: [20, 11], size: 3.8, turn: 2.2, lean: 0.24, towards: 1.2 },
  { at: [-27, -52], size: 7.2, turn: 0.9, lean: 0.12, towards: 3.3 },
  { at: [29, -66], size: 7.6, turn: 2.6, lean: 0.16, towards: 0.9 },
  { at: [-19.5, 13], size: 3.4, turn: 1.1, lean: 0.28, towards: 3.9 },
  { at: [-31, -88], size: 8.4, turn: 0.2, lean: 0.09, towards: 2.0 },
  { at: [34, -104], size: 9, turn: 3.3, lean: 0.13, towards: 5.0 },
  { at: [-36, -134], size: 10, turn: -0.2, lean: 0.11, towards: 1.6 },
  { at: [41, -150], size: 11, turn: 2.8, lean: 0.15, towards: 4.1 },
];
// A cane's shadow, as shares of its height: how high in it what casts the shadow is, and
// the shadow's half-length away from the light and its half-width.
const CAST_FROM = 0.5;
const SHADOW = [0.42, 0.1];

// The line a cane's middle runs along, from under the snow up the stick, over the crook
// and down to its end.
class Crooked extends Curve {
  getPoint(t, target = new Vector3()) {
    const straight = SUNK + SHAFT;
    const over = Math.PI * CROOK;
    const far = t * (straight + over + END);
    if (far < straight) return target.set(0, far - SUNK, 0);
    if (far < straight + over) {
      const round = (far - straight) / CROOK;
      return target.set(CROOK - Math.cos(round) * CROOK, SHAFT + Math.sin(round) * CROOK, 0);
    }
    return target.set(CROOK * 2, SHAFT - (far - straight - over), 0);
  }
}

// The cane, standing on the origin with its crook hanging over along x. `uv.x` runs along
// it from foot to tip and `uv.y` round it.
function cane() {
  const stick = new TubeGeometry(new Crooked(), FINE[0], THICK, FINE[1], false);
  // Its tip is rounded off.
  const tip = new SphereGeometry(THICK, FINE[1], 8).translate(CROOK * 2, SHAFT - END, 0);
  const at = tip.getAttribute('uv');
  for (let i = 0; i < at.count; i++) at.setXY(i, 1, 0);
  const whole = mergeGeometries([stick, tip]);
  stick.dispose();
  tip.dispose();
  return whole;
}

export default {
  name: 'candycanes',
  most: PLACES.length,
  weightless: true,
  build: (o) => {
    const wound = fract(uv().x.mul(WOUND).add(uv().y));
    const edge = 0.012;
    const within = (from, to) => smoothstep(from - edge, from + edge, wound).mul(smoothstep(to + edge, to - edge, wound));
    const fine = FINE_STRIPES.reduce((sum, [from, to]) => sum.add(within(from, to)), within(0, 0).mul(0));
    const colour = mix(mix(vec3(...WHITE), vec3(...GREEN), fine), vec3(...RED), within(0, BROAD));
    const upright = new Vector3(0, 1, 0);
    const places = PLACES.map(({ at, size }) => ({ at: [at[0], snowAt(at[0], at[1]), at[1]], size }));
    // Each stands turned its own way and then leans over.
    const leans = PLACES.map(({ turn, lean, towards }, i) => ({
      at: { x: places[i].at[0], y: places[i].at[1], z: places[i].at[2] },
      turn: new Quaternion().setFromAxisAngle(new Vector3(Math.cos(towards), 0, Math.sin(towards)), lean).multiply(new Quaternion().setFromAxisAngle(upright, turn)),
    }));
    const stood = standing(o, cane(), shiny(o, { colour, gloss: 0 }), places, { move: (_place, _clock, i) => leans[i] });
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

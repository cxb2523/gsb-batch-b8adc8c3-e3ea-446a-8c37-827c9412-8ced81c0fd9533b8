// The ridge as one sheet of liquid metal, for line styles: the ridge's sheet (line-sheet.js)
// mirroring a made-up studio (or the backdrop's picture, where there is one). The material
// follows the liquid metal of Adam Chernick's Codevember 2026 "Melt" (MIT): a room of
// lights brighter than white, a Fresnel tint, and a thin film of oil as a second finish.
import {
  abs, cameraPosition, cameraViewMatrix, clamp, cos, cross, dFdx, dFdy, dot, exp, float, mix, modelWorldMatrix, normalize, reflect, select, sin, smoothstep, vec2, vec3, vec4,
} from 'three/tsl';
import { signal } from './line-kit.js';
import { SHEET_SURFACE, sheetSkin } from './line-sheet.js';
import { swellAt } from './swell.js';

// The smoothing the metal's sheet gives its levels.
export const METAL_SURFACE = SHEET_SURFACE;
// Where the key light stands, in the world, and the softbox, high over the far end.
export const KEY = [-0.3, 0.85, -0.45];
const BOX = [0, 0.95, -0.3];
// How bright the metal is in the deepest valleys, where the peaks round it shade it.
const VALLEY = 0.55;
// Below this level the sheet is calm metal, as the sea it lies on is, which mirrors more
// of what is round it than the coloured metal of the peaks.
const CALM = 0.04;
const CALM_SHEEN = 0.3;
const CALM_LIGHT = 0.6;
// The calm's sheen of the key light: how tight it is, and how bright.
const CALM_GLINT_POWER = 12;
const CALM_GLINT = 0.12;
// The calm sky's pale band: how far up from the horizon it reaches, as the upward part of a
// direction, and how strongly it lifts the background.
const SKY_BAND = 0.12;
const SKY_LIFT = 0.08;

// The studio the metal stands in, seen along the direction `d`: dark, with a glow along the
// horizon, a softbox overhead, a thin bar of light all the way round and two upright strips
// in the palette's colours. On a light background it is a white room with the same things
// in ink, so the metal still has something to show.
export const studio = (c, d) => {
  const [low, mid, high] = c.stops;
  const y = d.y;
  const heading = normalize(vec2(d.x, d.z).add(vec2(1e-4, 0)));
  const up = smoothstep(0, 0.8, y);
  const down = smoothstep(0, 0.35, y.negate());
  const glow = exp(y.sub(0.04).div(0.2).pow(2).negate());
  const dark = mix(mix(mix(c.background, mid, 0.3).mul(0.5), c.background.mul(0.12), down), c.background.mul(0.2), up)
    .add(mix(c.background, mid, 0.6).mul(glow.mul(0.55)));
  const pale = mix(mix(mix(c.background, vec3(1), 0.7), mix(c.background, c.ink, 0.75), down), mix(c.background, c.ink, 0.5), up);
  // A small hot face in a wide soft spill: flats that happen to face it show a pool of
  // light, as a mirror floor shows a lamp, instead of going white all over.
  const facing = dot(d, normalize(vec3(...BOX)));
  const box = smoothstep(0.972, 0.988, facing).add(smoothstep(0.86, 1, facing).pow(2).mul(0.07));
  // The bar: a hairline of light a little above the horizon.
  const bar = exp(y.sub(0.2).div(0.026).pow(2).negate());
  // The strips: upright, far off to the left and right of where the ridge runs to.
  const band = smoothstep(0.02, 0.1, y).mul(smoothstep(0.75, 0.5, y)).mul(smoothstep(0.1, -0.2, heading.y));
  const left = smoothstep(0.09, 0.03, abs(heading.x.add(0.62))).mul(band);
  const right = smoothstep(0.07, 0.02, abs(heading.x.sub(0.5))).mul(band);
  const key = mix(high, vec3(1), 0.75);
  const lights = key.mul(box.mul(5)).add(mix(low, high, heading.x.mul(0.5).add(0.5)).mul(bar.mul(4))).add(low.mul(left.mul(5))).add(high.mul(right.mul(4.5)));
  // In the white room the strips are broad dark flags, as a photographer stands black cards
  // round polished metal to give it edges.
  const flags = smoothstep(0.3, 0.1, abs(abs(heading.x).sub(0.6))).mul(smoothstep(-0.05, 0.08, y)).mul(smoothstep(0.9, 0.55, y));
  const card = mix(c.ink, mix(low, high, heading.x.mul(0.5).add(0.5)), 0.35).mul(0.55);
  const inked = mix(pale, card, clamp(bar.add(flags), 0, 1).mul(0.9)).add(vec3(box.mul(0.7)));
  return mix(dark.add(lights), inked, c.light);
};

// How far liquid metal leans as it swells: the peaks of the sheet, and a calm level of it,
// which is almost a mirror.
const RIPPLE = 0.02;
const CALM_RIPPLE = 0.005;

// How far the surface of liquid metal at the world point `world` leans as it ripples, more
// with the bass: added to its normal. `strength` is how far at the most. For the fragment
// stage.
export const ripple = (c, world, strength = RIPPLE) => {
  const swell = signal(c, 'bass').mul(0.7).add(0.3).mul(mix(1, 0.3, c.still));
  const lean = swellAt(vec2(world.x, world.z), c.time);
  return vec3(lean.x, 0, lean.y).mul(swell.mul(strength));
};

// The key light's glint along `bounce`, brighter on the beat; none on a light background.
const glintOf = (c, bounce) => dot(bounce, normalize(vec3(...KEY))).max(0).pow(90).mul(signal(c, 'beat').mul(1.2).add(1)).mul(c.light.oneMinus());

// How the metal answers: its own colour `tint` head on, white at a glance.
const bodyOf = (tint, ndv) => mix(mix(tint, vec3(1), 0.45), vec3(1), float(1).sub(ndv).pow(5));

// Calm liquid metal lying level at the world point `world`, as a sea of it is and as the
// sheet is wherever it lies flat on one: rippled, and a paler shade of the palette's
// lowest colour. `show({ n, bounce })` is what it mirrors, from its normal `n` and
// the way the eye's ray leaves it. `from` is where the eye is: the camera the picture is
// drawn for, unless a picture of the surroundings is being taken from somewhere else.
// `lean`, if given, tilts the surface further, as a ring passing through it does.
export function calmMetal(c, world, show, { from = c.camera.position, lean = null } = {}) {
  const eye = normalize(from.sub(world));
  const tilt = lean ? ripple(c, world, CALM_RIPPLE).add(lean) : ripple(c, world, CALM_RIPPLE);
  const n = normalize(vec3(0, 1, 0).add(tilt));
  const bounce = reflect(eye.negate(), n);
  const ndv = clamp(dot(n, eye), 0, 1);
  // On a light background it is darker and keeps its own colour, or it would mirror the
  // pale sky to white.
  const body = bodyOf(mix(c.stops[0], vec3(1), c.light.oneMinus().mul(CALM_SHEEN)), ndv).mul(mix(1, CALM_LIGHT, c.light));
  // The key light is a soft sheen on the calm rather than the sharp glint of the peaks: a
  // sharp one picks out each crest of the ripples, which repeat, as a lattice of sparks.
  const sheen = dot(bounce, normalize(vec3(...KEY))).max(0).pow(CALM_GLINT_POWER).mul(CALM_GLINT)
    .mul(signal(c, 'beat').mul(1.2).add(1)).mul(c.light.oneMinus());
  return show({ n, bounce }).mul(body).add(vec3(sheen));
}

// The sky over a calm sea of the metal, seen along the direction `d`: the palette's
// background, lifting to a pale band along the horizon. For whatever mirrors the sky from
// somewhere other than the camera, where a sky painted on the screen means nothing.
export const calmSky = (c, d) => {
  const pale = mix(mix(c.background, mix(c.stops[1], vec3(1), 0.5), SKY_LIFT), mix(c.background, vec3(1), 0.55), c.light);
  return mix(c.background, pale, exp(d.y.div(SKY_BAND).pow(2).negate()));
};

// What a line style gives back to be the metal: the ridge's sheet (see line-sheet.js) in
// liquid metal. `film` lays the film of oil over it.
//
// In a scene, `c.scene` may change the metal, besides the sheet's form (each is optional):
// - `mirror({ n, room })`: what the sheet shows of its surroundings from its normal `n` and
//   what it would show otherwise, `room`; the sheet's `plain` material is then the same
//   sheet without it, and `reader(mesh, plain)` is told of each sheet that reads it. A
//   scene with a mirror is a sea of the same metal: where the sheet lies level it is the
//   sea's calm metal (`calmMetal`), and its rows sink into the sea rather than fade.
// - `shade(position)`: how dark, 0 to 1, things over it make a world point of the sheet.
// - `haze(colour)`: the sheet's colour as the air between shows it, far from the camera.
// - `sky(d)`: what the scene's sky shows along the direction `d`, from anywhere: what the
//   sheet mirrors, wherever it is not level enough to mirror what stands over it.
export const metalSkin = (c, { film = false } = {}) => sheetSkin(c, ({ normal: vNormal, world: vWorld, height, fade, tint }) => {
  const { mirror = null, shade: shadow = null, haze = null, sky = null } = c.scene ?? {};

  // The surface at this pixel as an eye at `from` sees it: the sheet's normal, rippled a
  // little as liquid is, more with the bass, and turned to face the eye; what it mirrors,
  // and the metal it is.
  const seenFrom = (from) => {
    const eye = normalize(from.sub(vWorld));
    const leaning = normalize(normalize(vNormal).add(ripple(c, vWorld)));
    const n = select(dot(leaning, eye).lessThan(0), leaning.negate(), leaning);
    const ndv = clamp(dot(n, eye), 0, 1);
    const bounce = reflect(eye.negate(), n);

    // What it mirrors: under a scene's sky, the sky along the way the reflected ray leaves.
    // A backdrop's picture is otherwise read as a ball of the same metal would show it: the
    // way the ray leaves, as the camera sees it, picks the point of the picture. A little of
    // the studio's light stays on top, so the metal keeps its glints.
    const room = studio(c, bounce);
    const pictured = () => {
      const leaving = cameraViewMatrix.mul(vec4(bounce, 0)).xyz;
      return c.groundAt(vec2(leaving.x.mul(0.5).add(0.5), leaving.y.mul(-0.5).add(0.5)).clamp(0.002, 0.998));
    };
    // Metal deepens what it mirrors; a light picture is left as it is and shares the sheet
    // with the room's dark cards, or the whole would go white.
    const deepened = (shown) => mix(shown.mul(shown.mul(1.6).add(0.9)).add(room.mul(0.3)), mix(shown, room, 0.5), c.light);
    const seen = sky ? deepened(sky(bounce)) : c.groundAt ? deepened(pictured()) : room;
    const glint = glintOf(c, bounce);

    // How the metal answers: its own colour head on, white at a glance. Under the film of
    // oil the colour runs with the angle instead, and drifts slowly over the sheet.
    const edge = float(1).sub(ndv).pow(5);
    const body = bodyOf(tint, ndv);
    const phase = ndv.mul(2.6)
      .add(sin(vWorld.x.mul(1.3).add(vWorld.y.mul(1.9)).add(c.time.mul(0.2))).mul(0.45))
      .add(sin(vWorld.z.mul(1.7).sub(vWorld.y)).mul(0.3));
    const rainbow = vec3(cos(phase.mul(6.283)), cos(phase.add(0.33).mul(6.283)), cos(phase.add(0.67).mul(6.283))).mul(0.5).add(0.5);
    const oiled = mix(rainbow.mul(0.9).add(0.1), tint, 0.15).mul(mix(0.6, 1, edge));
    // Valleys sit in the shade of the peaks round them.
    const shade = mix(VALLEY, 1, smoothstep(0, 0.22, height));
    const metal = (shown) => shown.mul(film ? oiled : body).mul(shade).add(vec3(glint));
    return { n, seen, metal };
  };
  // Under things standing over it, the metal darkens.
  const darkened = (colour) => (shadow ? colour.mul(mix(1, 0.3, shadow(vWorld))) : colour);
  const { n, seen, metal } = seenFrom(c.camera.position);

  // Under the sheet the rows' curtains still stand, their tops moved to meet it; the one at
  // the camera's end is the sheet's cut face, metal in shadow with the horizon's glow along
  // its top.
  const face = mix(c.tint, vec3(1), 0.45).mul(mix(c.background.mul(0.2), mix(c.background, c.stops[1], 0.5).mul(0.6), c.up.pow(6)).add(0.012));
  const paleFace = mix(mix(c.background, c.ink, 0.5), mix(c.background, vec3(1), 0.5), c.up.pow(6));
  const curtain = { colour: mix(c.ground, mix(face, paleFace, c.light), c.fade) };
  if (!mirror) return { colour: mix(c.ground, darkened(metal(seen)), fade), curtain };

  // On a sea of metal the sheet is the sea wherever it lies level, and its rows do not fade
  // with age: they sink into the sea at the far end instead.
  // Where it is calm, it leans as the sheet does, so a ring passing over it shows.
  const lean = vec3(vNormal.x, 0, vNormal.z);
  const colourOf = (look, shown, show, from) => darkened(mix(calmMetal(c, vWorld, show, { from, lean }), look.metal(shown), smoothstep(0, CALM, height)));
  const sheet = colourOf({ metal }, mirror({ n, room: seen }), ({ n: level }) => mirror({ n: level, room: seen }), c.camera.position);
  // The plain sheet is drawn for pictures of the surroundings, taken from wherever their
  // camera is; where it lies calm it shows the scene's sky, as the sea round it does.
  const there = seenFrom(cameraPosition);
  // The sheet is solid below its surface. Seen from under the sea's level, as its mirror
  // sees it, only faces turned towards the eye are drawn, not the surface's underside:
  // each face's own normal, from how the point moves across the pixel, turned upwards,
  // says which way it faces.
  const facing = cross(dFdx(vWorld), dFdy(vWorld));
  const outward = select(facing.y.lessThan(0), facing.negate(), facing);
  // The curtains stand inside the solid sheet, where only an eye under the ridge's floor,
  // as the sea's mirror has, would see them.
  const floor = modelWorldMatrix.mul(vec4(0, 0, 0, 1)).y;
  Object.assign(curtain, { opacity: select(cameraPosition.y.lessThan(floor), float(0), float(1)), transparent: false, alphaTest: 0.5 });
  return {
    colour: haze ? haze(sheet) : sheet,
    plain: {
      colour: colourOf(there, there.seen, sky ? ({ bounce }) => sky(bounce) : () => there.seen, cameraPosition),
      opacity: select(dot(outward, cameraPosition.sub(vWorld)).lessThan(0), float(0), float(1)),
    },
    curtain,
  };
});

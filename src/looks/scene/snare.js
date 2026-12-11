// A snare drum, seen from over it: the ridge is its skin. The ridge's sheet is laid over
// the whole of the round head, its rows bent to it: the live row lies along the hoop at one
// side, standing at its full height as soon as it is heard, each row after it is a
// shallower arc, the one across the middle is straight, and the oldest lies along the hoop
// at the other side, by when it has sunk level. Round it are the chrome hoops, the
// tension rods and lugs, a lacquered shell in the palette's colour, and a stand on a dark
// stage. The skin is solid and springy: what is dropped on it bounces, sends a ring
// through it, and rolls off the edge if it gets there.
//
// The drum is as big as the ridge is deep, whatever the settings: its head reaches from
// the nearest row to the furthest.
//
// What a scene takes is listed by slot, as in sea.js.
import { BoxGeometry, CircleGeometry, Color, CylinderGeometry, Group, LatheGeometry, Mesh, MeshBasicNodeMaterial, PlaneGeometry, Quaternion, Vector2, Vector3 } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cameraPosition, clamp, dot, exp, float, length, max, mix, mx_noise_float, normalize, positionGeometry, positionView, positionWorld, screenUV, select, smoothstep, uniform, vec2, vec3 } from 'three/tsl';
import { dither } from '../lib/backdrop-kit.js';
import { COATING, KEY, flock, flockColour } from '../lib/flock.js';
import { SEEN, ease } from '../lib/land-kit.js';
import { calmSky } from '../lib/line-metal.js';
import { shiny } from '../lib/object-kit.js';
import { airOver, horizonOf, paintedSky } from '../lib/scene-kit.js';

const GROUND = 0;
// In front of the live row the skin comes down to the hoop over this many rows, the row's
// peaks rounded off into it (see `apron` in lib/line-sheet.js).
export const APRON = 9;
// The skin is held down to the hoop at the ends of its rows, from this share of the way
// from a row's middle to its end, and where its rows are old, from this share of the way
// from the live row to the oldest. Where the rows flow towards the camera every row shows
// what is heard now and none is old: there it is held down along the hoop in front and
// behind as it is at the rows' ends.
export const HELD = { ends: 0.8, old: 0.62 };
// How a ring travels through the skin (see scene/ripples.js): fast, in broad shallow
// waves, and soon gone.
const RINGS = { speed: 26, fade: 2.6, wave: 1.3, train: 0.09, spread: 0.07 };
// What is on the skin is drawn towards its middle, this hard, in world units a second
// squared, easing to nothing within this many world units of it.
const PULL = 8;
const PULL_EASES = 5;
// Things are dropped over the middle of the head: from this share of its depth back from
// its near edge, over this share more.
const DROP = { from: 0.3, depth: 0.4 };
// What has fallen this far below the skin, in world units, has gone over the edge: it
// shrinks out of the scene and is dropped again.
const STRAYS = { back: 2, side: 2, after: 2, below: 2.5 };
const LOST_BELOW = 30;

// The drum, in head radii, its head at a height of 0. The shell: how far below the head
// its top edge is, and its bottom.
const SHELL = [-0.03, -0.935];
// A hoop's section, as points of radius and height round it: an upright wall with a
// flange turned out at its foot and a narrower one at its top.
const HOOP = [[1.012, -0.085], [1.078, -0.085], [1.078, -0.07], [1.04, -0.07], [1.04, 0.04], [1.06, 0.04], [1.06, 0.052], [1.012, 0.052], [1.012, -0.085]];
// The bottom hoop is the top one turned over, about this height.
const TURNED_AT = -0.4825;
// The head reaches this far out, under the hoop.
const HEAD = 1.02;
// How many lugs stand round the shell, how far out, and the heights each tube lug runs
// between; and how thick the lugs and the tension rods are.
const LUGS = 10;
const LUG_OUT = 1.07;
const LUG = [-0.33, -0.635];
const LUG_THICK = 0.026;
const ROD_THICK = 0.009;
// The strainer, a box on the shell's side with a lever over it, and the butt plate across
// from it: how far round from world x each stands, in radians.
const STRAINER_AT = 0.314;
const BUTT_AT = STRAINER_AT + Math.PI;
// The badge, on the front of the shell, and how far round.
const BADGE_AT = Math.PI / 2;
// The stand: the height of its basket under the drum, of the foot of its tube, where its
// legs leave the tube, and of the floor, and how far out its legs and its basket's arms reach.
const BASKET = -1.0;
const TUBE_FOOT = -2.05;
const LEGS_FROM = -1.5;
const FLOOR = -2.3;
const LEGS_OUT = 0.95;
const ARMS_OUT = 1.1;
// How finely the round parts are made: steps round them.
const ROUND = 160;
// The shell's lacquer: the palette's middle colour, this much of it sparkle, of flakes
// this many to a head's radius, and this glossy.
const SPARKLE = 0.16;
const FLAKES = 110;
const GLOSS = 0.3;
// The stage is lit by lamps hung over it, whatever the sky: the ways to them from the
// drum, how wide each shows in what mirrors it, as the cosine of the angle from its
// middle where it begins and where it is full, and how bright; and the least light they
// give the drum, as the brightness of a sky that would give as much.
const LAMPS = [[0.38, 0.86, 0.34], [-0.52, 0.8, -0.3], [0.12, 0.8, -0.58], [-0.2, 0.93, 0.3]];
const LAMP_WIDE = [0.9, 0.99];
const LAMP_BRIGHT = 1.5;
const LAMPLIGHT = 0.8;
// Round the stage, level with the drum, the lamps' light comes back off whatever stands
// there as a pale band: how bright it is in what mirrors it, and how high it reaches, as
// a share of a direction's upward part.
const WASH = 0.5;
const WASH_HIGH = 0.3;

// The stage floor: how far it reaches each way, the shares of the way to the camera's far
// clip between which it fades into the sky, and the air over it.
const REACH = 5000;
const FADE_FROM = 0.55;
const FADE_TO = 0.97;
const HAZE = { from: 200, reach: 1200, left: 1 / Math.E };
const HAZE_BLUR = 5;
// The floor is the background's colour, this dark and mixed this far towards the palette's
// lowest colour, lit in a pool round the drum this many head radii across and this much
// brighter at its middle, with the drum's shadow under it.
const FLOOR_DARK = 0.45;
const FLOOR_TINTED = 0.12;
const POOL = 2.6;
const POOL_BRIGHT = 5;
const SHADOW = 0.85;
// What mirrors the floor shows it this many times as bright as its boards: the pool, in
// which the drum stands.
const POOL_SEEN = 2.2;
// On a light background the lamps and their wash are drawn in ink: what mirrors them shows
// the sky this much darker in them, and the floor this share of its brightness.
const INKED = 0.75;
const FLOOR_INKED = 0.5;
// The sky's pale band at the horizon, for a sky the scene paints itself.
const BAND = 0.25;
const BAND_LIFT = 0.08;
// What mirrors the scene shows the floor in place of the sky from the horizon down, eased
// in over this much of a direction's downward part.
const FLOOR_BY = 0.02;
// Where the surroundings are captured from, over the middle of the head as it first stands.
const CENTRE = [0, 6, -21];

// The head, from how the ridge is laid out (see `rim` in scene/surface.js): the world z of
// its middle and its radius. It reaches from the front of the apron, or of the rows where
// they flow towards the camera and there is none, to the furthest row.
export const headOf = ({ rows, spacing, away, lead, apron = APRON }) => {
  const near = away ? apron * spacing : lead;
  const far = (away ? 0 : lead) - Math.max(rows - 1, 1) * spacing;
  return { z: (near + far) / 2, radius: (near - far) / 2 };
};

// The sheet is a square and the head is round. A point of the square, `a` across it and
// `d` from back to front, both from -1 to 1, is laid on the round of radius 1 so that
// each edge of the square lies along a quarter of the rim and its middle lines stay
// straight; `offHead` is the other way.
const within = (n) => Math.min(Math.max(n, -1), 1);
export const onHead = (a, d) => [a * Math.sqrt(1 - (d * d) / 2), d * Math.sqrt(1 - (a * a) / 2)];
export const offHead = (x, z) => {
  const t = x * x - z * z;
  const r = 2 * Math.SQRT2;
  const root = (n) => Math.sqrt(Math.max(n, 0)) / 2;
  return [within(root(2 + t + r * x) - root(2 + t - r * x)), within(root(2 - t + r * z) - root(2 - t - r * z))];
};
// The share of its height the skin keeps at `a`, `d` of the square, the live row being at
// its front where the rows flow `away` from the camera.
export const heldAt = (a, d, away) => (1 - ease(HELD.ends, 1, Math.abs(a))) * (1 - (away ? ease(HELD.old, 1, (1 - d) / 2) : ease(HELD.ends, 1, Math.abs(d))));

// A shape turned about the upright from `profile`, points of radius and height.
const turned = (profile, steps = ROUND) => new LatheGeometry(profile.map(([radius, height]) => new Vector2(radius, height)), steps);

// A rod `thick` through from the point `from` to the point `to`.
function rod(from, to, thick, sides = 10) {
  const a = new Vector3(...from);
  const way = new Vector3(...to).sub(a);
  return new CylinderGeometry(thick, thick, way.length(), sides)
    .applyQuaternion(new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), way.clone().normalize()))
    .translate(a.x + way.x / 2, a.y + way.y / 2, a.z + way.z / 2);
}

// A box `size` (out from the drum, up, and round it) with its middle at `out` from the
// drum's axis and at the height `height`, along world x.
const block = (size, out, height) => new BoxGeometry(...size).translate(out, height, 0);

const over = (height) => 2 * TURNED_AT - height;

// The drum's chrome: both hoops, the lugs and rods, the strainer and butt plate, the
// badge, and the stand.
function hardware() {
  const parts = [turned(HOOP), turned(HOOP.map(([radius, height]) => [radius, over(height)]).reverse())];
  for (let lug = 0; lug < LUGS; lug++) {
    const round = (lug / LUGS) * Math.PI * 2;
    const at = [
      // The tube, its two posts to the shell, and the rods to each hoop, with their heads
      // and the ears on the hoops that they pass through.
      rod([LUG_OUT, LUG[0], 0], [LUG_OUT, LUG[1], 0], LUG_THICK, 14),
      block([0.07, 0.03, 0.03], 1.035, LUG[0] - 0.06),
      block([0.07, 0.03, 0.03], 1.035, LUG[1] + 0.06),
      rod([LUG_OUT, -0.045, 0], [LUG_OUT, LUG[0], 0], ROD_THICK),
      rod([LUG_OUT, LUG[1], 0], [LUG_OUT, over(-0.045), 0], ROD_THICK),
      rod([LUG_OUT, -0.07, 0], [LUG_OUT, -0.035, 0], ROD_THICK * 1.9, 6),
      rod([LUG_OUT, over(-0.07), 0], [LUG_OUT, over(-0.035), 0], ROD_THICK * 1.9, 6),
      block([0.06, 0.015, 0.05], 1.075, -0.0775),
      block([0.06, 0.015, 0.05], 1.075, over(-0.0775)),
    ];
    for (const part of at) parts.push(part.rotateY(round));
  }
  // The strainer and its lever, and the butt plate.
  const strainer = [block([0.07, 0.27, 0.12], 1.03, -0.44), block([0.035, 0.16, 0.035], 1.085, -0.3), rod([1.085, -0.23, -0.03], [1.085, -0.23, 0.03], 0.024, 12)];
  for (const part of strainer) parts.push(part.rotateY(-STRAINER_AT));
  parts.push(block([0.045, 0.13, 0.1], 1.015, -0.74).rotateY(-BUTT_AT));
  parts.push(rod([1.0, -0.46, 0], [1.012, -0.46, 0], 0.07, 28).rotateY(-BADGE_AT));
  // The stand: a tube, three arms of a basket that hook over the bottom hoop, and three
  // braced legs to feet on the floor.
  parts.push(rod([0, BASKET - 0.04, 0], [0, TUBE_FOOT, 0], 0.04, 16));
  parts.push(rod([0, LEGS_FROM - 0.07, 0], [0, LEGS_FROM + 0.07, 0], 0.062, 16));
  for (let leg = 0; leg < 3; leg++) {
    const round = (leg / 3) * Math.PI * 2 + 0.5;
    const at = [
      rod([0, BASKET - 0.05, 0], [ARMS_OUT, BASKET, 0], 0.022),
      rod([ARMS_OUT, BASKET, 0], [ARMS_OUT, BASKET + 0.11, 0], 0.03),
      rod([0.03, LEGS_FROM, 0], [LEGS_OUT, FLOOR + 0.03, 0], 0.024),
      rod([0.03, TUBE_FOOT + 0.05, 0], [LEGS_OUT * 0.55, (LEGS_FROM + FLOOR) / 2 - 0.02, 0], 0.016),
      rod([LEGS_OUT, FLOOR, 0], [LEGS_OUT, FLOOR + 0.07, 0], 0.05, 12),
    ];
    for (const part of at) parts.push(part.rotateY(round));
  }
  const whole = mergeGeometries(parts.map((part) => {
    const plain = part.index ? part.toNonIndexed() : part;
    plain.deleteAttribute('uv');
    return plain;
  }));
  for (const part of parts) part.dispose();
  return whole;
}

export default {
  name: 'snare',
  shapes: ['flat'],
  lines: ['skin'],
  objects: ['plectrums', 'drumkey', 'balls', 'cubes', 'teapots', 'torus', 'tubecube'],
  backdrops: ['plain', 'dusk', 'retrosun', 'daydream', 'summer', 'smokies', 'gasgiant', 'eclipse', 'aurora', 'stargazer', 'nebula', 'glyphfall', 'cinders', 'moons'],
  rules: {
    gravity: 26,
    liquid: false,
    ground: GROUND,
    rim: (ridge) => {
      const head = headOf(ridge);
      const half = ridge.width / 2;
      const deep = (z) => within((z - head.z) / head.radius);
      return {
        x: 0,
        ...head,
        lay: (x, z) => {
          const [across, back] = onHead(within(x / half), deep(z));
          return [across * head.radius, head.z + back * head.radius];
        },
        from: (x, z) => {
          const [a, d] = offHead(x / head.radius, (z - head.z) / head.radius);
          return [a * half, head.z + d * head.radius];
        },
        keep: (a, z) => heldAt(a * 2 - 1, deep(z), ridge.away),
      };
    },
    rings: RINGS,
    drop: DROP,
    strays: STRAYS,
    lost: LOST_BELOW,
    pull: ({ left, right, near, far }) => ({ x: (left + right) / 2, z: (near + far) / 2, by: PULL, within: PULL_EASES, aloft: true }),
  },
  // Seen from in front and a little to one side, looking down on the head from close
  // enough that it fills the picture, the shell and the stand running out of the foot of it.
  layout: { sleeve: false, azimuth: 11.24, tilt: 23.35, framing: 37.16, target: [-0.41, -3.14, -23.27], reach: SEEN, orbit: { azimuth: 'free', polar: [10, 86] } },
  build: (s) => {
    const { surroundings, world, ripples } = s.more;

    // The sky over the stage is the backdrop's, a dome, where it has a picture.
    const dome = s.sky?.dome ?? null;
    const place = () => surroundings.place({ centre: CENTRE, level: GROUND, dome });
    place();

    // The head as the ridge lays it out this frame: the world z of its middle, and its radius.
    const head = uniform(new Vector2(-21, 21));
    // The flat layout's `x`, `z` in the square the head is laid from (see `onHead`): `a`
    // across it and `d` from back to front, and where on the head that is, in the world.
    const half = float(s.ridge.WIDTH).mul(s.ridge.wide).div(2);
    const deep = (z) => clamp(z.sub(head.x).div(head.y), -1, 1);
    const onto = (x, z) => {
      const a = clamp(x.div(half), -1, 1);
      const d = deep(z);
      return { x: a.mul(d.mul(d).div(2).oneMinus().sqrt()).mul(head.y), z: head.x.add(d.mul(a.mul(a).div(2).oneMinus().sqrt()).mul(head.y)) };
    };
    const across = (along) => along.sub(0.5).mul(s.ridge.WIDTH).mul(s.ridge.wide);
    const measure = () => {
      const { u, LEAD } = s.ridge;
      const { z, radius } = headOf({ rows: Math.max(Math.round(u.rows.value), 1), spacing: u.spacing.value, away: u.flow.value < 0.5, lead: LEAD });
      head.value.set(z, radius);
      return { z, radius };
    };

    // Under no dome, the scene paints a sky of its own: the palette's background, lifting
    // to a pale band along the horizon.
    const skyAt = paintedSky(s, horizonOf(s), { band: BAND, lift: BAND_LIFT });
    const behind = dome ? s.sky.ground : skyAt(vec2(screenUV.x, screenUV.y.oneMinus()));
    // The sky over the direction `d`, from anywhere, a direction below the horizon taken
    // as far above it.
    const skyOver = (d, blur = null) => surroundings.skyOr(surroundings.sky(vec3(d.x, d.y.abs(), d.z), blur), calmSky(s, d));
    // The floor's own colour, before any light.
    const boards = mix(mix(s.background, s.stops[0], FLOOR_TINTED).mul(FLOOR_DARK), s.background.mul(0.92), s.light);
    // The lamps and their wash, as whatever mirrors them shows them along the direction `d`.
    const lamps = (d) => {
      let lit = float(0);
      for (const lamp of LAMPS) lit = lit.add(smoothstep(LAMP_WIDE[0], LAMP_WIDE[1], dot(d, vec3(...lamp).normalize())));
      return lit.mul(LAMP_BRIGHT).add(exp(d.y.div(WASH_HIGH).pow(2).negate()).mul(WASH));
    };
    // What is seen along the direction `d`, for whatever mirrors it: the sky and the
    // lamps, or below the horizon the floor. With `blur` it is the light thereabouts,
    // which is never less than the lamps give.
    const skyAlong = (d, blur = null) => (blur === null
      ? mix(mix(skyOver(d).add(lamps(d)), skyOver(d).mul(lamps(d).mul(INKED).oneMinus().max(0)), s.light), boards.mul(mix(POOL_SEEN, FLOOR_INKED, s.light)), smoothstep(0, FLOOR_BY, d.y.negate()))
      : max(skyOver(d, blur), vec3(LAMPLIGHT)));

    const light = { direction: new Vector3(...KEY).normalize(), colour: new Color(1, 1, 1) };
    // What the drum's own parts are finished with, as a thing in the scene is (see
    // lib/object-kit.js).
    const o = { shared: s, light, sky: skyAlong, air: null, rules: { ground: GROUND }, reflect: surroundings.reflect, reader: surroundings.reader };

    const drum = new Group();
    const made = [];
    const unread = [];
    const add = (geometry, shine, into = drum) => {
      const mesh = new Mesh(geometry, shine.material);
      mesh.frustumCulled = false;
      if (shine.plain !== shine.material) unread.push(surroundings.reader(mesh, shine.plain));
      into.add(mesh);
      made.push(geometry, shine.material, shine.plain);
      return mesh;
    };

    // The skin under the ridge's sheet: the same coated head, level, out to the hoop. The
    // sheet lies at the same height where it is calm, and wins there.
    const coated = new MeshBasicNodeMaterial();
    coated.colorNode = flock({ world: positionWorld, normal: vec3(0, 1, 0), colour: flockColour(COATING, positionWorld), sky: skyAlong, shadow: world.shade(positionWorld) });
    coated.polygonOffset = true;
    coated.polygonOffsetFactor = 4;
    coated.polygonOffsetUnits = 4;
    add(new CircleGeometry(HEAD, ROUND).rotateX(-Math.PI / 2), { material: coated, plain: coated });

    // The chrome and the lacquer show the sky, the lamps and the floor, not the picture
    // of the surroundings: that is taken from over the head, and is not what is round
    // the drum's sides.
    add(hardware(), shiny(o, { colour: vec3(0.94, 0.95, 0.97), gloss: 1, afar: true }));

    // The shell: lacquer in the palette's middle colour, with a sparkle of flakes in it.
    const flake = mx_noise_float(positionGeometry.mul(FLAKES)).mul(0.5).add(0.5);
    const lacquer = s.stops[1].mul(mix(1 - SPARKLE, 1 + SPARKLE, flake.mul(flake)));
    add(new CylinderGeometry(1, 1, SHELL[0] - SHELL[1], ROUND, 1, true).translate(0, (SHELL[0] + SHELL[1]) / 2, 0), shiny(o, { colour: lacquer, gloss: GLOSS, afar: true }));

    // The stage: dark boards out to the horizon, lit in a pool round the drum, with the
    // drum's shadow in the middle of it, and fading into the sky far off.
    const out = length(positionWorld.xz.sub(vec2(0, head.x))).div(head.y);
    const pool = exp(out.div(POOL).pow(2).negate()).mul(POOL_BRIGHT).mul(s.light.oneMinus()).add(1);
    const shadow = smoothstep(1.7, 0.7, length(positionWorld.xz.sub(vec2(head.y.mul(-0.25), head.x.add(head.y.mul(-0.3))))).div(head.y)).mul(SHADOW);
    const depth = positionView.z.negate();
    const far = normalize(positionWorld.sub(cameraPosition));
    const lit = boards.mul(pool).mul(shadow.oneMinus());
    const floored = (into) => mix(mix(lit, skyOver(far, HAZE_BLUR), airOver(depth, HAZE)), into, smoothstep(s.camera.far.mul(FADE_FROM), s.camera.far.mul(FADE_TO), depth));
    const boarded = new MeshBasicNodeMaterial();
    boarded.colorNode = floored(behind);
    const boardedPlain = new MeshBasicNodeMaterial();
    boardedPlain.colorNode = floored(skyOver(far));
    const floor = new Mesh(new PlaneGeometry(REACH * 2, REACH * 2).rotateX(-Math.PI / 2), boarded);
    floor.frustumCulled = false;
    unread.push(surroundings.reader(floor, boardedPlain));
    made.push(floor.geometry, boarded, boardedPlain);

    const object = new Group();
    object.add(drum, floor);
    // The drum is as big as the head, and stands where the head is.
    const stand = () => {
      const { z, radius } = measure();
      drum.position.set(0, GROUND, z);
      drum.scale.setScalar(radius);
      floor.position.set(0, GROUND + FLOOR * radius, z);
    };
    stand();

    return {
      ...(!dome && { colour: skyAt(s.uv).add(dither()) }),
      object,
      ridge: {
        // The live row stands at its full height, and comes down to the hoop in front of it.
        apron: APRON,
        // The furthest row lies level, so that no row fades with age: the skin is one colour.
        ebb: 1,
        // The sheet is laid over the round head, its rows bent to the hoop (as `onHead`).
        lay: (at) => {
          const on = onto(at.x, at.z);
          return vec3(on.x, at.y, on.z);
        },
        // Fixed at the hoop where its rows end and where they are old: the share of its
        // height a point of the ridge keeps (as `heldAt`).
        keep: (along, row) => {
          const d = deep(row.z);
          const sunk = select(s.ridge.u.flow.lessThan(0.5), smoothstep(HELD.old, 1, d.oneMinus().div(2)), smoothstep(HELD.ends, 1, d.abs()));
          return smoothstep(HELD.ends, 1, along.mul(2).sub(1).abs()).oneMinus().mul(sunk.oneMinus());
        },
        // Rings where things land, as the world and the ridge's surface have them.
        dent: (along, row) => {
          const on = onto(across(along), row.z);
          return ripples.node(on.x, on.z);
        },
        sky: skyAlong,
        reflect: surroundings.reflect,
        reader: surroundings.reader,
        // The dark patch under each thing.
        shade: world.shade,
        light,
      },
      // Kept where this scene wants it, should another made meanwhile have moved it.
      frame() {
        place();
        stand();
      },
      dispose() {
        for (const off of unread) off?.();
        surroundings.unplace(dome);
        for (const thing of new Set(made)) thing.dispose();
      },
    };
  },
};

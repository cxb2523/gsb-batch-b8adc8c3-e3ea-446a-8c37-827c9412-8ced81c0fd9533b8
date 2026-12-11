// Solid land for a scene, as a model landscape has it: the ridge's sheet lies level in the
// middle of it and round it the land runs away to the horizon, in the same matte finish as
// the sheet (lib/flock.js). A scene says how high its land stands at each place and what
// it is dusted with; the rest is here: the land's mesh, the sky and the air over it, the
// wind, what it hands the ridge and the things on it, and the rules things on it keep.
import { BufferAttribute, BufferGeometry, Color, Mesh, MeshBasicNodeMaterial, Vector3 } from 'three/webgpu';
import { attribute, cameraPosition, length, max, mix, mx_fractal_noise_float, mx_noise_float, normalWorld, normalize, positionView, positionWorld, screenUV, smoothstep, vec2, vec3 } from 'three/tsl';
import { dither, signal } from './backdrop-kit.js';
import { KEY, flock, flockColour } from './flock.js';
import { calmSky } from './line-metal.js';
import { airOver, horizonOf, paintedSky } from './scene-kit.js';

// How far past what it looks at the camera sees, in world units, and how far the land
// reaches from its middle: past the camera's far clip from any of the views it is seen from.
export const SEEN = 3000;
const REACH = 5000;
// Rows in front of the live row: four that always lie level and two the live row's peaks
// ramp down over. Then the rows at the far end that sink into the level ground.
const APRON = 6;
const EBB = 6;
// The land fades into the sky towards the horizon, between these shares of the way to the
// camera's far clip, so its far edge is never seen.
const FADE_FROM = 0.55;
const FADE_TO = 0.97;
// The air's colour is the sky's along the same line, read this many sizes down the sky's
// smaller copies, so that what is in the sky does not show through the land.
const HAZE_BLUR = 5;
// The sky's pale band at the horizon, for a sky the scene paints itself: how high it
// reaches on the screen, in screens, and how strongly it lifts the background.
const BAND = 0.25;
const BAND_LIFT = 0.08;
// Where the surroundings are captured from, over the middle of the ridge.
const CENTRE = [0, 2.5, -5];
// How heavy things are on land, unless the scene says, in world units a second squared.
const GRAVITY = 26;
// The walls that keep things in: this far out past the ridge's two ends, on the level
// ground beside it, and in front of and behind where the ridge can reach at its deepest.
// As the sea's.
const BESIDE = 1.5;
const NEAR_WALL = 8;
const FAR_WALL = -150;
// What is dropped is drawn gently back in among the ridge's peaks, in the air as on the
// ground, towards the middle of the ridge this share of the way from its near end to its
// far, where they are fresh and tall: this hard, in world units a second squared, easing
// to nothing within this many world units of the place. Without it things slide down the
// faces of the peaks as they travel back, and end up behind the ridge or beside it.
const PULL_AT = 0.2;
const PULL = 7;
const PULL_EASES = 6;
// Things are dropped over the front of the ridge, among its freshest peaks: from this
// share of its depth back from its near end, over this share more.
const DROP = { from: 0.05, depth: 0.15 };
// What gets away all the same has strayed, once it has been further back than this share
// of the ridge's depth, or further from its middle than this share of its half-width, for
// this many seconds: it shrinks out of the scene and is dropped again at the front.
const STRAYS = { back: 0.45, side: 0.85, after: 3 };
// The land's mesh: rings round its middle, each further out than the last by this share
// more, so that it is fine near the ridge and coarse at the horizon, and how many points
// are on a ring.
const MIDDLE = [0, -70];
const FIRST_RING = 12;
const RINGS = 150;
const ROUND = 192;
// How a slope is read from the land's heights, in world units: a step this long.
const SLOPE_STEP = 0.5;
// Cloud shadows drifting over the land: how many lie along a world unit, how fast they
// drift, in world units a second each way, how much of the cloud's own picture is shadow
// (between these values of it), and how much of the key light the deepest takes.
const CLOUDS = 0.006;
const DRIFT = [3.2, 1.1];
const CLOUDED = [0.02, 0.4];
const CLOUD_SHADE = 0.55;
// How fast the cloud's own shapes change as it drifts, in its picture's units a second.
const CLOUD_CHANGE = 0.01;
// The wind's gusts: how many lie along a world unit, across the wind and along it, how
// fast they cross the land, in world units a second each way, and how much of a gust is
// left with no treble in the music.
const GUSTS = [0.045, 0.11];
const WIND = [9, 4];
const CALM = 0.25;
// How fast a gust's own shape changes as it crosses, in its picture's units a second.
const GUST_CHANGE = 0.25;
// What mirrors the land shows it in place of the sky from the horizon down, eased in over
// this much of a direction's downward part, in the light of the sky overhead, read this
// many sizes down the sky's smaller copies.
const LAND_BY = 0.05;
const LAND_LIGHT_BLUR = 7;

// Eases from 0 at `from` to 1 at `to`.
export const ease = (from, to, x) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

// How far the world x, z lies outside the level court `{ left, right, near, far }` the
// ridge stands on, in world units: 0 on it.
export const beyond = (court, x, z) => {
  const across = x < court.left ? court.left - x : x > court.right ? x - court.right : 0;
  const along = z < court.far ? court.far - z : z > court.near ? z - court.near : 0;
  return across === 0 ? along : along === 0 ? across : Math.sqrt(across * across + along * along);
};

// A hill is left out of the land's height wherever it would add less than this to it, in
// world units: far less than a point of the land's mesh can hold.
export const LEAST = 1e-8;

// Long rounded hills for a scene's height function. Each of `hills` is `{ at, size, turn,
// high }`: `high` at `at` (world x, z), falling away over `size` along and across it,
// turned `turn` radians. Gives `(x, z)`, how high they stand together at the world x, z.
// A height function is asked many thousands of times as the land is made, so whatever is
// the same at every place is worked out here, once.
export function rounded(hills) {
  // Eight numbers a hill: its middle, what turns a step in world x and z into steps along
  // the hill and across it, in its own sizes, how far off it still adds `LEAST`, in those
  // sizes, squared, and its height.
  const each = new Float64Array(hills.flatMap(({ at, size, turn, high }) => [
    at[0],
    at[1],
    Math.cos(turn) / size[0],
    Math.sin(turn) / size[0],
    -Math.sin(turn) / size[1],
    Math.cos(turn) / size[1],
    Math.log(high / LEAST),
    high,
  ]));
  return (x, z) => {
    let high = 0;
    for (let i = 0; i < each.length; i += 8) {
      const dx = x - each[i];
      const dz = z - each[i + 1];
      const along = dx * each[i + 2] + dz * each[i + 3];
      const across = dx * each[i + 4] + dz * each[i + 5];
      const off = along * along + across * across;
      if (off < each[i + 6]) high += each[i + 7] * Math.exp(-off);
    }
    return high;
  };
}

// Long waves for a scene's height function. Each of `waves` is `[x, z, phase]`: the world
// x and z of one wave's length and where in it the wave starts, in radians. Gives `(x, z)`,
// the waves added together at the world x, z, each from -1 to 1.
export function rolling(waves) {
  // Three numbers a wave: how far through it a step in world x and in z goes, in radians,
  // and its phase.
  const each = new Float64Array(waves.flatMap(([wx, wz, phase]) => [(wx / (wx * wx + wz * wz)) * 2 * Math.PI, (wz / (wx * wx + wz * wz)) * 2 * Math.PI, phase]));
  return (x, z) => {
    let sum = 0;
    for (let i = 0; i < each.length; i += 3) sum += Math.sin(x * each[i] + z * each[i + 1] + each[i + 2]);
    return sum;
  };
}

// Under a hard light the land's own shadows are worked out once, for each point of its
// mesh: its brow towards the light (see line-sheet.js), looked for at this many places,
// from the nearest of these distances to the furthest, in world units.
const BROW_STEPS = 40;
const BROW_REACH = [0.6, 500];
// The whole of that search is made only where it can matter. A shadow lies where a brow
// reaches the light's own steepness, and a shadow begins at ground that itself turns from
// the light, so the shadows are found by a quick search, at every `BROW_QUICK`th of the
// places, and followed outwards: the whole search is made at each point whose brow is at
// least `BROW_NEAR` of the light's steepness, and at every point next to one. The rest
// keep their quick brow, which is lower than that, so a `shadow(brow)` must keep no light
// off a brow so low.
const BROW_QUICK = 8;
export const BROW_NEAR = 0.5;
// What mirrors the land shows of it under a hard light: this much of its colour.
const HARD_LIT = 0.7;

// The rules of solid land whose level ground is at the height `ground`: see scene/world.js
// and the dropper in object-kit.js. With `gravity`, things are that heavy there, and are
// drawn back in as much more gently as they are lighter.
export const landRules = (ground, { gravity = GRAVITY } = {}) => ({
  gravity,
  liquid: false,
  ground,
  bounds: ({ left, right }) => ({ minX: left - BESIDE, maxX: right + BESIDE, minZ: FAR_WALL, maxZ: NEAR_WALL }),
  drop: DROP,
  strays: STRAYS,
  pull: ({ left, right, near, far }) => ({ x: (left + right) / 2, z: near + (far - near) * PULL_AT, by: (PULL * gravity) / GRAVITY, within: PULL_EASES, aloft: true }),
});

// The brow of each point of the land (`position`, three numbers a point, ring by ring as
// `landGeometry` sets them out) towards a hard light: how steeply it must look that way to
// clear the land, as a rise over a run. The quick search is at every `quick`th of the places.
export function landBrows(heightAt, position, { sun, side }, quick = BROW_QUICK) {
  const points = position.length / 3;
  const brow = new Float32Array(points);
  const fars = new Float64Array(BROW_STEPS);
  const further = (BROW_REACH[1] / BROW_REACH[0]) ** (1 / (BROW_STEPS - 1));
  for (let n = 0, far = BROW_REACH[0]; n < BROW_STEPS; n++, far *= further) fars[n] = far;
  // Which of the places each search looks at: the quick one always at the nearest and the
  // furthest.
  const all = Array.from(fars, (_, n) => n);
  const some = all.filter((n) => n % quick === 0 || n === BROW_STEPS - 1);
  // The brow of the point `v`, looked for at the places `places`.
  const browOf = (v, places) => {
    const x = position[v * 3];
    const here = position[v * 3 + 1];
    const z = position[v * 3 + 2];
    let steepest = 0;
    for (let i = 0; i < places.length; i++) {
      const far = fars[places[i]];
      steepest = Math.max(steepest, (heightAt(x + side * far, z) - here) / far);
    }
    return steepest;
  };
  for (let v = 0; v < points; v++) brow[v] = browOf(v, some);

  const near = (BROW_NEAR * sun[1]) / Math.abs(sun[0]);
  const whole = new Uint8Array(points);
  const found = [];
  const search = (v) => {
    whole[v] = 1;
    brow[v] = browOf(v, all);
    if (brow[v] >= near) found.push(v);
  };
  for (let v = 0; v < points; v++) if (brow[v] >= near) search(v);
  while (found.length) {
    const v = found.pop();
    const ring = Math.floor(v / (ROUND + 1));
    const step = v % (ROUND + 1);
    for (let r = Math.max(ring - 1, 0); r <= Math.min(ring + 1, RINGS); r++) {
      for (let s = step - 1; s <= step + 1; s++) {
        // A ring's first point and its last are the one place.
        const first = r * (ROUND + 1) + ((s + ROUND) % ROUND);
        const last = s % ROUND === 0 ? r * (ROUND + 1) + ROUND : first;
        if (!whole[first]) search(first);
        if (!whole[last]) search(last);
      }
    }
  }
  return brow;
}

// The land as one mesh, its heights (`heightAt(x, z)`) and slopes worked out once. With
// `hard` (`{ sun, side }`, as `land` takes it), each point's brow towards the light as well.
export function landGeometry(heightAt, hard = null) {
  const grow = Math.log(REACH / FIRST_RING + 1) / RINGS;
  const points = (RINGS + 1) * (ROUND + 1);
  const position = new Float32Array(points * 3);
  const normal = new Float32Array(points * 3);
  for (let ring = 0; ring <= RINGS; ring++) {
    const radius = FIRST_RING * (Math.exp(ring * grow) - 1);
    for (let step = 0; step <= ROUND; step++) {
      const angle = (step / ROUND) * 2 * Math.PI;
      const x = MIDDLE[0] + Math.cos(angle) * radius;
      const z = MIDDLE[1] + Math.sin(angle) * radius;
      const i = (ring * (ROUND + 1) + step) * 3;
      position[i] = x;
      position[i + 1] = heightAt(x, z);
      position[i + 2] = z;
      const sx = (heightAt(x + SLOPE_STEP, z) - heightAt(x - SLOPE_STEP, z)) / (2 * SLOPE_STEP);
      const sz = (heightAt(x, z + SLOPE_STEP) - heightAt(x, z - SLOPE_STEP)) / (2 * SLOPE_STEP);
      const size = Math.sqrt(sx * sx + 1 + sz * sz);
      normal[i] = -sx / size;
      normal[i + 1] = 1 / size;
      normal[i + 2] = -sz / size;
    }
  }
  const brow = hard ? landBrows(heightAt, position, hard) : null;
  const index = new Uint32Array(RINGS * ROUND * 6);
  let n = 0;
  for (let ring = 0; ring < RINGS; ring++) {
    for (let step = 0; step < ROUND; step++) {
      const a = ring * (ROUND + 1) + step;
      const b = a + ROUND + 1;
      index[n++] = a;
      index[n++] = a + 1;
      index[n++] = b;
      index[n++] = b;
      index[n++] = a + 1;
      index[n++] = b + 1;
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setAttribute('normal', new BufferAttribute(normal, 3));
  if (brow) geometry.setAttribute('brow', new BufferAttribute(brow, 1));
  geometry.setIndex(new BufferAttribute(index, 1));
  return geometry;
}

// What a scene's `build(s)` gives for land that stands `heightAt(x, z)` high, level at
// `ground` where the ridge is, dusted with the flock `fibre` (see lib/flock.js). `haze` is
// the air over it: clear nearer than `from`, in world units from the camera, then paling
// with distance, to all but `left` of what it will ever be in `reach` further. With
// `clouds`, the shadows of cloud drift over it. With no `haze` there is no air, and no
// wind either.
//
// `finish`, if given, is another matte finish for the land, called as `flock` is. `hard`
// is for a place under one hard light: `{ sun, side, shadow }`, the way to the light,
// which stands square to the ridge's rows on the side `side` of world x (-1 or 1), and
// `shadow(brow)`, how much of the light is kept off a point with that brow (see
// lib/dust.js). The land and the things on it then throw clean shadows along the light.
// `colour(world)`, if given, is the land's own colour at a world point, before any light,
// where it is not all of the one flock.
export function land(s, { heightAt, ground, fibre, haze = null, clouds = false, finish = flock, hard = null, colour = null }) {
  const { surroundings, world } = s.more;

  // The sky over the land is the backdrop's, a dome, where it has a picture.
  const dome = s.sky?.dome ?? null;
  const place = () => surroundings.place({ centre: CENTRE, level: ground, dome });
  place();

  // Under no dome, the scene paints a sky of its own: the palette's background, lifting to
  // a pale band along the horizon.
  const skyAt = paintedSky(s, horizonOf(s), { band: BAND, lift: BAND_LIFT });
  const behind = dome ? s.sky.ground : skyAt(vec2(screenUV.x, screenUV.y.oneMinus()));

  // The sky over the direction `d`, from anywhere, a direction below the horizon taken as
  // far above it: the air's colour that way, and what lights the land.
  const skyOver = (d, blur = null) => surroundings.skyOr(surroundings.sky(vec3(d.x, d.y.abs(), d.z), blur), calmSky(s, d));
  // What is seen along the direction `d`, from anywhere, for whatever mirrors it: the
  // sky, or below the horizon the land, in the light the sky gives it.
  const dust = mix(vec3(...fibre.thick), vec3(...fibre.thin), 0.5);
  const landLight = hard ? vec3(HARD_LIT) : skyOver(vec3(0, 1, 0), LAND_LIGHT_BLUR);
  const skyAlong = (d, blur = null) => mix(skyOver(d, blur), dust.mul(landLight), smoothstep(0, LAND_BY, d.y.negate()));

  // The air between: far off, whatever is on the land pales to the sky's colour along the
  // line it is seen by, as any camera sees it.
  const air = (colour) => {
    if (!haze) return colour;
    const away = positionWorld.sub(cameraPosition);
    return mix(colour, skyOver(normalize(away), HAZE_BLUR), airOver(length(away), haze));
  };

  // What keeps the key light off a point: things standing over it, and cloud drifting by.
  const cloud = (at) => smoothstep(CLOUDED[0], CLOUDED[1], mx_fractal_noise_float(vec3(at.x.add(s.time.mul(DRIFT[0])).mul(CLOUDS), s.time.mul(CLOUD_CHANGE), at.z.add(s.time.mul(DRIFT[1])).mul(CLOUDS)), 2, 2, 0.5)).mul(CLOUD_SHADE);
  const sun = hard ? vec3(...hard.sun).normalize() : null;
  const under = (at) => (hard ? world.cast(at, sun) : world.shade(at));
  const shade = (at) => (clouds ? max(under(at), cloud(at)) : under(at));
  // The wind: gusts crossing the land in long bands, brushing the flock over as they go,
  // harder the more treble there is.
  const gusty = signal(s.signals, 'treble').mul(1 - CALM).add(CALM);
  const stir = haze ? (at) => mx_noise_float(vec3(at.x.sub(s.time.mul(WIND[0])).mul(GUSTS[0]), s.time.mul(GUST_CHANGE), at.z.sub(s.time.mul(WIND[1])).mul(GUSTS[1]))).mul(gusty) : null;

  // The land: flock, as the ridge's sheet is where it lies level, paling with distance and
  // fading into the sky well before the camera's far clip. Its plain twin, drawn while
  // the surroundings are captured, fades into the sky along the line it is seen by, as
  // the sky behind a pixel of the screen means nothing there.
  const distant = smoothstep(s.camera.far.mul(FADE_FROM), s.camera.far.mul(FADE_TO), positionView.z.negate());
  const shadow = hard ? max(shade(positionWorld), hard.shadow(attribute('brow', 'float'))) : shade(positionWorld);
  const lit = air(finish({ world: positionWorld, normal: normalWorld, colour: colour ? colour(positionWorld) : flockColour(fibre, positionWorld), sky: skyOver, shadow, stir: stir ? stir(positionWorld) : null }));
  const material = new MeshBasicNodeMaterial();
  material.colorNode = mix(lit, behind, distant);
  const plain = new MeshBasicNodeMaterial();
  plain.colorNode = mix(lit, skyOver(normalize(positionWorld.sub(cameraPosition))), distant);
  // The ridge's sheet lies level at the same height where the land is level, and wins there.
  for (const m of [material, plain]) {
    m.polygonOffset = true;
    m.polygonOffsetFactor = 4;
    m.polygonOffsetUnits = 4;
  }
  const geometry = landGeometry(heightAt, hard);
  const object = new Mesh(geometry, material);
  object.frustumCulled = false;
  const unread = surroundings.reader(object, plain);

  return {
    ...(!dome && { colour: skyAt(s.uv).add(dither()) }),
    object,
    ridge: {
      apron: APRON,
      ebb: EBB,
      haze: air,
      air,
      sky: skyAlong,
      shade,
      ...(stir && { stir }),
      reflect: surroundings.reflect,
      reader: surroundings.reader,
      // The key light things are lit by, as the flock has it.
      light: { direction: new Vector3(...(hard?.sun ?? KEY)).normalize(), colour: new Color(1, 1, 1) },
    },
    // Kept where this scene wants it, should another made meanwhile have moved it.
    frame: place,
    dispose() {
      unread();
      surroundings.unplace(dome);
      geometry.dispose();
      material.dispose();
      plain.dispose();
    },
  };
}

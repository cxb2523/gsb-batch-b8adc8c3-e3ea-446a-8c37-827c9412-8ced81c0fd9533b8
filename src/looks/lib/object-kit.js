// What the things in a scene are made from: a shiny finish lit by the scene's key light and
// showing what is round it, a set of copies of one thing drawn together, and the rhythm
// that drops things into the scene and takes them out again.
//
// An object entry is handed `o`: the shared context (with `shared` itself, whose `light` is
// 1 on a light background), the world its bodies live in, the surface they stand on, the
// rings, the scene's `rules`, its key `light` (`{ direction, colour }`), its `sky(d)`, what
// its sky shows along a direction, its `air(colour)`, a far thing's colour as the air
// between shows it, and the all-round capture's `reflect` and `reader` (see
// scene/surroundings.js). With no scene on there are no rules, light, sky or air.
import { InstancedMesh, Matrix4, MeshBasicNodeMaterial, Quaternion, Vector3 } from 'three/webgpu';
import { cameraPosition, clamp, dot, float, mix, normalWorld, normalize, positionWorld, reflect, select, vec3 } from 'three/tsl';
import { calmSky } from './line-metal.js';

// How tight the key light's spark is on a shiny thing, and how bright.
const SPARK_POWER = 60;
const SPARK = 0.9;
// How much of what is round it plastic shows head on, and how much more at a glance.
const SHEEN = 0.08;
const SHEEN_EDGE = 0.6;
// How dark the side of a thing turned from the light is.
const SHADOWED = 0.3;
// The sky as far chrome shows it: this much of it, and as much again for each unit of its
// brightness.
const AFAR_DEEP = 0.75;
const AFAR_LIFT = 1.1;

// A shiny finish in the colour node `colour`: plastic at a `gloss` of 0, lit by the key
// light and with a sheen of the sky; chrome at 1, showing the all-round capture of what is
// round it and tinted by `colour`. `plain` is the same finish without the capture, to be
// drawn while a picture of the surroundings is taken; at a gloss of 0 the finish never
// reads the capture, and `plain` is `material` itself. A thing `afar` stands too far off
// for the capture, which is taken from the middle of the ridge, to be what is round it: it
// shows the sky alone, through the scene's air, and its `plain` is `material` too.
export function shiny(o, { colour, gloss = 0, afar = false }) {
  const key = normalize(vec3(o.light.direction.x, o.light.direction.y, o.light.direction.z));
  const lit = vec3(o.light.colour.r, o.light.colour.g, o.light.colour.b);
  const n = normalize(normalWorld);
  const eye = normalize(cameraPosition.sub(positionWorld));
  const ndv = clamp(dot(n, eye), 0, 1);
  const bounce = reflect(eye.negate(), n);
  const glance = float(1).sub(ndv);
  // Where the capture holds nothing, the scene's sky. A far thing has only the sky to
  // show, which is all of a tone: its lights are lifted and its darks deepened, so that
  // the thing still reads as polished.
  const above = o.sky ? o.sky(bounce) : calmSky(o.shared, bounce);
  const room = afar ? above.mul(above.mul(AFAR_LIFT).add(AFAR_DEEP)) : above;
  const spark = vec3(dot(bounce, key).max(0).pow(SPARK_POWER).mul(SPARK)).mul(lit);
  const facing = dot(n, key).mul(0.5).add(0.5);
  const plastic = (around) => colour.mul(lit).mul(mix(SHADOWED, 1.05, facing.mul(facing))).add(around.mul(glance.pow(4).mul(SHEEN_EDGE).add(SHEEN))).add(spark);
  const chrome = (around) => around.mul(mix(colour, vec3(1), glance.pow(5))).add(spark);
  const finish = (around) => {
    if (gloss <= 0) return plastic(around);
    if (gloss >= 1) return chrome(around);
    return mix(plastic(around), chrome(around), gloss);
  };
  const made = (around) => {
    const m = new MeshBasicNodeMaterial();
    m.colorNode = afar && o.air ? o.air(finish(around)) : finish(around);
    return m;
  };
  if (gloss <= 0 || afar) {
    const material = made(room);
    return { material, plain: material };
  }
  // A thing that shows the all-round capture is left out of it, or it would show itself; it
  // is still drawn in the level mirror, which is seen from below the ground.
  const plain = made(room);
  plain.opacityNode = select(cameraPosition.y.greaterThan(o.rules?.ground ?? 0), float(0), float(1));
  plain.alphaTest = 0.5;
  return { material: made(o.reflect({ n, room })), plain };
}

// Up to `most` copies of `geometry` in the finish `shine` (from `shiny`), drawn as one
// mesh. `put(i, at, turn, scale)` places copy `i`: `at` any `{ x, y, z }`, `turn` a
// quaternion as an array or a Quaternion. `show(n)` draws the first `n`.
export function copies(o, geometry, shine, most) {
  const mesh = new InstancedMesh(geometry, shine.material, most);
  mesh.frustumCulled = false;
  mesh.count = 0;
  // A finish that reads the capture is drawn plain while the capture is taken.
  const unread = shine.plain !== shine.material ? o.reader(mesh, shine.plain) : null;
  const matrix = new Matrix4();
  const where = new Vector3();
  const turned = new Quaternion();
  const size = new Vector3();
  function put(i, at, turn, scale) {
    where.set(at.x, at.y, at.z);
    if (Array.isArray(turn)) turned.fromArray(turn);
    else turned.copy(turn);
    size.setScalar(Math.max(scale, 0));
    mesh.setMatrixAt(i, matrix.compose(where, turned, size));
    mesh.instanceMatrix.needsUpdate = true;
  }
  return {
    mesh,
    put,
    show: (n) => { mesh.count = Math.min(Math.max(n, 0), most); },
    dispose() {
      unread?.();
      geometry.dispose();
      shine.material.dispose();
      if (shine.plain !== shine.material) shine.plain.dispose();
      mesh.dispose();
    },
  };
}

// How quickly a thing with no weight grows into the scene and shrinks out of it, as a
// share of the way a second.
const GROWS = 2.5;

// Things with no weight, set down where `places` say: a copy of `geometry` in the finish
// `shine` for each place, `{ at: [x, y, z], size, turn }` (`turn` the radians it is turned
// about the upright, 0 if left out), the first `n` of them shown. With `move(place, clock,
// i)` a copy is put each frame where that says instead, `{ at: { x, y, z }, turn }` with
// `turn` a quaternion, `clock` being the seconds it has run. Gives back what an object
// entry's build gives.
export function standing(o, geometry, shine, places, { move = null } = {}) {
  const drawn = copies(o, geometry, shine, places.length);
  const upright = new Vector3(0, 1, 0);
  const still = places.map(({ at, turn = 0 }) => ({
    at: { x: at[0], y: at[1], z: at[2] },
    turn: new Quaternion().setFromAxisAngle(upright, turn),
  }));
  const shown = places.map(() => 0);
  let count = 0;
  let clock = 0;
  return {
    object: drawn.mesh,
    setCount(n) {
      count = Math.min(Math.max(Math.round(n), 0), places.length);
    },
    leaving: () => shown.some((share) => share > 0),
    frame({ dt }) {
      if (dt > 0) clock += dt;
      let last = 0;
      places.forEach((place, i) => {
        const want = i < count ? 1 : 0;
        shown[i] += (want - shown[i]) * Math.min(Math.max(dt, 0) * GROWS, 1);
        if (Math.abs(want - shown[i]) < 1e-3) shown[i] = want;
        if (shown[i] <= 0) return;
        last = i + 1;
        const { at, turn } = move ? move(place, clock, i) : still[i];
        // Eased, so it settles into its size.
        drawn.put(i, at, turn, place.size * shown[i] * shown[i] * (3 - 2 * shown[i]));
      });
      drawn.show(last);
    },
    dispose: drawn.dispose,
  };
}

// Where across the ridge the loudest band is, in world x, followed slowly so that what
// heads for it does not dart about. Gives back a function of the time since it was last
// asked, in seconds.
export function loudest(o, { follow = 0.8, reach = 0.7 } = {}) {
  let x = 0;
  return (dt) => {
    const target = (o.signals.peakAt.value - 0.5) * o.ridge.WIDTH * o.ridge.wide.value * reach;
    x += (target - x) * Math.min(dt * follow, 1);
    return x;
  };
}

// The height of the ridge's surface at the world x, z, or the scene's ground off it.
export const heightAt = (o, x, z) => {
  const [across, back] = o.surface.flat?.(x, z) ?? [x, z];
  return o.surface.heightOn(0, across / (o.ridge.WIDTH * o.ridge.wide.value) + 0.5, back) ?? o.rules?.ground ?? 0;
};

// A body below the ground by more than this is lost, and is sent back up.
export const LOST_BELOW = 9;
// Moving slower than this, in world units a second, a body is at rest.
const RESTING = 2.5;
// How long a body takes to shrink out of the scene, in seconds.
const SHRINK = 0.4;
// Dropped from this high over the surface, and up to this much higher.
const DROP_HEIGHT = 9;
const DROP_SPREAD = 5;
// Dropped this far either side of the loudest band, and over this share of the ridge's
// depth from its near end, unless the scene's rules say where (`drop: { from, depth }`).
const DROP_ACROSS = 2;
const DROP_FROM = 0.08;
const DROP_DEPTH = 0.5;
// How strong a beat has to be to drop something on it.
const BEAT = 0.8;

// The rhythm things are dropped to. `bodies` is a list of `{ body }`, each a world body
// of the entry's; a body waiting to be dropped is kept `sunk`, frozen out of the world.
// On a beat, or every `every` seconds without one, and never sooner than `gap` after the
// last, the body that has waited longest is dropped from above the loudest band; with none
// waiting, the one longest at rest for `stay` seconds or more shrinks out of the scene to
// wait its turn again. Anything gone under the liquid or lost below the ground waits too.
// A scene's rules may say when a thing has strayed (`strays: { back, side, after }`):
// when it has been further back than the share `back` of the ridge's depth from its near
// end, or further from its middle than the share `side` of its half-width, for `after`
// seconds. What has strayed shrinks out as what has rested does, whichever is most overdue
// first. Where the ground has an edge to fall off, `strays.below` is how far under the
// ground a thing is when it has gone over it, and shrinks out at once, and the rules'
// `lost` how far under it is lost outright, if not `LOST_BELOW`. Each item's `shown` says
// how much of its size is drawn, 0 to 1. Gives back a function of the frame's tick.
export function dropper(o, bodies, { every = 2.4, gap = 0.6, stay = 7 } = {}) {
  const band = loudest(o);
  let since = 0;
  let clock = 0;
  for (const item of bodies) Object.assign(item, { shown: 0, waited: 0, rested: 0, strayed: 0, leaving: 0 });
  const strays = o.rules?.strays ?? null;
  const astray = (body, { near, far, left, right }) => (body.z - near) / (far - near) > strays.back || Math.abs(body.x - (left + right) / 2) > ((right - left) / 2) * strays.side;
  // How overdue a thing is to leave: 1 or more once it has rested or strayed for long enough.
  const due = (item) => Math.max(item.rested / stay, strays ? item.strayed / strays.after : 0);
  const wait = (item) => {
    item.body.sunk = true;
    item.waited = clock;
    item.leaving = 0;
  };
  for (const item of bodies) wait(item);

  function drop(item, x) {
    const { body } = item;
    const { near, far } = o.surface.reach();
    body.x = x + (Math.random() - 0.5) * 2 * DROP_ACROSS;
    const { from = DROP_FROM, depth = DROP_DEPTH } = o.rules?.drop ?? {};
    body.z = near + (far - near) * (from + Math.random() * depth);
    body.y = heightAt(o, body.x, body.z) + DROP_HEIGHT + Math.random() * DROP_SPREAD;
    body.vx = (Math.random() - 0.5) * 2;
    body.vy = -2;
    body.vz = (Math.random() - 0.5) * 2;
    new Quaternion().random().toArray(body.q);
    body.sunk = false;
    item.rested = 0;
    item.strayed = 0;
    item.leaving = 0;
  }

  return (tick) => {
    const { dt } = tick;
    if (!(dt > 0)) return;
    clock += dt;
    since += dt;
    const x = band(dt);
    const ground = o.rules?.ground ?? 0;
    const lost = o.rules?.lost ?? LOST_BELOW;
    const reach = strays ? o.surface.reach() : null;
    for (const item of bodies) {
      const { body } = item;
      if (!body.live) {
        if (!body.sunk) wait(item);
      } else if (!body.sunk) {
        if (body.y < ground - lost) wait(item);
        else if (item.leaving > 0) {
          item.leaving += dt / SHRINK;
          if (item.leaving >= 1) wait(item);
        } else if (strays?.below !== undefined && body.y < ground - strays.below) {
          item.leaving = 1e-3;
        } else {
          item.rested = Math.hypot(body.vx, body.vy, body.vz) < RESTING ? item.rested + dt : 0;
          item.strayed = strays && astray(body, reach) ? item.strayed + dt : 0;
        }
      }
      item.shown = body.live && !body.sunk ? 1 - Math.min(item.leaving, 1) : 0;
    }
    if (since < gap || !((o.signals.beat.value ?? 0) > BEAT || since > every)) return;
    since = 0;
    const live = bodies.filter((item) => item.body.live);
    const waiting = live.filter((item) => item.body.sunk).sort((a, b) => a.waited - b.waited)[0];
    if (waiting) {
      drop(waiting, x);
      return;
    }
    const overdue = live.filter((item) => !item.leaving && due(item) >= 1).sort((a, b) => due(b) - due(a))[0];
    if (overdue) overdue.leaving = 1e-3;
  };
}

// Things of one kind, dropped by `dropper`: a copy of `geometry` in the finish `shine` for
// each of `sizes`, each a ball to the world of radius `radiusOf(size)`, as heavy as that
// ball's volume, bouncing back by `bounce`. Drawn at `size` times how much of it is shown.
// Gives back what an object entry's build gives.
export function dropped(o, geometry, shine, sizes, { radiusOf = (size) => size, bounce = 0.5 } = {}) {
  const drawn = copies(o, geometry, shine, sizes.length);
  const items = sizes.map((size) => {
    const radius = radiusOf(size);
    const body = o.world.add({ radius, mass: radius ** 3, bounce });
    body.live = false;
    return { body, size };
  });
  const drop = dropper(o, items);
  return {
    object: drawn.mesh,
    // Shows the first `n`; the bodies of the rest leave the world until shown again.
    setCount(n) {
      const count = Math.min(Math.max(Math.round(n), 0), sizes.length);
      items.forEach((item, i) => { item.body.live = i < count; });
      drawn.show(count);
    },
    frame(tick) {
      drop(tick);
      items.forEach((item, i) => drawn.put(i, item.body, item.body.q, item.size * item.shown));
    },
    dispose() {
      for (const item of items) o.world.remove(item.body);
      drawn.dispose();
    },
  };
}

// A thing that lies down has come to rest when the surface is within this many of its
// ball's radii of its middle, and lies down, or is up and tumbling again, this share of
// the way a second.
const LIES_WITHIN = 1.35;
const LIES_DOWN = 9;
// As it slides it turns about its own upright, by this many radians for each of its
// ball's radii it travels.
const SLIDES_ROUND = 0.35;

// Flat things of one kind, dropped by `dropper`: as `dropped`, but each tumbles only in
// the air, and where it lands it lies down flat on the surface, as the surface slopes
// there, and turns a little as it slides. `geometry` lies flat in its own x and z, `thick`
// through as a share of its size.
export function laid(o, geometry, shine, sizes, { radiusOf = (size) => size, bounce = 0.3, thick = 0.1 } = {}) {
  const drawn = copies(o, geometry, shine, sizes.length);
  const items = sizes.map((size, i) => {
    const radius = radiusOf(size);
    const body = o.world.add({ radius, mass: radius ** 3, bounce });
    body.live = false;
    return { body, size, radius, down: 0, round: i * 2.4, way: i % 2 ? -1 : 1, slope: [0, 1, 0] };
  });
  const drop = dropper(o, items);
  const upright = new Vector3(0, 1, 0);
  const slope = new Vector3();
  const lying = new Quaternion();
  const about = new Quaternion();
  const turn = new Quaternion();
  const at = { x: 0, y: 0, z: 0 };
  return {
    object: drawn.mesh,
    setCount(n) {
      const count = Math.min(Math.max(Math.round(n), 0), sizes.length);
      items.forEach((item, i) => { item.body.live = i < count; });
      drawn.show(count);
    },
    frame(tick) {
      drop(tick);
      const dt = Math.max(tick.dt, 0);
      items.forEach((item, i) => {
        const { body, radius } = item;
        if (!(item.shown > 0)) {
          item.down = 0;
          drawn.put(i, body, body.q, 0);
          return;
        }
        const under = o.surface.touch?.([body.x, body.y, body.z], radius * LIES_WITHIN) ?? null;
        if (under) item.slope = under.normal;
        item.down += ((under ? 1 : 0) - item.down) * Math.min(dt * LIES_DOWN, 1);
        item.round += (Math.hypot(body.vx, body.vz) * dt * SLIDES_ROUND * item.way) / radius;
        const flat = item.down * item.down * (3 - 2 * item.down);
        slope.set(item.slope[0], item.slope[1], item.slope[2]);
        lying.setFromUnitVectors(upright, slope).multiply(about.setFromAxisAngle(upright, item.round));
        turn.fromArray(body.q).slerp(lying, flat);
        // Lying down, it rests on the surface under its ball, not at the ball's middle.
        const sunk = (radius - (item.size * thick) / 2) * flat;
        at.x = body.x - slope.x * sunk;
        at.y = body.y - slope.y * sunk;
        at.z = body.z - slope.z * sunk;
        drawn.put(i, at, turn, item.size * item.shown);
      });
    },
    dispose() {
      for (const item of items) o.world.remove(item.body);
      drawn.dispose();
    },
  };
}

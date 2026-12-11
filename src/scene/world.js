// A small world of round bodies that fall, land, bounce, roll, float and knock into each
// other over a surface. The surface is asked only two things: what a ball at a point would
// touch (`touch(point, radius)`, giving `{ depth, normal, height, calm }` or null when it
// is clear), and how far it reaches (`reach()`). Where a body lands on liquid, or on
// ground that gives, it sends a ring through it, and each body darkens the surface under
// it (`shade`).
//
// The rules of the place say how things behave in it: `gravity`, in world units a second
// squared; whether the surface is `liquid`; `bounds(reach)`, the walls that keep things in;
// and `pull(reach)`, a point that whatever is on solid ground is drawn towards, as if the
// ground dipped a little there: `{ x, z, by, within, aloft }`, the point, how hard it
// draws, in world units a second squared, how near the point, in world units, the pull
// begins to ease to nothing, and whether it draws what is in the air as well. Each of the
// last two is handed the surface's reach, and may be left out. `rings`, on solid ground,
// says that the ground gives as a stretched skin does, and how a ring travels through it
// (see scene/ripples.js).
//
// What a body is for, and where it goes when it is lost, is left to whatever added it:
// the world only moves it.
import { Vector4 } from 'three/webgpu';
import { Fn, Loop, dot, float, int, length, max, smoothstep, uniform, uniformArray } from 'three/tsl';

// The most bodies in the world at once.
export const MOST_BODIES = 32;
// The world moves in steps this long, in seconds, and at most this many to a frame: after
// a stall the rest of the time is let go rather than caught up on.
const SLICE = 1 / 120;
const MOST_SLICES = 8;
// The most the surface may throw something upwards with, in world units a second.
const TOSS = 15;
// A body meeting the surface slower than this, in world units a second, stays on it
// instead of bouncing.
const STAYS = 2;
// How much of the way out of the surface a body is put back each step, and the steepest
// slope it is lifted clear of in one go, as the upward part of the slope's normal: on a
// steeper one it takes more steps.
const PUSH_OUT = 0.8;
const STEEPEST = 0.35;
// How quickly a body rolling over the surface slows.
const RUB = 0.5;
// A floating body: how far down it sits in the liquid, as a share of its radius; how hard
// the liquid holds it up and how much that is damped; how hard it slides down a slope and
// how its drift is damped; how deep it may be pushed before it is simply carried; and how
// quickly its spin dies.
const FLOATS_AT = 0.7;
const FLOAT_MARGIN = 0.15;
const LIFT = 240;
const LIFT_DAMP = 16;
const SLIDE = 16;
const DRIFT_DAMP = 1.4;
const DEEPEST = 1.3;
const SPIN_DAMP = 6;
// A body going under calm liquid: how much the liquid slows it, and how deep, in radii
// below the surface, it is when it counts as gone.
const WATER_DRAG = 3;
const UNDER = 2;
// Rings: a body landing faster than this makes one, as strong as its speed times this times
// the cube root of its mass, up to the most; one going under always makes one at least
// this strong.
const RINGS_FROM = 5;
const RING_SHARE = 0.03;
const RING_MOST = 0.6;
const RING_LEAST = 0.05;
// The dark patch under a body: it fades out between these multiples of the radius, and
// with height over the surface up to this far.
const SHADE_INNER = 0.5;
const SHADE_OUTER = 2;
const SHADE_HEIGHT = 5;
// The shadow a body casts in a hard light: its edge is soft from this share of the body's
// radius out to all of it, and the body casts none on what is nearer the light than its
// own middle, and all of it only from this share of its radius beyond.
const CAST_EDGE = 0.88;
const CAST_CLEAR = 0.5;
// Where a spot with no body is kept: far over everything, so it darkens nothing.
const NOWHERE = [0, 1000, 0, 1];

// Turns the quaternion `q` (x, y, z, w) by `angle` about the unit axis `a`, in place.
function turn(q, [ax, ay, az], angle) {
  const s = Math.sin(angle / 2);
  const rx = ax * s;
  const ry = ay * s;
  const rz = az * s;
  const rw = Math.cos(angle / 2);
  const [x, y, z, w] = q;
  q[0] = rw * x + rx * w + ry * z - rz * y;
  q[1] = rw * y - rx * z + ry * w + rz * x;
  q[2] = rw * z + rx * y - ry * x + rz * w;
  q[3] = rw * w - rx * x - ry * y - rz * z;
  const n = Math.hypot(q[0], q[1], q[2], q[3]);
  for (let i = 0; i < 4; i++) q[i] /= n;
}

export function createWorld({ surface, ripples }) {
  let rules = { gravity: 26, liquid: false, bounds: null, pull: null, rings: null };
  // Where the rules' pull draws things this step, or null.
  let towards = null;
  const bodies = [];
  // What the world remembers of each body between steps: its spin; where it was and the
  // height of the surface under it when that was last measured, and when; how fast the
  // surface is rising under it this step; whether it was touching the surface; and whether
  // it has gone into calm liquid.
  const kept = new Map();
  const fresh = () => ({ spin: [0, 0, 0], seen: null, rose: 0, roseIn: -1, touching: false, wet: false, gone: false });
  // The time the world has been asked to move through, in seconds, and how many steps it
  // has taken. The surface changes between steps, never during one.
  let clock = 0;
  let calls = 0;

  // Each body's place and radius, for the shade; the live ones first.
  const spots = uniformArray(Array.from({ length: MOST_BODIES }, () => new Vector4(...NOWHERE)), 'vec4');
  const count = uniform(0, 'int');
  // What has no body and shades the ground all the same: each `{ x, y, z, radius }`, a
  // ball's place and size, of which one of no size shades nothing.
  const shades = new Set();
  const feed = () => {
    let n = 0;
    for (const b of bodies) {
      if (!b.live || b.sunk) continue;
      spots.array[n++].set(b.x, b.y, b.z, b.radius);
    }
    for (const shade of shades) {
      if (n >= MOST_BODIES) break;
      if (shade.radius > 0) spots.array[n++].set(shade.x, shade.y, shade.z, shade.radius);
    }
    for (let i = n; i < MOST_BODIES; i++) spots.array[i].set(...NOWHERE);
    count.value = n;
  };

  function setRules({ gravity = 26, liquid = false, bounds = null, pull = null, rings = null } = {}) {
    rules = { gravity, liquid, bounds, pull, rings };
    ripples?.tune?.(rings);
  }

  function add({ radius, mass = 1, bounce = 0.5, buoyant = false }) {
    if (bodies.length >= MOST_BODIES) return null;
    const body = {
      x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, q: [0, 0, 0, 1],
      radius, mass, bounce, buoyant, live: true, afloat: false, landed: false, sunk: false,
    };
    bodies.push(body);
    kept.set(body, fresh());
    return body;
  }

  function remove(body) {
    const i = bodies.indexOf(body);
    if (i < 0) return;
    bodies.splice(i, 1);
    kept.delete(body);
    feed();
  }

  function clear() {
    bodies.length = 0;
    kept.clear();
    feed();
  }

  // A ball with no body, at the origin and of no size, that shades the ground under it as
  // a body's does once it is given a place and a radius. It is taken out again with
  // `unshadow`.
  function shadow() {
    const shade = { x: 0, y: 0, z: 0, radius: 0 };
    shades.add(shade);
    return shade;
  }

  function unshadow(shade) {
    shades.delete(shade);
    feed();
  }

  const ring = (b, speed, least = 0) => {
    if (!(rules.liquid || rules.rings) || !ripples) return;
    ripples.add(b.x, b.z, Math.min(Math.max(speed * RING_SHARE * Math.cbrt(b.mass), least), RING_MOST));
  };

  // Draws a body towards the point the rules pull to, over `dt`.
  function draw(b, dt) {
    const dx = towards.x - b.x;
    const dz = towards.z - b.z;
    const far = Math.hypot(dx, dz);
    if (far < 1e-6) return;
    const gain = (towards.by * Math.min(far / towards.within, 1) * dt) / far;
    b.vx += dx * gain;
    b.vz += dz * gain;
  }

  // One slice of time for one body, with `left` seconds of the step still to come after it.
  function move(b, k, dt, left) {
    b.vy -= rules.gravity * dt;
    if (towards?.aloft) draw(b, dt);
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    b.z += b.vz * dt;

    const hit = surface.touch([b.x, b.y, b.z], b.radius);
    if (!hit) {
      k.touching = false;
      k.seen = null;
      k.rose = 0;
      k.wet = false;
      b.afloat = false;
      turnBy(b, k, dt);
      return;
    }
    if (!k.touching) b.landed = true;
    k.touching = true;
    const [mx, my, mz] = hit.normal;
    const size = Math.hypot(mx, my, mz) || 1;
    const nx = mx / size;
    const ny = my / size;
    const nz = mz / size;
    const rose = rising(b, k, hit, nx, ny, nz);

    if (b.buoyant && rules.liquid) {
      // Held up by the liquid and carried by it, and sliding down its slopes.
      const was = b.afloat;
      const sunk = hit.depth - b.radius * FLOATS_AT;
      b.afloat = sunk > -FLOAT_MARGIN;
      if (b.afloat) {
        if (!was && b.vy < -RINGS_FROM) ring(b, -b.vy);
        // The change is felt in this slice's move as well, so a body held still by the
        // liquid is at rest, not falling and caught again every slice.
        const lean = ny > 1e-3 ? SLIDE / ny : 0;
        const ax = (nx * lean - b.vx * DRIFT_DAMP) * dt;
        const ay = (sunk * LIFT - (b.vy - rose) * LIFT_DAMP) * dt;
        const az = (nz * lean - b.vz * DRIFT_DAMP) * dt;
        b.vx += ax;
        b.vy += ay;
        b.vz += az;
        b.x += ax * dt;
        b.y += ay * dt;
        b.z += az * dt;
        const over = hit.depth - b.radius * DEEPEST;
        if (over > 0) {
          b.y += over;
          if (b.vy < rose) b.vy = rose;
        }
        const fade = Math.exp(-SPIN_DAMP * dt);
        for (let i = 0; i < 3; i++) k.spin[i] *= fade;
      }
      turnBy(b, k, dt);
      return;
    }

    if (rules.liquid && hit.calm) {
      b.afloat = false;
      // Into still liquid it goes, with a ring, and is gone once it is under.
      if (!k.wet) ring(b, Math.hypot(b.vx, b.vy, b.vz), RING_LEAST);
      k.wet = true;
      const drag = Math.exp(-WATER_DRAG * dt);
      b.vx *= drag;
      b.vy *= drag;
      b.vz *= drag;
      if (hit.depth >= b.radius * UNDER) b.sunk = true;
      turnBy(b, k, dt);
      return;
    }
    k.wet = false;
    b.afloat = false;

    // On something it cannot go into. Its own way into the surface is stopped along the
    // normal, and bounced if it came in fast.
    const vn = b.vx * nx + b.vy * ny + b.vz * nz;
    if (vn - rose * ny < -RINGS_FROM) ring(b, rose * ny - vn);
    if (vn < 0) {
      const change = (vn < -STAYS ? -vn * b.bounce : 0) - vn;
      b.vx += change * nx;
      b.vy += change * ny;
      b.vz += change * nz;
    }
    // The surface coming up under it throws it straight up, and it is put back out of the
    // surface straight up too: a shape that travels through the surface lifts what lies
    // on it as it passes under, and does not carry it along, as a wave does not carry
    // what floats. Along the normal, every slope that came by would push it on, and it
    // would ride away with the shape.
    if (rose > 0 && b.vy < rose) b.vy = rose;
    // The surface has already risen for the whole step, and the speed it gave the body
    // carries it up the rest of the way over the step's remaining slices; pushing it out
    // by that too would throw it clear, to land again next frame.
    const owed = Math.max(rose, 0) * ny * (dt + left);
    b.y += (Math.max(hit.depth - owed, 0) * PUSH_OUT) / Math.max(ny, STEEPEST);
    // On the ground it is drawn towards the point the rules pull to.
    if (towards && !towards.aloft) draw(b, dt);
    const rub = Math.exp(-RUB * dt);
    b.vx *= rub;
    b.vz *= rub;
    // It rolls the way it goes.
    k.spin[0] = (ny * b.vz - nz * b.vy) / b.radius;
    k.spin[1] = (nz * b.vx - nx * b.vz) / b.radius;
    k.spin[2] = (nx * b.vy - ny * b.vx) / b.radius;
    turnBy(b, k, dt);
  }

  // How fast the surface under a body is coming up, in world units a second. It is
  // measured once a step, the first time in the step the body touches the surface, from the
  // height under it then and when it was last measured, and held for the rest of the step.
  // The part of the change that comes only from the body's own travel over a slope is
  // taken out, so rolling up a still hill is not being thrown.
  function rising(b, k, hit, nx, ny, nz) {
    if (k.roseIn === calls) return k.rose;
    k.roseIn = calls;
    const was = k.seen;
    k.seen = { height: hit.height, x: b.x, z: b.z, at: clock };
    if (!was || !(clock > was.at)) {
      k.rose = 0;
      return 0;
    }
    const travel = ny > 1e-3 ? (-nx * (b.x - was.x) - nz * (b.z - was.z)) / ny : 0;
    k.rose = Math.min(Math.max((hit.height - was.height - travel) / (clock - was.at), -TOSS), TOSS);
    return k.rose;
  }

  // Turns a body by its spin over `dt`.
  function turnBy(b, k, dt) {
    const rate = Math.hypot(...k.spin);
    if (rate * dt < 1e-6) return;
    turn(b.q, k.spin.map((s) => s / rate), rate * dt);
  }

  // Two bodies that overlap are put apart, the lighter moving the more, and knocked off
  // each other.
  function knock(a, b) {
    let dx = b.x - a.x;
    let dy = b.y - a.y;
    let dz = b.z - a.z;
    let d = Math.hypot(dx, dy, dz);
    const reach = a.radius + b.radius;
    if (d >= reach) return;
    if (d < 1e-6) [dx, dy, dz, d] = [1, 0, 0, 1];
    const nx = dx / d;
    const ny = dy / d;
    const nz = dz / d;
    const share = a.mass / (a.mass + b.mass);
    const over = reach - Math.min(d, reach);
    a.x -= nx * over * (1 - share);
    a.y -= ny * over * (1 - share);
    a.z -= nz * over * (1 - share);
    b.x += nx * over * share;
    b.y += ny * over * share;
    b.z += nz * over * share;
    const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny + (b.vz - a.vz) * nz;
    if (vn >= 0) return;
    const push = (-(1 + (a.bounce + b.bounce) / 2) * vn) / (1 / a.mass + 1 / b.mass);
    a.vx -= (push / a.mass) * nx;
    a.vy -= (push / a.mass) * ny;
    a.vz -= (push / a.mass) * nz;
    b.vx += (push / b.mass) * nx;
    b.vy += (push / b.mass) * ny;
    b.vz += (push / b.mass) * nz;
  }

  // Keeps a body inside the walls, bouncing it off them.
  function hold(b, walls) {
    const keep = (place, speed, low, high) => {
      let lo = low + b.radius;
      let hi = high - b.radius;
      if (lo > hi) lo = hi = (low + high) / 2;
      if (b[place] < lo) {
        b[place] = lo;
        if (b[speed] < 0) b[speed] *= -b.bounce;
      } else if (b[place] > hi) {
        b[place] = hi;
        if (b[speed] > 0) b[speed] *= -b.bounce;
      }
    };
    keep('x', 'vx', walls.minX, walls.maxX);
    keep('z', 'vz', walls.minZ, walls.maxZ);
  }

  let owed = 0;
  function step(dt) {
    for (const b of bodies) b.landed = false;
    if (!(dt > 0)) return;
    clock += dt;
    owed += dt;
    let slices = Math.floor(owed / SLICE + 1e-9);
    if (slices > MOST_SLICES) {
      slices = MOST_SLICES;
      owed = 0;
    } else owed = Math.max(owed - slices * SLICE, 0);
    if (slices === 0) return;
    calls++;

    const walls = rules.bounds ? rules.bounds(surface.reach()) : null;
    towards = rules.pull ? rules.pull(surface.reach()) : null;
    const moving = [];
    for (const b of bodies) {
      const k = kept.get(b);
      // A body taken out, or one gone under and since put back, starts afresh.
      if (!b.live || (k.gone && !b.sunk)) {
        Object.assign(k, fresh());
        if (!b.live) continue;
      }
      if (b.sunk) {
        k.gone = true;
        continue;
      }
      moving.push(b);
    }
    for (let s = 0; s < slices; s++) {
      for (const b of moving) if (!b.sunk) move(b, kept.get(b), SLICE, (slices - 1 - s) * SLICE);
      for (let i = 0; i < moving.length; i++) {
        if (moving[i].sunk) continue;
        for (let j = i + 1; j < moving.length; j++) if (!moving[j].sunk) knock(moving[i], moving[j]);
      }
      if (walls) for (const b of moving) if (!b.sunk) hold(b, walls);
    }
    feed();
  }

  // How dark the bodies over it make a point of a surface, 0 to 1.
  const darkness = Fn(([position]) => {
    const dark = float(0).toVar();
    Loop({ start: int(0), end: count, type: 'int', condition: '<' }, ({ i }) => {
      const spot = spots.element(i);
      const d = length(position.xz.sub(spot.xz));
      const above = spot.y.sub(position.y).sub(spot.w);
      const under = float(1).sub(smoothstep(spot.w.mul(SHADE_INNER), spot.w.mul(SHADE_OUTER), d));
      const near = float(1).sub(smoothstep(0, SHADE_HEIGHT, above));
      dark.assign(max(dark, under.mul(near)));
    });
    return dark;
  });

  // How much of a hard light the bodies keep off a point of a surface, 0 to 1: each throws
  // a round shadow with a clean edge along the light. `towards` is the way to the light.
  const shadowed = Fn(([position, towards]) => {
    const dark = float(0).toVar();
    Loop({ start: int(0), end: count, type: 'int', condition: '<' }, ({ i }) => {
      const spot = spots.element(i);
      const to = spot.xyz.sub(position);
      const along = dot(to, towards);
      const off = length(to.sub(towards.mul(along)));
      const within = smoothstep(spot.w, spot.w.mul(CAST_EDGE), off);
      dark.assign(max(dark, within.mul(smoothstep(0, spot.w.mul(CAST_CLEAR), along))));
    });
    return dark;
  });

  return {
    setRules,
    add,
    remove,
    clear,
    shadow,
    unshadow,
    bodies,
    step,
    shade: (position) => darkness(position),
    cast: (position, towards) => shadowed(position, towards),
  };
}

import { expect, test } from 'vitest';
import { vec3 } from 'three/tsl';
import { RING_FADE, RING_SPEED, createRipples } from '../src/scene/ripples.js';
import { MOST_BODIES, createWorld } from '../src/scene/world.js';

// Level ground at y = 0, liquid that lies still when `calm`.
const level = (calm = false) => ({
  touch: ([, y], radius) => (y < radius ? { depth: radius - y, normal: [0, 1, 0], height: 0, calm } : null),
  reach: () => ({ near: 0, far: -10 }),
});
const run = (world, seconds, dt = 1 / 60) => { for (let t = 0; t < seconds; t += dt) world.step(dt); };
// Runs `seconds`, calling `each` after every step.
const watch = (world, seconds, each, dt = 1 / 60) => {
  for (let t = 0; t < seconds; t += dt) {
    world.step(dt);
    each();
  }
};
const NUMBERS = ['x', 'y', 'z', 'vx', 'vy', 'vz'];
const finite = (body) => NUMBERS.every((name) => Number.isFinite(body[name])) && body.q.every(Number.isFinite);

const made = (surface, rules = {}) => {
  const ripples = createRipples();
  const world = createWorld({ surface, ripples });
  world.setRules(rules);
  return { world, ripples };
};

test('a dropped ball bounces and comes to rest on the surface', () => {
  const { world } = made(level());
  const ball = world.add({ radius: 0.5 });
  ball.y = 5;
  let landed = false;
  watch(world, 10, () => { landed ||= ball.landed; });
  expect(landed).toBe(true);
  expect(Math.abs(ball.y - 0.5)).toBeLessThan(0.02);
  expect(Math.abs(ball.vy)).toBeLessThan(0.05);
});

test('a body on the ground is drawn to the point the rules pull to, and rests there', () => {
  const pull = ({ near, far }) => ({ x: 2, z: (near + far) / 2, by: 4, within: 3 });
  const { world } = made(level(), { pull });
  const body = world.add({ radius: 0.5 });
  Object.assign(body, { x: -20, y: 0.5, z: 15 });
  run(world, 2);
  expect(body.vx).toBeGreaterThan(0);
  expect(body.vz).toBeLessThan(0);
  run(world, 60);
  expect(Math.hypot(body.x - 2, body.z + 5)).toBeLessThan(0.2);
  expect(Math.hypot(body.vx, body.vz)).toBeLessThan(0.1);
});

test('a pull that reaches into the air draws what is in the air too', () => {
  const pull = () => ({ x: 10, z: 0, by: 4, within: 3, aloft: true });
  const { world } = made(level(), { pull, gravity: 0 });
  const body = world.add({ radius: 0.5 });
  body.y = 5;
  run(world, 2);
  expect(body.x).toBeGreaterThan(4);
  expect(body.z).toBe(0);
  expect(body.y).toBe(5);
});

test('a slope coming up under a body throws it straight up, and does not carry it along', () => {
  // Solid ground leaning at 45 degrees, rising 5 a second, as the face of a peak that
  // travels through a ridge's sheet rises under what lies in its way.
  const slope = { seconds: 0, reach: () => ({ near: 10, far: -10 }) };
  slope.touch = ([, y, z], radius) => {
    const height = z + 5 * slope.seconds;
    const depth = (height + radius - y) / Math.SQRT2;
    return depth > 0 ? { depth, normal: [0, 1, -1], height, calm: false } : null;
  };
  const { world } = made(slope, { gravity: 0 });
  const body = world.add({ radius: 0.5 });
  body.y = 0.5;
  for (let t = 0; t < 1; t += 1 / 60) {
    slope.seconds += 1 / 60;
    world.step(1 / 60);
  }
  expect(body.y).toBeGreaterThan(4);
  expect(body.vy).toBeCloseTo(5, 0);
  expect([body.x, body.z, body.vx, body.vz]).toEqual([0, 0, 0, 0]);
});

test('the pull leaves alone what is in the air, and a world without one draws nothing', () => {
  const pull = () => ({ x: 10, z: 0, by: 4, within: 3 });
  const { world } = made(level(), { pull, gravity: 0 });
  const body = world.add({ radius: 0.5 });
  body.y = 5;
  run(world, 2);
  expect([body.x, body.z]).toEqual([0, 0]);
  const { world: plain } = made(level());
  const other = plain.add({ radius: 0.5 });
  other.y = 0.5;
  run(plain, 2);
  expect([other.x, other.z]).toEqual([0, 0]);
});

test('the walls hold a thrown body, whatever the steps', () => {
  const walls = { minX: -3, maxX: 3, minZ: -3, maxZ: 3 };
  const { world } = made(level(), { bounds: () => walls });
  const body = world.add({ radius: 0.5 });
  Object.assign(body, { y: 2, vx: 10, vz: -7 });
  const steps = [0.001, 0.016, 0.05, 0.2];
  let i = 0;
  for (let t = 0; t < 20; i++) {
    const dt = steps[i % steps.length];
    world.step(dt);
    t += dt;
    expect(body.x).toBeGreaterThanOrEqual(walls.minX - body.radius);
    expect(body.x).toBeLessThanOrEqual(walls.maxX + body.radius);
    expect(body.z).toBeGreaterThanOrEqual(walls.minZ - body.radius);
    expect(body.z).toBeLessThanOrEqual(walls.maxZ + body.radius);
    expect(world.bodies.every(finite)).toBe(true);
  }
});

test.each([false, true])('a buoyant body floats on liquid (calm: %s)', (calm) => {
  const { world } = made(level(calm), { liquid: true });
  const duck = world.add({ radius: 0.5, buoyant: true });
  duck.y = 3;
  run(world, 10);
  expect(Math.abs(duck.y)).toBeLessThan(duck.radius);
  expect(Math.abs(duck.vy)).toBeLessThan(0.05);
  expect(duck.afloat).toBe(true);
  expect(duck.sunk).toBe(false);
});

test('a body that does not float goes under calm liquid, with a ring', () => {
  const { world, ripples } = made(level(true), { liquid: true });
  const ball = world.add({ radius: 0.5 });
  ball.y = 3;
  let ringed = false;
  let sunkBy = null;
  let t = 0;
  watch(world, 5, () => {
    t += 1 / 60;
    if (ripples.at(ball.x, ball.z) !== 0) ringed = true;
    if (ball.sunk && sunkBy === null) sunkBy = t;
  });
  expect(sunkBy).not.toBeNull();
  expect(ringed).toBe(true);
});

test('a body that does not float rests on liquid that is not calm', () => {
  const { world } = made(level(false), { liquid: true });
  const ball = world.add({ radius: 0.5 });
  ball.y = 3;
  let sunk = false;
  watch(world, 10, () => { sunk ||= ball.sunk; });
  expect(sunk).toBe(false);
  expect(Math.abs(ball.y - 0.5)).toBeLessThan(0.02);
  expect(Math.abs(ball.vy)).toBeLessThan(0.05);
});

test('two bodies placed overlapping are pushed apart', () => {
  const { world } = made(level());
  const a = world.add({ radius: 0.5 });
  const b = world.add({ radius: 0.7, mass: 3 });
  Object.assign(a, { x: 0, y: 1 });
  Object.assign(b, { x: 0.3, y: 1.2 });
  run(world, 1);
  expect(Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z)).toBeGreaterThanOrEqual(a.radius + b.radius - 0.01);
});

test('one very long step leaves a body at rest where it was', () => {
  const { world } = made(level());
  const ball = world.add({ radius: 0.5 });
  ball.y = 0.5;
  run(world, 2);
  const before = ball.y;
  world.step(60);
  expect(world.bodies.every(finite)).toBe(true);
  expect(Math.abs(ball.y - before)).toBeLessThan(1);
});

test('a rising surface throws what rests on it, by no more than the cap', () => {
  let ground = 0;
  const surface = {
    touch: ([, y], radius) => (y < ground + radius ? { depth: ground + radius - y, normal: [0, 1, 0], height: ground, calm: false } : null),
    reach: () => ({ near: 0, far: -10 }),
  };
  const { world } = made(surface);
  const ball = world.add({ radius: 0.5 });
  ball.y = 0.5;
  run(world, 2);
  ground = 1;
  world.step(1 / 60);
  expect(ball.vy).toBeGreaterThan(0);
  expect(ball.vy).toBeLessThanOrEqual(15);
});

test.each([30, 60])('a body rides a steadily rising surface without hopping (%i a second)', (rate) => {
  const dt = 1 / rate;
  let ground = 0;
  const surface = {
    touch: ([, y], radius) => (y < ground + radius ? { depth: ground + radius - y, normal: [0, 1, 0], height: ground, calm: false } : null),
    reach: () => ({ near: 0, far: -10 }),
  };
  const { world } = made(surface);
  const ball = world.add({ radius: 0.5 });
  ball.y = 0.5;
  run(world, 1, dt);
  // The surface changes once a frame, as it does on the page, rising one unit a second.
  let fastest = 0;
  let landings = 0;
  let clear = 0;
  for (let t = 0; t < 2; t += dt) {
    ground += dt;
    world.step(dt);
    fastest = Math.max(fastest, ball.vy);
    if (ball.landed) landings++;
    clear = Math.max(clear, ball.y - ball.radius - ground);
  }
  expect(fastest).toBeLessThan(1.3);
  expect(landings).toBe(0);
  expect(clear).toBeLessThan(0.005);
});

test('a body rolling up a still slope stays on it', () => {
  // The plane y = x / 2.
  const slope = 0.5;
  const across = Math.hypot(slope, 1);
  const surface = {
    touch: ([x, y], radius) => {
      const above = (y - slope * x) / across;
      return above < radius ? { depth: radius - above, normal: [-slope / across, 1 / across, 0], height: slope * x, calm: false } : null;
    },
    reach: () => ({ near: 0, far: -10 }),
  };
  const { world } = made(surface);
  const ball = world.add({ radius: 0.5, bounce: 0 });
  // Put on the slope at x = 0, then rolling uphill at 6 units a second.
  ball.y = 0.5 * across;
  world.step(1 / 60);
  Object.assign(ball, { vx: 6 / across, vy: (6 * slope) / across });
  let landings = 0;
  let clear = 0;
  watch(world, 0.4, () => {
    if (ball.landed) landings++;
    clear = Math.max(clear, (ball.y - slope * ball.x) / across - ball.radius);
  });
  expect(ball.x).toBeGreaterThan(0.5);
  expect(landings).toBe(0);
  expect(clear).toBeLessThan(0.005);
});

test('there is room for so many bodies, and one taken out stays put', () => {
  const { world } = made(level());
  for (let i = 0; i < MOST_BODIES; i++) expect(world.add({ radius: 0.3 })).not.toBeNull();
  expect(MOST_BODIES).toBe(32);
  expect(world.add({ radius: 0.3 })).toBeNull();
  world.clear();
  const body = world.add({ radius: 0.5 });
  Object.assign(body, { y: 4, vx: 3, live: false });
  run(world, 1);
  expect([body.x, body.y, body.z]).toEqual([0, 4, 0]);
});

test('bodies are taken out and the world emptied', () => {
  const { world } = made(level());
  const a = world.add({ radius: 0.5 });
  const b = world.add({ radius: 0.5 });
  world.remove(a);
  expect(world.bodies).toEqual([b]);
  world.clear();
  expect(world.bodies).toEqual([]);
});

test('a body rolls the way it travels over the surface', () => {
  const { world } = made(level());
  const ball = world.add({ radius: 0.5, bounce: 0 });
  Object.assign(ball, { y: 0.5, vx: 2 });
  run(world, 0.5);
  expect(ball.x).toBeGreaterThan(0.5);
  // Rolling towards +x turns it about -z.
  const [x, y, z, w] = ball.q;
  expect(Math.hypot(x, y, z, w)).toBeCloseTo(1, 6);
  expect(z).toBeLessThan(-0.1);
  expect(Math.abs(x) + Math.abs(y)).toBeLessThan(1e-6);
});

test('the shade is a node over the bodies', () => {
  const { world } = made(level());
  world.add({ radius: 0.5 });
  const shade = world.shade(vec3(0, 0, 0));
  expect(shade.isNode).toBe(true);
});

test('a shade with no body is a ball of no size until it is placed, and the world steps with any number of them', () => {
  const { world } = made(level());
  const shade = world.shadow();
  expect(shade).toEqual({ x: 0, y: 0, z: 0, radius: 0 });
  expect(world.bodies.length).toBe(0);
  // More shades than the shade has room for, with every body there can be.
  const shades = Array.from({ length: MOST_BODIES + 4 }, () => Object.assign(world.shadow(), { x: 1, y: 2, z: 3, radius: 0.5 }));
  for (let n = 0; n < MOST_BODIES; n++) Object.assign(world.add({ radius: 0.3 }), { y: 3 + n });
  expect(() => run(world, 0.5)).not.toThrow();
  for (const one of [shade, ...shades]) world.unshadow(one);
  expect(() => run(world, 0.2)).not.toThrow();
  expect(world.shade(vec3(0, 0, 0)).isNode).toBe(true);
});

// The same rings, worked out from the uniforms the node reads.
const fromUniforms = (node, x, z) => {
  const found = new Set();
  node.traverse((n) => { if (n.isUniformNode && n.value?.isVector4) found.add(n.value); });
  let sum = 0;
  for (const ring of found) {
    if (ring.w === 0) continue;
    const d = Math.hypot(x - ring.x, z - ring.y);
    const off = d - ring.z * RING_SPEED;
    sum -= (Math.cos(off * 2.6) * Math.exp(-0.7 * off * off) * ring.w * Math.exp(-ring.z * RING_FADE)) / (d * 0.25 + 1);
  }
  return { sum, count: found.size };
};

test('ripples spread and die away, and the node reads what at reads', () => {
  const ripples = createRipples();
  const node = ripples.node(vec3(1, 0, 0).x, vec3(1, 0, 0).z);
  // Before anything lands there are none.
  expect(ripples.at(1, 0)).toBe(0);
  ripples.add(0, 0, 1);
  ripples.step(0.2);
  expect(ripples.at(1, 0)).not.toBe(0);
  expect(ripples.at(40, 0)).toBe(0);
  const read = fromUniforms(node, 1, 0);
  expect(read.count).toBe(6);
  expect(read.sum).toBeCloseTo(ripples.at(1, 0), 10);
  ripples.step(30);
  expect(ripples.at(1, 0)).toBe(0);
  expect(fromUniforms(node, 1, 0).sum).toBe(0);
});

test('the oldest ring makes way when all are in use', () => {
  const ripples = createRipples(2);
  ripples.add(0, 0, 1);
  ripples.step(1);
  ripples.add(100, 0, 1);
  ripples.step(0.1);
  ripples.add(200, 0, 1);
  // The first ring, at the origin, is gone; the other two are there.
  expect(ripples.at(5, 0)).toBe(0);
  expect(ripples.at(100, 0)).not.toBe(0);
  expect(ripples.at(200, 0)).not.toBe(0);
});

test('rings travel as the place says, and as the water\'s again when it says nothing', () => {
  const ripples = createRipples();
  const node = ripples.node(vec3(1, 0, 0).x, vec3(1, 0, 0).z);
  ripples.add(0, 0, 1);
  ripples.step(0.2);
  const water = ripples.at(1, 0);
  // A ring that travels five times as fast has passed where the water's still is.
  ripples.tune({ speed: RING_SPEED * 5 });
  expect(ripples.at(1, 0)).not.toBeCloseTo(water, 3);
  expect(ripples.at(RING_SPEED, 0)).not.toBe(0);
  // The node reads the same speed as the code.
  const speeds = new Set();
  node.traverse((n) => { if (n.isUniformNode && n.value === RING_SPEED * 5) speeds.add(n); });
  expect(speeds.size).toBe(1);
  ripples.tune();
  expect(ripples.at(1, 0)).toBe(water);
  expect(fromUniforms(node, 1, 0).sum).toBeCloseTo(water, 10);
});

test('solid ground that gives sends a ring from where a body lands, and other solid ground none', () => {
  const landing = (rules) => {
    const { world, ripples } = made(level(), rules);
    const ball = world.add({ radius: 0.5 });
    ball.y = 5;
    let ringed = false;
    watch(world, 3, () => { ringed ||= ripples.at(ball.x + 0.5, ball.z) !== 0; });
    return ringed;
  };
  expect(landing({ liquid: false, rings: { speed: 26, fade: 2.6 } })).toBe(true);
  expect(landing({ liquid: false })).toBe(false);
});

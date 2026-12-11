import { expect, test } from 'vitest';
import { OBJECTS, SETTINGS, allowed, decode, defaults, encode, fitted, inUse } from '../src/settings.js';
import { SLOTS } from '../src/looks/index.js';
import { Matrix4, MeshBasicNodeMaterial, PlaneGeometry, Quaternion, Vector3 } from 'three/webgpu';
import { dropper, laid } from '../src/looks/lib/object-kit.js';
import { duneAt } from '../src/looks/scene/dunes.js';
import { moonAt } from '../src/looks/scene/moon.js';
import { APRON, HELD, headOf, heldAt, offHead, onHead } from '../src/looks/scene/snare.js';
import { middleAt, trackAt } from '../src/looks/scene/motocross.js';
import { snowAt } from '../src/looks/scene/northpole.js';
import { hellAt, middleAt as riverAt, volcanoAt } from '../src/looks/scene/hellscape.js';
import { RING_FADE, RING_SPEED } from '../src/scene/ripples.js';

test('the registries', () => {
  expect(SLOTS.scene[0].name).toBe('none');
  expect(SLOTS.scene.map((e) => e.name)).toEqual(['none', 'sea', 'hills', 'dunes', 'vapor', 'moon', 'snare', 'motocross', 'northpole', 'hellscape', 'highway']);
  expect(OBJECTS).toEqual(['ducks', 'balls', 'cubes', 'torus', 'tubecube', 'cones', 'columns', 'palms', 'islands', 'trees', 'worms', 'teapots', 'prisms', 'busts', 'ships', 'landers', 'plectrums', 'drumkey', 'riders', 'baubles', 'presents', 'candycanes', 'firs', 'snowmen', 'sleigh', 'skulls', 'spires', 'ribs', 'notes', 'sparks']);
  // An object is a setting of its own name, so the names must not meet.
  const names = SETTINGS.map((s) => s.name);
  expect(new Set(names).size).toBe(names.length);
});
test('every name a scene lists is in the registry', () => {
  const lists = { shapes: 'shape', lines: 'line', backdrops: 'backdrop', filters: 'filter', objects: 'object' };
  for (const scene of SLOTS.scene) for (const [list, slot] of Object.entries(lists)) {
    for (const name of scene[list] ?? []) expect(SLOTS[slot].map((e) => e.name), `${scene.name} ${list}`).toContain(name);
  }
});
test('what a scene takes', () => {
  expect(allowed({ scene: 'none' }, 'shape')).toBeNull();
  expect(allowed({ scene: 'sea' }, 'line')).toEqual(['mercury', 'petrol']);
  // A scene takes every filter but those that need the ridge's lines on a plain ground, in
  // the order the setting offers them in; with no scene those are offered too, and a link
  // to one in a scene gets none.
  const filters = SETTINGS.find((s) => s.name === 'filter').choices;
  const lines = ['haze', 'plotarea', 'pressrun', 'teletext', 'tubes', 'vector', 'xerox'];
  expect(SLOTS.filter.filter((e) => e.scene === false).map((e) => e.name).sort()).toEqual(lines);
  for (const scene of SLOTS.scene.slice(1)) for (const name of ['filter', 'filter2']) {
    expect(allowed({ scene: scene.name }, name), scene.name).toEqual(filters.filter((n) => !lines.includes(n)));
  }
  expect(allowed({ scene: 'none' }, 'filter')).toBeNull();
  const lined = fitted({ ...defaults('immersive'), scene: 'sea', filter: 'vector', filter2: 'vhs' });
  expect([lined.filter, lined.filter2]).toEqual(['none', 'vhs']);
  const linked = decode('scene=hills&filter=tubes&filter2=thermal').values;
  expect([linked.filter ?? 'none', linked.filter2]).toEqual(['none', 'thermal']);
  expect(decode('filter=tubes').values.filter).toBe('tubes');
  // What a filter asks to be given as the ground of a scene is one of the kinds there are.
  for (const e of SLOTS.filter) expect([undefined, false, 'lit', 'highlights', 'ground'], e.name).toContain(e.scene);
  expect(allowed({ scene: 'sea' }, 'tint')).toBeNull();
  const sea = fitted({ ...defaults('immersive'), scene: 'sea', shape: 'galaxy', line: 'zap', backdrop: 'studio' });
  expect([sea.shape, sea.line, sea.backdrop]).toEqual(['flat', 'mercury', 'plain']);
  const kept = fitted({ ...defaults('immersive'), scene: 'sea', line: 'petrol', backdrop: 'dusk' });
  expect([kept.line, kept.backdrop]).toEqual(['petrol', 'dusk']);
  expect(fitted({ ...defaults(), shape: 'galaxy' }).shape).toBe('galaxy');
  expect(allowed({ scene: 'hills' }, 'line')).toEqual(['turf']);
  const hills = fitted({ ...defaults('bathtime'), scene: 'hills' });
  expect([hills.shape, hills.line, hills.backdrop]).toEqual(['flat', 'turf', 'dusk']);
  expect(allowed({ scene: 'dunes' }, 'line')).toEqual(['sand']);
  const dunes = fitted({ ...defaults('bliss'), scene: 'dunes' });
  expect([dunes.shape, dunes.line, dunes.backdrop]).toEqual(['flat', 'sand', 'summer']);
  expect(allowed({ scene: 'vapor' }, 'line')).toEqual(['tiles']);
  const vapor = fitted({ ...defaults('immersive'), scene: 'vapor', shape: 'galaxy', line: 'zap', backdrop: 'studio' });
  expect([vapor.shape, vapor.line, vapor.backdrop]).toEqual(['flat', 'tiles', 'retrosun']);
  expect(allowed({ scene: 'moon' }, 'line')).toEqual(['dust']);
  const moon = fitted({ ...defaults('immersive'), scene: 'moon', shape: 'galaxy', line: 'zap', backdrop: 'studio' });
  expect([moon.shape, moon.line, moon.backdrop]).toEqual(['flat', 'dust', 'earthrise']);
  expect(allowed({ scene: 'snare' }, 'line')).toEqual(['skin']);
  const snare = fitted({ ...defaults('immersive'), scene: 'snare', shape: 'galaxy', line: 'zap', backdrop: 'studio' });
  expect([snare.shape, snare.line, snare.backdrop]).toEqual(['flat', 'skin', 'plain']);
});
test('what is in use', () => {
  const base = defaults('immersive');
  expect(inUse({ ...base, scene: 'none' }, 'ducks')).toBe(false);
  // Sparks are for the ridge on its own, and no scene takes them; what stands or floats
  // in a scene needs one.
  expect(inUse({ ...base, scene: 'none' }, 'sparks')).toBe(true);
  expect(inUse({ ...base, scene: 'sea', shape: 'flat' }, 'sparks')).toBe(false);
  expect(inUse({ ...base, scene: 'hills', shape: 'flat' }, 'sparks')).toBe(false);
  expect(inUse({ ...base, scene: 'none' }, 'torus')).toBe(false);
  expect(inUse({ ...base, scene: 'sea', shape: 'flat' }, 'torus')).toBe(true);
  // Each scene has scenery of its own.
  expect(inUse({ ...base, scene: 'hills', shape: 'flat' }, 'trees')).toBe(true);
  expect(inUse({ ...base, scene: 'sea', shape: 'flat' }, 'trees')).toBe(false);
  expect(inUse({ ...base, scene: 'dunes', shape: 'flat' }, 'worms')).toBe(true);
  expect(inUse({ ...base, scene: 'hills', shape: 'flat' }, 'worms')).toBe(false);
  expect(inUse({ ...base, scene: 'dunes', shape: 'flat' }, 'trees')).toBe(false);
  for (const name of ['teapots', 'prisms', 'busts']) {
    expect(inUse({ ...base, scene: 'vapor', shape: 'flat' }, name)).toBe(true);
    expect(inUse({ ...base, scene: 'sea', shape: 'flat' }, name)).toBe(false);
  }
  for (const name of ['ships', 'landers']) {
    expect(inUse({ ...base, scene: 'moon', shape: 'flat' }, name)).toBe(true);
    expect(inUse({ ...base, scene: 'hills', shape: 'flat' }, name)).toBe(false);
  }
  for (const name of ['plectrums', 'drumkey']) {
    expect(inUse({ ...base, scene: 'snare', shape: 'flat' }, name)).toBe(true);
    expect(inUse({ ...base, scene: 'moon', shape: 'flat' }, name)).toBe(false);
  }
  expect(inUse({ ...base, scene: 'hills', shape: 'flat' }, 'ducks')).toBe(false);
  expect(inUse({ ...base, scene: 'none' }, 'backdrop')).toBe(true);
  expect(inUse({ ...base, scene: 'sea', shape: 'flat' }, 'backdrop')).toBe(true);
});
test('the things in bathtime are in use on the flat ridge, and not on a shape with no faces', () => {
  expect(inUse({ ...defaults('bathtime') }, 'ducks')).toBe(true);
  expect(inUse({ ...defaults('bathtime') }, 'balls')).toBe(true);
  expect(inUse({ ...defaults('bathtime'), shape: 'galaxy' }, 'ducks')).toBe(false);
});
test('links', () => {
  expect(decode('scene=sea&shape=galaxy&line=zap&ducks=5').values).toEqual({ scene: 'sea', ducks: 5 });
  expect(decode('scene=nonsense&ducks=99').values).toEqual({ ducks: 8 });
  expect(decode('shape=galaxy&ducks=3').values).toEqual({ shape: 'galaxy', ducks: 3 });
  expect(encode({ ...defaults(), scene: 'sea', ducks: 5 })).toBe('scene=sea&ducks=5');
});

// A stand-in for what an object entry is handed: a level surface 16 wide, and the sound's
// signals, which the test moves by hand.
const handed = () => ({
  signals: { peakAt: { value: 0.5 }, beat: { value: 0 } },
  ridge: { WIDTH: 16, wide: { value: 1 } },
  surface: { reach: () => ({ near: 1.5, far: -19 }), heightOn: () => 0 },
  rules: { ground: 0 },
});
const bodyOf = () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, q: [0, 0, 0, 1], live: true, sunk: false });
const run = (frame, seconds, dt = 0.05) => {
  for (let t = 0; t < seconds - 1e-9; t += dt) frame({ dt });
};

test('the dropper drops one thing at a time, on a beat or after a while without one', () => {
  const o = handed();
  const items = [{ body: bodyOf() }, { body: bodyOf() }, { body: bodyOf() }];
  const frame = dropper(o, items);
  // Everything waits to be dropped, frozen out of the world.
  expect(items.every((item) => item.body.sunk && item.shown === 0)).toBe(true);
  run(frame, 2.3);
  expect(items.filter((item) => !item.body.sunk)).toHaveLength(0);
  run(frame, 0.2);
  const dropped = items.filter((item) => !item.body.sunk);
  expect(dropped).toHaveLength(1);
  expect(dropped[0].body.y).toBeGreaterThanOrEqual(9);
  expect(dropped[0].body.z).toBeLessThan(1.5);
  expect(dropped[0].body.z).toBeGreaterThan(-19);
  // A beat drops the next, but never sooner than the gap after the last.
  o.signals.beat.value = 1;
  run(frame, 0.5);
  expect(items.filter((item) => !item.body.sunk)).toHaveLength(1);
  run(frame, 0.2);
  expect(items.filter((item) => !item.body.sunk)).toHaveLength(2);
  frame({ dt: 0.05 });
  expect(items.every((item) => item.shown === (item.body.sunk ? 0 : 1))).toBe(true);
});

test('the dropper drops where the scene says, if it says', () => {
  const o = { ...handed(), rules: { ground: 0, drop: { from: 0.1, depth: 0.1 } } };
  const items = Array.from({ length: 8 }, () => ({ body: bodyOf() }));
  const frame = dropper(o, items, { every: 0.5, gap: 0.1 });
  run(frame, 6);
  const dropped = items.filter((item) => !item.body.sunk);
  expect(dropped.length).toBeGreaterThan(4);
  // The stand-in's ridge runs from 1.5 back to -19.
  for (const { body } of dropped) {
    expect(body.z).toBeLessThanOrEqual(1.5 - 20.5 * 0.1);
    expect(body.z).toBeGreaterThanOrEqual(1.5 - 20.5 * 0.2);
  }
});

test('the dropper sends back up what is lost, and shrinks out what has rested longest', () => {
  const o = handed();
  const items = [{ body: bodyOf() }, { body: bodyOf() }];
  const frame = dropper(o, items, { every: 1, gap: 0.5, stay: 3 });
  run(frame, 2.2);
  expect(items.every((item) => !item.body.sunk)).toBe(true);
  // Lost below the ground, or gone under the liquid: it waits to be dropped again.
  items[0].body.y = -10;
  frame({ dt: 0.05 });
  expect(items[0].body.sunk).toBe(true);
  run(frame, 1);
  expect(items[0].body.sunk).toBe(false);
  // Both come to rest; once one has rested for long enough, the next drop with nothing
  // waiting shrinks it out of the scene, and it waits its turn again.
  for (const item of items) item.body.y = 0.5;
  let waited = 0;
  let leaving = [];
  while (!leaving.length && waited < 5) {
    frame({ dt: 0.05 });
    waited += 0.05;
    leaving = items.filter((item) => item.shown < 1 && !item.body.sunk);
  }
  // The second has been down since before the first came back up, so it has rested longer.
  expect(leaving).toEqual([items[1]]);
  expect(waited).toBeGreaterThan(1.5);
  run(frame, 0.45);
  expect(items[1].body.sunk).toBe(true);
  expect(items[1].shown).toBe(0);
});

test('the dropper shrinks out what has strayed to the back or the side, where the scene says', () => {
  const o = { ...handed(), surface: { reach: () => ({ near: 0, far: -20, left: -8, right: 8 }), heightOn: () => 0 }, rules: { ground: 0, drop: { from: 0.1, depth: 0.1 }, strays: { back: 0.5, side: 0.75, after: 2 } } };
  const items = [{ body: bodyOf() }, { body: bodyOf() }, { body: bodyOf() }];
  const frame = dropper(o, items, { every: 1, gap: 0.5, stay: 60 });
  run(frame, 3.2);
  expect(items.every((item) => !item.body.sunk)).toBe(true);
  // All three keep moving, so none is at rest: one in among the peaks, one carried to the
  // back and one thrown out to the side.
  const hold = () => {
    Object.assign(items[0].body, { x: 0, y: 0.5, z: -4, vx: 5 });
    Object.assign(items[1].body, { x: 0, y: 0.5, z: -15, vx: 5 });
    Object.assign(items[2].body, { x: 7, y: 0.5, z: -4, vx: 5 });
  };
  const left = new Set();
  for (let t = 0; t < 8; t += 0.05) {
    hold();
    frame({ dt: 0.05 });
    // Not before it has strayed for long enough.
    if (t < 1.9) expect(items.every((item) => item.shown === 1)).toBe(true);
    for (const item of items) if (item.shown < 1) left.add(item);
  }
  expect(left.has(items[0])).toBe(false);
  expect(left.has(items[1])).toBe(true);
  expect(left.has(items[2])).toBe(true);
});

test('the dropper shrinks out what has fallen off the edge, where the scene says, before it is lost', () => {
  const o = { ...handed(), rules: { ground: 0, strays: { back: 2, side: 2, after: 2, below: 2.5 }, lost: 30 } };
  const items = [{ body: bodyOf() }, { body: bodyOf() }];
  const frame = dropper(o, items, { every: 1, gap: 0.5, stay: 60 });
  run(frame, 2.2);
  expect(items.every((item) => !item.body.sunk)).toBe(true);
  // One is on the ground, the other has gone over the edge and is falling: further down
  // than the ordinary depth at which a thing is lost, but not than this scene's.
  Object.assign(items[0].body, { y: 0.5 });
  Object.assign(items[1].body, { y: -12 });
  frame({ dt: 0.05 });
  expect(items[1].body.sunk).toBe(false);
  expect(items[1].shown).toBeLessThan(1);
  expect(items[0].shown).toBe(1);
  // Shrunk to nothing, it waits to be dropped again.
  for (let t = 0; t < 1 && !items[1].body.sunk; t += 0.05) {
    items[1].body.y = -12;
    frame({ dt: 0.05 });
  }
  expect(items[1].body.sunk).toBe(true);
  // What falls further than the scene allows is lost at once.
  items[0].body.y = -31;
  frame({ dt: 0.05 });
  expect(items[0].body.sunk).toBe(true);
});

test('a flat thing tumbles in the air and lies down on the slope it lands on', () => {
  // The surface slopes one way everywhere, and is touched from within reach of a height of 0.
  const slope = new Vector3(0.6, 0.8, 0);
  const material = new MeshBasicNodeMaterial();
  let body = null;
  const o = {
    ...handed(),
    world: { add: () => (body = bodyOf()), remove: () => {} },
    surface: { reach: () => ({ near: 1.5, far: -19 }), heightOn: () => 0, touch: ([, y], within) => (y < within ? { normal: slope.toArray() } : null) },
  };
  const thing = laid(o, new PlaneGeometry(1, 1), { material, plain: material }, [4], { radiusOf: (size) => size * 0.25, thick: 0.1 });
  thing.setCount(1);
  // Once it has been dropped, it is held where the test wants it.
  for (let t = 0; t < 6 && body.sunk; t += 0.05) thing.frame({ dt: 0.05 });
  expect(body.sunk).toBe(false);
  const turned = new Quaternion().setFromAxisAngle(new Vector3(1, 0, 0), 1.2);
  const drawn = (y) => {
    for (let t = 0; t < 2; t += 0.05) {
      Object.assign(body, { x: 2, y, z: -5, vx: 0, vy: 0, vz: 0, q: turned.toArray() });
      thing.frame({ dt: 0.05 });
    }
    const [at, turn, size] = [new Vector3(), new Quaternion(), new Vector3()];
    const matrix = new Matrix4();
    thing.object.getMatrixAt(0, matrix);
    matrix.decompose(at, turn, size);
    return { at, up: new Vector3(0, 1, 0).applyQuaternion(turn), size: size.x };
  };
  // In the air it is drawn where its ball is, turned as its ball is.
  const aloft = drawn(30);
  expect(aloft.size).toBeCloseTo(4, 5);
  expect(aloft.at.distanceTo(new Vector3(2, 30, -5))).toBeLessThan(1e-5);
  expect(aloft.up.dot(new Vector3(0, 1, 0).applyQuaternion(turned))).toBeCloseTo(1, 5);
  // Down on the surface it lies along the slope, set down from its ball's middle by the
  // ball's radius less half its own thickness.
  const down = drawn(1);
  expect(down.up.dot(slope)).toBeCloseTo(1, 4);
  const sunk = 1 - (4 * 0.1) / 2;
  expect(down.at.x).toBeCloseTo(2 - slope.x * sunk, 3);
  expect(down.at.y).toBeCloseTo(1 - slope.y * sunk, 3);
  thing.dispose();
});

test('the dropper leaves alone what is not shown', () => {
  const items = [{ body: bodyOf() }];
  const frame = dropper(handed(), items);
  items[0].body.live = false;
  run(frame, 5);
  expect(items[0].body.sunk).toBe(true);
  expect(items[0].shown).toBe(0);
});

test('the hills draw what lies on the lawn to a place inside the ridge, the sea draws nothing', () => {
  const reach = { left: -8, right: 8, near: 2, far: -70 };
  const hills = SLOTS.scene.find((e) => e.name === 'hills');
  const to = hills.rules.pull(reach);
  expect(to.x).toBe(0);
  expect(to.z).toBeLessThan(0);
  expect(to.z).toBeGreaterThan(reach.far / 2);
  expect(to.by).toBeGreaterThan(0);
  expect(to.within).toBeGreaterThan(0);
  // And things are dropped over the ridge's front, nearer than the sea drops them.
  expect(hills.rules.drop.from + hills.rules.drop.depth).toBeLessThan(0.3);
  expect(SLOTS.scene.find((e) => e.name === 'sea').rules.pull).toBeUndefined();
});

test('the dunes are level where the ridge stands and rise beyond it, and keep the land\'s rules', () => {
  const dunes = SLOTS.scene.find((e) => e.name === 'dunes');
  for (const [x, z] of [[0, 0], [0, -150], [-20, -70], [20, 10]]) expect(duneAt(x, z)).toBe(dunes.rules.ground);
  expect(duneAt(-250, -300)).toBeGreaterThan(20);
  for (const [x, z] of [[4000, -4000], [-900, 60], [35, -400]]) {
    expect(Number.isFinite(duneAt(x, z))).toBe(true);
    expect(duneAt(x, z)).toBeGreaterThanOrEqual(dunes.rules.ground);
  }
  expect(dunes.rules.liquid).toBe(false);
  expect(dunes.rules.pull({ left: -8, right: 8, near: 2, far: -70 }).by).toBeGreaterThan(0);
});

test('the moon is level where the ridge stands, and things weigh less there than on the other lands', () => {
  const moon = SLOTS.scene.find((e) => e.name === 'moon');
  const hills = SLOTS.scene.find((e) => e.name === 'hills');
  for (const [x, z] of [[0, 0], [0, -150], [-20, -70], [20, 10]]) expect(moonAt(x, z)).toBe(moon.rules.ground);
  // Beyond the plain the ground both rises and falls: there are craters in it.
  const heights = [];
  for (let x = -1500; x <= 1500; x += 50) for (let z = -1500; z <= 600; z += 50) heights.push(moonAt(x, z));
  expect(Math.max(...heights)).toBeGreaterThan(40);
  expect(Math.min(...heights)).toBeLessThan(-10);
  expect(heights.every(Number.isFinite)).toBe(true);
  expect(moon.rules.liquid).toBe(false);
  expect(moon.rules.gravity).toBeLessThan(hills.rules.gravity / 2);
  // The pull that draws things back in is as much weaker as they are lighter.
  const reach = { left: -8, right: 8, near: 2, far: -70 };
  expect(moon.rules.pull(reach).by / hills.rules.pull(reach).by).toBeCloseTo(moon.rules.gravity / hills.rules.gravity, 5);
  expect(moon.rules.pull(reach).aloft).toBe(true);
  expect(moon.objects).toEqual(expect.arrayContaining(['balls', 'ships', 'landers']));
});

test('the floor of vapor is solid and level, and keeps the land\'s rules', () => {
  const vapor = SLOTS.scene.find((e) => e.name === 'vapor');
  expect(vapor.rules.liquid).toBe(false);
  expect(vapor.rules.ground).toBe(0);
  expect(vapor.rules.pull({ left: -8, right: 8, near: 2, far: -70 }).by).toBeGreaterThan(0);
  // The pull reaches what is in the air, and what strays to the back or the side is dropped again.
  expect(vapor.rules.pull({ left: -8, right: 8, near: 2, far: -70 }).aloft).toBe(true);
  expect(vapor.rules.strays).toMatchObject({ back: expect.any(Number), side: expect.any(Number), after: expect.any(Number) });
  expect(vapor.objects).toEqual(expect.arrayContaining(['balls', 'teapots', 'prisms', 'busts']));
});

test('the snare\'s head is as wide as the ridge is deep, and things fall off it', () => {
  const snare = SLOTS.scene.find((e) => e.name === 'snare');
  // The head reaches from the front of the apron to the furthest row, or from the nearest
  // row where the rows flow towards the camera and there is no apron.
  expect(headOf({ rows: 201, spacing: 0.2, away: true, lead: 6.4, apron: 0 })).toEqual({ z: -20, radius: 20 });
  expect(headOf({ rows: 201, spacing: 0.2, away: true, lead: 6.4, apron: 10 })).toEqual({ z: -19, radius: 21 });
  expect(headOf({ rows: 201, spacing: 0.2, away: true, lead: 6.4 })).toEqual(headOf({ rows: 201, spacing: 0.2, away: true, lead: 6.4, apron: APRON }));
  expect(headOf({ rows: 201, spacing: 0.2, away: false, lead: 6.4 }).z).toBeCloseTo(6.4 - 20, 9);
  expect(headOf({ rows: 201, spacing: 0.2, away: false, lead: 6.4 }).radius).toBeCloseTo(20, 9);
  expect(headOf({ rows: 1, spacing: 0.2, away: true, lead: 6.4 }).radius).toBeGreaterThan(0);
  expect(snare.rules.rim({ rows: 101, spacing: 0.5, away: true, lead: 6.4, apron: 0, width: 32 })).toMatchObject({ x: 0, z: -25, radius: 25 });
  // Solid and springy: rings travel through it faster than through water and die sooner.
  expect(snare.rules.liquid).toBe(false);
  expect(snare.rules.rings.speed).toBeGreaterThan(RING_SPEED);
  expect(snare.rules.rings.fade).toBeGreaterThan(RING_FADE);
  // No walls: what goes over the edge is taken away below it, long before it is lost.
  expect(snare.rules.bounds).toBeUndefined();
  expect(snare.rules.strays.below).toBeGreaterThan(0);
  expect(snare.rules.lost).toBeGreaterThan(snare.rules.strays.below);
  expect(snare.rules.pull({ left: -8, right: 8, near: 0, far: -40 })).toMatchObject({ x: 0, z: -20, aloft: true });
  expect(snare.objects).toEqual(expect.arrayContaining(['plectrums', 'drumkey', 'balls']));
});

test('the snare\'s rows are bent to its hoop, the live row standing at full height along it', () => {
  // Each edge of the square lies on the rim, its middle lines stay straight, and the two
  // ways undo each other.
  for (const a of [-1, -0.4, 0, 0.7, 1]) {
    for (const edge of [-1, 1]) {
      expect(Math.hypot(...onHead(a, edge))).toBeCloseTo(1, 10);
      expect(Math.hypot(...onHead(edge, a))).toBeCloseTo(1, 10);
    }
    expect(onHead(a, 0)).toEqual([a, 0]);
    expect(onHead(0, a)).toEqual([0, a]);
    for (const d of [-0.9, -0.2, 0.5, 1]) {
      const [back, deep] = offHead(...onHead(a, d));
      expect(back).toBeCloseTo(a, 6);
      expect(deep).toBeCloseTo(d, 6);
    }
  }
  // Flowing away the live row is at the front: it and the rows after it keep all their
  // height, the oldest none. Flowing towards, every row is live, and the skin is held
  // down only along the hoop. A row's ends lie level.
  expect(heldAt(0, 1, true)).toBe(1);
  expect(heldAt(0, 0.5, true)).toBe(1);
  expect(heldAt(0, -1, true)).toBe(0);
  expect(heldAt(0, -1, false)).toBe(0);
  expect(heldAt(0, 1, false)).toBe(0);
  expect(heldAt(0, HELD.ends, false)).toBe(1);
  expect(heldAt(0, -HELD.ends, false)).toBe(1);
  expect(heldAt(HELD.ends, 1, true)).toBe(1);
  expect(heldAt(1, 1, true)).toBe(0);
  expect(heldAt(-1, 1, true)).toBe(0);

  // The scene's rules say the same to the ridge's surface, in the world.
  const snare = SLOTS.scene.find((e) => e.name === 'snare');
  const rim = snare.rules.rim({ rows: 101, spacing: 0.5, away: true, lead: 6.4, apron: 0, width: 32 });
  // The live row's middle is at the front of the head, and its ends are on the rim.
  expect(rim.lay(0, 0)).toEqual([0, 0]);
  const [x, z] = rim.lay(16, 0);
  expect(Math.hypot(x, z + 25)).toBeCloseTo(25, 8);
  expect(x).toBeCloseTo(25 * Math.SQRT1_2, 8);
  // The row across the middle is straight, from rim to rim.
  const [mx, mz] = rim.lay(-16, -25);
  expect(mx).toBeCloseTo(-25, 8);
  expect(mz).toBeCloseTo(-25, 8);
  const [fx, fz] = rim.from(...rim.lay(5, -9));
  expect(fx).toBeCloseTo(5, 6);
  expect(fz).toBeCloseTo(-9, 6);
  expect(rim.keep(0.5, 0)).toBe(1);
  expect(rim.keep(0.5, -50)).toBe(0);
  expect(rim.keep(1, 0)).toBe(0);
});


test('the motocross track is level where the ridge stands, fenced in by banks, and winds on over jumps', () => {
  const track = SLOTS.scene.find((e) => e.name === 'motocross');
  expect(allowed({ scene: 'motocross' }, 'line')).toEqual(['dirt']);
  const put = fitted({ ...defaults('bathtime'), scene: 'motocross' });
  expect([put.shape, put.line, put.backdrop]).toEqual(['flat', 'dirt', 'dusk']);
  expect(track.objects[0]).toBe('riders');
  expect(inUse({ ...defaults('immersive'), scene: 'motocross', shape: 'flat' }, 'riders')).toBe(true);
  expect(inUse({ ...defaults('immersive'), scene: 'dunes', shape: 'flat' }, 'riders')).toBe(false);
  // Level between the fences, wherever the ridge can reach and in front of it.
  for (const [x, z] of [[0, 0], [0, -150], [-18, -70], [18, 10], [0, 120]]) expect(trackAt(x, z)).toBe(track.rules.ground);
  // The banks rise outside them, and the land is never below the track.
  expect(trackAt(45, -40)).toBeGreaterThan(track.rules.ground + 3);
  expect(trackAt(-45, -40)).toBeGreaterThan(track.rules.ground + 3);
  for (let x = -900; x <= 900; x += 90) for (let z = -1200; z <= 300; z += 75) expect(trackAt(x, z)).toBeGreaterThanOrEqual(track.rules.ground);
  // Straight where the ridge can be, then winding, with jumps along its middle line.
  for (const z of [200, 0, -150, -190]) expect(middleAt(z)).toBe(0);
  expect(Math.abs(middleAt(-400))).toBeGreaterThan(20);
  expect(trackAt(middleAt(-292), -292)).toBeCloseTo(track.rules.ground + 8, 5);
  expect(trackAt(middleAt(-292) + 12, -292)).toBeCloseTo(track.rules.ground + 8, 5);
  expect(trackAt(middleAt(-350), -350)).toBe(track.rules.ground);
  // What is dropped there is kept in by the land's walls, inside the fences.
  const walls = track.rules.bounds({ left: -16, right: 16, near: 2, far: -70 });
  expect(walls.minX).toBeGreaterThan(-19);
  expect(walls.maxX).toBeLessThan(19);
  expect(track.rules.liquid).toBe(false);
});

test('the north pole is level where the ridge stands, with banks and mountains round it, and takes its own things', () => {
  const pole = SLOTS.scene.find((e) => e.name === 'northpole');
  expect(allowed({ scene: 'northpole' }, 'line')).toEqual(['snow']);
  const put = fitted({ ...defaults('bathtime'), scene: 'northpole' });
  expect([put.shape, put.line, put.backdrop]).toEqual(['flat', 'snow', 'dusk']);
  const lit = fitted({ ...defaults('immersive'), scene: 'northpole', backdrop: 'studio' });
  expect(lit.backdrop).toBe('aurora');
  for (const name of ['baubles', 'presents', 'candycanes', 'firs', 'snowmen', 'sleigh']) {
    expect(inUse({ ...defaults('immersive'), scene: 'northpole', shape: 'flat' }, name)).toBe(true);
    expect(inUse({ ...defaults('immersive'), scene: 'hills', shape: 'flat' }, name)).toBe(false);
  }
  // Level wherever the ridge can reach and in front of it.
  for (const [x, z] of [[0, 0], [0, -150], [-20, -70], [20, 10]]) expect(snowAt(x, z)).toBe(pole.rules.ground);
  // The land is never below the field, and the mountains stand far higher than the banks.
  for (let x = -1500; x <= 1500; x += 100) for (let z = -1700; z <= 900; z += 100) expect(snowAt(x, z)).toBeGreaterThanOrEqual(pole.rules.ground);
  expect(snowAt(130, -1380)).toBeGreaterThan(150);
  expect(snowAt(-190, -300)).toBeLessThan(40);
  // What stands in the snow by hand stands outside the walls that keep dropped things in.
  const walls = pole.rules.bounds({ left: -16, right: 16, near: 2, far: -70 });
  expect(walls.maxX).toBeLessThan(19);
  expect(pole.rules.liquid).toBe(false);
  expect(pole.rules.gravity).toBe(SLOTS.scene.find((e) => e.name === 'hills').rules.gravity);
});

test('the hellscape is level along its river, with cliffs beside it, a volcano behind, and takes its own things', () => {
  const hell = SLOTS.scene.find((e) => e.name === 'hellscape');
  expect(allowed({ scene: 'hellscape' }, 'line')).toEqual(['lava']);
  const put = fitted({ ...defaults('bathtime'), scene: 'hellscape' });
  expect([put.shape, put.line, put.backdrop]).toEqual(['flat', 'lava', 'dusk']);
  const lit = fitted({ ...defaults('immersive'), scene: 'hellscape', backdrop: 'studio' });
  expect(lit.backdrop).toBe('cinders');
  for (const name of ['skulls', 'spires', 'ribs']) {
    expect(inUse({ ...defaults('immersive'), scene: 'hellscape', shape: 'flat' }, name)).toBe(true);
    expect(inUse({ ...defaults('immersive'), scene: 'hills', shape: 'flat' }, name)).toBe(false);
  }
  // The river runs straight where the ridge stands, and is level wherever it can reach.
  for (const z of [30, 0, -70, -150]) expect(riverAt(z)).toBe(0);
  for (const [x, z] of [[0, 0], [0, -150], [-20, -70], [20, 10]]) expect(hellAt(x, z)).toBe(hell.rules.ground);
  // Cliffs stand either side of it, and the land is never below it.
  expect(hellAt(-30, -60)).toBeGreaterThan(hell.rules.ground + 5);
  expect(hellAt(30, -60)).toBeGreaterThan(hell.rules.ground + 5);
  for (let x = -1500; x <= 1500; x += 100) for (let z = -1700; z <= 900; z += 100) expect(hellAt(x, z)).toBeGreaterThanOrEqual(hell.rules.ground);
  // The volcano's crater is lower than its rim, and its foot sinks under the land.
  expect(volcanoAt(0, 0)).toBeLessThan(volcanoAt(30, 0));
  expect(volcanoAt(400, 1)).toBeLessThan(hell.rules.ground);
  // What stands beside the river by hand stands outside the walls that keep dropped things in.
  const walls = hell.rules.bounds({ left: -16, right: 16, near: 2, far: -70 });
  expect(walls.maxX).toBeLessThan(19);
  expect(hell.rules.liquid).toBe(false);
  expect(hell.rules.gravity).toBe(SLOTS.scene.find((e) => e.name === 'hills').rules.gravity);
});

test('the highway takes its string and its gems, and nothing that needs ground', () => {
  const highway = SLOTS.scene.find((e) => e.name === 'highway');
  expect(allowed({ scene: 'highway' }, 'line')).toEqual(['string']);
  expect(allowed({ scene: 'highway' }, 'shape')).toEqual(['flat']);
  expect(highway.objects).toEqual(['notes']);
  expect(highway.rules).toBeUndefined();
  expect(inUse({ ...defaults('immersive'), scene: 'highway', shape: 'flat' }, 'notes')).toBe(true);
  expect(inUse({ ...defaults('immersive'), scene: 'highway', shape: 'flat' }, 'balls')).toBe(false);
  // No other scene takes the gems.
  for (const scene of SLOTS.scene) if (scene.name !== 'highway') expect(scene.objects ?? []).not.toContain('notes');
});

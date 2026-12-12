// Headless unit tests for the remake engine's session isolation (track/car switching, restarts, replays).
// The engine is written against browser globals (THREE, document, localStorage); here they are mocked just
// enough to load math.js, physics.js, trackscene.js, assets-shape parts, world.js and game.js and drive them.
//
//   node stunts/tools/remake-test.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = n => fs.readFileSync(path.join(ROOT, n), 'utf8');

// ---- minimal THREE mock: every object the engine creates or calls ------------------------------------
let gid = 1;
class Vec3Like {
  constructor(x = 0, y = 0, z = 0) { this.x = x; this.y = y; this.z = z; this.isVector3 = true; }
  set(x, y, z) { this.x = x; this.y = y; this.z = z; return this; }
  copy(v) { this.x = v.x; this.y = v.y; this.z = v.z; return this; }
  clone() { return new Vec3Like(this.x, this.y, this.z); }
  add(v) { this.x += v.x; this.y += v.y; this.z += v.z; return this; }
  sub(v) { this.x -= v.x; this.y -= v.y; this.z -= v.z; return this; }
  multiplyScalar(s) { this.x *= s; this.y *= s; this.z *= s; return this; }
  setScalar(s) { return this.set(s, s, s); }
  addScaledVector(v, s) { this.x += v.x * s; this.y += v.y * s; this.z += v.z * s; return this; }
  distanceTo(v) { return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z); }
  distanceToSquared(v) { const d = this.distanceTo(v); return d * d; }
  length() { return Math.hypot(this.x, this.y, this.z); }
  applyMatrix4() { return this; } applyQuaternion() { return this; } project() { return this; }
  lookAt() { return this; } normalize() { const l = this.length() || 1; this.x /= l; this.y /= l; this.z /= l; return this; }
}
class Obj3D {
  constructor() { this.id = gid++; this.children = []; this.userData = {}; this.position = new Vec3Like(); this.rotation = { x: 0, y: 0, z: 0 }; this.quaternion = { set() {} }; this.scale = new Vec3Like(1, 1, 1); this.visible = true; this.matrixWorld = { elements: new Array(16).fill(0) }; this.layers = { enable() {}, mask: 1 }; }
  add(...cs) { for (const c of cs) { c.parent = this; this.children.push(c); } return this; }
  remove(c) { const i = this.children.indexOf(c); if (i >= 0) this.children.splice(i, 1); c.parent = null; }
  traverse(fn) { fn(this); for (const c of [...this.children]) c.traverse(fn); }
  updateMatrixWorld() {}
}
class BufferAttribute { constructor(array, itemSize) { this.array = array; this.itemSize = itemSize; this.version = 0; } }
class BufferGeometry {
  constructor() { this.attributes = {}; this.groups = []; this.boundingSphere = null; this.boundingBox = null; }
  setAttribute(n, a) { this.attributes[n] = a; return this; }
  getAttribute(n) { return this.attributes[n]; }
  addGroup(s, c, m) { this.groups.push({ start: s, count: c, materialIndex: m }); }
  clearGroups() { this.groups.length = 0; }
  computeVertexNormals() {} computeBoundingSphere() { this.boundingSphere = { center: new Vec3Like(), radius: 1 }; }
  dispose() { disposed.geometries.add(this); }
}
class Texture { constructor() { this.isTexture = true; } dispose() { disposed.textures.add(this); } }
class CanvasTexture extends Texture {}
class Material {
  constructor(o = {}) { Object.assign(this, o); this.id = gid++; }
  dispose() { disposed.materials.add(this); }
}
class MeshBasicMaterial extends Material {}
class MeshLambertMaterial extends Material {}
class LineBasicMaterial extends Material {}
class MeshPhysicalMaterial extends Material {}
class MeshDepthMaterial extends Material {}
class ShaderMaterial extends Material {}
class ShadowMaterial extends Material {}
class Mesh extends Obj3D {
  constructor(geo, mat) { super(); this.isMesh = true; this.geometry = geo; this.material = mat; this.castShadow = false; this.receiveShadow = false; this.frustumCulled = true; }
}
class LineSegments extends Mesh { constructor(geo, mat) { super(geo, mat); this.isLine = true; } }
class Group extends Obj3D { constructor() { super(); this.isGroup = true; } }
class Light extends Obj3D { constructor() { super(); this.isLight = true; this.shadow = { camera: { left: 0, right: 0, top: 0, bottom: 0, near: 0, far: 0, updateProjectionMatrix() {} }, mapSize: { set() {}, setScalar() {} }, bias: 0, normalBias: 0, autoUpdate: false, needsUpdate: false }; this.target = new Obj3D(); } }
class HemisphereLight extends Light {}
class DirectionalLight extends Light {}
class Scene extends Group {}
class Color { constructor(r = 0, g = 0, b = 0) { this.r = r; this.g = g; this.b = b; } set(r, g, b) { this.r = r; this.g = g; this.b = b; return this; } copy(c) { return this.set(c.r, c.g, c.b); } clone() { return new Color(this.r, this.g, this.b); } lerp() { return this; } multiplyScalar() { return this; } convertSRGBToLinear() { return this; } convertLinearToSRGB() { return this; } }
class PlaneGeometry extends BufferGeometry { constructor() { super(); } }
class CircleGeometry extends BufferGeometry { constructor() { super(); } rotateX() { return this; } }
class CylinderGeometry extends BufferGeometry { constructor() { super(); } }
class SphereGeometry extends BufferGeometry { constructor() { super(); } }
class ShapeGeometry extends BufferGeometry { constructor() { super(); } rotateX() { return this; } }
class Shape { constructor() { this.holes = []; } }
class Path {}
class Fog { constructor() {} }
class Camera extends Obj3D { constructor() { super(); this.projectionMatrix = { set() {}, elements: [] }; this.projectionMatrixInverse = { copy() { return this; }, invert() { return this; } }; this.far = 0; this.near = 0; this.matrixWorldInverse = new Obj3D(); } }
class PerspectiveCamera extends Camera { constructor() { super(); this.fov = 55; } updateProjectionMatrix() {} }
const THREE = {
  r128: true, Vector3: Vec3Like, Color, Scene, Group, Object3D: Obj3D, Camera, PerspectiveCamera,
  BufferGeometry, BufferAttribute, Float32BufferAttribute: BufferAttribute, Mesh, LineSegments,
  MeshBasicMaterial, MeshLambertMaterial, LineBasicMaterial, MeshPhysicalMaterial, MeshDepthMaterial,
  ShaderMaterial, ShadowMaterial, Material,
  HemisphereLight, DirectionalLight, Fog, CanvasTexture, DataTexture: Texture, PlaneGeometry, CircleGeometry,
  CylinderGeometry, SphereGeometry, ShapeGeometry, Shape, Path, DoubleSide: 2, BackSide: 1, NearestFilter: 1,
  LinearFilter: 2, RepeatWrapping: 3, sRGBEncoding: 0,
};
const disposed = { geometries: new Set(), materials: new Set(), textures: new Set() };

// ---- browser-ish globals -----------------------------------------------------------------------------
const store = new Map();
const sandbox = {
  console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
  THREE, performance: { now: () => Date.now(), memory: { usedJSHeapSize: 0 } },
  localStorage: { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) },
  navigator: { getGamepads: () => [] },
  addEventListener() {}, removeEventListener() {},
  document: { createElement: () => ({ width: 0, height: 0, getContext: () => ({ putImageData() {}, drawImage() {} }), style: {} }) },
  window: null,
};
sandbox.window = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
const load = n => vm.runInContext(read(n), sandbox, { filename: n });
load('math.js');
load('physics.js');
load('trackscene.js');
load('world.js');
load('game.js');

// ---- fake assets: a handful of shapes, two tracks, two cars ------------------------------------------
// Fake shapes use small in-range coordinates so trackscene's s16 reads never return null
function shape(nv, np) {
  const verts = []; for (let i = 0; i < nv; i++) verts.push([(i % 3) * 4 - 4, (i % 2) * 4, (i % 4) * 4 - 6]);
  const prims = [];
  for (let i = 0; i < np; i++) prims.push({ type: 3, idx: [0, 1 % nv, 2 % nv, 3 % nv], materials: [0] });
  return { verts, prims, numPaints: 1 };
}
const SHAPE_A = shape(8, 4), SHAPE_B = shape(10, 5);
function trk(seed) {
  const items = Array.from({ length: 30 }, () => Array(30).fill(0));
  const terrain = Array.from({ length: 30 }, () => Array(30).fill(0));
  // a diagonal of road pieces (code 1), with a start/finish piece (0x01 is in trackscene's start list)
  for (let i = 4; i < 20; i++) items[i][i] = 1;
  items[10][10] = 0x01;
  return { items, terrain, horizon: seed % 5, name: 'TRK' + seed };
}
const carSpec = {
  mass: 33, braking: 128, idleRpm: 800, downshiftRpm: 1000, upshiftRpm: 6000, maxRpm: 7000,
  numGears: 5, gearRatio: [10000, 8000, 6000, 4500, 3500, 2800, 2200], aeroResistance: 10,
  torque: new Array(104).fill(20), grip: 200, surfaceGrip: [128, 128, 128, 128, 128],
  wheels: [[-40, 0, -60], [40, 0, -60], [-40, 0, 60], [40, 0, 60]],
};
const assets = {
  tables: {
    // shapeAt() rejects offset 0, so the shape base starts at 22: shape name i sits at offset (i+1)*22
    labels: { game3dshapes: 22 }, shapeNames: ['road', 'hill', 'fenc', 'cfen'], material_color_list: [0, 0],
    // trackscene.decodeObjects parses 14-byte records: info, rot, shape(+4), lo(+6), overlay(+8),
    // surface(+9), zbias(+10), multi(+11), phys(+12). shapeAt maps offsets onto shapeNames entries.
    trkObjectList: [], sceneshapes2: [],
  },
  shapes: { road: SHAPE_A, hill: SHAPE_B, fenc: SHAPE_A, cfen: SHAPE_A, loop: SHAPE_A },
  palette: Array.from({ length: 256 }, () => [0.5, 0.5, 0.5]), matColor: new Array(256).fill(7),
  geoCache: new Map(),
  loadTrack: async name => trk(name.length),
  loadHorizon: async type => ({ img: { data: [] }, w: 4, h: 4, sky: [0, 0, 0], ground: [1, 1, 1], water: [0, 0, 1] }),
  loadCar: async id => ({ id, shape: id === 'CAR1' ? SHAPE_A : SHAPE_B, spec: carSpec, info: { gnam: [65, 0] } }),
  loadDash: async () => ({}),
  geometry(shp) {
    const key = shp === SHAPE_A ? 'A' : 'B';
    if (this.geoCache.has(key)) return this.geoCache.get(key);
    const pos = [], col = [];
    for (const p of shp.prims) for (let i = 1; i < p.idx.length - 1; i++) for (const v of [p.idx[0], p.idx[i], p.idx[i + 1]]) pos.push(...shp.verts[v % shp.verts.length].map(x => x / 256)), col.push(0.5, 0.5, 0.5);
    const mesh = new BufferGeometry(); mesh.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3)); mesh.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
    const g = { mesh, lines: null, wheels: [{ a: [0, 0, -1], b: [0, 0, 1], r: 8, c: [0.2, 0.2, 0.2] }] };
    this.geoCache.set(key, g); return g;
  },
  cached(name) { return this.geometry(this.shapes[name] || SHAPE_A); },
  color() { return [0.5, 0.5, 0.5]; },
};
// trackscene parses raw 14-byte records with u16(); shapeAt maps an even offset in game3dshapes onto a
// shape name. Entry i sits at byte i*22, so a record whose shape/lo fields hold i*22 resolves to names[i].
const rec = (nameIdx, opts = {}) => {
  const b = new Uint8Array(14);
  const off = (nameIdx + 1) * 22;   // game3dshapes base is 22 in this mock
  const w = (o, v) => { b[o] = v & 255; b[o + 1] = (v >> 8) & 255; };
  w(4, off); w(6, off);
  b[8] = opts.overlay || 0; b[9] = opts.surface || 0; b[11] = opts.multi || 0; b[12] = opts.phys == null ? 0 : opts.phys;
  return b;
};
const roadRec = rec(0, { phys: 0 }), hillRec = rec(1), fenceRec = rec(2), cfenRec = rec(3);
// decodeObjects walks a flat byte array of 14-byte records; build a 257-record table (index 0..256) so
// every element code the test tracks use, plus overlay index 0, resolves to a defined record
const flat = (...recs) => { const out = new Uint8Array(recs.length * 14); recs.forEach((r, i) => out.set(r, i * 14)); return out; };
// Fill with fence records; element code 1 (the road the track places) and 0 get road records.
assets.tables.trkObjectList = flat(roadRec, ...Array.from({ length: 256 }, () => fenceRec));
assets.tables.trkObjectList.set(roadRec, 1 * 14);
assets.tables.sceneshapes2 = flat(hillRec, ...Array.from({ length: 256 }, () => hillRec));
// buildScene's border-fence loop rewrites the first few trkObjectList entries with fence/cfen records;
// restore the road record at element code 1 afterwards so repeated loads keep resolving it
const origBuildScene = sandbox.StuntsTrack.buildScene;
sandbox.StuntsTrack.buildScene = (tables, trk) => {
  const S = origBuildScene(tables, trk);
  tables.trkObjectList.set(roadRec, 1 * 14);
  return S;
};

const world = new sandbox.StuntsWorld(assets, { shadowMap: { enabled: false } });
const hud = { msg() {}, flash() {}, replay() {}, update() {} };
const game = new sandbox.StuntsGame.Game({ assets, world, renderer: {}, camera: new THREE.PerspectiveCamera(), hud });

let failures = 0;
const test = async (name, fn) => { try { await fn(); console.log('PASS', name); } catch (e) { failures++; console.log('FAIL', name, '-', e.stack || e.message); } };
const stats = () => {
  let meshes = 0, groups = 0;
  world.scene.traverse(o => { if (o.isMesh) meshes++; if (o.isGroup) groups++; });
  return { meshes, groups, tris: game.collision.tris.length, grid: game.collision.grid.size, tv: game.tvCams.length };
};

await test('first load builds one self-contained session', async () => {
  await game.load('AAA.TRK', 'CAR1');
  assert.equal(game.trackName, 'AAA.TRK');
  assert.equal(game.carId, 'CAR1');
  assert.ok(game.collision.tris.length > 0);
  assert.ok(game.tvCams.length > 0);
  assert.ok(game.safe && game.safe.t === 0);
  assert.deepEqual(game.safe.pos, game.startPos);
  assert.equal(game.chase, null); assert.equal(game.chaseDir, null); assert.equal(game.tvCam, null); assert.equal(game.orbitA, null);
  assert.equal(game.mode, 'countdown'); assert.equal(game.rec.length, 0); assert.equal(game.penalty, 0);
  global.__s0 = stats();
});

await test('driving updates the safe point only within the live session', async () => {
  game.mode = 'drive'; game.time = 5;
  const oldSafe = game.safe;
  // upright at the start line, wheels forced loaded; run long enough to pass the one-second safe-point gate
  game.car.pos = game.startPos.slice(); game.car.q = sandbox.Q.ident();
  for (const w of game.car.wheels) w.load = 10;
  for (let i = 0; i < 60; i++) { for (const w of game.car.wheels) w.load = 10; game.update(0.05); }
  assert.notEqual(game.safe, oldSafe, 'the safe point advanced from the start line while driving');
  assert.ok(game.rec.length > 0, 'driving is recorded');
  global.__safeMid = game.safe;
});

await test('restart resets safe point, replay and every camera ease', async () => {
  game.chase = [1, 2, 3]; game.chaseDir = [0, 0, 1]; game.tvCam = [9, 9, 9]; game.orbitA = 4.2;
  game.penalty = 9; game.restart();
  assert.deepEqual(game.safe.pos, game.startPos, 'safe point back at the start line');
  assert.equal(game.safe.t, 0);
  assert.equal(game.chase, null); assert.equal(game.chaseDir, null); assert.equal(game.tvCam, null); assert.equal(game.orbitA, null);
  assert.equal(game.rec.length, 0); assert.equal(game.replay, null); assert.equal(game.penalty, 0);
  assert.equal(game.mode, 'countdown');
});

await test('recovery uses only the current session safe point', async () => {
  game.mode = 'drive'; game.safe = { pos: [1, 2, 3], yaw: 0.4, t: 1 };
  game.recover();
  assert.deepEqual(game.car.pos, [1, 2, 3]); assert.equal(game.penalty, 3);
  game.safe = null;
  assert.doesNotThrow(() => game.recover());
});

await test('replay never reads out of bounds and holds at the end', async () => {
  await game.load('AAA.TRK', 'CAR1');
  game.mode = 'drive';
  for (let i = 0; i < 10; i++) { game.time = i / 30; game.rec.push(game.snapshot()); }
  game.startReplay();
  assert.equal(game.mode, 'replay'); assert.equal(game.view, 'tv');
  // wind far past the end: indices and time stay inside the recording, no exception
  for (let i = 0; i < 200; i++) game.update(0.1);
  const R = game.replay, last = game.rec.length - 1;
  assert.ok(R.i >= 0 && R.i <= last - 1);
  assert.ok(R.t <= game.rec[last].t + 1e-9);
  assert.equal(R.playing, false, 'playback pauses on the final frame instead of wrapping');
  // jump back to the first frame and verify the car takes its recorded start pose
  game.replayToStart();
  assert.equal(R.i, 0); assert.deepEqual(game.car.pos, game.rec[0].pos);
  // an empty recording cannot start a replay
  game.rec = []; assert.doesNotThrow(() => game.startReplay()); assert.equal(game.mode, 'replay');
  game.update(0.1);  // the guard drops back to driving rather than indexing an empty array
  assert.equal(game.mode, 'drive');
});

await test('twenty track/car switches keep object and collision sizes level with one load', async () => {
  const names = ['AAA.TRK', 'BBB.TRK', 'CCC.TRK'], cars = ['CAR1', 'CAR2'];
  for (let i = 0; i < 20; i++) {
    await game.load(names[i % names.length], cars[i % 2]);
    if (i === 0) global.__sFirst = stats();
  }
  const sNow = stats();
  assert.equal(sNow.meshes, global.__sFirst.meshes, 'mesh count does not grow with switches');
  assert.equal(sNow.groups, global.__sFirst.groups, 'group count does not grow with switches');
  assert.equal(sNow.tris, global.__sFirst.tris, 'collision world rebuilt to the same size class');
  assert.ok(sNow.tris > 0);
  // nothing of the previous session survives
  assert.equal(game.chase, null); assert.equal(game.tvCam, null); assert.equal(game.orbitA, null);
  assert.deepEqual(game.safe.pos, game.startPos);
  assert.equal(game.rec.length, 0);
});

await test('GPU resources of replaced track groups and car models are disposed', async () => {
  const gBefore = disposed.geometries.size, mBefore = disposed.materials.size, tBefore = disposed.textures.size;
  await game.load('BBB.TRK', 'CAR1');
  await game.load('CCC.TRK', 'CAR2');
  assert.ok(disposed.geometries.size > gBefore, 'old track ground/wheel geometries freed');
  assert.ok(disposed.materials.size > mBefore, 'old materials freed');
  assert.ok(disposed.textures.size > tBefore, 'old horizon textures freed');
  // the shared shape cache geometries are never disposed (still referenced by new scenes)
  for (const g of assets.geoCache.values()) assert.ok(!disposed.geometries.has(g.mesh), 'cached shape geometry kept');
});

await test('stale async loads cannot interleave two sessions', async () => {
  // Two distinct, externally controlled track fetches: the first load stays pending while the second
  // completes; the generation guard must discard the first when it finally resolves
  let releaseStale;
  const staleTrack = new Promise(res => { releaseStale = () => res(trk(99)); });
  const orig = assets.loadTrack.bind(assets);
  let calls = 0;
  assets.loadTrack = () => (++calls === 1 ? staleTrack : Promise.resolve(trk(7)));
  const stale = game.load('SLOW.TRK', 'CAR1');
  const newer = game.load('FAST.TRK', 'CAR2');
  await newer;
  assert.equal(game.trackName, 'FAST.TRK', 'the newer load applied first');
  releaseStale();
  await stale.catch(() => {});
  assets.loadTrack = orig;
  assert.equal(game.trackName, 'FAST.TRK', 'the stale load was discarded');
  assert.equal(game.carId, 'CAR2');
  // the engine is still fully usable after a discarded load
  await game.load('AAA.TRK', 'CAR1');
  assert.equal(game.trackName, 'AAA.TRK');
});

await test('collision world: clear() and non-finite raycast guard', async () => {
  const W = new sandbox.StuntsPhysics.CollisionWorld(6);
  W.add([0, 0, 0], [10, 0, 0], [0, 10, 0], 0);
  assert.equal(W.tris.length, 1);
  W.clear();
  assert.equal(W.tris.length, 0); assert.equal(W.grid.size, 0);
  assert.equal(W.raycast([NaN, 0, 0], [0, -1, 0], 10), null);
  assert.equal(W.raycast([0, 0, 0], [0, 0, 0], 0), null);
  // ground plane still works for a normal downward ray
  const hit = W.raycast([0, 5, 0], [0, -1, 0], 10);
  assert.ok(hit && hit.t === 5);
});

console.log(failures ? `\n${failures} test(s) failed` : '\nall tests passed');
process.exit(failures ? 1 : 0);

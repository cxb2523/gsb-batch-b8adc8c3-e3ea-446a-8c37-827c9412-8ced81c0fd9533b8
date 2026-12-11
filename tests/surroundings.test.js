import { expect, test } from 'vitest';
import { InstancedMesh, Matrix4, Mesh, MeshBasicNodeMaterial, PerspectiveCamera, SphereGeometry, Vector3 } from 'three/webgpu';
import { createCadence, seenSize, shareOfScreen } from '../src/scene/surroundings.js';

// Runs `seconds` of frames `step` seconds apart, each read `late(i)` seconds after its
// time; gives the numbers of the frames a picture was taken on.
function run(rate, step, seconds, late = () => 0) {
  const cadence = createCadence(rate);
  const taken = [];
  for (let i = 0; i * step < seconds; i++) {
    const now = 100 + i * step + late(i);
    if (cadence.due(now)) {
      cadence.took(now);
      taken.push(i);
    }
  }
  return taken;
}
const gaps = (taken) => taken.slice(1).map((frame, i) => frame - taken[i]);

test('a picture is due at once, and again after a restart', () => {
  const cadence = createCadence(30);
  expect(cadence.due(5)).toBe(true);
  cadence.took(5);
  expect(cadence.due(5.01)).toBe(false);
  cadence.restart();
  expect(cadence.due(5.01)).toBe(true);
});

test('at 30 a second a picture is taken on every second frame of 60 and every fourth of 120', () => {
  expect(new Set(gaps(run(30, 1 / 60, 2)))).toEqual(new Set([2]));
  expect(new Set(gaps(run(30, 1 / 120, 2)))).toEqual(new Set([4]));
});

test('frames that come unevenly do not shift the beat', () => {
  // Each frame is read up to 3 ms late, by a pattern that never repeats in step with it.
  const late = (i) => ((i * 7) % 5) * 0.00075;
  expect(new Set(gaps(run(30, 1 / 60, 2, late)))).toEqual(new Set([2]));
});

test('a screen slower than the rate takes a picture every frame', () => {
  expect(new Set(gaps(run(30, 1 / 24, 2)))).toEqual(new Set([1]));
});

test('a rate between the frames keeps to its number a second', () => {
  // 20 a second on 50 frames a second: every second or third frame, 20 in each second.
  const taken = run(20, 1 / 50, 5);
  expect(taken.length).toBeGreaterThanOrEqual(99);
  expect(taken.length).toBeLessThanOrEqual(101);
  expect(Math.max(...gaps(taken))).toBeLessThanOrEqual(3);
});

test('after a long stop the beat starts again from the next picture', () => {
  const cadence = createCadence(30);
  cadence.took(1);
  expect(cadence.due(60)).toBe(true);
  cadence.took(60);
  expect(cadence.due(60 + 1 / 60)).toBe(false);
  expect(cadence.due(60 + 2 / 60)).toBe(true);
});

test('a change of rate holds from the next picture on', () => {
  const cadence = createCadence(30);
  cadence.took(1);
  expect(cadence.due(1 + 1 / 60)).toBe(false);
  cadence.pace(120);
  expect(cadence.due(1 + 1 / 60)).toBe(true);
});

// A camera at the origin looking down -z, 90 degrees from top to bottom.
function lens() {
  const camera = new PerspectiveCamera(90, 2, 0.1, 100);
  camera.updateMatrixWorld();
  return camera;
}

test('a ball covers the share of the screen’s height its size and distance give', () => {
  const camera = lens();
  expect(shareOfScreen(new Vector3(0, 0, -10), 1, camera)).toBeCloseTo(0.1);
  expect(shareOfScreen(new Vector3(0, 0, -5), 1, camera)).toBeCloseTo(0.2);
  expect(shareOfScreen(new Vector3(0, 0, -10), 0, camera)).toBe(0);
});

test('a ball behind the camera or well off the screen’s edge covers none of it', () => {
  const camera = lens();
  expect(shareOfScreen(new Vector3(0, 0, 10), 1, camera)).toBe(0);
  // The screen is 10 high and 20 wide either side of its middle, 10 away.
  expect(shareOfScreen(new Vector3(0, 13, -10), 1, camera)).toBe(0);
  expect(shareOfScreen(new Vector3(19, 0, -10), 1, camera)).toBeGreaterThan(0);
  expect(shareOfScreen(new Vector3(23, 0, -10), 1, camera)).toBe(0);
  // With the eye inside it, it covers it all.
  expect(shareOfScreen(new Vector3(0, 0, 0.5), 1, camera)).toBe(1);
});

test('a mesh drawn as copies is as large as its largest copy in sight', () => {
  const camera = lens();
  const mesh = new InstancedMesh(new SphereGeometry(1, 8, 6), new MeshBasicNodeMaterial(), 3);
  const put = (i, x, y, z, size) => mesh.setMatrixAt(i, new Matrix4().makeScale(size, size, size).setPosition(x, y, z));
  put(0, 0, 0, -10, 0);
  put(1, 0, 0, 10, 4);
  put(2, 0, 0, -10, 0);
  expect(seenSize(mesh, camera)).toBe(0);
  put(2, 0, 0, -10, 0.5);
  expect(seenSize(mesh, camera)).toBeCloseTo(0.05);
  put(0, 2, 0, -5, 1);
  expect(seenSize(mesh, camera)).toBeCloseTo(0.2);
  mesh.count = 0;
  expect(seenSize(mesh, camera)).toBe(0);
  mesh.count = 3;
  mesh.visible = false;
  expect(seenSize(mesh, camera)).toBe(0);
});

test('a single mesh is measured where its matrix puts it', () => {
  const camera = lens();
  const mesh = new Mesh(new SphereGeometry(1, 8, 6), new MeshBasicNodeMaterial());
  mesh.position.set(0, 0, -10);
  mesh.scale.setScalar(2);
  mesh.updateMatrixWorld();
  expect(seenSize(mesh, camera)).toBeCloseTo(0.2);
  mesh.position.set(0, 0, 10);
  mesh.updateMatrixWorld();
  expect(seenSize(mesh, camera)).toBe(0);
});

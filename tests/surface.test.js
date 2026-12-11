import { describe, expect, test } from 'vitest';
import { createSurface } from '../src/scene/surface.js';
import flat from '../src/looks/shape/flat.js';
import { METAL_SURFACE } from '../src/looks/lib/line-metal.js';

// A made-up ridge with the members the surface reads from `shared.ridge`.
const POINTS = 5;
const ridgeOf = ({ rows = 4, phase = 0.5, flow = 0, level = 1, capacity = 8 } = {}) => {
  const data = new Float32Array((capacity + 1) * POINTS).fill(level);
  return {
    points: POINTS, capacity, texture: { image: { data } }, newest: { value: 0 }, phase: { value: phase },
    u: { rows: { value: rows }, spacing: { value: 1 }, peak: { value: 0.1 }, depthScale: { value: 1 }, trench: { value: 0 }, flow: { value: flow } },
    WIDTH: 16, HEIGHT: 10, LEAD: 6.4, EMERGE: 0.1, LIVE_FULL: 0.7,
  };
};
const FLAT = flat.faces({ WIDTH: 16 });

// The texture row history row `k` is read from (0 is the live row).
const textureRow = (ridge, k) => (k === 0 ? 0 : ((ridge.newest.value - (k - 1) + ridge.capacity) % ridge.capacity) + 1);
const setRow = (ridge, k, level) => ridge.texture.image.data.fill(level, textureRow(ridge, k) * POINTS, (textureRow(ridge, k) + 1) * POINTS);

const made = (ridgeOptions = {}, updateOptions = {}) => {
  const ridge = ridgeOf(ridgeOptions);
  const surface = createSurface(ridge);
  surface.update({ rising: false, faces: FLAT, ...updateOptions });
  return { ridge, surface };
};

describe('flat', () => {
  test('a level ridge stands at its peak everywhere', () => {
    const { surface } = made();
    expect(surface.heightOn(0, 0.5, 0)).toBeCloseTo(1, 6);
    expect(surface.heightOn(0, 0.25, -1.3)).toBeCloseTo(1, 6);
  });

  test('a sphere resting on level ground is pushed straight up', () => {
    const { surface } = made();
    const hit = surface.touch([0, 1.2, 0], 0.5);
    expect(hit.depth).toBeCloseTo(0.3, 6);
    expect(hit.normal[0]).toBeCloseTo(0, 6);
    expect(hit.normal[1]).toBeCloseTo(1, 6);
    expect(hit.normal[2]).toBeCloseTo(0, 6);
    expect(hit.height).toBeCloseTo(1, 6);
    expect(hit.calm).toBe(false);
    expect(surface.touch([0, 2, 0], 0.5)).toBeNull();
  });

  test('off the side there is nothing, unless there is level ground', () => {
    expect(made().surface.touch([9, 0.2, 0], 0.5)).toBeNull();
    const hit = made({}, { ground: 0 }).surface.touch([9, 0.2, 0], 0.5);
    expect(hit.calm).toBe(true);
    expect(hit.depth).toBeCloseTo(0.3, 6);
    expect(hit.normal).toEqual([0, 1, 0]);
  });

  test('rows stand where the ridge draws them', () => {
    const ridge = ridgeOf();
    setRow(ridge, 2, 0);
    const surface = createSurface(ridge);
    surface.update({ rising: false, faces: FLAT });
    // History row 1 at z = -0.5, row 2 at -1.5: halfway between, halfway down.
    expect(surface.heightOn(0, 0.5, -0.5)).toBeCloseTo(1, 6);
    expect(surface.heightOn(0, 0.5, -1.5)).toBeCloseTo(0, 6);
    expect(surface.heightOn(0, 0.5, -1.0)).toBeCloseTo(0.5, 6);
  });

  test('the reach runs from the live row to the oldest, and forward when rising', () => {
    const ridge = ridgeOf();
    const surface = createSurface(ridge);
    surface.update({ rising: false, faces: FLAT });
    expect(surface.reach()).toEqual({ near: 0, far: -2.5, left: -8, right: 8 });
    surface.update({ rising: true, faces: FLAT });
    expect(surface.reach().near).toBeCloseTo(0.5, 6);
  });

  test('just after a cut the newest history row is not drawn', () => {
    const ridge = ridgeOf({ phase: 0.05 });
    setRow(ridge, 1, 0);
    const surface = createSurface(ridge);
    surface.update({ rising: false, faces: FLAT });
    expect(surface.heightOn(0, 0.5, -0.02)).toBeCloseTo(1, 6);
  });

  test('flowing towards, the live row is furthest and flat', () => {
    const { surface } = made({ flow: 1 });
    const { near, far } = surface.reach();
    expect(near).toBeCloseTo(5.9, 6);
    expect(far).toBeCloseTo(3.4, 6);
    expect(surface.heightOn(0, 0.5, 3.4)).toBeCloseTo(0, 6);
  });

  test('on a slope the way out leans down the slope', () => {
    const ridge = ridgeOf({ level: 0 });
    setRow(ridge, 0, 1);
    const surface = createSurface(ridge);
    surface.update({ rising: false, faces: FLAT });
    const { normal } = surface.touch([0, 0.9, -0.25], 0.5);
    expect(normal[2]).toBeLessThan(0);
    expect(Math.hypot(...normal)).toBeCloseTo(1, 6);
  });

  test('the metal smooths a lone peak into its neighbours', () => {
    const ridge = ridgeOf({ level: 0 });
    const data = ridge.texture.image.data;
    for (let row = 0; row <= ridge.capacity; row++) data[row * POINTS + 2] = 1;
    const surface = createSurface(ridge);
    surface.update({ rising: false, faces: FLAT, smoothing: METAL_SURFACE });
    expect(surface.heightOn(0, 0.5, -1.5)).toBeLessThan(1);
    expect(surface.heightOn(0, 0.25, -1.5)).toBeGreaterThan(0);
    expect(surface.heightOn(0, 0.75, -1.5)).toBeGreaterThan(0);
  });

  test('a step past 1 smooths a peak with points that far apart', () => {
    const ridge = ridgeOf({ level: 0 });
    const data = ridge.texture.image.data;
    for (let row = 0; row <= ridge.capacity; row++) data[row * POINTS + 2] = 1;
    const surface = createSurface(ridge);
    surface.update({ rising: false, faces: FLAT, smoothing: { ...METAL_SURFACE, step: 2 } });
    // Two points from the peak it is felt; one point from it, not at all.
    expect(surface.heightOn(0, 0, -1.5)).toBeGreaterThan(0);
    expect(surface.heightOn(0, 0.25, -1.5)).toBeCloseTo(0, 6);
  });

  test('an apron lies in front of the live row, calm at its edge', () => {
    const { surface } = made({}, { smoothing: METAL_SURFACE, apron: 2 });
    expect(surface.reach().near).toBeCloseTo(2, 6);
    expect(surface.heightOn(0, 0.5, 2)).toBeCloseTo(0, 6);
    const plain = made({}, { smoothing: { blur: METAL_SURFACE.blur, across: true }, apron: 2 }).surface;
    expect(plain.reach().near).toBeCloseTo(0, 6);
  });

  test('an ebb brings the far end down to level', () => {
    expect(made({}, { smoothing: METAL_SURFACE }).surface.heightOn(0, 0.5, -2.5)).toBeCloseTo(1, 6);
    const { surface } = made({}, { smoothing: METAL_SURFACE, ebb: 2 });
    expect(surface.heightOn(0, 0.5, -2.5)).toBeCloseTo(0, 6);
    // Near the camera nothing changes.
    expect(surface.heightOn(0, 0.5, 0)).toBeCloseTo(1, 6);
  });

  test('round ground has an edge, and nothing beyond it', () => {
    let asked = null;
    const rim = (ridge) => {
      asked = ridge;
      return { x: 0, z: -1.5, radius: 2 };
    };
    const { surface } = made({}, { ground: 0, rim });
    expect(asked).toEqual({ rows: 4, spacing: 1, away: true, lead: 6.4, apron: 0, width: 16 });
    expect(surface.reach()).toMatchObject({ left: -2, right: 2 });
    // On it a body is held up; past the edge nothing holds it, level ground or no.
    expect(surface.touch([0, 0.5, -1.5], 1)).not.toBeNull();
    expect(surface.touch([2.5, -0.2, -1.5], 0.5)).toBeNull();
    expect(surface.touch([0, -0.2, 1], 0.5)).toBeNull();
    // Without a rim the same places are on the ground.
    expect(made({}, { ground: 0 }).surface.touch([2.5, -0.2, -1.5], 0.5)).not.toBeNull();
    // The apron counts where the line honours it.
    made({}, { smoothing: METAL_SURFACE, apron: 2, rim });
    expect(asked.apron).toBe(2);
  });

  test('a rim may hold the surface down, by where a point is along its row and how deep', () => {
    const rim = () => ({ x: 0, z: -1.5, radius: 20, keep: (a, z) => (a < 0.25 ? 0 : z < -2 ? 0.5 : 1) });
    const { surface } = made({}, { rim });
    expect(surface.heightOn(0, 0.5, -1)).toBeCloseTo(1, 6);
    expect(surface.heightOn(0, 0.5, -2.2)).toBeCloseTo(0.5, 6);
    expect(surface.heightOn(0, 0.1, -1)).toBeCloseTo(0, 6);
  });

  test('a rim may lay the rows out again, and a body touches them where they are laid', () => {
    // Every row is laid twice as far across and a unit further back, and only the rows
    // deeper than the second stand at all.
    const rim = () => ({
      x: 0, z: -2.5, radius: 40,
      lay: (x, z) => [x * 2, z - 1],
      from: (x, z) => [x / 2, z + 1],
      keep: (a, z) => (z < -1 ? 1 : 0),
    });
    const ridge = ridgeOf();
    const surface = createSurface(ridge);
    const dents = [];
    surface.update({ rising: false, faces: FLAT, ground: 0, rim, dent: (x, z) => { dents.push([x, z]); return 0; } });
    expect(surface.flat(6, -3)).toEqual([3, -2]);
    // The world's z of -3 is the layout's -2, where the rows stand; -1.5 is its -0.5, where
    // they are held level.
    expect(surface.touch([6, 1.5, -3], 0.25)).toBeNull();
    expect(surface.touch([6, 1.5, -3], 1)).toMatchObject({ height: 1, calm: false });
    expect(surface.touch([6, 0.5, -1.5], 0.25)).toBeNull();
    expect(surface.touch([6, 0.2, -1.5], 0.25)).toMatchObject({ height: 0 });
    // Twice the row's own width is still on the rows; without the lay it is off them.
    expect(surface.touch([15, 1.5, -3], 1)).toMatchObject({ height: 1, calm: false });
    expect(made({}, { ground: 0 }).surface.touch([15, 0.5, -2], 1)).toMatchObject({ calm: true });
    // A dent is read where the point lies in the world.
    dents.length = 0;
    surface.heightOn(0, 0.75, -2);
    expect(dents).toEqual([[8, -3]]);
    // And every dot is where its point is laid.
    expect(Math.max(...surface.dots().map((p) => Math.abs(p[0])))).toBeCloseTo(16, 6);
  });

  test('on rows laid out askew the way out of the surface leans as they are laid', () => {
    // Rows that climb with depth, laid at twice their depth: the slope a body meets is
    // half as steep as on the flat layout.
    const slope = (rim) => {
      const ridge = ridgeOf({ rows: 8, capacity: 8 });
      for (let k = 0; k < 8; k++) setRow(ridge, k, k === 0 ? 0 : (k - 0.5) * 0.2);
      const surface = createSurface(ridge);
      surface.update({ rising: false, faces: FLAT, rim });
      return surface;
    };
    const flat = slope(null).touch([0, 0, -3], 2).normal;
    const laid = slope(() => ({ x: 0, z: 0, radius: 100, lay: (x, z) => [x, z * 2], from: (x, z) => [x, z / 2] })).touch([0, 0, -6], 2).normal;
    expect(flat[2]).toBeGreaterThan(0.05);
    expect(laid[2] / laid[1]).toBeCloseTo(flat[2] / flat[1] / 2, 4);
  });

  test('a dent is added to every height', () => {
    const ridge = ridgeOf();
    setRow(ridge, 2, 0);
    const surface = createSurface(ridge);
    const places = [[0.5, 0], [0.1, -0.7], [0.9, -1.5], [0.3, -2.5]];
    surface.update({ rising: false, faces: FLAT });
    const before = places.map(([a, z]) => surface.heightOn(0, a, z));
    surface.update({ rising: false, faces: FLAT, dent: () => 0.25 });
    places.forEach(([a, z], i) => expect(surface.heightOn(0, a, z)).toBeCloseTo(before[i] + 0.25, 6));
  });

  test('off the face there is no height', () => {
    const { surface } = made();
    expect(surface.heightOn(0, 1.1, -1)).toBeNull();
    expect(surface.heightOn(0, 0.5, 0.5)).toBeNull();
    expect(surface.heightOn(0, 0.5, -3)).toBeNull();
  });

  test('a dot for every point of every row drawn', () => {
    const { surface } = made();
    const dots = surface.dots();
    expect(dots).toHaveLength(4 * POINTS);
    for (const dot of dots) for (const n of dot) expect(Number.isFinite(n)).toBe(true);
  });
});

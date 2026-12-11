import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from '../three/binds';
import { bevelBox, box, cyl, lathe, ring, rod, slab, tone } from './kit';

/** The surface normal of each triangle calculated according to the winding direction is consistent with the direction of the normals of its three vertices (normals and winding directions do not conflict). */
const windingMatchesNormals = (geo: BufferGeometry): number => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (!g.getAttribute('normal')) {
    g.computeVertexNormals();
  }
  const p = g.getAttribute('position')!,
    n = g.getAttribute('normal')!;
  let bad = 0;
  for (let i = 0; i < p.count; i += 3) {
    const a = [p.getX(i), p.getY(i), p.getZ(i)],
      b = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)],
      c = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)],
      u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!],
      v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!],
      f = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ];
    if (Math.hypot(f[0]!, f[1]!, f[2]!) < 1e-12) {
      continue;
    }
    let dot = 0;
    for (let k = 0; k < 3; k += 1) {
      dot += f[0]! * n.getX(i + k) + f[1]! * n.getY(i + k) + f[2]! * n.getZ(i + k);
    }
    if (dot <= 0) {
      bad += 1;
    }
  }
  return bad;
};

const facingInward = (geo: BufferGeometry): number => {
  const g = geo.index ? geo.toNonIndexed() : geo,
    p = g.getAttribute('position')!;
  let bad = 0;
  for (let i = 0; i < p.count; i += 3) {
    const a = [p.getX(i), p.getY(i), p.getZ(i)],
      b = [p.getX(i + 1), p.getY(i + 1), p.getZ(i + 1)],
      c = [p.getX(i + 2), p.getY(i + 2), p.getZ(i + 2)],
      u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!],
      v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!],
      f = [
        u[1]! * v[2]! - u[2]! * v[1]!,
        u[2]! * v[0]! - u[0]! * v[2]!,
        u[0]! * v[1]! - u[1]! * v[0]!,
      ],
      m = [0, 1, 2].map((k) => (a[k]! + b[k]! + c[k]!) / 3);
    if (Math.hypot(f[0]!, f[1]!, f[2]!) < 1e-12) {
      continue;
    }
    if (f[0]! * m[0]! + f[1]! * m[1]! + f[2]! * m[2]! < 0) {
      bad += 1;
    }
  }
  return bad;
};

describe('prop kit geometry', () => {
  it.each([
    ['box', () => box(1.2, 0.5, 0.8)],
    ['bevelBox', () => bevelBox(0.6, 0.3, 0.4, 0.02)],
    ['cyl', () => cyl(0.3, 0.3, 0.9)],
    [
      'lathe',
      () =>
        lathe([
          [0.1, 0],
          [0.3, 0.1],
          [0.3, 0.8],
          [0.05, 0.9],
        ]),
    ],
    ['ring', () => ring(0.4, 0.02)],
    ['rod', () => rod([0, 0, 0], [0.3, 1, -0.2], 0.02)],
    [
      'slab',
      () =>
        slab(
          [
            [0, 0],
            [0.4, 0],
            [0.4, 0.3],
            [0, 0.3],
          ],
          0.05,
        ),
    ],
  ])('%s winding agrees with its normals', (_name, make) => {
    expect(windingMatchesNormals(make())).toBe(0);
  });

  // Convex parts: Each triangle's face normal points away from the center (visible from the outside; rendered with backface culling turned on)
  it.each([
    ['box', () => box(1.2, 0.5, 0.8)],
    ['bevelBox', () => bevelBox(0.6, 0.3, 0.4, 0.02)],
    ['cyl', () => cyl(0.3, 0.3, 0.9).translate(0, 0, 0)],
    // The outline of the rotary body faces outward when going from bottom to top (the protective cap and the end face of the nozzle are written in this direction)
    [
      'lathe (profile going up)',
      () =>
        lathe([
          [0.01, -0.45],
          [0.3, -0.4],
          [0.3, 0.4],
          [0.01, 0.45],
        ]),
    ],
  ])('%s faces away from its centre', (_name, make) => {
    expect(facingInward(make())).toBe(0);
  });

  it('box spans the requested size', () => {
    const geo = box(1.2, 0.5, 0.8);
    geo.computeBoundingBox();
    const bb = geo.boundingBox!;
    expect([bb.max.x - bb.min.x, bb.max.y - bb.min.y, bb.max.z - bb.min.z]).toEqual([
      expect.closeTo(1.2, 6),
      expect.closeTo(0.5, 6),
      expect.closeTo(0.8, 6),
    ]);
  });

  it('tone darkens toward the ground and keeps the base colour higher up', () => {
    const geo = box(0.5, 1, 0.5, 0.05);
    tone(geo, [0.8, 0.6, 0.4], { ground: 0.5, groundH: 0.3, grain: 0 }, 1);
    const p = geo.getAttribute('position')!,
      c = geo.getAttribute('color')!;
    let low = 0,
      high = 0;
    for (let i = 0; i < p.count; i += 1) {
      // The origin of the prop is on the ground: think of the block as going from y = −0.5 to 0.5, and only compare the lowest and highest vertices
      if (p.getY(i) < -0.49) {
        low = Math.max(low, c.getX(i));
      } else if (p.getY(i) > 0.49) {
        high = Math.max(high, c.getX(i));
      }
    }
    expect(low).toBeLessThan(high);
    expect(high).toBeCloseTo(0.8, 2);
  });
});

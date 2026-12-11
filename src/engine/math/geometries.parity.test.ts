import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import * as G from './geometries';
import { Vector2 } from './vector';

const near = (got: ArrayLike<number>, want: ArrayLike<number>, label: string, tol = 1e-5): void => {
  expect(got.length, `${label} length`).toBe(want.length);
  for (let i = 0; i < want.length; i += 1) {
    const d = Math.abs((got[i] as number) - (want[i] as number));
    if (!(d < tol)) {
      expect.fail(`${label}[${i}]: ${got[i]} vs ${want[i]}`);
    }
  }
};

/** Flatten Vector2 etc. in parameters for compare; classes differ. */
const plain = (v: unknown): unknown =>
  JSON.parse(
    JSON.stringify(v, (_k, x) =>
      x && typeof x === 'object' && 'x' in x && 'y' in x && !('z' in x) ? { x: x.x, y: x.y } : x,
    ),
  );

const compare = (ours: any, ref: any): void => {
  expect(ours.type).toBe(ref.type);
  expect(plain(ours.parameters)).toEqual(plain(ref.parameters));
  expect(Object.keys(ours.attributes)).toEqual(Object.keys(ref.attributes));
  for (const name of ['position', 'normal', 'uv']) {
    const a = ours.getAttribute(name);
    const b = ref.getAttribute(name);
    expect(a.itemSize, name).toBe(b.itemSize);
    expect(a.array.constructor.name, name).toBe(b.array.constructor.name);
    near(a.array, b.array, name);
  }
  if (ref.index === null) {
    expect(ours.index).toBeNull();
  } else {
    expect(ours.index.array.constructor.name).toBe(ref.index.array.constructor.name);
    expect(Array.from(ours.index.array)).toEqual(Array.from(ref.index.array));
  }
  expect(ours.groups).toEqual(ref.groups);
};

const cases: Array<[string, unknown[][]]> = [
  ['PlaneGeometry', [[], [2, 3], [4, 2, 3, 5], [1.5, 0.5, 7.6, 1.2]]],
  ['BoxGeometry', [[], [2, 3, 4], [1, 2, 3, 3, 5, 7], [2, 1, 0.5, 2.7, 1, 4]]],
  [
    'SphereGeometry',
    [
      [],
      [2, 7, 5],
      [1, 2, 1],
      [1.5, 9, 7, 0.3, Math.PI],
      [1, 8, 6, 0, Math.PI * 2, 0.4, 1.2],
      [1, 5, 3, 1, 2, 0, Math.PI / 2],
    ],
  ],
  [
    'CylinderGeometry',
    [
      [],
      [0.5, 1.5, 2, 7, 3],
      [1, 1, 1, 5, 2, true],
      [0, 1, 2, 9, 2],
      [1, 0, 2, 6, 1],
      [1, 2, 3, 8, 4, false, 0.5, Math.PI],
    ],
  ],
  ['ConeGeometry', [[], [2, 3, 7, 3], [1, 1, 5, 2, true], [1, 2, 6, 1, false, 1, 2]]],
  ['CircleGeometry', [[], [2, 7], [1, 2], [1.5, 9, 0.5, Math.PI]]],
  ['RingGeometry', [[], [0.2, 2, 7, 3], [1, 2, 2, 0], [0.5, 1, 9, 2, 0.3, Math.PI * 1.5]]],
  ['TorusGeometry', [[], [2, 0.5, 7, 13], [1, 0.3, 5, 9, Math.PI], [3, 1, 3, 5, 1.2]]],
  [
    'CapsuleGeometry',
    [[], [0.5, 2, 3, 7, 2], [1, 0, 1, 3], [2, 1.5, 5, 9, 4], [1, -1, 2.5, 4.7, 1.3]],
  ],
  ['TorusKnotGeometry', [[], [2, 0.5, 33, 7], [1, 0.3, 50, 5, 3, 7], [1, 0.4, 20, 3, 5, 2]]],
  ['TetrahedronGeometry', [[], [2, 1], [1.5, 2]]],
  ['OctahedronGeometry', [[], [2, 1], [1.5, 2]]],
  ['IcosahedronGeometry', [[], [2, 1], [1.5, 2]]],
  ['DodecahedronGeometry', [[], [2, 1], [1.5, 2]]],
];

describe('geometries parity with three r180', () => {
  for (const [name, sets] of cases) {
    it(name, () => {
      for (const args of sets) {
        compare(new (G as any)[name](...args), new T[name](...args));
      }
    });
  }

  it('LatheGeometry', () => {
    compare(new G.LatheGeometry(), new T.LatheGeometry());
    const profile = [
      [0, -1],
      [0.6, -0.8],
      [0.9, -0.2],
      [0.7, 0.4],
      [0.3, 0.9],
      [0.1, 1],
    ] as const;
    const sets: Array<[number?, number?, number?]> = [[], [7], [5, 0.3, Math.PI], [9, 1, 10]];
    for (const extra of sets) {
      const ours = new G.LatheGeometry(
        profile.map(([x, y]) => new Vector2(x, y)),
        ...extra,
      );
      const ref = new T.LatheGeometry(
        profile.map(([x, y]) => new T.Vector2(x, y)),
        ...extra,
      );
      compare(ours, ref);
    }
  });

  it('PolyhedronGeometry', () => {
    const vertices = [1, 1, 1, -1, -1, 1, -1, 1, -1, 1, -1, -1, 0, 0, 2];
    const indices = [2, 1, 0, 0, 3, 2, 1, 3, 0, 2, 3, 1, 0, 1, 4];
    for (const detail of [0, 1, 2]) {
      for (const radius of [1, 2.5]) {
        compare(
          new G.PolyhedronGeometry(vertices, indices, radius, detail),
          new T.PolyhedronGeometry(vertices, indices, radius, detail),
        );
      }
    }
    compare(new G.PolyhedronGeometry(), new T.PolyhedronGeometry());
  });

  it('copy carries parameters like three', () => {
    const src = new G.BoxGeometry(1, 2, 3, 2, 2, 2);
    const dst = new G.BoxGeometry().copy(src);
    const ref = new T.BoxGeometry().copy(new T.BoxGeometry(1, 2, 3, 2, 2, 2));
    compare(dst, ref);
    const cone = new G.ConeGeometry().copy(new G.ConeGeometry(2, 3, 5));
    compare(cone, new T.ConeGeometry().copy(new T.ConeGeometry(2, 3, 5)));
  });
});

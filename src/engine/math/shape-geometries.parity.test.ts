import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import { CatmullRomCurve3, Path, QuadraticBezierCurve3, Shape } from './curves';
import { ExtrudeGeometry, ShapeGeometry, TubeGeometry } from './shape-geometries';
import { Vector2, Vector3 } from './vector';

const near = (got: ArrayLike<number>, want: ArrayLike<number>, tol = 1e-5, label = ''): void => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i += 1) {
    expect(
      Math.abs((got[i] as number) - (want[i] as number)),
      `${label} index ${i}: ${got[i]} vs ${want[i]}`,
    ).toBeLessThan(tol);
  }
};

/** Attribute names/order, itemSize, arrays, index, and groups must match three. */
const sameGeometry = (ours: any, ref: any): void => {
  expect(ours.type).toBe(ref.type);
  expect(Object.keys(ours.attributes)).toEqual(Object.keys(ref.attributes));
  for (const name of Object.keys(ref.attributes)) {
    expect(ours.attributes[name].itemSize, name).toBe(ref.attributes[name].itemSize);
    near(ours.attributes[name].array, ref.attributes[name].array, 1e-5, name);
  }
  if (ref.index === null) {
    expect(ours.index).toBeNull();
  } else {
    expect(Array.from(ours.index.array)).toEqual(Array.from(ref.index.array));
    expect(ours.index.array.constructor).toBe(ref.index.array.constructor);
  }
  expect(ours.groups).toEqual(ref.groups);
};

type Lib = {
  Shape: any;
  Path: any;
  Vector2: any;
  Vector3: any;
  CatmullRomCurve3: any;
  QuadraticBezierCurve3: any;
};
const OURS: Lib = { Shape, Path, Vector2, Vector3, CatmullRomCurve3, QuadraticBezierCurve3 };
const REF: Lib = T as unknown as Lib;

/** Rounded-rect outline + circle hole + triangle hole—lines, quadratics, arcs. */
const holedShape = (L: Lib): any => {
  const s = new L.Shape();
  s.moveTo(-2, -1.5);
  s.lineTo(1.5, -1.5);
  s.quadraticCurveTo(2, -1.5, 2, -1);
  s.lineTo(2, 1.5);
  s.lineTo(-2, 1.5);
  s.lineTo(-2, -1.5);
  const hole = new L.Path();
  hole.absarc(-0.5, 0, 0.6, 0, Math.PI * 2, true);
  s.holes.push(hole);
  s.holes.push(
    new L.Path([new L.Vector2(0.8, 0.2), new L.Vector2(1.5, 0.2), new L.Vector2(1.1, 1)]),
  );
  return s;
};
/** CCW star to hit reverse branch. */
const starShape = (L: Lib): any =>
  new L.Shape(
    Array.from({ length: 10 }, (_, i) => {
      const a = (i / 10) * Math.PI * 2;
      const r = i % 2 ? 0.5 : 1.2;
      return new L.Vector2(Math.cos(a) * r, Math.sin(a) * r);
    }),
  );
const pathPoints = (L: Lib): any[] =>
  [
    [0, 0, 0],
    [1, 2, 0.5],
    [3, 2.5, -1],
    [4, 0.5, 0],
    [6, 1, 2],
  ].map(([x, y, z]) => new L.Vector3(x, y, z));

describe('shape geometries parity with three r180', () => {
  it('ShapeGeometry: default, single shape with holes, shape array with groups', () => {
    sameGeometry(new ShapeGeometry(), new T.ShapeGeometry());
    sameGeometry(new ShapeGeometry(holedShape(OURS), 7), new T.ShapeGeometry(holedShape(REF), 7));
    const ours = new ShapeGeometry([holedShape(OURS), starShape(OURS)], 5);
    const ref = new T.ShapeGeometry([holedShape(REF), starShape(REF)], 5);
    sameGeometry(ours, ref);
    expect(ours.parameters.curveSegments).toBe(5);
  });

  it('ExtrudeGeometry: default options (bevel on)', () => {
    sameGeometry(new ExtrudeGeometry(), new T.ExtrudeGeometry());
  });

  it('ExtrudeGeometry: no bevel, steps > 1', () => {
    const opts = { depth: 0.7, bevelEnabled: false, steps: 3, curveSegments: 6 };
    sameGeometry(
      new ExtrudeGeometry(holedShape(OURS), opts),
      new T.ExtrudeGeometry(holedShape(REF), { ...opts }),
    );
    sameGeometry(
      new ExtrudeGeometry(starShape(OURS), opts),
      new T.ExtrudeGeometry(starShape(REF), { ...opts }),
    );
  });

  it('ExtrudeGeometry: bevel with offset, several segments, hole, shape array', () => {
    const opts = {
      depth: 1.3,
      steps: 2,
      bevelThickness: 0.15,
      bevelSize: 0.1,
      bevelOffset: 0.02,
      bevelSegments: 4,
      curveSegments: 5,
    };
    sameGeometry(
      new ExtrudeGeometry(holedShape(OURS), opts),
      new T.ExtrudeGeometry(holedShape(REF), { ...opts }),
    );
    sameGeometry(
      new ExtrudeGeometry([starShape(OURS), holedShape(OURS)], opts),
      new T.ExtrudeGeometry([starShape(REF), holedShape(REF)], { ...opts }),
    );
  });

  it('ExtrudeGeometry: extrudePath along a CatmullRomCurve3', () => {
    const shape = (L: Lib): any =>
      new L.Shape([new L.Vector2(0, 0.3), new L.Vector2(-0.3, -0.2), new L.Vector2(0.3, -0.2)]);
    const ours = new ExtrudeGeometry(shape(OURS), {
      steps: 40,
      extrudePath: new CatmullRomCurve3(pathPoints(OURS)),
    });
    const ref = new T.ExtrudeGeometry(shape(REF), {
      steps: 40,
      extrudePath: new T.CatmullRomCurve3(pathPoints(REF)),
    });
    sameGeometry(ours, ref);
    sameGeometry(
      new ExtrudeGeometry(holedShape(OURS), {
        steps: 12,
        extrudePath: new CatmullRomCurve3(pathPoints(OURS), false, 'catmullrom', 0.3),
      }),
      new T.ExtrudeGeometry(holedShape(REF), {
        steps: 12,
        extrudePath: new T.CatmullRomCurve3(pathPoints(REF), false, 'catmullrom', 0.3),
      }),
    );
  });

  it('ExtrudeGeometry: custom UVGenerator is called like three', () => {
    const gen = (V: any): any => ({
      generateTopUV: (_g: unknown, v: number[], a: number, b: number, c: number) => [
        new V(v[a * 3]! * 2, 0),
        new V(b, 1),
        new V(c, 2),
      ],
      generateSideWallUV: (
        _g: unknown,
        _v: number[],
        a: number,
        b: number,
        c: number,
        d: number,
      ) => [new V(a, 0), new V(b, 0), new V(c, 1), new V(d, 1)],
    });
    const opts = { depth: 0.5, bevelEnabled: false };
    sameGeometry(
      new ExtrudeGeometry(starShape(OURS), { ...opts, UVGenerator: gen(Vector2) }),
      new T.ExtrudeGeometry(starShape(REF), { ...opts, UVGenerator: gen(T.Vector2) }),
    );
  });

  it('TubeGeometry: default, open and closed CatmullRom paths, exposed frames', () => {
    sameGeometry(new TubeGeometry(), new T.TubeGeometry());
    for (const closed of [false, true]) {
      for (const type of ['centripetal', 'catmullrom']) {
        const ours = new TubeGeometry(
          new CatmullRomCurve3(pathPoints(OURS), closed, type, 0.4),
          60,
          0.27,
          12,
          closed,
        );
        const ref = new T.TubeGeometry(
          new T.CatmullRomCurve3(pathPoints(REF), closed, type, 0.4),
          60,
          0.27,
          12,
          closed,
        );
        sameGeometry(ours, ref);
        for (const key of ['tangents', 'normals', 'binormals'] as const) {
          expect(ours[key].length).toBe(ref[key].length);
          near(
            ours[key].flatMap((v) => [v.x, v.y, v.z]),
            ref[key].flatMap((v: any) => [v.x, v.y, v.z]),
            1e-9,
          );
        }
        expect(ours.parameters.closed).toBe(closed);
      }
    }
  });
});

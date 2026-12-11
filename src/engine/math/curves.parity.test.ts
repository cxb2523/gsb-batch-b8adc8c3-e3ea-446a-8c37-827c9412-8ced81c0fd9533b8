import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import {
  ArcCurve,
  CatmullRomCurve3,
  CubicBezierCurve,
  CubicBezierCurve3,
  type Curve,
  type CurveVector,
  EllipseCurve,
  LineCurve,
  LineCurve3,
  Path,
  QuadraticBezierCurve,
  QuadraticBezierCurve3,
  Shape,
  ShapePath,
  ShapeUtils,
  SplineCurve,
} from './curves';
import { Vector2, Vector3 } from './vector';

const rng = (() => {
  let s = 0x2c1b3c6d;
  return (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
})();
const flat = (pts: Array<{ x: number; y: number; z?: number }>): number[] =>
  pts.flatMap((p) => (p.z === undefined ? [p.x, p.y] : [p.x, p.y, p.z]));
const near = (got: ArrayLike<number>, want: ArrayLike<number>, tol = 1e-9): void => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i += 1) {
    expect(
      Math.abs((got[i] as number) - (want[i] as number)),
      `index ${i}: ${got[i]} vs ${want[i]}`,
    ).toBeLessThan(tol);
  }
};
const r3 = (): [number, number, number] => [rng() * 5, rng() * 5, rng() * 5];

/** Compare point, equidistant samples, length, tangent at same t (Frenet on 3D). */
function compareCurve<V extends CurveVector<V>>(ours: Curve<V>, ref: any, is3d: boolean): void {
  near(flat(ours.getPoints(17) as any), flat(ref.getPoints(17)));
  near(flat(ours.getSpacedPoints(23) as any), flat(ref.getSpacedPoints(23)));
  near(ours.getLengths(), ref.getLengths());
  near(ours.getLengths(50), ref.getLengths(50));
  expect(Math.abs(ours.getLength() - ref.getLength())).toBeLessThan(1e-9);
  for (const u of [0, 0.13, 0.5, 0.77, 1]) {
    near(flat([ours.getTangent(u) as any]), flat([ref.getTangent(u)]));
    near(flat([ours.getTangentAt(u) as any]), flat([ref.getTangentAt(u)]));
    expect(Math.abs(ours.getUtoTmapping(u) - ref.getUtoTmapping(u))).toBeLessThan(1e-12);
  }
  if (is3d) {
    for (const closed of [false, true]) {
      const a = ours.computeFrenetFrames(20, closed);
      const b = ref.computeFrenetFrames(20, closed);
      near(flat(a.tangents), flat(b.tangents), 1e-9);
      near(flat(a.normals), flat(b.normals), 1e-9);
      near(flat(a.binormals), flat(b.binormals), 1e-9);
    }
  }
  const c = ours.clone();
  near(flat(c.getPoints(5) as any), flat(ref.getPoints(5)));
}

describe('curves parity with three r180', () => {
  it('LineCurve / LineCurve3', () => {
    compareCurve(
      new LineCurve(new Vector2(1, 2), new Vector2(-3, 4)),
      new T.LineCurve(new T.Vector2(1, 2), new T.Vector2(-3, 4)),
      false,
    );
    const [a, b] = [r3(), r3()];
    compareCurve(
      new LineCurve3(new Vector3(...a), new Vector3(...b)),
      new T.LineCurve3(new T.Vector3(...a), new T.Vector3(...b)),
      true,
    );
  });

  it('quadratic and cubic Bezier curves, 2D and 3D', () => {
    for (let k = 0; k < 4; k += 1) {
      const p = [r3(), r3(), r3(), r3()];
      compareCurve(
        new QuadraticBezierCurve(
          ...(p.slice(0, 3).map(([x, y]) => new Vector2(x, y)) as [Vector2, Vector2, Vector2]),
        ),
        new T.QuadraticBezierCurve(...p.slice(0, 3).map(([x, y]) => new T.Vector2(x, y))),
        false,
      );
      compareCurve(
        new CubicBezierCurve(
          ...(p.map(([x, y]) => new Vector2(x, y)) as [Vector2, Vector2, Vector2, Vector2]),
        ),
        new T.CubicBezierCurve(...p.map(([x, y]) => new T.Vector2(x, y))),
        false,
      );
      compareCurve(
        new QuadraticBezierCurve3(
          ...(p.slice(0, 3).map((q) => new Vector3(...q)) as [Vector3, Vector3, Vector3]),
        ),
        new T.QuadraticBezierCurve3(...p.slice(0, 3).map((q) => new T.Vector3(...q))),
        true,
      );
      compareCurve(
        new CubicBezierCurve3(
          ...(p.map((q) => new Vector3(...q)) as [Vector3, Vector3, Vector3, Vector3]),
        ),
        new T.CubicBezierCurve3(...p.map((q) => new T.Vector3(...q))),
        true,
      );
    }
  });

  it('EllipseCurve / ArcCurve with rotation, clockwise and wrap-around angles', () => {
    const cases: Array<[number, number, number, number, number, number, boolean, number]> = [
      [0, 0, 1, 1, 0, Math.PI * 2, false, 0],
      [1, -2, 3, 1.5, 0.3, 2.1, true, 0.4],
      [0.5, 0.5, 2, 2, 2, 0.5, false, 0],
      [0, 0, 1, 2, 1, 1, false, 0],
      [0, 0, 1, 2, -1, 7, true, -0.7],
    ];
    for (const c of cases) {
      compareCurve(new EllipseCurve(...c), new T.EllipseCurve(...c), false);
    }
    compareCurve(new ArcCurve(1, 2, 3, 0.2, 4, true), new T.ArcCurve(1, 2, 3, 0.2, 4, true), false);
  });

  it('SplineCurve', () => {
    const pts = Array.from({ length: 7 }, () => [rng() * 3, rng() * 3] as const);
    compareCurve(
      new SplineCurve(pts.map(([x, y]) => new Vector2(x, y))),
      new T.SplineCurve(pts.map(([x, y]) => new T.Vector2(x, y))),
      false,
    );
  });

  it('CatmullRomCurve3: centripetal / chordal / catmullrom, open and closed, tension', () => {
    const pts = Array.from({ length: 8 }, r3);
    for (const type of ['centripetal', 'chordal', 'catmullrom']) {
      for (const closed of [false, true]) {
        for (const tension of [0.5, 0.2]) {
          compareCurve(
            new CatmullRomCurve3(
              pts.map((p) => new Vector3(...p)),
              closed,
              type,
              tension,
            ),
            new T.CatmullRomCurve3(
              pts.map((p) => new T.Vector3(...p)),
              closed,
              type,
              tension,
            ),
            true,
          );
        }
      }
    }
  });

  it('Path built from every command matches getPoints / getSpacedPoints / lengths', () => {
    const build = (p: any): any => {
      p.moveTo(0, 0);
      p.lineTo(2, 0);
      p.quadraticCurveTo(3, 1, 2, 2);
      p.bezierCurveTo(1.5, 3, 0.5, 3, 0, 2);
      p.splineThru([
        new (p instanceof Path ? Vector2 : T.Vector2)(-1, 1.5),
        new (p instanceof Path ? Vector2 : T.Vector2)(-0.5, 0.5),
      ]);
      p.arc(0.2, 0, 0.3, Math.PI, 0, true);
      p.ellipse(0, -0.5, 0.4, 0.2, 0, Math.PI, false, 0.3);
      p.absarc(1, -1, 0.5, 0, Math.PI / 2);
      p.absellipse(3, -1, 0.5, 0.25, 0, Math.PI * 1.5, true, 0.1);
      p.closePath();
      return p;
    };
    const ours = build(new Path());
    const ref = build(new T.Path());
    expect(ours.curves.map((c: any) => c.type)).toEqual(ref.curves.map((c: any) => c.type));
    for (const d of [1, 5, 12]) {
      near(flat(ours.getPoints(d)), flat(ref.getPoints(d)));
    }
    near(flat(ours.getSpacedPoints(60)), flat(ref.getSpacedPoints(60)));
    near(ours.getCurveLengths(), ref.getCurveLengths());
    expect(Math.abs(ours.getLength() - ref.getLength())).toBeLessThan(1e-9);
    near(flat([ours.getPoint(0.37)]), flat([ref.getPoint(0.37)]));
    near(flat([ours.getTangentAt(0.61)]), flat([ref.getTangentAt(0.61)]));
    ours.autoClose = true;
    ref.autoClose = true;
    near(flat(ours.getPoints(4)), flat(ref.getPoints(4)));
    near(flat(ours.getSpacedPoints(9)), flat(ref.getSpacedPoints(9)));
    const cloned = ours.clone();
    expect(cloned).toBeInstanceOf(Path);
    near(flat(cloned.getPoints(6)), flat(ref.getPoints(6)));
  });

  it('Shape holes, getPointsHoles and extractPoints', () => {
    const mk = (S: any, P: any, V: any): any => {
      const s = new S([new V(-2, -2), new V(2, -2), new V(2, 2), new V(-2, 2)]);
      const h = new P();
      h.absarc(0, 0, 1, 0, Math.PI * 2, true);
      s.holes.push(h);
      s.holes.push(new P([new V(1.2, 1.2), new V(1.8, 1.2), new V(1.5, 1.8)]));
      return s;
    };
    const ours = mk(Shape, Path, Vector2);
    const ref = mk(T.Shape, T.Path, T.Vector2);
    const a = ours.extractPoints(8);
    const b = ref.extractPoints(8);
    near(flat(a.shape), flat(b.shape));
    expect(a.holes.length).toBe(b.holes.length);
    a.holes.forEach((h: Vector2[], i: number) => near(flat(h), flat(b.holes[i])));
    expect(ours.type).toBe('Shape');
    expect(ours.clone().holes.length).toBe(2);
  });

  it('ShapeUtils area / isClockWise / triangulateShape (with holes, many points)', () => {
    const toV = (V: any, pts: number[][]): any[] => pts.map(([x, y]) => new V(x, y));
    const outer = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ];
    const holes = [
      [
        [2, 2],
        [2, 4],
        [4, 4],
        [4, 2],
      ],
      [
        [6, 6],
        [6, 8],
        [8, 8],
        [8, 6],
      ],
    ];
    expect(ShapeUtils.area(toV(Vector2, outer))).toBe(T.ShapeUtils.area(toV(T.Vector2, outer)));
    expect(ShapeUtils.isClockWise(toV(Vector2, outer))).toBe(
      T.ShapeUtils.isClockWise(toV(T.Vector2, outer)),
    );
    expect(
      ShapeUtils.triangulateShape(
        toV(Vector2, outer),
        holes.map((h) => toV(Vector2, h)),
      ),
    ).toEqual(
      T.ShapeUtils.triangulateShape(
        toV(T.Vector2, outer),
        holes.map((h) => toV(T.Vector2, h)),
      ),
    );
    // >80 points uses z-order hash; wavy star outline with one circular hole
    const star = Array.from({ length: 120 }, (_, i) => {
      const a = (i / 120) * Math.PI * 2;
      const r = 5 + (i % 2 ? 1.5 : 0) + rng() * 0.3;
      return [Math.cos(a) * r, Math.sin(a) * r];
    });
    const circle = Array.from({ length: 40 }, (_, i) => {
      const a = -(i / 40) * Math.PI * 2;
      return [Math.cos(a) * 2 + 0.3, Math.sin(a) * 2];
    });
    const dupEnd = [...star, star[0]!];
    expect(ShapeUtils.triangulateShape(toV(Vector2, dupEnd), [toV(Vector2, circle)])).toEqual(
      T.ShapeUtils.triangulateShape(toV(T.Vector2, dupEnd), [toV(T.Vector2, circle)]),
    );
    // Self-intersecting (bowtie) uses cureLocalIntersections / splitEarcut
    const bow = [
      [0, 0],
      [4, 4],
      [4, 0],
      [0, 4],
      [2, 6],
      [-1, 3],
    ];
    expect(ShapeUtils.triangulateShape(toV(Vector2, bow), [])).toEqual(
      T.ShapeUtils.triangulateShape(toV(T.Vector2, bow), []),
    );
  });

  it('ShapePath.toShapes assigns holes by winding', () => {
    const fill = (sp: any): any => {
      sp.moveTo(0, 0).lineTo(0, 10).lineTo(10, 10).lineTo(10, 0).lineTo(0, 0);
      sp.moveTo(2, 2).lineTo(4, 2).lineTo(4, 4).lineTo(2, 4).lineTo(2, 2);
      sp.moveTo(20, 0).lineTo(20, 5).lineTo(25, 5).lineTo(25, 0).lineTo(20, 0);
      sp.moveTo(21, 1).lineTo(22, 1).lineTo(22, 2).lineTo(21, 2).lineTo(21, 1);
      return sp;
    };
    for (const ccw of [false, true]) {
      const a = fill(new ShapePath()).toShapes(ccw);
      const b = fill(new T.ShapePath()).toShapes(ccw);
      expect(a.length).toBe(b.length);
      a.forEach((s: Shape, i: number) => {
        near(flat(s.getPoints()), flat(b[i].getPoints()));
        expect(s.holes.length).toBe(b[i].holes.length);
        s.holes.forEach((h, j) => near(flat(h.getPoints()), flat(b[i].holes[j].getPoints())));
      });
    }
  });
});

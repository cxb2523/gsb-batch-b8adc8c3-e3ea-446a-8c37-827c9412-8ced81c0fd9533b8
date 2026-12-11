import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import { Color, Euler, Matrix4, Quaternion, Vector3 } from './vector';

const ORDERS = ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY'] as const;
const TOL = 1e-5;

// Fixed seed for reproducible failures
const rng = (() => {
  let s = 0x2f6b9a1d;
  return (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
})();
const angle = (): number => rng() * Math.PI;
const CASES = 64;

const near = (got: ArrayLike<number>, want: ArrayLike<number>, tol = TOL): void => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i += 1) {
    expect(
      Math.abs((got[i] as number) - (want[i] as number)),
      `index ${i}: ${got[i]} vs ${want[i]}`,
    ).toBeLessThan(tol);
  }
};
const q4 = (q: { x: number; y: number; z: number; w: number }): number[] => [q.x, q.y, q.z, q.w];
const v3 = (v: { x: number; y: number; z: number }): number[] => [v.x, v.y, v.z];
// q and -q are same rotation: canonicalize w ≥ 0 before compare
const canon = (q: number[]): number[] => ((q[3] ?? 0) < 0 ? q.map((v) => -v) : q);
const randMatrix = (): { ours: Matrix4; ref: any } => {
  const arr = Array.from({ length: 16 }, () => rng() * 3);
  return { ours: new Matrix4().fromArray(arr), ref: new T.Matrix4().fromArray(arr) };
};
const randTRS = (): { ours: Matrix4; ref: any; parts: number[] } => {
  const [x, y, z, w] = [rng(), rng(), rng(), rng()];
  const p = [rng() * 10, rng() * 10, rng() * 10];
  const s = [0.2 + Math.abs(rng()) * 3, 0.2 + Math.abs(rng()) * 3, 0.2 + Math.abs(rng()) * 3];
  const ours = new Matrix4().compose(
    new Vector3(p[0], p[1], p[2]),
    new Quaternion().set(x, y, z, w).normalize(),
    new Vector3(s[0], s[1], s[2]),
  );
  const ref = new T.Matrix4().compose(
    new T.Vector3(p[0], p[1], p[2]),
    new T.Quaternion(x, y, z, w).normalize(),
    new T.Vector3(s[0], s[1], s[2]),
  );
  return { ours, ref, parts: [...p, ...s] };
};

describe('Quaternion parity with three r180', () => {
  it('setFromEuler, every order', () => {
    for (const order of ORDERS) {
      for (let i = 0; i < CASES; i += 1) {
        const [a, b, c] = [angle(), angle(), angle()];
        near(
          q4(new Quaternion().setFromEuler(new Euler(a, b, c, order))),
          q4(new T.Quaternion().setFromEuler(new T.Euler(a, b, c, order))),
        );
      }
    }
  });

  it('setFromRotationMatrix', () => {
    for (let i = 0; i < CASES; i += 1) {
      const e = [angle(), angle(), angle()] as const;
      const m = new Matrix4().makeRotationFromEuler(new Euler(...e, 'YXZ'));
      const rm = new T.Matrix4().makeRotationFromEuler(new T.Euler(...e, 'YXZ'));
      near(
        q4(new Quaternion().setFromRotationMatrix(m)),
        q4(new T.Quaternion().setFromRotationMatrix(rm)),
      );
    }
  });

  it('setFromUnitVectors, including opposite vectors', () => {
    const pairs: [number[], number[]][] = [
      [
        [1, 0, 0],
        [-1, 0, 0],
      ],
      [
        [0, 0, 1],
        [0, 0, -1],
      ],
      [
        [0, 1, 0],
        [0, 1, 0],
      ],
    ];
    for (let i = 0; i < CASES; i += 1) {
      pairs.push([
        [rng(), rng(), rng()],
        [rng(), rng(), rng()],
      ]);
    }
    for (const [a, b] of pairs) {
      const ours = new Quaternion().setFromUnitVectors(
        new Vector3(a[0], a[1], a[2]).normalize(),
        new Vector3(b[0], b[1], b[2]).normalize(),
      );
      const ref = new T.Quaternion().setFromUnitVectors(
        new T.Vector3(a[0], a[1], a[2]).normalize(),
        new T.Vector3(b[0], b[1], b[2]).normalize(),
      );
      near(q4(ours), q4(ref));
    }
  });

  it('normalize, including the zero quaternion', () => {
    near(
      q4(new Quaternion().set(0, 0, 0, 0).normalize()),
      q4(new T.Quaternion(0, 0, 0, 0).normalize()),
    );
    for (let i = 0; i < CASES; i += 1) {
      const c = [rng() * 4, rng() * 4, rng() * 4, rng() * 4] as const;
      near(q4(new Quaternion().set(...c).normalize()), q4(new T.Quaternion(...c).normalize()));
    }
  });

  it('slerp along the short arc, at the ends and for near-equal inputs', () => {
    const ts = [0, 0.25, 0.5, 0.8, 1];
    for (let i = 0; i < CASES; i += 1) {
      const a = [rng(), rng(), rng(), rng()] as const;
      const b = [rng(), rng(), rng(), rng()] as const;
      for (const t of ts) {
        const ours = new Quaternion()
          .set(...a)
          .normalize()
          .slerp(new Quaternion().set(...b).normalize(), t);
        const ref = new T.Quaternion(...a).normalize().slerp(new T.Quaternion(...b).normalize(), t);
        near(q4(ours), q4(ref));
      }
    }
    const same = new Quaternion().set(0.1, 0.2, 0.3, 0.9).normalize();
    near(q4(same.clone().slerp(same.clone(), 0.5)), q4(same));
  });
});

describe('Euler parity with three r180', () => {
  it('setFromQuaternion, every order', () => {
    for (const order of ORDERS) {
      for (let i = 0; i < CASES; i += 1) {
        const c = [rng(), rng(), rng(), rng()] as const;
        const ours = new Euler().setFromQuaternion(new Quaternion().set(...c).normalize(), order);
        const ref = new T.Euler().setFromQuaternion(new T.Quaternion(...c).normalize(), order);
        near(v3(ours), v3(ref));
        expect(ours.order).toBe(order);
      }
    }
  });

  it('reorder keeps the same rotation', () => {
    for (let i = 0; i < CASES; i += 1) {
      const e = [angle(), angle() / 2, angle()] as const;
      const ours = new Euler(...e, 'XYZ');
      const before = canon(q4(new Quaternion().setFromEuler(ours)));
      ours.reorder('ZYX');
      expect(ours.order).toBe('ZYX');
      near(canon(q4(new Quaternion().setFromEuler(ours))), before);
      near(v3(ours), v3(new T.Euler(...e, 'XYZ').reorder('ZYX')));
    }
  });
});

describe('Matrix4 parity with three r180', () => {
  it('multiplyMatrices, multiply, premultiply, including aliasing this', () => {
    for (let i = 0; i < CASES; i += 1) {
      const a = randMatrix();
      const b = randMatrix();
      near(
        new Matrix4().multiplyMatrices(a.ours, b.ours).elements,
        new T.Matrix4().multiplyMatrices(a.ref, b.ref).elements,
        1e-4,
      );
      near(a.ours.clone().multiply(b.ours).elements, a.ref.clone().multiply(b.ref).elements, 1e-4);
      near(
        a.ours.clone().premultiply(b.ours).elements,
        a.ref.clone().premultiply(b.ref).elements,
        1e-4,
      );
    }
  });

  it('invert, determinant and transpose; singular matrices become zero', () => {
    for (let i = 0; i < CASES; i += 1) {
      const m = randTRS();
      near(m.ours.clone().invert().elements, m.ref.clone().invert().elements, 1e-4);
      expect(Math.abs(m.ours.determinant() - m.ref.determinant())).toBeLessThan(1e-3);
      const r = randMatrix();
      near(r.ours.clone().transpose().elements, r.ref.clone().transpose().elements);
    }
    near(
      new Matrix4().makeScale(1, 0, 1).invert().elements,
      new T.Matrix4().makeScale(1, 0, 1).invert().elements,
    );
  });

  it('makeRotationFromQuaternion and makeRotationFromEuler, every order', () => {
    for (const order of ORDERS) {
      for (let i = 0; i < CASES; i += 1) {
        const e = [angle(), angle(), angle()] as const;
        near(
          new Matrix4().makeRotationFromEuler(new Euler(...e, order)).elements,
          new T.Matrix4().makeRotationFromEuler(new T.Euler(...e, order)).elements,
        );
      }
    }
  });

  it('compose and decompose, including a mirrored scale', () => {
    for (let i = 0; i < CASES; i += 1) {
      const m = randTRS();
      near(m.ours.elements, m.ref.elements);
      const [p, q, s] = [new Vector3(), new Quaternion(), new Vector3()];
      const [rp, rq, rs] = [new T.Vector3(), new T.Quaternion(), new T.Vector3()];
      m.ours.decompose(p, q, s);
      m.ref.decompose(rp, rq, rs);
      near(v3(p), v3(rp));
      near(q4(q), q4(rq));
      near(v3(s), v3(rs));
    }
    const mirrored = new Matrix4().makeScale(-2, 1, 3);
    const [p, q, s] = [new Vector3(), new Quaternion(), new Vector3()];
    const [rp, rq, rs] = [new T.Vector3(), new T.Quaternion(), new T.Vector3()];
    mirrored.decompose(p, q, s);
    new T.Matrix4().makeScale(-2, 1, 3).decompose(rp, rq, rs);
    near(v3(s), v3(rs));
    near(q4(q), q4(rq));
  });

  it('extractRotation drops scale and translation', () => {
    for (let i = 0; i < CASES; i += 1) {
      const m = randTRS();
      near(
        new Matrix4().extractRotation(m.ours).elements,
        new T.Matrix4().extractRotation(m.ref).elements,
      );
    }
  });
});

describe('Vector3 rotations agree with three r180', () => {
  it('applyEuler, applyQuaternion and applyMatrix4', () => {
    for (let i = 0; i < CASES; i += 1) {
      const v = [rng() * 5, rng() * 5, rng() * 5] as const;
      const e = [angle(), angle(), angle()] as const;
      near(
        v3(new Vector3(...v).applyEuler(new Euler(...e, 'YXZ'))),
        v3(new T.Vector3(...v).applyEuler(new T.Euler(...e, 'YXZ'))),
      );
      const m = randTRS();
      near(
        v3(new Vector3(...v).applyMatrix4(m.ours)),
        v3(new T.Vector3(...v).applyMatrix4(m.ref)),
        1e-4,
      );
    }
  });

  it('a YXZ camera at rest looks down -Z (player.forward)', () => {
    const fwd = new Vector3(0, 0, -1).applyEuler(new Euler(0, Math.PI / 2, 0, 'YXZ'));
    near(v3(fwd), [-1, 0, 0]);
  });
});

describe('Color parity with three r180 (colour management on)', () => {
  const rgb = (c: { r: number; g: number; b: number }): number[] => [c.r, c.g, c.b];
  it('hex and #rrggbb are sRGB and stored linear; getHex round-trips', () => {
    for (const hex of [0x000000, 0xffffff, 0xffc28a, 0x3a6ea5, 0x0b0d0f, 0x808080]) {
      near(rgb(new Color(hex)), rgb(new T.Color(hex)));
      near(rgb(new Color().setHex(hex)), rgb(new T.Color().setHex(hex)));
      expect(new Color(hex).getHex()).toBe(new T.Color(hex).getHex());
    }
    near(rgb(new Color('#ffc28a')), rgb(new T.Color('#ffc28a')));
    near(rgb(new Color('#fa0')), rgb(new T.Color('#fa0')));
  });
  it('setRGB and three-argument construction are linear as given', () => {
    near(rgb(new Color(1, 0.55, 0.2)), rgb(new T.Color(1, 0.55, 0.2)));
    near(rgb(new Color().setRGB(0.3, 0.2, 0.1)), rgb(new T.Color().setRGB(0.3, 0.2, 0.1)));
  });
  it('convertSRGBToLinear / convertLinearToSRGB', () => {
    near(
      rgb(new Color(0.5, 0.25, 0.75).convertSRGBToLinear()),
      rgb(new T.Color(0.5, 0.25, 0.75).convertSRGBToLinear()),
    );
    near(
      rgb(new Color(0.5, 0.25, 0.75).convertLinearToSRGB()),
      rgb(new T.Color(0.5, 0.25, 0.75).convertLinearToSRGB()),
    );
  });
});

describe('Plane.applyMatrix4 matches three r180', () => {
  it('moves the plane with a rotation, translation and non-uniform scale', async () => {
    const { Plane } = await import('./stubs');
    const m = new Matrix4().makeRotationX(0.7).multiply(new Matrix4().makeScale(1, 2, 0.5));
    m.setPosition(3, -2, 5);
    const rm = new T.Matrix4().makeRotationX(0.7).multiply(new T.Matrix4().makeScale(1, 2, 0.5));
    rm.setPosition(3, -2, 5);
    const ours = new Plane(new Vector3(0, 1, 0), 0.01).applyMatrix4(m);
    const ref = new T.Plane(new T.Vector3(0, 1, 0), 0.01).applyMatrix4(rm);
    expect(ours.normal.x).toBeCloseTo(ref.normal.x, 6);
    expect(ours.normal.y).toBeCloseTo(ref.normal.y, 6);
    expect(ours.normal.z).toBeCloseTo(ref.normal.z, 6);
    expect(ours.constant).toBeCloseTo(ref.constant, 6);
  });
});

import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import { Mesh, Object3D, OrthographicCamera, PerspectiveCamera } from './stubs';
import { Euler, Matrix4, Quaternion, Vector3 } from './vector';

const TOL = 1e-5;
const rng = (() => {
  let s = 0x51ed27a3;
  return (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
})();
const near = (got: ArrayLike<number>, want: ArrayLike<number>, tol = TOL): void => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i += 1) {
    expect(
      Math.abs((got[i] as number) - (want[i] as number)),
      `index ${i}: ${got[i]} vs ${want[i]}`,
    ).toBeLessThan(tol);
  }
};
const v3 = (v: { x: number; y: number; z: number }): number[] => [v.x, v.y, v.z];
const q4 = (q: { x: number; y: number; z: number; w: number }): number[] => [q.x, q.y, q.z, q.w];
const ORDERS = ['XYZ', 'YXZ', 'ZXY', 'ZYX', 'YZX', 'XZY'] as const;

type Pair = { ours: Object3D; ref: any };

/** Apply same random transforms both sides; half via rotation components, half quaternion. */
const randomize = ({ ours, ref }: Pair, viaComponents: boolean): void => {
  const p = [rng() * 6, rng() * 6, rng() * 6] as const;
  const s = [
    0.5 + Math.abs(rng()) * 2,
    0.5 + Math.abs(rng()) * 2,
    0.5 + Math.abs(rng()) * 2,
  ] as const;
  ours.position.set(...p);
  ref.position.set(...p);
  ours.scale.set(...s);
  ref.scale.set(...s);
  const order = ORDERS[Math.floor(Math.abs(rng()) * ORDERS.length) % ORDERS.length] as string;
  const e = [rng() * 3, rng() * 1.4, rng() * 3] as const;
  if (viaComponents) {
    ours.rotation.order = order;
    ref.rotation.order = order;
    ours.rotation.x = e[0];
    ours.rotation.y = e[1];
    ours.rotation.z = e[2];
    ref.rotation.x = e[0];
    ref.rotation.y = e[1];
    ref.rotation.z = e[2];
  } else {
    const q = [rng(), rng(), rng(), rng()] as const;
    ours.quaternion.set(...q).normalize();
    ref.quaternion.set(...q).normalize();
  }
};

const tree = (): Pair[] => {
  const nodes: Pair[] = [{ ours: new Object3D(), ref: new T.Object3D() }];
  for (let i = 1; i < 6; i += 1) {
    const parent = nodes[Math.floor((i - 1) / 2)] as Pair;
    const n = { ours: new Object3D(), ref: new T.Object3D() };
    parent.ours.add(n.ours);
    parent.ref.add(n.ref);
    nodes.push(n);
  }
  nodes.forEach((n, i) => randomize(n, i % 2 === 0));
  return nodes;
};

describe('Object3D parity with three r180', () => {
  it('rotation and quaternion stay in sync both ways', () => {
    for (let i = 0; i < 32; i += 1) {
      const n = { ours: new Object3D(), ref: new T.Object3D() };
      randomize(n, true);
      near(q4(n.ours.quaternion), q4(n.ref.quaternion));
      randomize(n, false);
      near(v3(n.ours.rotation), v3(n.ref.rotation));
      expect(n.ours.rotation.order).toBe(n.ref.rotation.order);
    }
  });

  it('updateMatrixWorld, world position / quaternion / scale / direction, local <-> world', () => {
    for (let k = 0; k < 16; k += 1) {
      const nodes = tree();
      (nodes[0] as Pair).ours.updateMatrixWorld(true);
      (nodes[0] as Pair).ref.updateMatrixWorld(true);
      for (const { ours, ref } of nodes) {
        near(ours.matrixWorld.elements, ref.matrixWorld.elements, 1e-4);
        near(
          v3(ours.getWorldPosition(new Vector3())),
          v3(ref.getWorldPosition(new T.Vector3())),
          1e-4,
        );
        near(
          q4(ours.getWorldQuaternion(new Quaternion())),
          q4(ref.getWorldQuaternion(new T.Quaternion())),
          1e-4,
        );
        near(v3(ours.getWorldScale(new Vector3())), v3(ref.getWorldScale(new T.Vector3())), 1e-4);
        near(
          v3(ours.getWorldDirection(new Vector3())),
          v3(ref.getWorldDirection(new T.Vector3())),
          1e-4,
        );
        const p = [rng() * 3, rng() * 3, rng() * 3] as const;
        near(
          v3(ours.localToWorld(new Vector3(...p))),
          v3(ref.localToWorld(new T.Vector3(...p))),
          1e-4,
        );
        near(
          v3(ours.worldToLocal(new Vector3(...p))),
          v3(ref.worldToLocal(new T.Vector3(...p))),
          1e-3,
        );
      }
    }
  });

  it('getWorldPosition works without a prior updateMatrixWorld', () => {
    const nodes = tree();
    const leaf = nodes[5] as Pair;
    near(
      v3(leaf.ours.getWorldPosition(new Vector3())),
      v3(leaf.ref.getWorldPosition(new T.Vector3())),
      1e-4,
    );
  });

  it('rotateX/Y/Z, rotateOnWorldAxis, translateX/Z, applyQuaternion, applyMatrix4', () => {
    for (let k = 0; k < 32; k += 1) {
      const n = { ours: new Object3D(), ref: new T.Object3D() };
      randomize(n, k % 2 === 0);
      const [a, b, c, d] = [rng(), rng(), rng(), rng()];
      n.ours.rotateX(a).rotateY(b).rotateZ(c).translateX(d).translateZ(a);
      n.ref.rotateX(a).rotateY(b).rotateZ(c).translateX(d).translateZ(a);
      n.ours.rotateOnWorldAxis(new Vector3(0, 1, 0), b);
      n.ref.rotateOnWorldAxis(new T.Vector3(0, 1, 0), b);
      const q = [rng(), rng(), rng(), rng()] as const;
      n.ours.applyQuaternion(new Quaternion().set(...q).normalize());
      n.ref.applyQuaternion(new T.Quaternion(...q).normalize());
      const e = [rng(), rng(), rng()] as const;
      n.ours.applyMatrix4(
        new Matrix4().makeRotationFromEuler(new Euler(...e)).setPosition(1, 2, 3),
      );
      n.ref.applyMatrix4(
        new T.Matrix4().makeRotationFromEuler(new T.Euler(...e)).setPosition(1, 2, 3),
      );
      near(v3(n.ours.position), v3(n.ref.position), 1e-4);
      near(q4(n.ours.quaternion), q4(n.ref.quaternion), 1e-4);
      near(v3(n.ours.rotation), v3(n.ref.rotation), 1e-4);
      near(v3(n.ours.scale), v3(n.ref.scale), 1e-4);
    }
  });

  it('lookAt for objects and cameras, under a rotated parent', () => {
    for (let k = 0; k < 32; k += 1) {
      const parent = { ours: new Object3D(), ref: new T.Object3D() };
      randomize(parent, k % 2 === 0);
      const obj = { ours: new Object3D(), ref: new T.Object3D() };
      const cam = {
        ours: new PerspectiveCamera() as unknown as Object3D,
        ref: new T.PerspectiveCamera(),
      };
      for (const n of [obj, cam]) {
        parent.ours.add(n.ours);
        parent.ref.add(n.ref);
        randomize(n, true);
        const t = [rng() * 10, rng() * 10, rng() * 10] as const;
        n.ours.lookAt(new Vector3(...t));
        n.ref.lookAt(new T.Vector3(...t));
        near(q4(n.ours.quaternion), q4(n.ref.quaternion), 1e-4);
      }
      near(
        v3(cam.ours.getWorldDirection(new Vector3())),
        v3(cam.ref.getWorldDirection(new T.Vector3())),
        1e-4,
      );
    }
  });

  it('attach keeps the world transform; add moves a child from its old parent', () => {
    for (let k = 0; k < 16; k += 1) {
      const [a, b, c] = [0, 1, 2].map(() => ({ ours: new Object3D(), ref: new T.Object3D() })) as [
        Pair,
        Pair,
        Pair,
      ];
      [a, b, c].forEach((n, i) => randomize(n, i === 1));
      a.ours.add(c.ours);
      a.ref.add(c.ref);
      b.ours.attach(c.ours);
      b.ref.attach(c.ref);
      expect(a.ours.children).not.toContain(c.ours);
      expect(c.ours.parent).toBe(b.ours);
      near(v3(c.ours.position), v3(c.ref.position), 1e-4);
      near(q4(c.ours.quaternion), q4(c.ref.quaternion), 1e-4);
      a.ours.add(c.ours);
      expect(b.ours.children).not.toContain(c.ours);
    }
  });

  it('clone is independent of the original and keeps rotation in sync', () => {
    const n = { ours: new Object3D(), ref: new T.Object3D() };
    randomize(n, true);
    n.ours.add(new Object3D());
    const c = n.ours.clone();
    near(q4(c.quaternion), q4(n.ours.quaternion));
    expect(c.children).toHaveLength(1);
    expect(c.children[0]).not.toBe(n.ours.children[0]);
    c.position.x += 5;
    c.rotation.y += 0.5;
    expect(n.ours.position.x).not.toBe(c.position.x);
    near(q4(c.quaternion), q4(new Quaternion().setFromEuler(c.rotation)));
    expect(q4(n.ours.quaternion)).not.toEqual(q4(c.quaternion));
    const mesh = new Mesh();
    expect((mesh.clone() as Mesh).geometry).toBe(mesh.geometry);
  });
});

describe('camera parity with three r180', () => {
  it('perspective and orthographic projection, project / unproject', () => {
    for (let k = 0; k < 16; k += 1) {
      const fov = 30 + Math.abs(rng()) * 60;
      const aspect = 0.5 + Math.abs(rng()) * 2;
      const persp = {
        ours: new PerspectiveCamera(fov, aspect, 0.1, 500),
        ref: new T.PerspectiveCamera(fov, aspect, 0.1, 500),
      };
      const ortho = {
        ours: new OrthographicCamera(-4, 6, 3, -2, 0.1, 100),
        ref: new T.OrthographicCamera(-4, 6, 3, -2, 0.1, 100),
      };
      for (const cam of [persp, ortho]) {
        near(cam.ours.projectionMatrix.elements, cam.ref.projectionMatrix.elements, 1e-4);
        randomize(cam as unknown as Pair, true);
        cam.ours.updateMatrixWorld();
        cam.ref.updateMatrixWorld();
        near(cam.ours.matrixWorldInverse.elements, cam.ref.matrixWorldInverse.elements, 1e-4);
        const p = [rng() * 5, rng() * 5, rng() * 5] as const;
        const ndc = new Vector3(...p).project(cam.ours);
        near(v3(ndc), v3(new T.Vector3(...p).project(cam.ref)), 1e-3);
        near(v3(ndc.clone().unproject(cam.ours)), p as unknown as number[], 1e-3);
      }
      persp.ours.zoom = 2;
      persp.ref.zoom = 2;
      persp.ours.updateProjectionMatrix();
      persp.ref.updateProjectionMatrix();
      near(persp.ours.projectionMatrix.elements, persp.ref.projectionMatrix.elements, 1e-4);
    }
  });
});

import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import { Box3, BufferAttribute, BufferGeometry, Mesh, Object3D, Sphere } from './stubs';
import { Euler, Matrix4, Quaternion, Vector3 } from './vector';

const rng = (() => {
  let s = 0x1b873593;
  return (): number => {
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return ((s >>> 0) / 0xffffffff) * 2 - 1;
  };
})();
const near = (got: ArrayLike<number>, want: ArrayLike<number>, tol = 1e-4): void => {
  expect(got.length).toBe(want.length);
  for (let i = 0; i < want.length; i += 1) {
    expect(
      Math.abs((got[i] as number) - (want[i] as number)),
      `index ${i}: ${got[i]} vs ${want[i]}`,
    ).toBeLessThan(tol);
  }
};
const v3 = (v: { x: number; y: number; z: number }): number[] => [v.x, v.y, v.z];

/** Same random geometry both sides: 12 verts with normals, optional 18 indices (6 tris). */
const pair = (indexed: boolean): { ours: BufferGeometry; ref: any } => {
  const pos = Array.from({ length: 36 }, () => rng() * 4);
  const nor = Array.from({ length: 36 }, () => rng());
  const idx = [0, 1, 2, 2, 3, 0, 4, 5, 6, 6, 7, 4, 8, 9, 10, 10, 11, 8];
  const ours = new BufferGeometry();
  const ref = new T.BufferGeometry();
  ours.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  ours.setAttribute('normal', new BufferAttribute(new Float32Array(nor), 3));
  ref.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  ref.setAttribute('normal', new T.BufferAttribute(new Float32Array(nor), 3));
  if (indexed) {
    ours.setIndex(idx);
    ref.setIndex(idx);
  }
  return { ours, ref };
};
const arr = (g: any, name: string): ArrayLike<number> => g.getAttribute(name).array;

describe('BufferGeometry parity with three r180', () => {
  it('translate / rotate / scale / applyQuaternion / applyMatrix4 move positions and normals', () => {
    for (let k = 0; k < 16; k += 1) {
      const { ours, ref } = pair(k % 2 === 0);
      const [a, b, c] = [rng(), rng(), rng()];
      ours.translate(a, b, c).rotateX(a).rotateY(b).rotateZ(c).scale(1.5, 0.5, 2);
      ref.translate(a, b, c).rotateX(a).rotateY(b).rotateZ(c).scale(1.5, 0.5, 2);
      const q = [rng(), rng(), rng(), rng()] as const;
      ours.applyQuaternion(new Quaternion().set(...q).normalize());
      ref.applyQuaternion(new T.Quaternion(...q).normalize());
      const e = [rng(), rng(), rng()] as const;
      const m = new Matrix4().compose(
        new Vector3(1, -2, 3),
        new Quaternion().setFromEuler(new Euler(...e)),
        new Vector3(2, 1, 0.5),
      );
      const rm = new T.Matrix4().compose(
        new T.Vector3(1, -2, 3),
        new T.Quaternion().setFromEuler(new T.Euler(...e)),
        new T.Vector3(2, 1, 0.5),
      );
      ours.applyMatrix4(m);
      ref.applyMatrix4(rm);
      near(arr(ours, 'position'), arr(ref, 'position'), 1e-3);
      near(arr(ours, 'normal'), arr(ref, 'normal'), 1e-4);
    }
  });

  it('computeVertexNormals, indexed and not', () => {
    for (const indexed of [true, false]) {
      const { ours, ref } = pair(indexed);
      ours.computeVertexNormals();
      ref.computeVertexNormals();
      near(arr(ours, 'normal'), arr(ref, 'normal'));
      const bare = pair(indexed);
      bare.ours.deleteAttribute('normal');
      bare.ref.deleteAttribute('normal');
      bare.ours.computeVertexNormals();
      bare.ref.computeVertexNormals();
      near(arr(bare.ours, 'normal'), arr(bare.ref, 'normal'));
    }
  });

  it('center, lookAt, bounding box and sphere', () => {
    const { ours, ref } = pair(true);
    ours.center();
    ref.center();
    near(arr(ours, 'position'), arr(ref, 'position'));
    ours.lookAt(new Vector3(3, 1, -2));
    ref.lookAt(new T.Vector3(3, 1, -2));
    near(arr(ours, 'position'), arr(ref, 'position'));
    ours.computeBoundingBox();
    ref.computeBoundingBox();
    near(
      [...v3(ours.boundingBox!.min), ...v3(ours.boundingBox!.max)],
      [...v3(ref.boundingBox.min), ...v3(ref.boundingBox.max)],
    );
    ours.computeBoundingSphere();
    ref.computeBoundingSphere();
    near(
      [...v3(ours.boundingSphere!.center), ours.boundingSphere!.radius],
      [...v3(ref.boundingSphere.center), ref.boundingSphere.radius],
    );
  });

  it('toNonIndexed expands by index; clone is a deep, independent copy', () => {
    const { ours, ref } = pair(true);
    const flat = ours.toNonIndexed();
    near(arr(flat, 'position'), arr(ref.toNonIndexed(), 'position'));
    expect(flat.index).toBeNull();
    const c = ours.clone();
    near(arr(c, 'position'), arr(ours, 'position'));
    expect(c.index?.count).toBe(18);
    c.translate(5, 0, 0);
    expect(arr(c, 'position')[0]).not.toBe(arr(ours, 'position')[0]);
    const unindexed = pair(false).ours;
    expect(unindexed.toNonIndexed()).toBe(unindexed);
  });
});

describe('Box3 and Sphere parity with three r180', () => {
  it('Box3.applyMatrix4 and setFromObject over a transformed hierarchy', () => {
    const { ours, ref } = pair(true);
    const root = { ours: new Object3D(), ref: new T.Object3D() };
    const mesh = { ours: new Mesh(ours), ref: new T.Mesh(ref) };
    root.ours.add(mesh.ours);
    root.ref.add(mesh.ref);
    root.ours.position.set(1, 2, 3);
    root.ref.position.set(1, 2, 3);
    root.ours.rotation.y = 0.7;
    root.ref.rotation.y = 0.7;
    mesh.ours.scale.set(2, 1, 1);
    mesh.ref.scale.set(2, 1, 1);
    root.ours.updateMatrixWorld(true);
    root.ref.updateMatrixWorld(true);
    const box = new Box3().setFromObject(root.ours);
    const rbox = new T.Box3().setFromObject(root.ref);
    near([...v3(box.min), ...v3(box.max)], [...v3(rbox.min), ...v3(rbox.max)], 1e-3);
  });

  it('Sphere.applyMatrix4, expandByPoint and union', () => {
    const s = new Sphere(new Vector3(1, 0, 0), 2);
    const rs = new T.Sphere(new T.Vector3(1, 0, 0), 2);
    s.applyMatrix4(new Matrix4().makeScale(1, 3, 1).setPosition(0, 1, 0));
    rs.applyMatrix4(new T.Matrix4().makeScale(1, 3, 1).setPosition(0, 1, 0));
    near([...v3(s.center), s.radius], [...v3(rs.center), rs.radius]);
    s.expandByPoint(new Vector3(10, 0, 0));
    rs.expandByPoint(new T.Vector3(10, 0, 0));
    near([...v3(s.center), s.radius], [...v3(rs.center), rs.radius]);
    s.union(new Sphere(new Vector3(-8, 2, 1), 3));
    rs.union(new T.Sphere(new T.Vector3(-8, 2, 1), 3));
    near([...v3(s.center), s.radius], [...v3(rs.center), rs.radius]);
  });
});

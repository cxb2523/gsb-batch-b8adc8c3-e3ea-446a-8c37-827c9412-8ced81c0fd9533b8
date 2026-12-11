import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  InstancedBufferAttribute,
  InstancedMesh,
  Layers,
  MeshBasicMaterial,
  Object3D,
  Skeleton,
  SkinnedMesh,
} from './stubs';
import { Color, Matrix4, Quaternion, Vector3 } from './vector';

const rng = (() => {
  let s = 0x2545f491;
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
const q4 = (q: { x: number; y: number; z: number; w: number }): number[] => [q.x, q.y, q.z, q.w];

/** Same random TRS matrix both sides. */
const randomMatrix = (): { ours: Matrix4; ref: any } => {
  const p = [rng() * 5, rng() * 5, rng() * 5] as const;
  const q = [rng(), rng(), rng(), rng()] as const;
  const s = [
    0.3 + Math.abs(rng()) * 2,
    0.3 + Math.abs(rng()) * 2,
    0.3 + Math.abs(rng()) * 2,
  ] as const;
  const ours = new Matrix4().compose(
    new Vector3(...p),
    new Quaternion().set(...q).normalize(),
    new Vector3(...s),
  );
  const ref = new T.Matrix4().compose(
    new T.Vector3(...p),
    new T.Quaternion(...q).normalize(),
    new T.Vector3(...s),
  );
  return { ours, ref };
};

/** Same random geometry both sides: 10 vertices. */
const geometryPair = (): { ours: BufferGeometry; ref: any } => {
  const pos = Array.from({ length: 30 }, () => rng() * 3);
  const ours = new BufferGeometry();
  const ref = new T.BufferGeometry();
  ours.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  ref.setAttribute('position', new T.BufferAttribute(new Float32Array(pos), 3));
  return { ours, ref };
};

describe('Layers parity with three r180', () => {
  it('set / enable / toggle / disable / enableAll / disableAll, test and isEnabled', () => {
    const ours = new Layers();
    const ref = new T.Layers();
    const other = new Layers();
    const refOther = new T.Layers();
    const check = (): void => {
      expect(ours.mask).toBe(ref.mask);
      expect(ours.test(other)).toBe(ref.test(refOther));
      for (let ch = 0; ch < 32; ch += 1) {
        expect(ours.isEnabled(ch), `channel ${ch}`).toBe(ref.isEnabled(ch));
      }
    };
    check();
    const ops: Array<[string, number]> = [
      ['set', 3],
      ['enable', 31],
      ['enable', 0],
      ['toggle', 3],
      ['toggle', 7],
      ['disable', 0],
      ['set', 31],
      ['enableAll', 0],
      ['disable', 5],
      ['toggle', 31],
      ['disableAll', 0],
      ['enable', 12],
    ];
    for (const [op, ch] of ops) {
      (ours as any)[op](ch);
      (ref as any)[op](ch);
      other.set((ch + 1) % 32);
      refOther.set((ch + 1) % 32);
      check();
      other.enable(ch);
      refOther.enable(ch);
      check();
    }
  });
});

describe('InstancedMesh parity with three r180', () => {
  const COUNT = 6;
  const pair = (): { ours: InstancedMesh; ref: any } => {
    const g = geometryPair();
    return {
      ours: new InstancedMesh(g.ours, new MeshBasicMaterial(), COUNT),
      ref: new T.InstancedMesh(g.ref, new T.MeshBasicMaterial(), COUNT),
    };
  };

  it('instance matrices start as identity and round-trip through set / getMatrixAt', () => {
    const { ours, ref } = pair();
    expect(ours.count).toBe(ref.count);
    expect(ours.instanceMatrix.itemSize).toBe(16);
    expect(ours.instanceMatrix.count).toBe(ref.instanceMatrix.count);
    near(ours.instanceMatrix.array, ref.instanceMatrix.array, 1e-7);
    for (let i = 0; i < COUNT; i += 1) {
      const m = randomMatrix();
      ours.setMatrixAt(i, m.ours);
      ref.setMatrixAt(i, m.ref);
    }
    near(ours.instanceMatrix.array, ref.instanceMatrix.array, 1e-6);
    for (let i = 0; i < COUNT; i += 1) {
      const a = new Matrix4();
      const b = new T.Matrix4();
      ours.getMatrixAt(i, a);
      ref.getMatrixAt(i, b);
      near(a.elements, b.elements, 1e-6);
    }
  });

  it('instanceColor is created lazily, filled with 1, and round-trips', () => {
    const { ours, ref } = pair();
    expect(ours.instanceColor).toBeNull();
    ours.setColorAt(2, new Color(0.1, 0.5, 0.9));
    ref.setColorAt(2, new T.Color(0.1, 0.5, 0.9));
    ours.setColorAt(5, new Color(0.25, 0, 0.75));
    ref.setColorAt(5, new T.Color(0.25, 0, 0.75));
    expect(ours.instanceColor).toBeInstanceOf(InstancedBufferAttribute);
    const color = ours.instanceColor as InstancedBufferAttribute;
    expect(color.itemSize).toBe(3);
    expect(color.count).toBe(ref.instanceColor.count);
    near(color.array, ref.instanceColor.array, 1e-7);
    for (let i = 0; i < COUNT; i += 1) {
      const a = new Color();
      const b = new T.Color();
      ours.getColorAt(i, a);
      ref.getColorAt(i, b);
      near([a.r, a.g, a.b], [b.r, b.g, b.b], 1e-7);
    }
  });

  it('computeBoundingBox / computeBoundingSphere union every instance, honoring count', () => {
    const { ours, ref } = pair();
    for (let i = 0; i < COUNT; i += 1) {
      const m = randomMatrix();
      ours.setMatrixAt(i, m.ours);
      ref.setMatrixAt(i, m.ref);
    }
    for (const count of [COUNT, 3]) {
      ours.count = count;
      ref.count = count;
      ours.computeBoundingBox();
      ref.computeBoundingBox();
      ours.computeBoundingSphere();
      ref.computeBoundingSphere();
      near(
        [...v3(ours.boundingBox!.min), ...v3(ours.boundingBox!.max)],
        [...v3(ref.boundingBox.min), ...v3(ref.boundingBox.max)],
      );
      near(
        [...v3(ours.boundingSphere!.center), ours.boundingSphere!.radius],
        [...v3(ref.boundingSphere.center), ref.boundingSphere.radius],
      );
    }
  });

  it('copy and clone give independent instance data', () => {
    const { ours } = pair();
    ours.setMatrixAt(1, randomMatrix().ours);
    ours.setColorAt(1, new Color(0.2, 0.3, 0.4));
    const c = ours.clone();
    near(c.instanceMatrix.array, ours.instanceMatrix.array, 1e-9);
    c.setMatrixAt(1, new Matrix4());
    c.setColorAt(1, new Color(1, 1, 1));
    expect(c.instanceMatrix.array).not.toBe(ours.instanceMatrix.array);
    expect((ours.instanceColor as InstancedBufferAttribute).array[3]).toBeCloseTo(0.2, 6);
    const d = new InstancedMesh(new BufferGeometry(), new MeshBasicMaterial(), COUNT).copy(ours);
    near(d.instanceMatrix.array, ours.instanceMatrix.array, 1e-9);
    expect(d.instanceMatrix.array).not.toBe(ours.instanceMatrix.array);
  });
});

describe('Skeleton / SkinnedMesh parity with three r180', () => {
  type Rig = { mesh: any; bones: any[]; skeleton: any };

  /** Mesh with three-bone chain and own transform; RNG fixed up front for both sides. */
  const build = (): { ours: Rig; ref: Rig } => {
    const poses = Array.from({ length: 4 }, () => [
      rng() * 2,
      rng() * 2,
      rng() * 2,
      rng(),
      rng(),
      rng(),
      rng(),
    ]);
    const skin = (Attr: any, G: any): any => {
      const g = new G();
      g.setAttribute('position', new Attr(new Float32Array([0, 0, 0, 0, 1, 0, 0, 2, 0]), 3));
      g.setAttribute(
        'skinIndex',
        new Attr(new Uint16Array([0, 1, 0, 0, 1, 2, 0, 0, 2, 0, 0, 0]), 4),
      );
      g.setAttribute(
        'skinWeight',
        new Attr(new Float32Array([3, 1, 0, 0, 0, 0, 0, 0, 0.2, 0.2, 0.1, 0.5]), 4),
      );
      return g;
    };
    const rig = (lib: any): Rig => {
      const geometry = skin(lib.BufferAttribute, lib.BufferGeometry);
      const mesh = new lib.SkinnedMesh(geometry, new lib.MeshBasicMaterial());
      const [mp, ...bp] = poses as [number[], ...number[][]];
      mesh.position.set(mp[0], mp[1], mp[2]);
      mesh.quaternion.set(mp[3], mp[4], mp[5], mp[6]).normalize();
      const bones = [0, 1, 2].map((i) => {
        const b = new lib.Bone();
        b.name = `bone${i}`;
        const p = bp[i] as number[];
        b.position.set(p[0], (i === 0 ? 0 : 1) + (p[1] as number), p[2]);
        b.quaternion.set(p[3], p[4], p[5], p[6]).normalize();
        return b;
      });
      mesh.add(bones[0]);
      bones[0].add(bones[1]);
      bones[1].add(bones[2]);
      return { mesh, bones, skeleton: null };
    };
    const ours = rig({ BufferAttribute, BufferGeometry, SkinnedMesh, MeshBasicMaterial, Bone });
    const ref = rig(T);
    return { ours, ref };
  };

  const bindBoth = (ours: Rig, ref: Rig): void => {
    ours.mesh.updateMatrixWorld(true);
    ref.mesh.updateMatrixWorld(true);
    ours.skeleton = new Skeleton(ours.bones);
    ref.skeleton = new T.Skeleton(ref.bones);
    ours.mesh.bind(ours.skeleton);
    ref.mesh.bind(ref.skeleton);
  };

  const compareRig = (ours: Rig, ref: Rig): void => {
    near(ours.mesh.bindMatrix.elements, ref.mesh.bindMatrix.elements);
    near(ours.mesh.bindMatrixInverse.elements, ref.mesh.bindMatrixInverse.elements);
    expect(ours.skeleton.boneInverses.length).toBe(ref.skeleton.boneInverses.length);
    ours.skeleton.boneInverses.forEach((m: Matrix4, i: number) =>
      near(m.elements, ref.skeleton.boneInverses[i].elements),
    );
    expect(ours.skeleton.boneMatrices.length).toBe(ref.skeleton.boneMatrices.length);
    near(ours.skeleton.boneMatrices, ref.skeleton.boneMatrices);
  };

  it('bind without a bind matrix, move bones, update: boneMatrices and bindMatrixInverse match', () => {
    const { ours, ref } = build();
    bindBoth(ours, ref);
    expect(ours.skeleton.boneMatrices.length).toBe(ours.bones.length * 16);
    ours.skeleton.update();
    ref.skeleton.update();
    compareRig(ours, ref);
    // Every bone matrix is identity in bind pose
    near(
      ours.skeleton.boneMatrices,
      new Float32Array(48).map((_, i) => ((i % 16) % 5 === 0 ? 1 : 0)),
    );

    for (let step = 0; step < 4; step += 1) {
      const axis = [rng(), rng(), rng()] as const;
      const angle = rng() * 2;
      const shift = [rng(), rng(), rng()] as const;
      ours.bones.forEach((b: Bone, i: number) => {
        b.rotateOnAxis(new Vector3(...axis).normalize(), angle * (i + 1));
        b.position.add(new Vector3(...shift));
      });
      ref.bones.forEach((b: any, i: number) => {
        b.rotateOnAxis(new T.Vector3(...axis).normalize(), angle * (i + 1));
        b.position.add(new T.Vector3(...shift));
      });
      ours.mesh.position.x += shift[0];
      ref.mesh.position.x += shift[0];
      ours.mesh.updateMatrixWorld();
      ref.mesh.updateMatrixWorld();
      ours.skeleton.update();
      ref.skeleton.update();
      compareRig(ours, ref);
    }
  });

  it('detached bind mode keeps bindMatrixInverse = inverse(bindMatrix) as the mesh moves', () => {
    const { ours, ref } = build();
    bindBoth(ours, ref);
    ours.mesh.bindMode = 'detached';
    ref.mesh.bindMode = T.DetachedBindMode;
    const m = randomMatrix();
    ours.mesh.bind(ours.skeleton, m.ours);
    ref.mesh.bind(ref.skeleton, m.ref);
    ours.mesh.position.set(4, -2, 1);
    ref.mesh.position.set(4, -2, 1);
    ours.mesh.updateMatrixWorld(true);
    ref.mesh.updateMatrixWorld(true);
    ours.skeleton.update();
    ref.skeleton.update();
    compareRig(ours, ref);
  });

  it('pose restores the bind pose locals', () => {
    const { ours, ref } = build();
    bindBoth(ours, ref);
    ours.bones.forEach((b: Bone) => b.position.set(9, 9, 9));
    ref.bones.forEach((b: any) => b.position.set(9, 9, 9));
    ours.mesh.pose();
    ref.mesh.pose();
    ours.bones.forEach((b: Bone, i: number) => {
      const r = ref.bones[i];
      near(v3(b.position), v3(r.position));
      near(q4(b.quaternion), q4(r.quaternion));
      near(v3(b.scale), v3(r.scale));
      near(b.matrix.elements, r.matrix.elements);
      near(b.matrixWorld.elements, r.matrixWorld.elements);
    });
  });

  it('normalizeSkinWeights, getBoneByName, constructor with mismatched inverses, clone, computeBoneTexture', () => {
    const { ours, ref } = build();
    bindBoth(ours, ref);
    ours.mesh.normalizeSkinWeights();
    ref.mesh.normalizeSkinWeights();
    near(
      ours.mesh.geometry.attributes.skinWeight.array,
      ref.mesh.geometry.attributes.skinWeight.array,
      1e-6,
    );

    expect(ours.skeleton.getBoneByName('bone1')).toBe(ours.bones[1]);
    expect(ours.skeleton.getBoneByName('nope')).toBe(ref.skeleton.getBoneByName('nope'));

    const warn = console.warn;
    console.warn = (): void => {};
    const mismatched = new Skeleton(ours.bones, [new Matrix4()]);
    const refMismatched = new T.Skeleton(ref.bones, [new T.Matrix4()]);
    console.warn = warn;
    expect(mismatched.boneInverses.length).toBe(refMismatched.boneInverses.length);
    mismatched.boneInverses.forEach((m, i) =>
      near(m.elements, refMismatched.boneInverses[i].elements),
    );

    const c = ours.skeleton.clone();
    const rc = ref.skeleton.clone();
    expect(c.bones).not.toBe(ours.skeleton.bones);
    expect(c.boneInverses).toBe(ours.skeleton.boneInverses);
    expect(rc.boneInverses).toBe(ref.skeleton.boneInverses);

    ours.skeleton.computeBoneTexture();
    ref.skeleton.computeBoneTexture();
    ours.skeleton.update();
    ref.skeleton.update();
    expect(ours.skeleton.boneMatrices.length).toBe(ref.skeleton.boneMatrices.length);
    near(ours.skeleton.boneMatrices, ref.skeleton.boneMatrices);
    expect(ours.skeleton.boneTexture!.image.width).toBe(ref.skeleton.boneTexture.image.width);
    ours.skeleton.dispose();
    expect(ours.skeleton.boneTexture).toBeNull();
  });

  it('a plain Object3D parent is not treated as a bone by pose', () => {
    const root = new Object3D();
    const refRoot = new T.Object3D();
    root.position.set(1, 2, 3);
    refRoot.position.set(1, 2, 3);
    const b = new Bone();
    const rb = new T.Bone();
    b.position.set(0, 1, 0);
    rb.position.set(0, 1, 0);
    root.add(b);
    refRoot.add(rb);
    root.updateMatrixWorld(true);
    refRoot.updateMatrixWorld(true);
    const s = new Skeleton([b]);
    const rs = new T.Skeleton([rb]);
    s.pose();
    rs.pose();
    near(v3(b.position), v3(rb.position));
  });
});

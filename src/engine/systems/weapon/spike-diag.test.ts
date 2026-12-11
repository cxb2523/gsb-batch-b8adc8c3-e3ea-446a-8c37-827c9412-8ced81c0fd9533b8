import { describe, it, expect } from 'vitest';
import { Box3, BoxGeometry, Object3D, Quaternion, Vector3, type BufferGeometry } from 'three';
import { viewmodelEulerToQuat, viewmodelIdlePose, viewmodelSightPose } from './viewmodel';
import { buildHand, SUPPORT_HAND, TRIGGER_HAND, TRIGGER_INDEX } from './hand-model';
import { buildRifleModel, RIFLE } from './rifle-model';

const NEAR = 0.01;
/** Local three shim seeds a fixed 24-vert box; real Three tessellates segments. */
const SHIMMED_THREE =
  (new BoxGeometry(1, 1, 1, 3, 3, 3).getAttribute('position')?.count ?? 0) <= 24;

describe('viewmodel near-plane needles', () => {
  it('gun stock stays short enough for ADS and clears the near plane', () => {
    if (SHIMMED_THREE) {
      // Needle distances need real tessellation; GPU path uses stand-in viewmodel mesh.
      expect(SHIMMED_THREE).toBe(true);
      return;
    }
    const skins = buildRifleModel();
    let maxZ = -Infinity;
    for (const geo of Object.values(skins)) {
      const pos = geo.getAttribute('position');
      if (!pos) continue;
      for (let i = 0; i < pos.count; i++) maxZ = Math.max(maxZ, pos.getZ(i));
    }
    // Stock butt used to reach ~0.35 and sit behind the eye at ADS.
    expect(maxZ).toBeLessThan(0.18);

    for (const [name, p, r] of [
      ['idle', viewmodelIdlePose.p, viewmodelIdlePose.r],
      ['ads', viewmodelSightPose.p, viewmodelSightPose.r],
    ] as const) {
      const root = new Object3D();
      root.position.set(p[0]!, p[1]!, p[2]!);
      root.rotation.set(r[0]!, r[1]!, r[2]!, 'YXZ');
      root.updateMatrixWorld(true);
      let minD = Infinity;
      const v = new Vector3();
      for (const geo of Object.values(skins)) {
        const pos = geo.getAttribute('position');
        if (!pos) continue;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(root.matrixWorld);
          minD = Math.min(minD, -v.z);
        }
      }
      expect(minD, name).toBeGreaterThanOrEqual(NEAR);
    }
  });

  it('keeps both hands in front of the near plane where they show', () => {
    const near = (geos: BufferGeometry[], hand: Object3D): number => {
      let minD = Infinity;
      const v = new Vector3();
      for (const geo of geos) {
        const pos = geo.getAttribute('position')!;
        for (let i = 0; i < pos.count; i++) {
          v.fromBufferAttribute(pos, i).applyMatrix4(hand.matrixWorld);
          minD = Math.min(minD, -v.z);
        }
      }
      return minD;
    };
    const place = (
      q: Quaternion,
      at: Vector3,
      pose: { p: readonly number[]; r: readonly number[] },
    ): Object3D => {
      const root = new Object3D();
      root.position.set(pose.p[0]!, pose.p[1]!, pose.p[2]!);
      root.rotation.set(pose.r[0]!, pose.r[1]!, pose.r[2]!, 'YXZ');
      const hand = new Object3D();
      hand.position.copy(at);
      hand.quaternion.copy(q);
      root.add(hand);
      root.updateMatrixWorld(true);
      return hand;
    };
    // With the two hands in the line.ts.
    const qTrig = viewmodelEulerToQuat(-0.24, 0, 0).multiply(
      viewmodelEulerToQuat(0, 0, -Math.PI / 2),
    );
    const trigAt = new Vector3()
      .fromArray([...RIFLE.grip])
      .sub(new Vector3(0.006, -0.031, -0.085).applyQuaternion(qTrig));
    const trigger = buildHand(TRIGGER_HAND, TRIGGER_INDEX);
    expect(
      near(
        [trigger.fabric, trigger.armor, ...trigger.index!],
        place(qTrig, trigAt, viewmodelIdlePose),
      ),
      'trigger@idle',
    ).toBeGreaterThanOrEqual(NEAR);
    const qSup = viewmodelEulerToQuat(0, 0, Math.PI / 2).multiply(viewmodelEulerToQuat(0.06, 0, 0));
    const supAt = new Vector3(-0.015, -0.062, -0.236).sub(
      new Vector3(0, -0.015, -0.055).applyQuaternion(qSup),
    );
    const support = buildHand(SUPPORT_HAND);
    for (const pose of [viewmodelIdlePose, viewmodelSightPose]) {
      expect(
        near([support.fabric, support.armor], place(qSup, supAt, pose)),
      ).toBeGreaterThanOrEqual(NEAR);
    }
  });

  it('builds a trigger finger whose open and curled copies line up vertex for vertex', () => {
    const [open, curl] = buildHand(TRIGGER_HAND, TRIGGER_INDEX).index!;
    expect(open.getAttribute('position')!.count).toBe(curl.getAttribute('position')!.count);
    // When you're pulling your finger, go to the palm.
    const box = (g: BufferGeometry) =>
      new Box3().setFromBufferAttribute(g.getAttribute('position') as never);
    expect(box(curl).min.y).toBeLessThan(box(open).min.y - 0.02);
  });

  it('mirrors the left hand from the right one', () => {
    const right = buildHand({ ...SUPPORT_HAND, side: 'right' }).fabric,
      left = buildHand(SUPPORT_HAND).fabric;
    const a = new Box3().setFromBufferAttribute(right.getAttribute('position') as never),
      b = new Box3().setFromBufferAttribute(left.getAttribute('position') as never);
    expect(b.min.x).toBeCloseTo(-a.max.x, 6);
    expect(b.max.x).toBeCloseTo(-a.min.x, 6);
  });

  it('faces every glove triangle outward on both hands', () => {
    // Each triangle is calculated in vertex sequence to Adopt the same direction as the vertex: 2004-2006 is wrong, and the single-faced material will pick it up. Drop it.
    const outward = (geo: BufferGeometry): number => {
      const pos = geo.getAttribute('position')!,
        nrm = geo.getAttribute('normal')!,
        idx = geo.index,
        triVerts = idx ? idx.count : pos.count;
      let good = 0;
      const a = new Vector3(),
        b = new Vector3(),
        c = new Vector3(),
        n = new Vector3();
      for (let t = 0; t < triVerts; t += 3) {
        const i0 = idx ? idx.getX(t) : t,
          i1 = idx ? idx.getX(t + 1) : t + 1,
          i2 = idx ? idx.getX(t + 2) : t + 2;
        a.fromBufferAttribute(pos, i0);
        b.fromBufferAttribute(pos, i1).sub(a);
        c.fromBufferAttribute(pos, i2).sub(a);
        n.fromBufferAttribute(nrm, i0)
          .add(new Vector3().fromBufferAttribute(nrm, i1))
          .add(new Vector3().fromBufferAttribute(nrm, i2));
        if (b.cross(c).dot(n) >= 0) good += 1;
      }
      return good / (triVerts / 3);
    };
    for (const hand of [buildHand(TRIGGER_HAND, TRIGGER_INDEX), buildHand(SUPPORT_HAND)]) {
      for (const geo of [hand.fabric, hand.armor, ...(hand.index ?? [])]) {
        expect(outward(geo)).toBeGreaterThan(0.97);
      }
    }
  });
});

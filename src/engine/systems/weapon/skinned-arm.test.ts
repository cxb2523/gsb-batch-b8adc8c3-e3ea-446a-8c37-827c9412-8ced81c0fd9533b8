import { describe, expect, it } from 'vitest';
import { MeshStandardMaterial, Vector3 } from '../../three/binds';
import { DEFAULT_ARM_IK, solveArmIk } from './arm-ik';
import { buildSkinnedArmGeometry, createSkinnedArmRig } from './skinned-arm';

describe('GPU-skinned 3-bone first-person arm', () => {
  it('builds a continuous sleeve geometry with valid normalized 3-bone skinning weights', () => {
    const upperLen = 0.28;
    const lowerLen = 0.26;
    const geo = buildSkinnedArmGeometry(upperLen, lowerLen);
    const pos = geo.getAttribute('position')!;
    const nrm = geo.getAttribute('normal')!;
    const col = geo.getAttribute('color')!;
    const si = geo.getAttribute('skinIndex')!;
    const sw = geo.getAttribute('skinWeight')!;

    expect(pos.count).toBeGreaterThan(200);
    expect(nrm.count).toBe(pos.count);
    expect(col.count).toBe(pos.count);
    expect(si.count).toBe(pos.count);
    expect(sw.count).toBe(pos.count);

    let sawUpper = 0;
    let sawElbowBlend = 0;
    let sawWristTwist = 0;

    for (let i = 0; i < pos.count; i += 1) {
      const w0 = sw.getX(i);
      const w1 = sw.getY(i);
      const w2 = sw.getZ(i);
      const w3 = sw.getW(i);
      expect(w0 + w1 + w2 + w3).toBeCloseTo(1, 5);
      expect(si.getX(i)).toBe(0);
      expect(si.getY(i)).toBe(1);
      expect(si.getZ(i)).toBe(2);

      const y = pos.getY(i);
      if (y < upperLen - 0.06 && w0 > 0.99) sawUpper += 1;
      if (Math.abs(y - upperLen) < 0.025 && w0 > 0.1 && w1 > 0.1) sawElbowBlend += 1;
      if (y > upperLen + lowerLen - 0.02 && w2 > 0.95) sawWristTwist += 1;
    }

    expect(sawUpper).toBeGreaterThan(20);
    expect(sawElbowBlend).toBeGreaterThan(20);
    expect(sawWristTwist).toBeGreaterThan(20);
  });

  it('binds 3 bones cleanly and produces finite boneMatrices after IK solve', () => {
    const mat = new MeshStandardMaterial();
    const rig = createSkinnedArmRig(DEFAULT_ARM_IK.left, mat);
    expect(rig.mesh.isSkinnedMesh).toBe(true);
    expect(rig.skeleton.bones).toHaveLength(3);

    const wrist = new Vector3(-0.04, -0.14, -0.45);
    const hint = new Vector3(0, 1, 0);
    solveArmIk(rig.cfg, wrist, rig.ik, hint);
    rig.applyIk();
    rig.group.updateMatrixWorld(true);
    rig.skeleton.update();

    expect(rig.skeleton.boneMatrices.length).toBe(3 * 16);
    for (let i = 0; i < rig.skeleton.boneMatrices.length; i += 1) {
      expect(Number.isFinite(rig.skeleton.boneMatrices[i])).toBe(true);
    }
    // Elbow bone should sit at ik.elbow and wrist bone should share elbow origin with twisted rotation.
    expect(rig.bones[1].position.distanceTo(rig.ik.elbow)).toBeLessThan(1e-6);
    expect(rig.bones[2].position.distanceTo(rig.ik.elbow)).toBeLessThan(1e-6);
  });
});

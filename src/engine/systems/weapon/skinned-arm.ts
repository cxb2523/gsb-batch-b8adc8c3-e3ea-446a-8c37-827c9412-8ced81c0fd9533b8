/**
 * Continuous 3-bone GPU-skinned first-person arm sleeve (camera space).
 *
 * Replaces segmented upper-arm / forearm cylinders with a single continuous SkinnedMesh per arm
 * driven by `solveArmIk()` outputs:
 *   - Bone 0 (`upper`): shoulder → elbow
 *   - Bone 1 (`forearm`): elbow → wrist aligned to the elbow bend plane (0% wrist roll)
 *   - Bone 2 (`wrist`): elbow → wrist aligned to the wrist pronation/supination hint
 *
 * Vertices blend smoothly across the elbow crease (`upper` ↔ `forearm`) and progressively twist
 * down the forearm (`forearm` ↔ `wrist`) to eliminate both seam gaps and candy-wrapper pinching,
 * using Cordon's existing WebGPU SkinnedMesh pipeline with zero WGSL changes.
 */
import type { Material } from 'three';
import {
  Bone,
  BufferAttribute,
  BufferGeometry,
  Group,
  LatheGeometry,
  Skeleton,
  SkinnedMesh,
  Vector2,
} from '../../three/binds';
import { clamp, smoothstep } from '../../core/prelude';
import { createArmIkOutput, type ArmIkConfig, type ArmIkOutput } from './arm-ik';
import { merge, paint, type RGB } from './model-kit';

const srgbToLinear = (c: number): number =>
  c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;

const FABRIC_BASE = [0x34, 0x34, 0x32].map((c) => srgbToLinear(c / 255));
const tint = (hex: number): RGB => {
  const rgb = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => srgbToLinear(c / 255));
  return [rgb[0]! / FABRIC_BASE[0]!, rgb[1]! / FABRIC_BASE[1]!, rgb[2]! / FABRIC_BASE[2]!];
};

const TINT_SLEEVE: RGB = tint(0x2a3346);
const TINT_CUFF: RGB = tint(0x1d2330);

export interface SkinnedArmRig {
  readonly cfg: ArmIkConfig;
  readonly group: Group;
  readonly mesh: SkinnedMesh;
  readonly geometry: BufferGeometry;
  readonly skeleton: Skeleton;
  readonly bones: readonly [Bone, Bone, Bone];
  readonly ik: ArmIkOutput;
  /** Copy solved `ik` transforms into the 3 camera-space bones (zero allocations). */
  applyIk(): void;
}

/**
 * Build one continuous sleeve + ribbed cuff BufferGeometry along local +Y from 0 to `upperLen + lowerLen`
 * with normalized 3-bone skinning attributes (`skinIndex` Uint16×4, `skinWeight` Float32×4).
 */
export function buildSkinnedArmGeometry(
  upperLen: number,
  lowerLen: number,
  radiusShoulder = 0.053,
  radiusElbow = 0.044,
  radiusWrist = 0.035,
): BufferGeometry {
  const totalLen = upperLen + lowerLen;
  // Build dense profile rings along +Y with extra density across the elbow crease for smooth bending.
  const ys: number[] = [-0.008];
  const upperRings = 7;
  for (let i = 0; i <= upperRings; i += 1) {
    ys.push((upperLen - 0.05) * (i / upperRings));
  }
  const elbowRings = 8;
  for (let i = 1; i <= elbowRings; i += 1) {
    ys.push(upperLen - 0.05 + 0.1 * (i / elbowRings));
  }
  const lowerRings = 8;
  for (let i = 1; i <= lowerRings; i += 1) {
    ys.push(upperLen + 0.05 + Math.max(0.01, lowerLen - 0.05) * (i / lowerRings));
  }
  ys.push(totalLen + 0.004);

  const sleeveProf: Vector2[] = ys.map((y, idx) => {
    if (idx === 0 || idx === ys.length - 1) {
      return new Vector2(0.0001, y);
    }
    const clampedY = clamp(y, 0, totalLen);
    let r: number;
    if (clampedY <= upperLen) {
      const t = clampedY / Math.max(1e-4, upperLen);
      r = radiusShoulder + (radiusElbow - radiusShoulder) * t;
    } else {
      const t = (clampedY - upperLen) / Math.max(1e-4, lowerLen);
      r = radiusElbow + (radiusWrist - radiusElbow) * t;
    }
    // Subtle cloth folds tapering off near caps and elbow bend center.
    const foldEnv = Math.sin((clampedY / totalLen) * Math.PI);
    r += 0.0018 * Math.sin(clampedY * 46) * foldEnv;
    return new Vector2(Math.max(0.002, r), y);
  });

  const cuffLen = 0.024;
  const cuffY0 = Math.max(upperLen + 0.05, totalLen - cuffLen + 0.004);
  const cuffProf: Vector2[] = [];
  for (let k = 0; k <= 12; k += 1) {
    cuffProf.push(new Vector2(radiusWrist + 0.0012 + 0.001 * (k % 2), cuffY0 + (cuffLen * k) / 12));
  }

  const sleeveGeo = paint(new LatheGeometry(sleeveProf, 22), TINT_SLEEVE, 0.14);
  const cuffGeo = paint(new LatheGeometry(cuffProf, 20), TINT_CUFF, 0.1);
  const geo = merge([sleeveGeo, cuffGeo]);

  const pos = geo.getAttribute('position');
  if (!pos) {
    throw new Error('skinned-arm: missing position attribute');
  }
  const count = pos.count;
  const skinIndex = new Uint16Array(count * 4);
  const skinWeight = new Float32Array(count * 4);
  const elbowHalfBand = 0.045;
  const twistStart = upperLen + 0.03;
  const twistEnd = Math.max(twistStart + 0.02, totalLen - 0.024);

  for (let i = 0; i < count; i += 1) {
    const y = pos.getY(i);
    const o = i * 4;
    // Upper arm ↔ forearm smooth blend across elbow crease
    const lowerBlend = smoothstep(upperLen - elbowHalfBand, upperLen + elbowHalfBand, y);
    const wUpper = 1 - lowerBlend;
    // Progressive forearm pronation/supination twist from elbow to wrist cuff
    const twistFrac = smoothstep(twistStart, twistEnd, y);
    const wForearm = lowerBlend * (1 - twistFrac);
    const wWrist = lowerBlend * twistFrac;

    const sum = wUpper + wForearm + wWrist;
    const inv = sum > 1e-6 ? 1 / sum : 1;
    skinIndex[o] = 0;
    skinIndex[o + 1] = 1;
    skinIndex[o + 2] = 2;
    skinIndex[o + 3] = 0;
    skinWeight[o] = wUpper * inv;
    skinWeight[o + 1] = wForearm * inv;
    skinWeight[o + 2] = wWrist * inv;
    skinWeight[o + 3] = 0;
  }

  geo.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
  if (!geo.getAttribute('uv')) {
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  }
  geo.computeBoundingSphere();
  geo.computeBoundingBox();
  return geo;
}

/**
 * Create a camera-space 3-bone GPU-skinned arm rig bound in rest pose along +Y.
 * Add `rig.group` to `armsRoot` (under `ctx.camera`) and call `rig.applyIk()` after `solveArmIk()`.
 */
export function createSkinnedArmRig(cfg: ArmIkConfig, material: Material): SkinnedArmRig {
  const geometry = buildSkinnedArmGeometry(cfg.upperLen, cfg.lowerLen);
  const group = new Group();
  group.name = cfg.shoulder[0] < 0 ? 'viewmodel-arm-left' : 'viewmodel-arm-right';

  const upperBone = new Bone();
  upperBone.name = 'upper';
  upperBone.position.set(0, 0, 0);

  const forearmBone = new Bone();
  forearmBone.name = 'forearm';
  forearmBone.position.set(0, cfg.upperLen, 0);

  const wristBone = new Bone();
  wristBone.name = 'wrist';
  wristBone.position.set(0, cfg.upperLen, 0);

  const mesh = new SkinnedMesh(geometry, material);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;

  // Bind in local rest space (group matrixWorld = identity) before parenting under ctx.camera.
  group.add(mesh, upperBone, forearmBone, wristBone);
  group.updateMatrixWorld(true);
  const bones: readonly [Bone, Bone, Bone] = [upperBone, forearmBone, wristBone];
  const skeleton = new Skeleton([...bones]);
  mesh.bind(skeleton);

  const ik = createArmIkOutput();
  const applyIk = (): void => {
    upperBone.position.copy(ik.shoulder);
    upperBone.quaternion.copy(ik.upperQuat);
    upperBone.scale.set(1, ik.upperScaleY, 1);

    forearmBone.position.copy(ik.elbow);
    forearmBone.quaternion.copy(ik.forearmUntwistedQuat);
    forearmBone.scale.set(1, ik.lowerScaleY, 1);

    wristBone.position.copy(ik.elbow);
    wristBone.quaternion.copy(ik.lowerQuat);
    wristBone.scale.set(1, ik.lowerScaleY, 1);
  };

  return {
    cfg,
    group,
    mesh,
    geometry,
    skeleton,
    bones,
    ik,
    applyIk,
  };
}

import { BufferAttribute, Euler, Group, Matrix4, Quaternion, Vector3 } from '../../three/binds';
import type { BufferGeometry, EulerOrder, Material, Object3D } from 'three';
import { qualityScale, saturate } from '../../core/prelude';
import {
  viewmodelEulerToQuat,
  ViewmodelTmpQuat,
  ViewmodelTmpVecB,
  viewmodelTriangleCount,
} from './viewmodel';
import type { WeaponDef } from './catalog';
import { DEFAULT_ARM_IK, solveArmIk } from './arm-ik';
import { createSkinnedArmRig } from './skinned-arm';
import {
  buildHand,
  SUPPORT_HAND,
  SUPPORT_MAG_HAND,
  SUPPORT_RACK_HAND,
  SUPPORT_SLAP_HAND,
  TRIGGER_HAND,
  TRIGGER_INDEX,
  WRIST_ANCHOR_LEFT,
  WRIST_ANCHOR_RIGHT,
} from './hand-model';
import type { HandPose } from './reload-anim';
import { geomAttr, WRIST_LIFT } from './constants';
import { makeWeaponMesh } from './materials';

export interface WeaponArmRig {
  triggerHandQuatBase: Quaternion;
  triggerHandGroup: Group;
  setTriggerFinger: (amount: number) => void;
  supportHandQuat: Quaternion;
  supportHandGroup: Group;
  setSupportHandPose: (wMag: number, wSlap: number, wRack: number) => void;
  armsRoot: Group;
  handTris: number;
  updateArmIk: () => void;
}

export function createWeaponArmRig(
  camera: Object3D,
  root: Group,
  pivotGroup: Group,
  weaponBody: Group,
  gloveMaterial: Material,
  armorMaterial: Material,
): WeaponArmRig {
  // Detached trigger hand (right) + animated trigger finger.
  const triggerHandQuatBase = viewmodelEulerToQuat(-0.24, 0, 0).multiply(
    viewmodelEulerToQuat(0, 0, -Math.PI / 2),
  );
  const triggerPalm = buildHand(TRIGGER_HAND, TRIGGER_INDEX, false);
  const triggerHandGroup = new Group();
  triggerHandGroup.add(
    makeWeaponMesh(triggerPalm.fabric, gloveMaterial),
    makeWeaponMesh(triggerPalm.armor, armorMaterial),
  );
  const triggerIndex = triggerPalm.index;
  const indexOpen = triggerIndex?.[0];
  const indexCurl = triggerIndex?.[1];
  if (!indexOpen || !indexCurl) {
    throw new Error('trigger finger');
  }
  const triggerFingerMesh = makeWeaponMesh(indexOpen.clone(), gloveMaterial);
  triggerHandGroup.add(triggerFingerMesh);
  weaponBody.add(triggerHandGroup);

  const Epos = geomAttr(indexOpen, 'position'),
    Ecurl = geomAttr(indexCurl, 'position'),
    Npos = geomAttr(indexOpen, 'normal'),
    Ncurl = geomAttr(indexCurl, 'normal');
  let lastFingerAmount = -1;
  const setTriggerFinger = (amount: number): void => {
    if (Math.abs(amount - lastFingerAmount) < 0.004) return;
    lastFingerAmount = amount;
    const positions = geomAttr(triggerFingerMesh.geometry, 'position'),
      normals = geomAttr(triggerFingerMesh.geometry, 'normal'),
      openPositions = Epos.array,
      curlPositions = Ecurl.array,
      openNormals = Npos.array,
      curlNormals = Ncurl.array;
    for (let index = 0; index < openPositions.length; index += 1) {
      const openPos = openPositions[index] ?? 0;
      const curlPos = curlPositions[index] ?? 0;
      const openNrm = openNormals[index] ?? 0;
      const curlNrm = curlNormals[index] ?? 0;
      positions.array[index] = openPos + (curlPos - openPos) * amount;
      normals.array[index] = openNrm + (curlNrm - openNrm) * amount;
    }
    positions.needsUpdate = true;
    normals.needsUpdate = true;
  };

  // Detached support hand (left) with 4 identical-topology morph poses.
  const supportHandQuat = viewmodelEulerToQuat(0, 0, Math.PI / 2 - 0.36).multiply(
    viewmodelEulerToQuat(0.1, -0.08, 0),
  );
  const supportPalm = buildHand(SUPPORT_HAND, undefined, false),
    supportMagPalm = buildHand(SUPPORT_MAG_HAND, undefined, false),
    supportSlapPalm = buildHand(SUPPORT_SLAP_HAND, undefined, false),
    supportRackPalm = buildHand(SUPPORT_RACK_HAND, undefined, false),
    supportFabricMesh = makeWeaponMesh(supportPalm.fabric.clone(), gloveMaterial),
    supportArmorMesh = makeWeaponMesh(supportPalm.armor.clone(), armorMaterial),
    supportHandGroup = new Group();
  supportHandGroup.add(supportFabricMesh, supportArmorMesh);
  weaponBody.add(supportHandGroup);

  const sFabOpenP = geomAttr(supportPalm.fabric, 'position'),
    sFabMagP = geomAttr(supportMagPalm.fabric, 'position'),
    sFabSlapP = geomAttr(supportSlapPalm.fabric, 'position'),
    sFabRackP = geomAttr(supportRackPalm.fabric, 'position'),
    sFabOpenN = geomAttr(supportPalm.fabric, 'normal'),
    sFabMagN = geomAttr(supportMagPalm.fabric, 'normal'),
    sFabSlapN = geomAttr(supportSlapPalm.fabric, 'normal'),
    sFabRackN = geomAttr(supportRackPalm.fabric, 'normal'),
    sArmOpenP = geomAttr(supportPalm.armor, 'position'),
    sArmMagP = geomAttr(supportMagPalm.armor, 'position'),
    sArmSlapP = geomAttr(supportSlapPalm.armor, 'position'),
    sArmRackP = geomAttr(supportRackPalm.armor, 'position'),
    sArmOpenN = geomAttr(supportPalm.armor, 'normal'),
    sArmMagN = geomAttr(supportMagPalm.armor, 'normal'),
    sArmSlapN = geomAttr(supportSlapPalm.armor, 'normal'),
    sArmRackN = geomAttr(supportRackPalm.armor, 'normal'),
    canMorphSupport =
      sFabOpenP.array.length === sFabMagP.array.length &&
      sFabOpenP.array.length === sFabSlapP.array.length &&
      sFabOpenP.array.length === sFabRackP.array.length &&
      sArmOpenP.array.length === sArmMagP.array.length &&
      sArmOpenP.array.length === sArmSlapP.array.length &&
      sArmOpenP.array.length === sArmRackP.array.length;
  let lastSupportMag = -1,
    lastSupportSlap = -1,
    lastSupportRack = -1;
  const setSupportHandPose = (wMag: number, wSlap: number, wRack: number): void => {
    let wm = saturate(wMag),
      ws = saturate(wSlap),
      wr = saturate(wRack);
    const sum = wm + ws + wr;
    if (sum > 1) {
      const inv = 1 / sum;
      wm *= inv;
      ws *= inv;
      wr *= inv;
    }
    if (
      !canMorphSupport ||
      (Math.abs(wm - lastSupportMag) < 0.004 &&
        Math.abs(ws - lastSupportSlap) < 0.004 &&
        Math.abs(wr - lastSupportRack) < 0.004)
    ) {
      return;
    }
    lastSupportMag = wm;
    lastSupportSlap = ws;
    lastSupportRack = wr;
    const blendAttr = (
      dstGeo: BufferGeometry,
      openP: BufferAttribute,
      magP: BufferAttribute,
      slapP: BufferAttribute,
      rackP: BufferAttribute,
      openN: BufferAttribute,
      magN: BufferAttribute,
      slapN: BufferAttribute,
      rackN: BufferAttribute,
    ): void => {
      const pos = geomAttr(dstGeo, 'position'),
        nrm = geomAttr(dstGeo, 'normal'),
        opArr = openP.array,
        mpArr = magP.array,
        spArr = slapP.array,
        rpArr = rackP.array,
        onArr = openN.array,
        mnArr = magN.array,
        snArr = slapN.array,
        rnArr = rackN.array;
      for (let i = 0; i < opArr.length; i += 1) {
        const op = opArr[i] ?? 0,
          on = onArr[i] ?? 0;
        pos.array[i] =
          op +
          ((mpArr[i] ?? 0) - op) * wm +
          ((spArr[i] ?? 0) - op) * ws +
          ((rpArr[i] ?? 0) - op) * wr;
        nrm.array[i] =
          on +
          ((mnArr[i] ?? 0) - on) * wm +
          ((snArr[i] ?? 0) - on) * ws +
          ((rnArr[i] ?? 0) - on) * wr;
      }
      pos.needsUpdate = true;
      nrm.needsUpdate = true;
    };
    blendAttr(
      supportFabricMesh.geometry,
      sFabOpenP,
      sFabMagP,
      sFabSlapP,
      sFabRackP,
      sFabOpenN,
      sFabMagN,
      sFabSlapN,
      sFabRackN,
    );
    blendAttr(
      supportArmorMesh.geometry,
      sArmOpenP,
      sArmMagP,
      sArmSlapP,
      sArmRackP,
      sArmOpenN,
      sArmMagN,
      sArmSlapN,
      sArmRackN,
    );
  };

  // Continuous 3-bone GPU-skinned camera-space arm sleeves shared across all weapons.
  const armsRoot = new Group();
  armsRoot.name = 'viewmodel-arms';
  const leftArm = createSkinnedArmRig(DEFAULT_ARM_IK.left, gloveMaterial);
  const rightArm = createSkinnedArmRig(DEFAULT_ARM_IK.right, gloveMaterial);
  armsRoot.add(leftArm.group, rightArm.group);
  armsRoot.traverse((object: Object3D): void => {
    object.layers.set(qualityScale);
  });
  camera.add(armsRoot);

  const _weaponToCam = new Matrix4(),
    _handToCam = new Matrix4(),
    _wristCam = new Vector3(),
    _wristHintCam = new Vector3();
  const updateArmIk = (): void => {
    const showArms = root.visible && root.parent === camera && weaponBody.visible;
    armsRoot.visible = showArms;
    if (!showArms) return;
    root.updateMatrix();
    pivotGroup.updateMatrix();
    weaponBody.updateMatrix();
    _weaponToCam.multiplyMatrices(root.matrix, pivotGroup.matrix).multiply(weaponBody.matrix);

    supportHandGroup.updateMatrix();
    _handToCam.multiplyMatrices(_weaponToCam, supportHandGroup.matrix);
    _wristCam.fromArray(WRIST_ANCHOR_LEFT).applyMatrix4(_handToCam);
    _wristHintCam.set(0, 1, 0).transformDirection(_handToCam);
    solveArmIk(leftArm.cfg, _wristCam, leftArm.ik, _wristHintCam);
    leftArm.applyIk();

    triggerHandGroup.updateMatrix();
    _handToCam.multiplyMatrices(_weaponToCam, triggerHandGroup.matrix);
    _wristCam.fromArray(WRIST_ANCHOR_RIGHT).applyMatrix4(_handToCam);
    _wristHintCam.set(0, 1, 0).transformDirection(_handToCam);
    solveArmIk(rightArm.cfg, _wristCam, rightArm.ik, _wristHintCam);
    rightArm.applyIk();
  };

  const handTris =
    viewmodelTriangleCount(triggerPalm.fabric) +
    viewmodelTriangleCount(indexOpen) +
    viewmodelTriangleCount(supportPalm.fabric) +
    viewmodelTriangleCount(leftArm.geometry) +
    viewmodelTriangleCount(rightArm.geometry);

  return {
    triggerHandQuatBase,
    triggerHandGroup,
    setTriggerFinger,
    supportHandQuat,
    supportHandGroup,
    setSupportHandPose,
    armsRoot,
    handTris,
    updateArmIk,
  };
}

export const supportForearm = new ViewmodelTmpVecB(
  -(SUPPORT_HAND.forearm?.[0] ?? 0),
  SUPPORT_HAND.forearm?.[1] ?? 0,
  SUPPORT_HAND.forearm?.[2] ?? 1,
);
export const palmGripOffset = new ViewmodelTmpVecB(0, -0.015, -0.055);
export const handPoseAt = (
  q: Quaternion,
  at: readonly number[],
  offset: Vector3 = palmGripOffset,
): HandPose => ({
  q: q.clone(),
  p: new ViewmodelTmpVecB().fromArray(at).sub(offset.clone().applyQuaternion(q)),
});

// Compute camera-space presentation offset for a weapon's magwell or charging handle.
export const presentFor = (
  def: WeaponDef,
  axis: Vector3,
  facing: number,
  focus: Vector3,
  below: number,
) => {
  const halfFov = (def.rig.viewFovHip * Math.PI) / 360;
  const p0 = new ViewmodelTmpVecB().fromArray(def.rig.idle.p),
    e0 = new Euler(...(def.rig.idle.r as [number, number, number]), 'YXZ' as EulerOrder),
    q0 = new ViewmodelTmpQuat().setFromEuler(e0),
    wrist = new ViewmodelTmpVecB().fromArray(def.rig.sockets.grip),
    pivot = wrist.clone().applyQuaternion(q0).add(p0),
    barrel = new ViewmodelTmpVecB(0, 0, -1).applyQuaternion(q0),
    flat = (v: Vector3): Vector3 => v.clone().addScaledVector(barrel, -v.dot(barrel)).normalize(),
    axisCam = flat(axis.clone().applyQuaternion(q0)),
    toEye = flat(focus.clone().applyQuaternion(q0).add(p0).negate()),
    full = Math.atan2(axisCam.clone().cross(toEye).dot(barrel), axisCam.dot(toEye)),
    roll = Math.sign(full) * Math.max(Math.abs(full) - facing, 0),
    qRoll = new ViewmodelTmpQuat().setFromAxisAngle(barrel, roll).multiply(q0),
    side = new ViewmodelTmpVecB(1, 0, 0),
    posed = (lift: number) => {
      const q = new ViewmodelTmpQuat().setFromAxisAngle(side, lift).multiply(qRoll),
        p = pivot.clone().sub(wrist.clone().applyQuaternion(q));
      return { q, p, at: focus.clone().applyQuaternion(q).add(p) };
    },
    want = -below * Math.tan(halfFov);
  let lo = 0,
    hi = WRIST_LIFT;
  for (let k = 0; k < 30; k += 1) {
    const mid = (lo + hi) / 2,
      { at } = posed(mid);
    if (at.y / -at.z < want) lo = mid;
    else hi = mid;
  }
  const { q: q1, p: p1, at: atFinal } = posed(lo);
  if (atFinal.y / -atFinal.z < want) {
    p1.y += want * -atFinal.z - atFinal.y;
  }
  const e1 = new Euler().setFromQuaternion(q1, 'YXZ'),
    inv = q1.clone().invert(),
    wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
  return {
    offset: [
      p1.x - p0.x,
      p1.y - p0.y,
      p1.z - p0.z,
      wrap(e1.x - e0.x),
      wrap(e1.y - e0.y),
      wrap(e1.z - e0.z),
    ],
    toRifle: (cam: Vector3): Vector3 => cam.clone().sub(p1).applyQuaternion(inv),
    toRifleDir: (cam: Vector3): Vector3 => cam.clone().applyQuaternion(inv),
    hang: (q: Quaternion, forearm: Vector3, hang: Vector3): Quaternion => {
      const cam = q1.clone().multiply(q),
        now = forearm.clone().applyQuaternion(cam).normalize();
      return inv
        .clone()
        .multiply(new ViewmodelTmpQuat().setFromUnitVectors(now, hang.clone().normalize()))
        .multiply(cam);
    },
  };
};

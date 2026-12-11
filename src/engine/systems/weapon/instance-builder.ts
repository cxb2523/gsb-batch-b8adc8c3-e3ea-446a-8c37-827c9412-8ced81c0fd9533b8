import { Color, Group, MeshStandardMaterial, Quaternion, Vector3 } from '../../three/binds';
import { rifleDetail, viewmodelEulerToQuat, viewmodelTriangleCount } from './viewmodel';
import { buildRifleSelector, RIFLE, RIFLE_MARKINGS } from './rifle-model';
import type { WeaponDef } from './catalog';
import { buildMarkings } from './markings';
import { buildReflexLens } from './reflex-lens';
import { viewmodelRainAmountUniform } from './viewmodel';
import {
  buildBoltActionReloadPlans,
  buildPistolReloadPlans,
  buildReloadPlans,
  buildSmgReloadPlans,
} from './reload-anim';
import { log } from '../../core/log';
import { FOREARM_HANG, readFireMode, type BuiltWeapon } from './constants';
import { makeWeaponMesh, type WeaponMaterials } from './materials';
import { handPoseAt, presentFor, supportForearm } from './arm-rig';

export function buildWeaponInstance(
  def: WeaponDef,
  mats: WeaponMaterials,
  triggerHandQuatBase: Quaternion,
  supportHandQuat: Quaternion,
  weaponBody: Group,
): BuiltWeapon {
  const { matAnodised, matMatte, matPhosphate, matPolymer, furnitureMat, matBrass, selectorMat } =
    mats;
  const group = new Group();
  group.name = `weapon-${def.id}`;
  const geos = def.model.build();
  const matMag = new MeshStandardMaterial({
    color: new Color(def.model.magColor[0], def.model.magColor[1], def.model.magColor[2]),
    roughness: 0.6,
    metalness: 0.05,
    vertexColors: true,
  });
  matMag.name = `weapon_mag_${def.id}`;
  rifleDetail(matMag, 2);

  group.add(
    makeWeaponMesh(geos.ano, matAnodised),
    makeWeaponMesh(geos.gun, matPhosphate),
    makeWeaponMesh(geos.poly, furnitureMat[def.model.furniture ?? 'polymer']),
    makeWeaponMesh(geos.plain, matMatte),
  );
  const boltMesh = makeWeaponMesh(geos.bolt, matPhosphate);
  group.add(boltMesh);
  const handleMesh = makeWeaponMesh(
    geos.handle,
    def.weaponClass === 'shotgun' ? matPolymer : matPhosphate,
  );
  group.add(handleMesh);

  const magGroup = new Group();
  const magPos = new Vector3().fromArray(def.model.magPos);
  magGroup.position.copy(magPos);
  const roundMesh = makeWeaponMesh(geos.round, matBrass);
  magGroup.add(makeWeaponMesh(geos.mag, matMag), roundMesh);
  if (def.reloadStyle === 'tube') {
    magGroup.visible = false;
  }
  group.add(magGroup);

  let selectorLever: Group | null = null;
  if (def.model.hasRifleMarkings) {
    selectorLever = Object.assign(new Group(), { name: 'selector' });
    selectorLever.add(makeWeaponMesh(buildRifleSelector(), selectorMat));
    selectorLever.position.fromArray(RIFLE.selector.pivot);
    group.add(selectorLever);
    try {
      const markings = buildMarkings(RIFLE_MARKINGS);
      markings.castShadow = false;
      markings.receiveShadow = true;
      markings.frustumCulled = false;
      group.add(markings);
    } catch (error: unknown) {
      log.warn(`[weapon] markings skipped: ${String(error)}`);
    }
  }

  if (def.model.reflex) {
    const lens = buildReflexLens(
      viewmodelRainAmountUniform,
      def.model.reflex.window,
      def.model.sightY,
      def.model.reflex.lensZ,
    );
    group.add(lens);
  }

  const triggerHandQuat = triggerHandQuatBase.clone();
  const triggerHandPos = new Vector3()
    .fromArray(def.rig.sockets.grip)
    .sub(new Vector3(0.006, -0.031, -0.085).applyQuaternion(triggerHandQuat));

  const supportRestPose = handPoseAt(supportHandQuat, def.rig.sockets.foregrip);
  const halfFov = (def.rig.viewFovHip * Math.PI) / 360;
  const pouchCam = new Vector3(-0.08, -(Math.tan(halfFov) * 0.25 + 0.2), -0.25);

  const showWell = presentFor(
    def,
    new Vector3(0, -1, 0),
    Math.PI / 2,
    new Vector3(magPos.x, magPos.y - def.model.magLen / 2, magPos.z),
    0.25,
  );
  // Charging handle side: left on M4-style guns, right on the AK and the bolt action — present that side to the eye
  const handleSide = Math.sign(def.rig.sockets.chargingHandle[0]) || -1;
  const showLeft = presentFor(
    def,
    new Vector3(handleSide, 0, 0),
    Math.PI / 3,
    new Vector3().fromArray(def.rig.sockets.chargingHandle),
    0.25,
  );
  const pouchRifle = showWell.toRifle(pouchCam);

  const lowerOffset = Math.min(0.082, def.model.magLen * 0.42);
  const magCenterY = magPos.y - def.model.magUpper - lowerOffset * Math.cos(def.model.magRake);
  const magCenterZ = magPos.z - lowerOffset * Math.sin(def.model.magRake);
  const magQ = viewmodelEulerToQuat(def.model.magRake, 0, 0)
    .multiply(viewmodelEulerToQuat(0, 0, Math.PI / 2))
    .multiply(viewmodelEulerToQuat(0.16, -0.1, -0.14));
  const magGripPose = handPoseAt(magQ, [
    -def.model.magHalf - 0.005,
    magCenterY,
    magCenterZ + 0.008,
  ]);
  const handlePose = handPoseAt(
    showLeft.hang(
      supportHandQuat.clone().multiply(viewmodelEulerToQuat(0.45, 0, 0)),
      supportForearm,
      FOREARM_HANG,
    ),
    [
      def.rig.sockets.chargingHandle[0] + handleSide * 0.013,
      def.rig.sockets.chargingHandle[1] - 0.006,
      def.rig.sockets.chargingHandle[2] + 0.008,
    ],
  );

  const reloadPlans =
    def.reloadStyle === 'tube'
      ? null
      : (def.weaponClass === 'pistol'
          ? buildPistolReloadPlans
          : def.weaponClass === 'smg'
            ? buildSmgReloadPlans
            : def.boltAction
              ? buildBoltActionReloadPlans
              : buildReloadPlans)({
          rest: supportRestPose,
          grip: magGripPose,
          handle: handlePose,
          well: magPos.clone(),
          magAxis: new Vector3(0, -1, 0),
          magPull: def.model.magUpper + 0.01,
          magRake: def.model.magRake,
          left: new Vector3(-1, 0, 0),
          rackOut: new Vector3(handleSide, 0, 0),
          pouch: pouchRifle,
          rackTravel: def.model.boltTravel,
          showWell: showWell.offset,
          showLeft: showLeft.offset,
          down: showWell.toRifleDir(new Vector3(0, -1, 0)),
        });

  const magInHandQuat = magGripPose.q.clone().invert();
  const magInHandPos = magPos.clone().sub(magGripPose.p).applyQuaternion(magInHandQuat);
  const tris = Object.values(geos).reduce((sum, geo) => sum + viewmodelTriangleCount(geo), 0);

  group.visible = false;
  weaponBody.add(group);

  return {
    def,
    group,
    boltMesh,
    handleMesh,
    magGroup,
    magPos,
    roundMesh,
    selectorLever,
    triggerHandPos,
    triggerHandQuat,
    supportRestPose,
    magInHandPos,
    magInHandQuat,
    pouchRifle,
    reloadPlans,
    tris,
    ammo: def.ballistics.magSize,
    reserve: def.ballistics.reserve,
    fireMode: def.id === 'tr4' ? readFireMode() : def.defaultFireMode,
    boltLocked: false,
    checkpoint: 'none',
  };
}

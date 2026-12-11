/**
 * Multi-weapon player viewmodel controller (`createWeapon`).
 *
 * Hosts all 4 procedural firearms defined in `WEAPON_CATALOG` (`tr4`, `vx9`, `m87`, `p12`),
 * sharing one dual-pivot framing rig, continuous 3-bone GPU-skinned arm IK, 4-pose left-hand
 * morphing, holster/draw equip transitions, staged box/pistol reload checkpoints, and
 * interruptible shell-by-shell tube shotgun reloads.
 */
import { Group, Matrix4, Mesh, Vector3 } from '../../three/binds';
import { clamp, damp, lerp, qualityScale, saturate, smoothstep } from '../../core/prelude';
import {
  canStartReload,
  type FireMode,
  fireSpreadOffset,
  nextFireMode,
  semiShotQueued,
  shouldResetIdleInspect,
  wantAds,
  wantFire,
  wantSprintPose,
} from './intent';
import {
  viewmodelRainAmountUniform,
  viewmodelSmootherstep,
  viewmodelSplitSegment,
  viewmodelSpring,
  ViewmodelTmpQuat,
  ViewmodelTmpVecB,
} from './viewmodel';
import type { GameContext } from '../../context';
import type { Object3D } from 'three';
import {
  WEAPON_CATALOG,
  type ReloadStyle,
  type WeaponClass,
  type WeaponDef,
  type WeaponId,
} from './catalog';
import { buildMuzzleFlash } from './muzzle-flash';
import { fromRotationVector, magStateAt, sampleKeys } from './reload-anim';
import {
  checkpointForTime,
  createTubeReload,
  resolveStagedResume,
  stepTubeReload,
  TUBE_TIMING,
  type TubeReloadState,
} from './reload-stage';
import {
  burstPitchScale,
  defaultHandfeel,
  firePitchImpulse,
  fireRecoilScale,
  fireYawImpulse,
  handfeel,
  shotIntervalSec,
  targetSpreadCone,
} from '../handfeel';
import { log } from '../../core/log';
import { readDefined, type ReloadAnim, type WeaponDebug, type WeaponWorld } from './types';
import { GameEvents } from '../../core/events';
import {
  FIRE_MODE_KEY,
  HOLD_TRANSFER,
  MASS,
  MELEE_CONTACT_SEC,
  MELEE_TOTAL_SEC,
  RACK_SPRING,
  readFireMode,
  RECOIL_FEEL,
  recoilSprings,
  SELECTOR_ANGLE,
  SEMI_QUEUE_SEC,
  TRACER_EVERY,
  type BuiltWeapon,
  type EquipAnim,
  type WeaponSlotSummary,
} from './constants';
import { createWeaponMaterials } from './materials';
import { createWeaponArmRig } from './arm-rig';
import { buildWeaponInstance } from './instance-builder';

export async function createWeapon(raw: GameContext) {
  const ctx = raw as unknown as WeaponWorld;
  const root = new Group();
  root.name = 'viewmodel-rifle';
  // Dual-pivot hierarchy: `root` holds base framing & reload counter-motion; `pivotGroup` rotates
  // around the active weapon's shoulder/grip fulcrum (`rig.pivot`) for procedural feel.
  const pivotGroup = new Group();
  pivotGroup.name = 'viewmodel-pivot';
  const weaponBody = new Group();
  weaponBody.name = 'viewmodel-body';
  pivotGroup.add(weaponBody);
  root.add(pivotGroup);

  const mats = createWeaponMaterials(ctx.mats);

  // Shared muzzle flash repositioned to active weapon's muzzle socket on switch.
  const handsRoot = buildMuzzleFlash();
  handsRoot.visible = false;
  weaponBody.add(handsRoot);

  const {
    triggerHandQuatBase,
    triggerHandGroup,
    setTriggerFinger,
    supportHandQuat,
    supportHandGroup,
    setSupportHandPose,
    armsRoot,
    handTris,
    updateArmIk,
  } = createWeaponArmRig(
    ctx.camera,
    root,
    pivotGroup,
    weaponBody,
    mats.gloveMaterial,
    mats.armorMaterial,
  );

  // Build all weapons in WEAPON_CATALOG once at startup.
  const instances: BuiltWeapon[] = WEAPON_CATALOG.map((def: WeaponDef) =>
    buildWeaponInstance(def, mats, triggerHandQuatBase, supportHandQuat, weaponBody),
  );
  let activeIndex = 0;
  let previousIndex = 1;
  let active: BuiltWeapon = instances[0]!;
  let equipAnim: EquipAnim | null = null;

  const slotSummaries: WeaponSlotSummary[] = instances.map((inst, i) => ({
    id: inst.def.id,
    slot: inst.def.slot,
    shortName: inst.def.shortName,
    ammo: inst.ammo,
    reserve: inst.reserve,
    active: i === 0,
  }));

  const syncSlotSummaries = (): void => {
    for (let i = 0; i < instances.length; i += 1) {
      const inst = instances[i]!;
      const s = slotSummaries[i]!;
      s.ammo = i === activeIndex ? weapon.ammo : inst.ammo;
      s.reserve = i === activeIndex ? weapon.reserve : inst.reserve;
      s.active = i === activeIndex;
    }
  };

  root.traverse((object: Object3D): void => {
    object.layers.set(qualityScale);
  });
  ctx.camera.add(root);

  const handSample: number[] = [0, 0, 0, 0, 0, 0],
    handTurn: number[] = [0, 0, 0],
    handPoseSample: number[] = [0, 0, 0],
    rifleOffset: number[] = [0, 0, 0, 0, 0, 0],
    sampledQuat = new ViewmodelTmpQuat(),
    dropAxis = new ViewmodelTmpVecB();

  const _weaponToCam = new Matrix4();
  const totalArmAndHandTris = handTris + 2;
  let meshCount = 0;
  root.traverse((object: Object3D): void => {
    if (object instanceof Mesh) meshCount += 1;
  });
  armsRoot.traverse((object: Object3D): void => {
    if (object instanceof Mesh) meshCount += 1;
  });
  const tr4Tris = Math.round(instances[0]!.tris + totalArmAndHandTris);
  log.info(
    `[weapon] roster (${instances.length} guns): active ${instances[0]!.def.name} (${tr4Tris} tris), ${meshCount} total viewmodel meshes`,
  );

  const random = ctx.rng && ctx.rng.fork ? ctx.rng.fork() : Math.random;
  const weaponState = {
    t: 0,
    cooldown: 0,
    prevFire: false,
    dryDone: false,
    autoReload: -1,
    reload: null as ReloadAnim | null,
    tubeReload: null as TubeReloadState | null,
    burst: 0,
    lastShot: -9,
    bloom: 0,
    heat: 0,
    smoke: 0,
    smokeTick: 0,
    adsLin: 0,
    adsE: 0,
    sprintT: 0,
    bobPhase: 0,
    bobAmt: 0,
    finger: 0,
    boltT: 9,
    boltLocked: false,
    pumpT: 9,
    pumpCueDone: true,
    flashT: 0,
    flashDur: handfeel.weapon.muzzleLightDuration,
    recPhase: 0,
    wasGround: true,
    lastVy: 0,
    spreadS: handfeel.weapon.spreadHip,
    idleT: 0,
    inspect: -1,
    meleeT: -1,
    meleeHit: false,
    meleeCd: 0,
    meleeW: 0,
    semiQueued: false,
    semiQueuedAt: 0,
    kZ: viewmodelSpring(520, 30),
    kP: viewmodelSpring(380, 26),
    kY: viewmodelSpring(300, 22),
    kR: viewmodelSpring(300, 20),
    swY: viewmodelSpring(110, 15),
    swP: viewmodelSpring(110, 15),
    jY: viewmodelSpring(140, 13),
    jP: viewmodelSpring(140, 13),
    bump: viewmodelSpring(600, 30),
    // Movement inertia: the gun follows the move input through an underdamped spring (lags, then overshoots a little)
    mvX: viewmodelSpring(55, 10),
    mvY: viewmodelSpring(55, 10),
  };

  /** Spring constants as tuned for the TR-4 (REF_MASS); `applyHandling` rescales them per weapon. */
  const HANDLING_SPRINGS = [
    'kZ',
    'kP',
    'kY',
    'kR',
    'swY',
    'swP',
    'jY',
    'jP',
    'bump',
    'mvX',
    'mvY',
  ] as const;
  const REF_MASS = 3.4;
  const springBase = HANDLING_SPRINGS.map((key) => ({
    k: weaponState[key].k,
    c: weaponState[key].c,
  }));
  /**
   * Lighter guns settle faster, heavier ones lag and sway further: stiffness × (REF_MASS / mass)^0.6 (softened so the
   * pistol stays controllable), damping × its square root, so every weapon keeps the TR-4's damping ratio.
   */
  const applyHandling = (mass: number): void => {
    const r = (REF_MASS / (Number.isFinite(mass) ? Math.max(0.3, mass) : REF_MASS)) ** 0.6;
    HANDLING_SPRINGS.forEach((key, i) => {
      weaponState[key].k = springBase[i]!.k * r;
      weaponState[key].c = springBase[i]!.c * Math.sqrt(r);
    });
  };
  /** Reload cancelled into fire / sprint: the hand, gun and grip blend back to rest instead of snapping. */
  const CANCEL_BLEND_SEC = 0.15;
  let cancelBlend: {
    t: number;
    rifle: number[];
    p: InstanceType<typeof ViewmodelTmpVecB>;
    q: InstanceType<typeof ViewmodelTmpQuat>;
    pose: number[];
  } | null = null;

  let prevAdsLin = 0;
  let lastStepIndex = 0;

  const debug: WeaponDebug = {
    freeze: false,
    reloadT: null,
    empty: false,
    flash: false,
    noFire: false,
    weaponId: null,
  };

  /** Cancel an in-progress reload while persisting box/pistol checkpoint progress. */
  const cancelActiveReload = (): void => {
    cancelBlend = null;
    if (weaponState.reload && active.reloadPlans) {
      const plan = weaponState.reload.empty
        ? active.reloadPlans.empty
        : active.reloadPlans.tactical;
      active.checkpoint = checkpointForTime(
        plan,
        weaponState.reload.t,
        weaponState.reload.empty,
        active.checkpoint,
      );
      weaponState.reload = null;
      rifleOffset.fill(0);
      supportHandGroup.position.copy(active.supportRestPose.p);
      supportHandGroup.quaternion.copy(active.supportRestPose.q);
      setSupportHandPose(0, 0, 0);
      active.magGroup.quaternion.identity();
      active.magGroup.position.copy(active.magPos);
      active.magGroup.visible = active.checkpoint !== 'mag_out';
    }
    if (weaponState.tubeReload) {
      weaponState.tubeReload = null;
      rifleOffset.fill(0);
      active.magGroup.visible = false;
      supportHandGroup.position.copy(active.supportRestPose.p);
      supportHandGroup.quaternion.copy(active.supportRestPose.q);
      setSupportHandPose(0, 0, 0);
    }
  };

  const applyActiveWeaponRig = (index: number): void => {
    // Persist outgoing weapon state
    active.ammo = weapon.ammo;
    active.reserve = weapon.reserve;
    active.fireMode = weapon.fireMode;
    active.boltLocked = weaponState.boltLocked;
    active.group.visible = false;

    if (index !== activeIndex) {
      previousIndex = activeIndex;
    }
    activeIndex = index;
    active = instances[activeIndex]!;
    active.group.visible = true;

    const rig = active.def.rig;
    applyHandling(active.def.mass);
    cancelBlend = null;
    pivotGroup.position.set(rig.pivot[0], rig.pivot[1], rig.pivot[2]);
    weaponBody.position.set(-rig.pivot[0], -rig.pivot[1], -rig.pivot[2]);
    handsRoot.position.fromArray(rig.sockets.muzzle);

    triggerHandGroup.position.copy(active.triggerHandPos);
    triggerHandGroup.quaternion.copy(active.triggerHandQuat);
    supportHandGroup.position.copy(active.supportRestPose.p);
    supportHandGroup.quaternion.copy(active.supportRestPose.q);
    setSupportHandPose(0, 0, 0);

    active.boltMesh.position.z = active.boltLocked ? active.def.model.boltTravel * 0.86 : 0;
    active.handleMesh.position.z = 0;
    active.magGroup.position.copy(active.magPos);
    active.magGroup.quaternion.identity();
    if (active.def.reloadStyle === 'tube') {
      active.magGroup.visible = false;
    } else {
      active.magGroup.visible = active.checkpoint !== 'mag_out';
      active.roundMesh.visible = active.ammo > 0;
    }

    weapon.id = active.def.id;
    weapon.slot = active.def.slot;
    weapon.name = active.def.name;
    weapon.shortName = active.def.shortName;
    weapon.weaponClass = active.def.weaponClass;
    weapon.fireModes = active.def.fireModes;
    weapon.reloadStyle = active.def.reloadStyle;
    weapon.adsFov = active.def.adsFov;
    weapon.fireMode = active.fireMode;
    weapon.ammo = active.ammo;
    weapon.magSize = active.def.ballistics.magSize;
    weapon.reserve = active.reserve;
    weapon.maxReserve = active.def.ballistics.reserve;
    weapon.damage = active.def.ballistics.damage;
    weapon.rpm = active.def.ballistics.rpm;

    weaponState.boltLocked = active.boltLocked;
    weaponState.boltT = 9;
    weaponState.pumpT = 9;
    weaponState.pumpCueDone = true;
    weaponState.cooldown = 0;
    weaponState.autoReload = -1;
    weaponState.dryDone = false;
    weaponState.semiQueued = false;
    weaponState.adsLin = 0;
    weaponState.adsE = 0;
    weaponState.spreadS = active.def.ballistics.spreadHip;
    weapon.ads = 0;
    weapon.spread = weaponState.spreadS;
    prevAdsLin = 0;

    if (ctx.viewCamera) {
      ctx.viewCamera.fov = rig.viewFovHip;
      ctx.viewCamera.updateProjectionMatrix?.();
    }
    syncSlotSummaries();
  };

  const requestSwitchIndex = (targetIndex: number, instant = false): boolean => {
    if (targetIndex < 0 || targetIndex >= instances.length) return false;
    if (instant) {
      cancelActiveReload();
      equipAnim = null;
      applyActiveWeaponRig(targetIndex);
      root.position.fromArray(active.def.rig.idle.p);
      root.rotation.set(
        active.def.rig.idle.r[0],
        active.def.rig.idle.r[1],
        active.def.rig.idle.r[2],
        'YXZ',
      );
      pivotGroup.rotation.set(0, 0, 0, 'YXZ');
      updateArmIk();
      return true;
    }
    if (weaponState.meleeT >= 0) return false;
    if (equipAnim) {
      if (equipAnim.phase === 'holster') {
        equipAnim.targetIndex = targetIndex;
        return true;
      }
      if (targetIndex === activeIndex) return false;
    } else if (targetIndex === activeIndex) {
      return false;
    }
    cancelActiveReload();
    weaponState.inspect = -1;
    weaponState.idleT = 0;
    equipAnim = {
      phase: 'holster',
      t: 0,
      dur: active.def.ballistics.holsterSec,
      targetIndex,
    };
    ctx.events.emit(GameEvents.WeaponEquip, {
      phase: 'holster',
      id: active.def.id,
      weaponClass: active.def.weaponClass,
    });
    return true;
  };

  const selectWeapon = (idOrSlot: WeaponId | string | number, instant = false): boolean => {
    const idx =
      typeof idOrSlot === 'number'
        ? instances.findIndex((w) => w.def.slot === idOrSlot)
        : instances.findIndex((w) => w.def.id === idOrSlot);
    if (idx < 0) return false;
    return requestSwitchIndex(idx, instant);
  };

  const cycleWeapon = (delta: 1 | -1): boolean => {
    const base = equipAnim ? equipAnim.targetIndex : activeIndex;
    const next = (base + delta + instances.length) % instances.length;
    return requestSwitchIndex(next, false);
  };

  const switchLastWeapon = (): boolean => {
    const target =
      previousIndex !== activeIndex ? previousIndex : (activeIndex + 1) % instances.length;
    return requestSwitchIndex(target, false);
  };

  const weapon = {
    id: active.def.id as WeaponId,
    /** True while a magnified scope is aimed (create.ts hides the gun; the HUD draws the scope). */
    scoped: false,
    /** Aimed field of view of the active weapon's scope (player.ts reads it); undefined = default ADS view. */
    adsFov: active.def.adsFov as number | undefined,
    slot: active.def.slot as number,
    name: active.def.name,
    shortName: active.def.shortName,
    weaponClass: active.def.weaponClass as WeaponClass,
    reloadStyle: active.def.reloadStyle as ReloadStyle,
    fireMode: active.fireMode,
    /** Fire modes the active weapon has (the touch mode button shows only with two). */
    fireModes: active.def.fireModes as readonly string[],
    ammo: active.ammo,
    magSize: active.def.ballistics.magSize,
    reserve: active.reserve,
    maxReserve: active.def.ballistics.reserve,
    state: 'idle',
    ads: 0,
    spread: active.def.ballistics.spreadHip,
    damage: active.def.ballistics.damage,
    rpm: active.def.ballistics.rpm,
    root,
    debug,
    slots: slotSummaries as readonly WeaponSlotSummary[],
    info: { tris: tr4Tris, meshes: meshCount },
    update: updateWeapon,
    reset: resetWeapon,
    selectWeapon,
    cycleWeapon,
    lastWeapon: switchLastWeapon,
    setVisible(visible: boolean): void {
      root.visible = visible;
      armsRoot.visible = visible && root.parent === ctx.camera;
    },
    muzzleWorld: muzzleWorldFn,
    reloadNow: startReload,
    addAmmo(amount: number): void {
      // Scale ammo pickup relative to TR-4 baseline mag size so shotgun/pistol/SMG get balanced refills.
      const ratio = amount / Math.max(1, defaultHandfeel.weapon.magSize);
      const activeAdd = Math.max(1, Math.round(ratio * active.def.ballistics.magSize));
      weapon.reserve = Math.min(active.def.ballistics.reserve * 2, weapon.reserve + activeAdd);
      active.reserve = weapon.reserve;
      // Also top up holstered weapons at 50% share so switching stays rewarding.
      for (let i = 0; i < instances.length; i += 1) {
        if (i === activeIndex) continue;
        const inst = instances[i]!;
        const extra = Math.max(1, Math.round(ratio * inst.def.ballistics.magSize * 0.5));
        inst.reserve = Math.min(inst.def.ballistics.reserve * 2, inst.reserve + extra);
      }
      syncSlotSummaries();
    },
    setWetness(wetness: number): void {
      viewmodelRainAmountUniform.value = Math.max(0, Math.min(1, wetness || 0));
    },
    snap(): void {
      weaponState.adsLin = ctx.input.ads ? 1 : 0;
      for (const springKey of recoilSprings) {
        weaponState[springKey].x = 0;
        weaponState[springKey].v = 0;
      }
      weaponState.sprintT = ctx.player.sprinting ? 1 : 0;
    },
  };

  function resetWeapon(): void {
    equipAnim = null;
    for (const inst of instances) {
      inst.ammo = inst.def.ballistics.magSize;
      inst.reserve = inst.def.ballistics.reserve;
      inst.fireMode = inst.def.id === 'tr4' ? readFireMode() : inst.def.defaultFireMode;
      inst.boltLocked = false;
      inst.checkpoint = 'none';
      inst.boltMesh.position.z = 0;
      inst.handleMesh.position.z = 0;
      inst.magGroup.position.copy(inst.magPos);
      inst.magGroup.quaternion.identity();
      inst.magGroup.visible = inst.def.reloadStyle !== 'tube';
      inst.roundMesh.visible = true;
    }
    weapon.state = 'idle';
    Object.assign(weaponState, {
      cooldown: 0,
      prevFire: false,
      dryDone: false,
      autoReload: -1,
      reload: null,
      tubeReload: null,
      burst: 0,
      lastShot: -9,
      bloom: 0,
      heat: 0,
      smoke: 0,
      adsLin: 0,
      adsE: 0,
      sprintT: 0,
      boltT: 9,
      boltLocked: false,
      pumpT: 9,
      pumpCueDone: true,
      flashT: 0,
      idleT: 0,
      inspect: -1,
      meleeT: -1,
      meleeHit: false,
      meleeCd: 0,
      meleeW: 0,
      semiQueued: false,
    });
    for (const springKey of recoilSprings) {
      weaponState[springKey].x = 0;
      weaponState[springKey].v = 0;
    }
    previousIndex = 1;
    const initialIdx = debug.weaponId
      ? Math.max(
          0,
          instances.findIndex((w) => w.def.id === debug.weaponId),
        )
      : 0;
    applyActiveWeaponRig(initialIdx);
    root.position.fromArray(active.def.rig.idle.p);
    root.rotation.set(
      active.def.rig.idle.r[0],
      active.def.rig.idle.r[1],
      active.def.rig.idle.r[2],
      'YXZ',
    );
    pivotGroup.rotation.set(0, 0, 0, 'YXZ');
    prevAdsLin = 0;
    lastStepIndex = 0;
    updateArmIk();
  }

  const localToWorld = (localPos: readonly number[], out: Vector3): Vector3 => {
    root.updateMatrix();
    pivotGroup.updateMatrix();
    weaponBody.updateMatrix();
    _weaponToCam.multiplyMatrices(root.matrix, pivotGroup.matrix).multiply(weaponBody.matrix);
    out.fromArray(localPos).applyMatrix4(_weaponToCam);
    const camera = ctx.camera,
      fovScale =
        Math.tan((camera.fov * Math.PI) / 360) / Math.tan((ctx.viewCamera.fov * Math.PI) / 360);
    return (
      (out.x *= fovScale),
      (out.y *= fovScale),
      out.applyQuaternion(camera.quaternion).add(camera.position)
    );
  };

  function muzzleWorldFn(out: Vector3 = new ViewmodelTmpVecB()): Vector3 {
    return localToWorld(active.def.rig.sockets.muzzle, out);
  }

  function startReload(): boolean {
    if (weaponState.meleeT >= 0 || equipAnim) return false;
    if (weaponState.reload || weaponState.tubeReload) return false;
    // A bolt action finishes working its bolt first: the reload waits for the cycle (queued as an auto reload)
    const cycleLeft = 0.15 + active.def.ballistics.pumpCycleSec - weaponState.pumpT;
    if (active.def.boltAction && cycleLeft > 0) {
      weaponState.autoReload = cycleLeft + 0.02;
      return false;
    }
    cancelBlend = null;
    // Allow resuming a staged `'mag_in'` chamber-rack even if ammo is now full!
    const needsChamberOnly = active.checkpoint === 'mag_in' && weaponState.boltLocked;
    if (
      !needsChamberOnly &&
      !canStartReload({
        reloading: false,
        ammo: weapon.ammo,
        magSize: weapon.magSize,
        reserve: weapon.reserve,
      })
    ) {
      return false;
    }

    if (active.def.reloadStyle === 'tube') {
      weaponState.tubeReload = createTubeReload(weapon.ammo <= 0);
      weaponState.autoReload = -1;
      ctx.events.emit(GameEvents.WeaponReload, {
        phase: 'start',
        empty: weapon.ammo <= 0,
        weaponClass: active.def.weaponClass,
        reloadPitch: active.def.audio.reloadPitch,
      });
      return true;
    }

    const plans = active.reloadPlans;
    if (!plans) return false;
    const magEmpty = weapon.ammo <= 0 || needsChamberOnly;
    const plan = magEmpty ? plans.empty : plans.tactical;
    const resume = resolveStagedResume(plan, active.checkpoint, magEmpty);
    weaponState.reload = {
      t: resume.startTime,
      T: plan.T,
      empty: magEmpty,
      f: { ...resume.prefired },
    };
    weaponState.autoReload = -1;
    ctx.events.emit(GameEvents.WeaponReload, {
      phase: 'start',
      empty: magEmpty,
      weaponClass: active.def.weaponClass,
      reloadPitch: active.def.audio.reloadPitch,
    });
    return true;
  }

  const shotDirection = new ViewmodelTmpVecB(),
    muzzlePosition = new ViewmodelTmpVecB(),
    hitPosition = new ViewmodelTmpVecB(),
    ejectDir = new ViewmodelTmpVecB(),
    shellVelocity = new ViewmodelTmpVecB(),
    shotOrigin = new ViewmodelTmpVecB();

  const fireShot = (): void => {
    const player = ctx.player,
      camera = ctx.camera,
      feel = handfeel.weapon,
      bal = active.def.ballistics,
      damageRatio = feel.damage / Math.max(1, defaultHandfeel.weapon.damage);

    weapon.ammo -= 1;
    active.ammo = weapon.ammo;
    weaponState.burst += 1;
    weaponState.lastShot = weaponState.t;
    weaponState.heat = Math.min(
      feel.heatCap,
      weaponState.heat + feel.heatPerShot * (bal.pellets > 1 ? 2.6 : 1),
    );
    muzzleWorldFn(muzzlePosition);
    shotOrigin.copy(player.eye ?? camera.position);

    const spreadAngle = weapon.spread;
    const fx = ctx.fx;
    for (let pellet = 0; pellet < bal.pellets; pellet += 1) {
      const pelletCone =
        pellet === 0 && bal.pellets > 1 ? spreadAngle * 0.5 : spreadAngle + bal.pelletSpread;
      const spreadPhase =
        bal.pellets > 1
          ? (pellet / bal.pellets + random() * 0.14) * Math.PI * 2
          : random() * Math.PI * 2;
      const spreadOffset = fireSpreadOffset(spreadPhase, Math.tan(pelletCone), random());
      shotDirection
        .set(spreadOffset.x, spreadOffset.y, -1)
        .normalize()
        .applyQuaternion(camera.quaternion);
      let hit = null;
      try {
        hit = ctx.combat.playerShot(shotOrigin, shotDirection, {
          damage: bal.damage * damageRatio,
          range: bal.range,
        });
      } catch (error) {
        log.errorOnce('weapon: playerShot', error);
      }
      if (hit && hit.point) {
        hitPosition.copy(hit.point);
      } else {
        hitPosition.copy(shotOrigin).addScaledVector(shotDirection, bal.range);
      }
      if (fx && fx.tracer && (bal.pellets === 1 || pellet % 2 === 0)) {
        fx.tracer(muzzlePosition, hitPosition, {
          tracer: bal.pellets > 1 || weapon.ammo % TRACER_EVERY === 0,
        });
      }
    }

    if (fx && fx.shell) {
      localToWorld(active.def.model.eject, ejectDir);
      shellVelocity
        .set(2 + random() * 1.2, 1.2 + random() * 0.8, 0.5 - random() * 0.6)
        .applyQuaternion(camera.quaternion);
      if (player.vel) shellVelocity.add(player.vel);
      fx.shell(ejectDir, shellVelocity);
    }

    if (ctx.render && ctx.render.lightPool) {
      ctx.render.lightPool.flash(
        muzzlePosition,
        feel.muzzleLightColor,
        feel.muzzleLightIntensity * (bal.pellets > 1 ? 1.35 : 1),
        feel.muzzleLightDistance,
        feel.muzzleLightDuration,
      );
    }

    ctx.events.emit(GameEvents.WeaponFire, {
      suppressed: Boolean((ctx as { loadout?: { suppressor?: boolean } }).loadout?.suppressor),
      origin: shotOrigin,
      dir: shotDirection,
      muzzle: muzzlePosition,
      ads: weaponState.adsE,
      weaponId: active.def.id,
      weaponClass: active.def.weaponClass,
      shotPitch: active.def.audio.shotPitch,
      shotGain: active.def.audio.shotGain,
    });

    const recoilScale =
        fireRecoilScale(weaponState.adsE, Boolean(player.crouching)) * bal.recoilScale,
      burstCount = weaponState.burst,
      pitchScale = burstPitchScale(burstCount),
      yawImpulse = fireYawImpulse(burstCount, recoilScale, random(), weaponState.recPhase);
    if (player.addRecoil) {
      player.addRecoil(firePitchImpulse(recoilScale, pitchScale, random()), yawImpulse);
    }
    if (player.addShake) {
      player.addShake(feel.shakePerShot * recoilScale);
    }
    const sp = bal.springScale;
    weaponState.kZ.v += feel.springKickZ * sp * lerp(1, 0.6, weaponState.adsE);
    weaponState.kP.v += feel.springKickP * sp * recoilScale;
    weaponState.kY.v += (random() - 0.5) * feel.springKickY * sp * recoilScale;
    weaponState.kR.v += (random() - 0.5) * feel.springKickRoll * sp * recoilScale;
    weaponState.bloom = Math.min(feel.bloomCap, weaponState.bloom + feel.bloomPerShot * sp);
    weaponState.flashT = weaponState.flashDur = feel.flashBase + random() * feel.flashJitter;

    const flashUniforms = handsRoot.material.uniforms;
    const uSeed = flashUniforms['uSeed'];
    const uJet = flashUniforms['uJet'];
    if (uSeed) uSeed.value = random() * 100;
    if (uJet) uJet.value = (0.6 + random() * 0.6) * (bal.pellets > 1 ? 1.35 : 1);
    handsRoot.rotation.z = (random() - 0.5) * 0.4;
    const flashScale =
      (0.8 + random() * 0.5) * lerp(1, 0.62, weaponState.adsE) * (bal.pellets > 1 ? 1.25 : 1);
    handsRoot.scale.set(flashScale, flashScale, flashScale * (0.8 + random() * 0.5));

    weaponState.boltT = 0;
    // Pumps only cycle with rounds left; a bolt is worked after every shot, the last one included
    if (bal.pumpCycleSec > 0 && (weapon.ammo > 0 || active.def.boltAction)) {
      weaponState.pumpT = 0;
      weaponState.pumpCueDone = false;
    }
    if (weapon.ammo <= 0) {
      // Bolt actions are cycled by hand, never held open by the magazine
      if (!active.def.boltAction) {
        weaponState.boltLocked = true;
        active.boltLocked = true;
      }
      active.roundMesh.visible = false;
    }
    syncSlotSummaries();
  };

  function setFireMode(mode: FireMode): void {
    if (!active.def.fireModes.includes(mode)) return;
    weapon.fireMode = mode;
    active.fireMode = mode;
    weaponState.semiQueued = false;
    weaponState.kR.v += 0.35;
    weaponState.bump.v -= 0.04;
    if (active.def.id === 'tr4') {
      try {
        localStorage.setItem(FIRE_MODE_KEY, mode);
      } catch {
        // localStorage is unavailable in some private modes; fire mode just is not remembered
      }
    }
    ctx.events.emit(GameEvents.WeaponFireMode, { mode });
  }

  const meleeEye = new ViewmodelTmpVecB(),
    meleeForward = new ViewmodelTmpVecB();
  function updateMelee(dt: number): void {
    const input = ctx.input,
      player = ctx.player,
      tune = handfeel.combat;
    weaponState.meleeCd -= dt;
    if (
      input.pressed &&
      input.pressed('melee') &&
      weaponState.meleeCd <= 0 &&
      !equipAnim &&
      weaponState.sprintT < 0.45 &&
      root.visible &&
      !debug.noFire
    ) {
      // Melee interrupts reloads cleanly while preserving box/pistol checkpoints!
      if (weaponState.reload || weaponState.tubeReload) {
        cancelActiveReload();
      }
      weaponState.meleeT = 0;
      weaponState.idleT = 0;
      weaponState.meleeHit = false;
      weaponState.meleeCd = tune.meleeCooldown;
      weaponState.inspect = -1;
      ctx.events.emit(GameEvents.WeaponMelee, {});
    }
    if (weaponState.meleeT < 0) {
      weaponState.meleeW = 0;
      return;
    }
    const t = (weaponState.meleeT += dt);
    if (!weaponState.meleeHit && t >= MELEE_CONTACT_SEC) {
      weaponState.meleeHit = true;
      meleeEye.copy(player.eye ?? ctx.camera.position);
      meleeForward.set(0, 0, -1).applyQuaternion(ctx.camera.quaternion);
      const point = ctx.combat.playerMelee?.(meleeEye, meleeForward);
      if (point) {
        player.addShake?.(0.35);
        weaponState.kZ.v += 0.6;
      }
    }
    weaponState.meleeW =
      t < MELEE_CONTACT_SEC
        ? viewmodelSmootherstep(t / MELEE_CONTACT_SEC)
        : 1 - viewmodelSmootherstep((t - MELEE_CONTACT_SEC - 0.06) / 0.26);
    if (t >= MELEE_TOTAL_SEC) {
      weaponState.meleeT = -1;
      weaponState.meleeW = 0;
    }
  }

  function updateWeapon(dt: number): void {
    const player = ctx.player,
      input = ctx.input;
    if (!player || !input || !player.alive) {
      weaponState.prevFire = false;
      weaponState.semiQueued = false;
      handsRoot.visible = false;
      return;
    }
    weaponState.t += dt;

    // Weapon switch inputs (1..5, Q quick-switch, mouse wheel)
    if (input.pressed && root.visible && !debug.noFire) {
      if (input.pressed('slot1')) selectWeapon(1);
      else if (input.pressed('slot2')) selectWeapon(2);
      else if (input.pressed('slot3')) selectWeapon(3);
      else if (input.pressed('slot4')) selectWeapon(4);
      else if (input.pressed('slot5')) selectWeapon(5);
      else if (input.pressed('lastWeapon')) switchLastWeapon();
      else if (input.pressed('weaponNext')) cycleWeapon(1);
      else if (input.pressed('weaponPrev')) cycleWeapon(-1);
    }

    // Advance holster / draw equip animation
    let equipDropY = 0;
    let equipPitch = 0;
    let equipRoll = 0;
    if (equipAnim) {
      equipAnim.t += dt;
      const u = saturate(equipAnim.t / Math.max(0.01, equipAnim.dur));
      if (equipAnim.phase === 'holster') {
        const s = u * u * (3 - 2 * u);
        equipDropY = -0.19 * s;
        equipPitch = -0.56 * s;
        equipRoll = 0.28 * s;
        if (equipAnim.t >= equipAnim.dur) {
          const nextIdx = equipAnim.targetIndex;
          applyActiveWeaponRig(nextIdx);
          equipAnim = {
            phase: 'draw',
            t: 0,
            dur: active.def.ballistics.drawSec,
            targetIndex: nextIdx,
          };
          ctx.events.emit(GameEvents.WeaponEquip, {
            phase: 'draw',
            id: active.def.id,
            weaponClass: active.def.weaponClass,
          });
          player.addCameraImpulse?.(0.05, 0, -0.045);
        }
      } else {
        // Snappy draw with subtle outBack settle
        const c1 = 0.55;
        const v = u - 1;
        const ease = 1 + (c1 + 1) * v * v * v + c1 * v * v;
        const rem = 1 - ease;
        equipDropY = -0.19 * rem;
        equipPitch = -0.52 * rem;
        equipRoll = 0.24 * rem;
        if (equipAnim.t >= equipAnim.dur) {
          equipAnim = null;
        }
      }
    }

    const reloadingNow = Boolean(weaponState.reload || weaponState.tubeReload);
    const controlSample = {
      fire: Boolean(input.fire),
      ads: Boolean(input.ads),
      sprinting: Boolean(player.sprinting),
      reloading: reloadingNow || Boolean(equipAnim),
      visible: root.visible,
      noFire: Boolean(debug.noFire),
      sprintBlend: weaponState.sprintT,
    };
    const wantsFire = wantFire(controlSample);
    // Tube shotgun reload interrupt: pressing Fire or ADS cleanly exits after active shell seats!
    if (weaponState.tubeReload && weapon.ammo > 0 && (Boolean(input.fire) || Boolean(input.ads))) {
      weaponState.tubeReload.interrupt = true;
    }
    // Box / pistol reload cancel: Fire (rounds in the gun, bolt forward) or Sprint, but only while no magazine is in
    // flight — before it leaves the gun or once the new one is seated — so ammo never goes out of step with the model
    if (weaponState.reload && active.reloadPlans && debug.reloadT === null) {
      const reload = weaponState.reload;
      const plan = reload.empty ? active.reloadPlans.empty : active.reloadPlans.tactical;
      // Fresh presses only: sprint or fire already held when the reload began must not end it at once
      const pressed = (action: string): boolean => Boolean(input.pressed?.(action));
      const wantsOut =
        (pressed('fire') && weapon.ammo > 0 && !weaponState.boltLocked) ||
        (pressed('sprint') && Boolean(player.sprinting));
      if (wantsOut && (reload.t < plan.cues.magout || reload.t >= plan.cues.magin)) {
        cancelBlend = {
          t: 0,
          rifle: rifleOffset.slice(),
          p: supportHandGroup.position.clone(),
          q: supportHandGroup.quaternion.clone(),
          pose: handPoseSample.slice(),
        };
        weaponState.reload = null;
        active.checkpoint = checkpointForTime(plan, reload.t, reload.empty, active.checkpoint);
        active.magGroup.quaternion.identity();
        active.magGroup.position.copy(active.magPos);
        active.magGroup.visible = true;
        ctx.events.emit(GameEvents.WeaponReload, {
          phase: 'cancel',
          weaponClass: active.def.weaponClass,
          reloadPitch: active.def.audio.reloadPitch,
        });
      }
    }

    if (semiShotQueued(weapon.fireMode, wantsFire, weaponState.prevFire)) {
      weaponState.semiQueued = true;
      weaponState.semiQueuedAt = weaponState.t;
    }
    weaponState.prevFire = wantsFire;

    if (
      input.pressed &&
      input.pressed('firemode') &&
      !reloadingNow &&
      !equipAnim &&
      active.def.fireModes.length > 1
    ) {
      setFireMode(nextFireMode(weapon.fireMode));
    }
    if (!wantsFire) {
      weaponState.dryDone = false;
    }
    const sprintPose = wantSprintPose(controlSample, wantsFire);
    weaponState.sprintT = damp(weaponState.sprintT, sprintPose ? 1 : 0, 9, dt);
    if (input.pressed && input.pressed('reload')) {
      startReload();
    }
    updateMelee(dt);

    if (active.selectorLever) {
      active.selectorLever.rotation.x = damp(
        active.selectorLever.rotation.x,
        SELECTOR_ANGLE[weapon.fireMode],
        30,
        dt,
      );
    }
    if (weaponState.autoReload >= 0 && weaponState.meleeT < 0 && !equipAnim) {
      weaponState.autoReload -= dt;
      if (weaponState.autoReload < 0) {
        startReload();
      }
    }

    let rackPull = 0;
    /** Bolt-action handle lift, 0 (down, locked) .. 1 (up), during the post-shot bolt cycle. */
    let boltLift = 0;
    if (debug.reloadT !== null && !weaponState.reload && active.reloadPlans) {
      weaponState.reload = {
        t: 0,
        T: debug.empty ? active.reloadPlans.empty.T : active.reloadPlans.tactical.T,
        empty: debug.empty,
        f: {},
      };
    }
    rifleOffset.fill(0);

    // ---- Box / Pistol Staged Reload ----
    if (weaponState.reload && active.reloadPlans) {
      const reload = weaponState.reload;
      if (debug.reloadT !== null) {
        reload.t = debug.reloadT;
      } else {
        reload.t += dt * active.def.model.reloadSpeed;
      }
      const plan = reload.empty ? active.reloadPlans.empty : active.reloadPlans.tactical,
        t = reload.t,
        cue = (phase: string, at: number): boolean => {
          if (t < at || reload.f[phase]) return false;
          reload.f[phase] = 1;
          ctx.events.emit(GameEvents.WeaponReload, {
            phase,
            empty: reload.empty,
            weaponClass: active.def.weaponClass,
            reloadPitch: active.def.audio.reloadPitch,
          });
          return true;
        };
      const tactile = debug.reloadT === null;
      if (tactile) {
        for (const camCue of plan.camCues) {
          const flagKey = `cam_${camCue.id}`;
          if (t >= camCue.t && !reload.f[flagKey]) {
            reload.f[flagKey] = 1;
            player.addCameraImpulse?.(camCue.pitch, camCue.yaw, camCue.roll);
          }
        }
      }
      if (cue('magout', plan.cues.magout)) {
        weaponState.bump.v += RECOIL_FEEL * (MASS.mag / MASS.rifle) * plan.speeds.magout;
        weaponState.kR.v -= 0.55;
        if (tactile) player.addShake?.(0.02);
      }
      if (t >= plan.fresh && !reload.f.fresh) {
        reload.f.fresh = 1;
        active.roundMesh.visible = true;
        active.magGroup.visible = true;
      }
      if (cue('magin', plan.cues.magin)) {
        weaponState.bump.v += RECOIL_FEEL * (MASS.mag / MASS.rifle) * plan.speeds.magin;
        weaponState.kP.v += 0.45;
        weaponState.kR.v += 0.65;
        if (tactile) player.addShake?.(0.032);
        const loaded = Math.min(weapon.magSize - weapon.ammo, weapon.reserve);
        weapon.ammo += loaded;
        weapon.reserve -= loaded;
        active.ammo = weapon.ammo;
        active.reserve = weapon.reserve;
        active.magGroup.visible = true;
        if (!reload.empty) {
          weaponState.boltLocked = false;
          active.boltLocked = false;
          active.checkpoint = 'none';
        } else {
          active.checkpoint = 'mag_in';
        }
        syncSlotSummaries();
      }
      if (t >= plan.cues.tap && !reload.f.tap) {
        reload.f.tap = 1;
        weaponState.bump.v +=
          RECOIL_FEEL * (MASS.hand / MASS.rifle) * plan.speeds.tap * HOLD_TRANSFER;
        weaponState.kP.v += 0.65;
        weaponState.kR.v += 0.4;
        if (tactile) player.addShake?.(0.045);
      }
      if (plan.rack) {
        const rack = plan.rack;
        if (t >= rack.grab && t < rack.release) {
          sampleKeys(plan.hand, t, handSample);
          rackPull = saturate((handSample[2]! - rack.z0) / (rack.z1 - rack.z0));
        } else if (t >= rack.release) {
          const s = t - rack.release,
            w = RACK_SPRING.omega,
            z = RACK_SPRING.zeta,
            wd = w * Math.sqrt(1 - z * z);
          rackPull =
            wd * s >= Math.PI - Math.atan2(Math.sqrt(1 - z * z), z)
              ? 0
              : Math.max(
                  0,
                  Math.exp(-z * w * s) * (Math.cos(wd * s) + ((z * w) / wd) * Math.sin(wd * s)),
                );
        }
      }
      // Bolt / slide release: with or without a rack (the pistol's thumb on the slide stop has no rack)
      if (plan.cues.bolt !== undefined && cue('bolt', plan.cues.bolt)) {
        weaponState.boltLocked = false;
        active.boltLocked = false;
        active.checkpoint = 'none';
        const carrierSpeed = RACK_SPRING.omega * active.def.model.boltTravel;
        weaponState.kZ.v -=
          RECOIL_FEEL * (MASS.carrier / MASS.rifle) * carrierSpeed * HOLD_TRANSFER;
        weaponState.kP.v -= 0.55;
        weaponState.kR.v -= 0.7;
        if (tactile) player.addShake?.(0.055);
      }
      sampleKeys(plan.hand, t, handSample);
      supportHandGroup.position.set(handSample[0]!, handSample[1]!, handSample[2]!);
      handTurn[0] = handSample[3]!;
      handTurn[1] = handSample[4]!;
      handTurn[2] = handSample[5]!;
      fromRotationVector(active.supportRestPose.q, handTurn, sampledQuat);
      supportHandGroup.quaternion.copy(sampledQuat);
      sampleKeys(plan.handPose, t, handPoseSample);
      setSupportHandPose(handPoseSample[0]!, handPoseSample[1]!, handPoseSample[2]!);

      const magState = magStateAt(plan, t);
      active.magGroup.visible = true;
      if (magState === 'hand') {
        active.magGroup.quaternion.copy(sampledQuat).multiply(active.magInHandQuat);
        active.magGroup.position
          .copy(active.magInHandPos)
          .applyQuaternion(sampledQuat)
          .add(supportHandGroup.position);
      } else if (magState === 'drop' && plan.drop) {
        const { t: t0, v, g, spin } = plan.drop,
          fall = t - t0;
        active.magGroup.position.set(
          active.magPos.x + v[0] * fall + 0.5 * g[0] * fall * fall,
          active.magPos.y + v[1] * fall + 0.5 * g[1] * fall * fall,
          active.magPos.z + v[2] * fall + 0.5 * g[2] * fall * fall,
        );
        dropAxis.fromArray(spin);
        const rate = dropAxis.length();
        active.magGroup.quaternion.setFromAxisAngle(dropAxis.divideScalar(rate), rate * fall);
        active.roundMesh.visible = false;
      } else {
        active.magGroup.quaternion.identity();
        active.magGroup.position.copy(active.magPos);
      }
      sampleKeys(plan.rifle, t, rifleOffset);
      if (t >= reload.T && debug.reloadT === null) {
        weaponState.reload = null;
        active.checkpoint = 'none';
        rifleOffset.fill(0);
        ctx.events.emit(GameEvents.WeaponReload, {
          phase: 'done',
          weaponClass: active.def.weaponClass,
          reloadPitch: active.def.audio.reloadPitch,
        });
        supportHandGroup.position.copy(active.supportRestPose.p);
        supportHandGroup.quaternion.copy(active.supportRestPose.q);
        setSupportHandPose(0, 0, 0);
        active.magGroup.quaternion.identity();
        active.magGroup.position.copy(active.magPos);
        active.magGroup.visible = true;
      }
    }

    if (cancelBlend && !weaponState.reload) {
      cancelBlend.t += dt;
      const u = Math.min(1, cancelBlend.t / CANCEL_BLEND_SEC);
      const keep = 1 - u * u * (3 - 2 * u);
      for (let i = 0; i < 6; i += 1) rifleOffset[i] = cancelBlend.rifle[i]! * keep;
      supportHandGroup.position.lerpVectors(active.supportRestPose.p, cancelBlend.p, keep);
      supportHandGroup.quaternion.slerpQuaternions(active.supportRestPose.q, cancelBlend.q, keep);
      setSupportHandPose(
        cancelBlend.pose[0]! * keep,
        cancelBlend.pose[1]! * keep,
        cancelBlend.pose[2]! * keep,
      );
      if (u >= 1) cancelBlend = null;
    }

    // ---- Tube Shotgun Shell-by-Shell Reload ----
    if (weaponState.tubeReload) {
      const tube = weaponState.tubeReload;
      const res = stepTubeReload(tube, dt, weapon.ammo, weapon.magSize, weapon.reserve);
      if (res.seatedShell) {
        weapon.ammo += 1;
        weapon.reserve -= 1;
        active.ammo = weapon.ammo;
        active.reserve = weapon.reserve;
        weaponState.bump.v += 0.34;
        weaponState.kP.v += 0.3;
        weaponState.kR.v += 0.25;
        player.addCameraImpulse?.(0.085, -0.04, 0.08);
        ctx.events.emit(GameEvents.WeaponReload, {
          phase: 'magin',
          empty: false,
          weaponClass: active.def.weaponClass,
          reloadPitch: active.def.audio.reloadPitch,
        });
        syncSlotSummaries();
      }
      if (res.pumpedChamber) {
        weaponState.boltLocked = false;
        active.boltLocked = false;
        weaponState.kZ.v -= 0.25;
        weaponState.kP.v -= 0.45;
        weaponState.kR.v -= 0.4;
        player.addCameraImpulse?.(-0.08, 0.06, -0.1);
        ctx.events.emit(GameEvents.WeaponReload, {
          phase: 'bolt',
          empty: true,
          weaponClass: active.def.weaponClass,
          reloadPitch: active.def.audio.reloadPitch,
        });
      }
      rackPull = Math.max(rackPull, res.pumpPull);

      // Animate shotgun cant + support hand feeding shells into bottom port
      let cantBlend = 1;
      if (tube.phase === 'enter') {
        cantBlend = viewmodelSmootherstep(tube.phaseT / TUBE_TIMING.enterSec);
      } else if (tube.phase === 'exit') {
        cantBlend = 1 - viewmodelSmootherstep(tube.phaseT / TUBE_TIMING.exitSec);
      } else if (tube.phase === 'pump') {
        cantBlend = 0.25;
      }
      rifleOffset[0] = -0.025 * cantBlend;
      rifleOffset[1] = 0.022 * cantBlend;
      rifleOffset[3] = 0.24 * cantBlend;
      rifleOffset[4] = 0.16 * cantBlend;
      rifleOffset[5] = -0.62 * cantBlend;

      if (tube.phase === 'shell') {
        const u = saturate(tube.phaseT / TUBE_TIMING.shellSec);
        const reach =
          u < 0.6 ? viewmodelSmootherstep(u / 0.6) : 1 - viewmodelSmootherstep((u - 0.6) / 0.4);
        supportHandGroup.position.set(
          lerp(active.pouchRifle.x * 0.55, active.magPos.x - 0.028, reach),
          lerp(active.pouchRifle.y * 0.65, active.magPos.y - 0.032, reach),
          lerp(active.pouchRifle.z * 0.45, active.magPos.z + 0.015, reach),
        );
        supportHandGroup.quaternion.copy(active.supportRestPose.q);
        setSupportHandPose(reach, 0, 0);
        active.magGroup.visible = u < 0.62;
        active.magGroup.position.set(
          supportHandGroup.position.x + 0.022,
          supportHandGroup.position.y + 0.026,
          supportHandGroup.position.z - 0.012,
        );
        active.magGroup.quaternion.identity();
      } else if (tube.phase === 'pump') {
        active.magGroup.visible = false;
        supportHandGroup.position.copy(active.supportRestPose.p);
        supportHandGroup.position.z += active.def.model.boltTravel * res.pumpPull;
        supportHandGroup.quaternion.copy(active.supportRestPose.q);
        setSupportHandPose(0, 0, 0);
      } else {
        active.magGroup.visible = false;
        supportHandGroup.position.copy(active.supportRestPose.p);
        supportHandGroup.quaternion.copy(active.supportRestPose.q);
        setSupportHandPose(0, 0, 0);
      }

      if (res.done) {
        weaponState.tubeReload = null;
        active.magGroup.visible = false;
        rifleOffset.fill(0);
        supportHandGroup.position.copy(active.supportRestPose.p);
        supportHandGroup.quaternion.copy(active.supportRestPose.q);
        setSupportHandPose(0, 0, 0);
        ctx.events.emit(GameEvents.WeaponReload, {
          phase: 'done',
          weaponClass: active.def.weaponClass,
          reloadPitch: active.def.audio.reloadPitch,
        });
      }
    }

    // ---- Firing & Pump-Action Cycle ----
    weaponState.cooldown -= dt;
    const canFire =
      !weaponState.reload &&
      !weaponState.tubeReload &&
      !equipAnim &&
      weaponState.sprintT < 0.45 &&
      weaponState.meleeT < 0 &&
      !(active.checkpoint === 'mag_in' && weaponState.boltLocked);

    if (weapon.fireMode === 'semi') {
      if (weaponState.semiQueued && canFire && weapon.ammo > 0 && weaponState.cooldown <= 0) {
        weaponState.semiQueued = false;
        fireShot();
        weaponState.cooldown =
          Math.max(weaponState.cooldown, 0) + shotIntervalSec(active.def.ballistics.rpm);
      } else if (
        weaponState.reload ||
        weaponState.tubeReload ||
        equipAnim ||
        weapon.ammo <= 0 ||
        weaponState.t - weaponState.semiQueuedAt > SEMI_QUEUE_SEC
      ) {
        weaponState.semiQueued = false;
      }
    }

    if (wantsFire && canFire) {
      if (weapon.ammo > 0) {
        let shotsThisFrame = 0;
        for (
          ;
          weapon.fireMode === 'auto' &&
          weaponState.cooldown <= 0 &&
          weapon.ammo > 0 &&
          shotsThisFrame < 3;
        ) {
          fireShot();
          weaponState.cooldown += shotIntervalSec(active.def.ballistics.rpm);
          shotsThisFrame += 1;
        }
      } else if (!weaponState.dryDone) {
        weaponState.dryDone = true;
        ctx.events.emit(GameEvents.WeaponDry, {});
        weaponState.bump.v -= 0.08;
        if (weapon.reserve > 0) {
          weaponState.autoReload = 0.32;
        }
      }
    }
    if (weaponState.cooldown < 0) {
      weaponState.cooldown = Math.max(weaponState.cooldown, -0.001);
    }

    // Post-shot cycle: shotgun pump (support hand) or bolt action (right hand lifts, pulls, pushes, locks)
    const pumpDur = active.def.ballistics.pumpCycleSec;
    const boltAction = active.def.boltAction;
    if (boltAction && pumpDur > 0 && weaponState.pumpT < 0.15 + pumpDur && !weaponState.reload) {
      weaponState.pumpT += dt;
      // Short pause after the shot (recoil settles), then the four strokes of the bolt
      const u = saturate((weaponState.pumpT - 0.15) / pumpDur);
      const seg = (a: number, b: number): number => {
        const x = saturate((u - a) / (b - a));
        return x * x * (3 - 2 * x);
      };
      // Strokes land on bolt_cycle's clicks (fx-synth/weapon-shots.ts, 0.9 s): lift 0, rear stop 0.34 s,
      // forward stop 0.62 s, lock 0.76 s — as fractions of the 0.9 s cycle
      boltLift = seg(0, 0.12) * (1 - seg(0.72, 0.845));
      rackPull = Math.max(rackPull, seg(0.15, 0.378) * (1 - seg(0.52, 0.69)));
      // Right hand leaves the grip for the bolt knob and comes back
      const reach = seg(0, 0.12) * (1 - seg(0.9, 1));
      // Knob position with the handle lifted about the bore axis (same rotation as the handle mesh below)
      const knob = active.def.rig.sockets.chargingHandle;
      const th = boltLift * boltAction.lift;
      const ky = knob[1] - boltAction.boreY;
      const knobX = knob[0] * Math.cos(th) - ky * Math.sin(th);
      const knobY = boltAction.boreY + knob[0] * Math.sin(th) + ky * Math.cos(th);
      triggerHandGroup.position.set(
        lerp(active.triggerHandPos.x, knobX + 0.01, reach),
        lerp(active.triggerHandPos.y, knobY - 0.02, reach),
        lerp(
          active.triggerHandPos.z,
          knob[2] + 0.02 + rackPull * active.def.model.boltTravel,
          reach,
        ),
      );
      // The gun rolls a little toward the working hand
      rifleOffset[5] = (rifleOffset[5] ?? 0) - 0.12 * reach;
      if (!weaponState.pumpCueDone && u > 0) {
        weaponState.pumpCueDone = true;
        ctx.events.emit(GameEvents.WeaponReload, {
          phase: 'cycle',
          empty: false,
          weaponClass: active.def.weaponClass,
          reloadPitch: active.def.audio.reloadPitch,
        });
      }
      if (u >= 1) triggerHandGroup.position.copy(active.triggerHandPos);
    } else if (
      !boltAction &&
      pumpDur > 0 &&
      weaponState.pumpT < 0.1 + pumpDur &&
      !weaponState.tubeReload
    ) {
      weaponState.pumpT += dt;
      if (weaponState.pumpT >= 0.1) {
        const u = saturate((weaponState.pumpT - 0.1) / pumpDur);
        const pull = Math.sin(u * Math.PI);
        rackPull = Math.max(rackPull, pull);
        supportHandGroup.position.copy(active.supportRestPose.p);
        supportHandGroup.position.z += active.def.model.boltTravel * pull;
        if (!weaponState.pumpCueDone && u >= 0.42) {
          weaponState.pumpCueDone = true;
          ctx.events.emit(GameEvents.WeaponReload, {
            phase: 'bolt',
            empty: false,
            weaponClass: active.def.weaponClass,
            reloadPitch: active.def.audio.reloadPitch,
          });
          player.addCameraImpulse?.(-0.06, 0.04, -0.08);
        }
        if (u >= 1) {
          supportHandGroup.position.copy(active.supportRestPose.p);
        }
      }
    }

    if (weaponState.t - weaponState.lastShot > 0.24) {
      if (weaponState.burst > 0) weaponState.recPhase = random() * 6.28;
      weaponState.burst = 0;
    }
    weaponState.bloom = Math.max(0, weaponState.bloom - dt * handfeel.weapon.bloomDecay);
    if (
      weaponState.t - weaponState.lastShot > 0.11 &&
      weaponState.t - weaponState.lastShot < 0.11 + dt * 1.5 &&
      weaponState.heat > 0.4
    ) {
      weaponState.smoke = Math.min(1.6, weaponState.heat * 1.3);
    }
    if (weaponState.smoke > 0) {
      weaponState.smoke -= dt;
      weaponState.smokeTick -= dt;
      if (weaponState.smokeTick <= 0 && ctx.fx && ctx.fx.smoke) {
        weaponState.smokeTick = 0.085;
        muzzleWorldFn(muzzlePosition);
        ctx.fx.smoke(muzzlePosition, {
          size: 0.1 + weaponState.smoke * 0.06,
          life: 1.3,
          rise: 0.5,
          count: 1,
          alpha: 0.22,
        });
      }
    }
    weaponState.heat = Math.max(0, weaponState.heat - dt * 0.2);

    const wantsAds = wantAds({
      ...controlSample,
      reloading: Boolean(weaponState.reload || weaponState.tubeReload || equipAnim),
      sprintBlend: weaponState.sprintT,
    });
    weaponState.adsLin = clamp(
      weaponState.adsLin + (wantsAds ? dt : -dt) / active.def.ballistics.adsBlendSec,
      0,
      1,
    );
    if (prevAdsLin < 0.88 && weaponState.adsLin >= 0.88) {
      weaponState.kZ.v += 0.045;
      weaponState.kR.v += 0.14;
      player.addCameraImpulse?.(0.035, 0, 0.055);
    } else if (prevAdsLin > 0.25 && weaponState.adsLin <= 0.25) {
      weaponState.kR.v -= 0.12;
    }
    prevAdsLin = weaponState.adsLin;
    weaponState.adsE = viewmodelSmootherstep(weaponState.adsLin);
    weapon.ads = weaponState.adsE;

    const rig = active.def.rig;
    if (ctx.viewCamera) {
      const targetViewFov = lerp(rig.viewFovHip, rig.viewFovAds, weaponState.adsE);
      if (Math.abs(ctx.viewCamera.fov - targetViewFov) > 0.02) {
        ctx.viewCamera.fov = targetViewFov;
        ctx.viewCamera.updateProjectionMatrix?.();
      }
    }

    const speed = player.speed || 0,
      speedNorm = saturate(speed / 6),
      hipRatio = handfeel.weapon.spreadHip / Math.max(1e-5, defaultHandfeel.weapon.spreadHip),
      adsRatio = handfeel.weapon.spreadAds / Math.max(1e-5, defaultHandfeel.weapon.spreadAds),
      baseTargetSpread = targetSpreadCone({
        adsE: weaponState.adsE,
        speedNorm,
        bloom: weaponState.bloom,
        airborne: player.onGround === false,
        crouching: Boolean(player.crouching),
      }),
      weaponBaseSpread = lerp(
        active.def.ballistics.spreadHip * hipRatio,
        active.def.ballistics.spreadAds * adsRatio,
        weaponState.adsE,
      ),
      defaultBaseSpread = lerp(
        handfeel.weapon.spreadHip,
        handfeel.weapon.spreadAds,
        weaponState.adsE,
      ),
      targetSpread = Math.max(0.0005, baseTargetSpread + (weaponBaseSpread - defaultBaseSpread));
    weaponState.spreadS = damp(weaponState.spreadS, targetSpread, handfeel.weapon.spreadDamp, dt);
    weapon.spread = weaponState.spreadS;

    if (
      shouldResetIdleInspect({
        firing: wantsFire,
        ads: Boolean(input.ads),
        reloading: Boolean(weaponState.reload || weaponState.tubeReload || equipAnim),
        moveSpeed: speed,
        lookDelta: input.look ? Math.abs(input.look.dx) + Math.abs(input.look.dy) : 0,
        sprintBlend: weaponState.sprintT,
      })
    ) {
      weaponState.idleT = 0;
      if (weaponState.inspect >= 0) weaponState.inspect = Math.max(weaponState.inspect, 2.9);
    } else {
      weaponState.idleT += dt;
    }
    if (weaponState.inspect < 0 && weaponState.idleT > 24) {
      weaponState.inspect = 0;
    }
    let inspectTilt = 0,
      inspectTwist = 0,
      inspectBlend = 0;
    if (weaponState.inspect >= 0) {
      const inspectTime = (weaponState.inspect += dt);
      inspectTilt =
        viewmodelSmootherstep(inspectTime / 0.5) * (1 - smoothstep((inspectTime - 1.4) / 0.5));
      inspectTwist =
        viewmodelSmootherstep((inspectTime - 1.5) / 0.5) *
        (1 - viewmodelSmootherstep((inspectTime - 2.8) / 0.5));
      inspectBlend =
        viewmodelSmootherstep(inspectTime / 0.5) * (1 - smoothstep((inspectTime - 2.9) / 0.5));
      if (inspectTime > 3.5) {
        weaponState.inspect = -1;
        weaponState.idleT = 0;
      }
    }

    weapon.state = equipAnim
      ? 'equipping'
      : weaponState.reload || weaponState.tubeReload
        ? 'reloading'
        : weaponState.inspect >= 0
          ? 'inspect'
          : weaponState.sprintT > 0.5
            ? 'sprinting'
            : weaponState.t - weaponState.lastShot < 0.14
              ? 'firing'
              : 'idle';

    weaponState.boltT += dt;
    const boltCycle = 0.072;
    // Bolt actions have no blowback: the bolt only moves when the hand works it
    let boltOffset =
      !active.def.boltAction && weaponState.boltT < boltCycle
        ? Math.sin((Math.PI * weaponState.boltT) / boltCycle)
        : 0;
    if (weaponState.boltLocked && weaponState.boltT > boltCycle * 0.5) {
      boltOffset = Math.max(boltOffset, 0.86);
    }
    active.boltMesh.position.z =
      active.def.model.boltTravel * Math.max(boltOffset * 0.95, rackPull);
    // AK-style handles are part of the bolt carrier and ride it on every shot
    active.handleMesh.position.z =
      active.def.model.boltTravel *
      Math.max(rackPull, active.def.model.handleRides ? boltOffset * 0.95 : 0);
    if (active.def.boltAction) {
      // Lift = rotation about the bore axis (0, boreY): position c − R·c keeps that axis fixed
      const theta = boltLift * active.def.boltAction.lift;
      const boreY = active.def.boltAction.boreY;
      active.handleMesh.rotation.z = theta;
      active.handleMesh.position.x = Math.sin(theta) * boreY;
      active.handleMesh.position.y = boreY - Math.cos(theta) * boreY;
    }
    // A magnified scope fills the view once aimed: the gun and arms step out of the way
    const scoped = Boolean(active.def.adsFov) && weaponState.adsE > 0.92 && weaponState.meleeT < 0;
    weaponBody.visible = !scoped;
    weapon.scoped = scoped;

    weaponState.finger = damp(
      weaponState.finger,
      (wantsFire && canFire) || debug.flash ? 1 : 0,
      30,
      dt,
    );
    setTriggerFinger(weaponState.finger);

    const flashUniforms = handsRoot.material.uniforms;
    const flashSeed = flashUniforms['uSeed'];
    const flashInt = flashUniforms['uInt'];
    const flashHeat = flashUniforms['uHeat'];
    if (debug.flash) {
      weaponState.flashT = weaponState.flashDur = 0.05;
      if (flashSeed) flashSeed.value = 3.7;
    }
    weaponState.flashT -= dt;
    if (flashInt) {
      flashInt.value =
        weaponState.flashT > 0
          ? 9.5 * Math.sqrt(Math.max(0, weaponState.flashT / weaponState.flashDur))
          : 0;
    }
    if (flashHeat) {
      flashHeat.value =
        typeof flashInt?.value === 'number' && flashInt.value > 0
          ? saturate((weaponState.heat - 0.45) / 0.8) * 2.2
          : 0;
    }
    handsRoot.visible = (typeof flashInt?.value === 'number' ? flashInt.value : 0) > 0;

    if (debug.freeze) {
      updateArmIk();
      return;
    }

    const onGround = player.onGround !== false,
      velocityY = player.vel ? player.vel.y : 0;
    weaponState.bobAmt = damp(weaponState.bobAmt, onGround ? saturate(speed / 3.6) : 0, 8, dt);
    const walking = speed > 0.3 && onGround;
    weaponState.bobPhase += dt * (walking ? 5.2 + speed * 1.55 : 0);
    if (walking) {
      const stepIndex = Math.floor(weaponState.bobPhase / Math.PI);
      if (stepIndex !== lastStepIndex) {
        lastStepIndex = stepIndex;
        const stepSign = stepIndex % 2 === 0 ? 1 : -1;
        const stepAmt =
          weaponState.bobAmt * lerp(1, 0.15, weaponState.adsE) * (1 + weaponState.sprintT * 0.7);
        weaponState.jY.v -= 0.055 * stepAmt;
        weaponState.kR.v += stepSign * 0.14 * stepAmt;
      }
    }
    const bobPhase = weaponState.bobPhase,
      bobAmount =
        weaponState.bobAmt * lerp(1, 0.12, weaponState.adsE) * (1 + weaponState.sprintT * 1.4),
      bobX = Math.sin(bobPhase) * 0.0075 * bobAmount,
      bobY =
        (Math.sin(2 * bobPhase) * 0.0048 -
          (0.5 + 0.5 * Math.cos(2 * bobPhase + 0.6)) ** 4 * 0.0042) *
        bobAmount,
      idleSwayScale = lerp(1, 0.3, weaponState.adsE),
      time = weaponState.t,
      lookSwayScale = lerp(1, 0.4, weaponState.adsE);

    weaponState.swY.v += clamp(input.look ? input.look.dx : 0, -0.2, 0.2) * 3.2 * lookSwayScale;
    weaponState.swP.v += clamp(input.look ? input.look.dy : 0, -0.2, 0.2) * 2.6 * lookSwayScale;
    viewmodelSplitSegment(weaponState.swY, 0, dt);
    viewmodelSplitSegment(weaponState.swP, 0, dt);
    weaponState.swY.x = clamp(weaponState.swY.x, -0.09, 0.09);
    weaponState.swP.x = clamp(weaponState.swP.x, -0.07, 0.07);

    if (weaponState.wasGround && !onGround && velocityY > 1) {
      weaponState.jY.v -= 0.22;
      weaponState.jP.v += 0.7;
    }
    if (!weaponState.wasGround && onGround) {
      const landImpact = clamp(-weaponState.lastVy * 0.06, 0, 0.6);
      weaponState.jY.v -= landImpact;
      weaponState.jP.v -= landImpact * 3.2;
      weaponState.kR.v += (random() - 0.5) * landImpact * 2;
    }
    weaponState.wasGround = onGround;
    if (!onGround) weaponState.lastVy = velocityY;

    viewmodelSplitSegment(
      weaponState.jY,
      onGround ? 0 : clamp(-velocityY * 0.0045, -0.02, 0.024),
      dt,
    );
    viewmodelSplitSegment(weaponState.jP, onGround ? 0 : clamp(velocityY * 0.012, -0.06, 0.06), dt);
    viewmodelSplitSegment(weaponState.kZ, 0, dt);
    viewmodelSplitSegment(weaponState.kP, 0, dt);
    viewmodelSplitSegment(weaponState.kY, 0, dt);
    viewmodelSplitSegment(weaponState.kR, 0, dt);
    viewmodelSplitSegment(weaponState.bump, 0, dt);
    viewmodelSplitSegment(weaponState.mvX, input.move ? input.move.x : 0, dt);
    viewmodelSplitSegment(weaponState.mvY, input.move ? input.move.y : 0, dt);

    const moveX = weaponState.mvX.x,
      moveY = weaponState.mvY.x,
      // Breathing (~14 breaths a minute) lifts and tips the gun; aiming turns it into a slow figure-eight that heavier
      // guns swing wider
      breath = Math.sin(time * 1.45),
      aimSway = clamp(active.def.mass / REF_MASS, 0.4, 2.2) * weaponState.adsE,
      hipWeight = 1 - weaponState.adsE,
      adsWeight = weaponState.adsE,
      adsArc = 4 * adsWeight * hipWeight,
      sprintWeight = weaponState.sprintT,
      idlePose = rig.idle,
      adsPose = rig.ads,
      sprintPoseSpec = rig.sprint,
      positionX =
        lerp(readDefined(idlePose.p[0]), readDefined(adsPose.p[0]), adsWeight) +
        readDefined(sprintPoseSpec.p[0]) * sprintWeight +
        rifleOffset[0]! +
        bobX +
        Math.sin(time * 0.85 + 1) * 0.0012 * idleSwayScale -
        weaponState.swY.x * 0.06 -
        moveX * 0.004 * hipWeight -
        0.035 * inspectBlend,
      positionY =
        lerp(readDefined(idlePose.p[1]), readDefined(adsPose.p[1]), adsWeight) +
        readDefined(sprintPoseSpec.p[1]) * sprintWeight +
        rifleOffset[1]! +
        equipDropY +
        bobY -
        0.008 * adsArc +
        Math.sin(time * 1.7) * 0.0016 * idleSwayScale +
        breath * 0.0012 * idleSwayScale +
        weaponState.swP.x * 0.05 +
        weaponState.jY.x +
        weaponState.bump.x * 0.6 +
        0.03 * weaponState.meleeW +
        0.045 * inspectBlend,
      positionZ =
        lerp(readDefined(idlePose.p[2]), readDefined(adsPose.p[2]), adsWeight) +
        readDefined(sprintPoseSpec.p[2]) * sprintWeight +
        rifleOffset[2]! +
        weaponState.kZ.x * 0.55 -
        0.17 * weaponState.meleeW +
        moveY * 0.004 * hipWeight * (1 - sprintWeight),
      baseRotX = readDefined(idlePose.r[0]) * hipWeight + rifleOffset[3]!,
      baseRotY = readDefined(idlePose.r[1]) * hipWeight + rifleOffset[4]!,
      baseRotZ = readDefined(idlePose.r[2]) * hipWeight + rifleOffset[5]!,
      procRotX =
        readDefined(sprintPoseSpec.r[0]) * sprintWeight +
        equipPitch +
        Math.sin(time * 1.7 + 0.8) * 0.0035 * idleSwayScale +
        breath * 0.004 * idleSwayScale +
        Math.sin(time * 1.3 + 0.4) * 0.0007 * aimSway +
        Math.sin(2 * bobPhase + 0.5) * 0.009 * bobAmount +
        weaponState.swP.x +
        weaponState.jP.x +
        weaponState.kP.x +
        weaponState.bump.x * 1.5 -
        0.3 * weaponState.meleeW +
        0.3 * inspectBlend,
      procRotY =
        readDefined(sprintPoseSpec.r[1]) * sprintWeight +
        Math.sin(time * 0.6) * 0.002 * idleSwayScale +
        Math.sin(time * 0.65) * 0.0011 * aimSway +
        Math.sin(bobPhase) * 0.011 * bobAmount +
        weaponState.swY.x +
        weaponState.kY.x +
        0.18 * inspectBlend +
        0.25 * inspectTwist,
      procRotZ =
        readDefined(sprintPoseSpec.r[2]) * sprintWeight +
        equipRoll +
        Math.sin(bobPhase) * 0.016 * bobAmount +
        weaponState.swY.x * 0.7 -
        moveX * 0.035 * hipWeight -
        weaponState.mvX.v * 0.006 * hipWeight +
        weaponState.kR.x -
        0.095 * adsArc +
        0.45 * weaponState.meleeW -
        0.75 * inspectTilt +
        0.55 * inspectTwist +
        Math.sin(time * 0.5) * 0.004 * idleSwayScale;

    root.position.set(positionX, positionY, positionZ);
    root.rotation.set(baseRotX, baseRotY, baseRotZ, 'YXZ');
    pivotGroup.rotation.set(procRotX, procRotY, procRotZ, 'YXZ');
    updateArmIk();
  }

  return (resetWeapon(), weapon);
}

export const weaponModule = {};

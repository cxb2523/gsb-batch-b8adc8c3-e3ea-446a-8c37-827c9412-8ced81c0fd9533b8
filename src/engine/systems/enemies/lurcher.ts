/**
 * lurcher (Lurcher) body: composition of bones and materials, life cycle (birth/release/injury/kill/wrecking/downside);
 * Sphere and capsule impact assessment, step-down feedback, fuselage/45 and IK, weapons firing, beacons/gaps/smoking/serving performance.
 * Decision-making in `./lurcher-brain.ts ' , motion in `./lurcher-motion.ts ' , step with IK in `./lurcher-gait.ts ' .
 */
import { Bone, Mesh, PlaneGeometry, Vector3 } from '../../three/binds';
import { GameEvents } from '../../core/events';
import { clamp } from '../../core/prelude';
import { runVariations } from '../../core/run-variations';
import { ARMOR_LURCHER, VOLATILE_DAMAGE, VOLATILE_RADIUS } from '../elites';
import { LURCHER_DIMS, LURCHER_HIT } from '../weapon/enemy-models';
import {
  callDefined,
  readDefined,
  type EnemyHost,
  type EnemyMaterials,
  type LurcherState,
  type RigBuild,
  type SegmentHit,
  type SpawnOpts,
  type Spring1,
  type WeaponPlayer,
} from '../weapon/types';
import { setGlowTint, setLensColor } from './appearance';
import { createLurcherBrain, LURCHER, type LurcherStats } from './lurcher-brain';
import { createGait, GAIT, neutralFoot, solveLeg, stepGait, supportAttitude } from './lurcher-gait';
import { createLurcherMotion } from './lurcher-motion';
import { hurtDecay, SEARCH } from './lurcher-tactics';
import { attachRig } from './rig';

const LENS_PATROL_RGB = [11, 5.5, 1.15] as const;
const LENS_ENGAGE_RGB = [26, 7, 1.35] as const;
const UP = new Vector3(0, 1, 0);

const scratchPosA = new Vector3();
const scratchPosB = new Vector3();
const scratchDir = new Vector3();
const scratchOrigin = new Vector3();
const scratchTarget = new Vector3();
const scratchTracerEnd = new Vector3();
const scratchSeg = new Vector3();
const scratchRel = new Vector3();
const scratchClosest = new Vector3();
const scratchLegPose = { abd: 0, hip: 0, knee: 0, reach: 0 };

/**
 * Lurcher's recalcitrant copy: Boot.ts began to adapt the bureau's early warning form to the telegraph, which was used by the bureau.
 * This is During every flash warning at the decision-making level.
 */
export const lurcherStats: LurcherStats = { ...LURCHER };

/** A veh Agencies spring scorer.*/
export function springDamp(
  spring: Spring1,
  target: number,
  stiffness: number,
  damping: number,
  dt: number,
): number {
  spring.v += ((target - spring.x) * stiffness - spring.v * damping) * dt;
  spring.x += spring.v * dt;
  return spring.x;
}

/** , write hit more closely than the current hit.dist.*/
export function raySphereHit(
  origin: Vector3,
  dir: Vector3,
  center: Vector3,
  radius: number,
  maxDist: number,
  hit: SegmentHit,
): boolean {
  const relX = origin.x - center.x;
  const relY = origin.y - center.y;
  const relZ = origin.z - center.z;
  const proj = relX * dir.x + relY * dir.y + relZ * dir.z;
  const offsetSq = relX * relX + relY * relY + relZ * relZ - radius * radius;
  const discriminant = proj * proj - offsetSq;
  if (discriminant < 0) return false;

  const hitDist = -proj - Math.sqrt(discriminant);
  if (hitDist < 0 || hitDist > maxDist || hitDist >= hit.dist) return false;

  hit.dist = hitDist;
  hit.point.copy(origin).addScaledVector(dir, hitDist);
  hit.normal.copy(hit.point).sub(center).normalize();
  return true;
}

/** The rays cross the capsule (line + radius) and are similar to the ball at the nearest point of the upper range of the line.*/
export function rayCapsuleHit(
  origin: Vector3,
  dir: Vector3,
  segA: Vector3,
  segB: Vector3,
  radius: number,
  maxDist: number,
  hit: SegmentHit,
): boolean {
  scratchSeg.copy(segB).sub(segA);
  scratchRel.copy(origin).sub(segA);
  const segLenSq = scratchSeg.dot(scratchSeg);
  const segDotDir = scratchSeg.dot(dir);
  const segDotRel = scratchSeg.dot(scratchRel);
  const dirDotRel = dir.dot(scratchRel);
  const denom = segLenSq - segDotDir * segDotDir;
  const rawT = denom > 1e-8 ? (segDotRel - segDotDir * dirDotRel) / denom : 0;
  const segT = clamp(rawT, 0, 1);
  scratchClosest.copy(segA).addScaledVector(scratchSeg, segT);
  return raySphereHit(origin, dir, scratchClosest, radius, maxDist, hit);
}

export function createLurcher(
  host: EnemyHost,
  build: RigBuild,
  materials: EnemyMaterials,
  index: number,
): LurcherState {
  const game = host.G;
  const rng = host.rng;

  const lensMat = materials.lensBase.clone();
  // Each luminous material, the elite dyes purple. Colour
  const glowMat = materials.glow.clone();
  const rig = attachRig(
    build,
    { shell: materials.shell, metal: materials.metal, glow: glowMat, lens: lensMat },
    { radius: 1.5, center: [0, 0.6, 0] },
  );
  const bones = rig.bones;
  const bodyBone = readDefined(bones['body']);
  const neckBone = readDefined(bones['neck']);
  const headBone = readDefined(bones['head']);
  const turretBone = readDefined(bones['turret']);
  const gunBone = readDefined(bones['gun']);
  const beaconBone = readDefined(bones['beacon']);
  const antennaBone = readDefined(bones['antenna']);
  rig.group.visible = false;

  const abdBones: Bone[] = [];
  const thighBones: Bone[] = [];
  const shinBones: Bone[] = [];
  for (let i = 0; i < 4; i += 1) {
    const legName = LURCHER_DIMS.legs[i];
    abdBones.push(readDefined(bones[`abd${legName}`]));
    thighBones.push(readDefined(bones[`thigh${legName}`]));
    shinBones.push(readDefined(bones[`shin${legName}`]));
  }

  const label = game.mats.label(`H-${String(index + 3).padStart(2, '0')}`, {
    color: 'black',
    font: 'stencil',
    distress: 0.3,
  });
  const labelWidth = 0.2;
  const labelHeight = Math.min(0.085, labelWidth / (label.aspect || 3));
  const labelRight = new PlaneGeometry(labelWidth, labelHeight);
  labelRight.rotateY(Math.PI / 2);
  labelRight.translate(0.1675, 0.03, -0.085);
  const labelLeft = new PlaneGeometry(labelWidth, labelHeight);
  labelLeft.rotateY(-Math.PI / 2);
  labelLeft.translate(-0.1675, 0.03, -0.085);
  const labelGeometry = host.mergeSimple([labelRight, labelLeft]);
  const labelMesh = new Mesh(labelGeometry, label.material);
  labelMesh.castShadow = false;
  labelMesh.receiveShadow = true;
  bodyBone.add(labelMesh);

  const feet = [0, 1, 2, 3].map(() => ({
    p: new Vector3(),
    from: new Vector3(),
    to: new Vector3(),
    slide: new Vector3(),
  }));

  const lurcher = {
    id: 0,
    type: 'lurcher',
    stunT: 0,
    elite: null,
    speedMul: 1,
    pos: rig.group.position,
    alive: false,
    active: false,
    rig,
    lens: lensMat,
    feet,
    yaw: 0,
    speed: 0,
    yawRate: 0,
    home: new Vector3(),
    lastKnown: new Vector3(),
    goal: new Vector3(),
    firePos: new Vector3(),
    firePlayer: new Vector3(),
    sensor: new Vector3(),
    fwd: new Vector3(0, 0, 1),
    muzzle: new Vector3(),
    headPos: new Vector3(),
    push: new Vector3(),
    mode: 'patrol',
    los: false,
    seeT: 0,
    noSeeT: 0,
    senseT: 0,
    exposure: 0,
    modeT: 0,
    passive: false,
    hasToken: false,
    lurcherPhase: 'move',
    esT: 0,
    cool: 1,
    hurt: 0,
    breakCd: 0,
    searchLeft: 0,
    searchAt: new Vector3(),
    tokenWaitT: 0,
    shots: 0,
    bursts: 0,
    lungeCd: 0,
    path: null,
    pathIdx: 0,
    planT: 0,
    hasGoal: false,
    waitT: 0,
    moveT: 0,
    stuckT: 0,
    gait: createGait(),
    sY: { x: 0, v: 0 },
    sP: { x: 0, v: 0 },
    sR: { x: 0, v: 0 },
    sL: { x: 0, v: 0 },
    sA: { x: 0, v: 0 },
    sA2: { x: 0, v: 0 },
    crouch: 0,
    tyaw: 0,
    tpitch: 0,
    hyaw: 0,
    hpitch: 0,
    flare: 0,
    lensC: [LENS_PATROL_RGB[0], LENS_PATROL_RGB[1], LENS_PATROL_RGB[2]],
    smokeT: 0,
    phase: 0,
    scan: 0,
    dieT: 0,
    vy: 0,
    dieRoll: 0,
    diePitch: 0,
    wreck: false,
    sink: 0,
    loop: null,
    prevSpeed: 0,
    maxSpeed: lurcherStats.patrolSpeed,
    damage,
    _activate: activate,
    _deactivate: deactivate,
    _raycast: raycast,
    _update: update,
  } as unknown as LurcherState;

  const sharedWorld = {
    rng,
    player: () => game.player,
    isWalkable: (x: number, z: number) =>
      !game.physics.nav.isWalkable || Boolean(callDefined(game.physics.nav, 'isWalkable', x, z)),
    groundHeight: (x: number, z: number, hint: number) => game.physics.groundHeight(x, z, hint),
    others: () => host.list,
  };

  const brain = createLurcherBrain(
    lurcher,
    {
      ...sharedWorld,
      findPath: (from, to) => {
        try {
          return game.physics.nav.findPath(from, to);
        } catch {
          return null;
        }
      },
      randomPoint: (center, radius) => game.physics.nav.randomPoint(center, radius),
      lineOfSight: (from, to) => game.physics.lineOfSight(from, to),
      coverPoints: () => game.level?.coverPoints,
      requestToken: () => host.requestToken(lurcher),
      releaseToken: () => host.releaseToken(lurcher),
      telegraph: (time, melee) =>
        game.events.emit(GameEvents.EnemyTelegraph, {
          enemy: lurcher,
          type: 'lurcher',
          time,
          pos: lurcher.pos,
          ...(melee ? { melee: true } : {}),
        }),
      meleeTelegraph: () => runVariations.telegraph.lurcherMeleeTelegraphSec,
      flareRamp: () => runVariations.telegraph.flareTeleRampLurcher,
      bit: () => game.events.emit(GameEvents.EnemyMelee, { enemy: lurcher, pos: lurcher.pos }),
      fire: () => {
        if (game.player) fireAt(game.player);
      },
    },
    lurcherStats,
  );

  const motion = createLurcherMotion(
    lurcher,
    {
      ...sharedWorld,
      hits: (ox, oy, oz, dx, dz, length) => {
        scratchOrigin.set(ox, oy, oz);
        scratchDir.set(dx, 0, dz);
        return Boolean(game.physics.raycast(scratchOrigin, scratchDir, length));
      },
      time: () => host.t,
      stuck: () => brain.stuck(),
    },
    lurcherStats,
  );

  // Body motion and surface height per frame given to step: repeat the same object and not create it every frame
  const gaitMotion = { x: 0, y: 0, z: 0, yaw: 0, velX: 0, velZ: 0, yawRate: 0 };
  const groundHeight = (x: number, z: number, hint: number) =>
    game.physics.groundHeight(x, z, hint);
  const supportState = { pitch: 0, roll: 0, height: 0 };

  function damage(
    amount: number,
    point: Vector3,
    impulse: { x: number; z: number } | null,
    part: string,
  ): boolean {
    if (!lurcher.alive) return false;
    // Armoured: reducing physical injury by half, vulnerability
    if (lurcher.elite === 'armored' && part !== 'weak') {
      amount *= ARMOR_LURCHER;
    }
    lurcher.hp -= amount;
    lurcher.hurt += amount;
    game.events.emit(GameEvents.EnemyHit, {
      enemy: lurcher,
      point,
      part: part || 'body',
    });
    if (impulse) {
      const cosYaw = Math.cos(lurcher.yaw);
      const sinYaw = Math.sin(lurcher.yaw);
      const strength = Math.min(1.6, amount / 28);
      const forwardHit = impulse.x * sinYaw + impulse.z * cosYaw;
      const sideHit = impulse.x * cosYaw - impulse.z * sinYaw;
      lurcher.sL.v += sideHit * 1.4 * strength;
      lurcher.sR.v += -sideHit * 3.2 * strength;
      lurcher.sP.v += forwardHit * 2.4 * strength * (part === 'weak' ? 1.6 : 1);
      lurcher.sY.v -= 0.5 * strength;
    }
    host.provoke(lurcher);
    if (lurcher.hp <= 0) {
      kill(impulse);
      return true;
    }
    return false;
  }

  function activate(spawnPos: Vector3, opts: SpawnOpts = {}): void {
    lurcher.active = true;
    lurcher.alive = true;
    lurcher.wreck = false;
    lurcher.hp = lurcherStats.hp;
    lurcher.elite = null;
    lurcher.speedMul = 1;
    lurcher.stunT = 0;
    lurcher.passive = Boolean(opts.passive);
    lurcher.sink = 0;
    lurcher.pos.copy(spawnPos);
    lurcher.pos.y = game.physics.groundHeight(spawnPos.x, spawnPos.z, spawnPos.y + 1);
    lurcher.home.copy(lurcher.pos);
    lurcher.yaw = opts.yaw ?? rng() * 6.283;
    lurcher.speed = 0;
    lurcher.yawRate = 0;
    lurcher.push.set(0, 0, 0);
    lurcher.mode = opts.state === 'alert' ? 'investigate' : 'patrol';
    lurcher.modeT = 10;
    lurcher.modeSeen = lurcher.mode;
    lurcher.lastKnown.copy(opts.target ?? (game.player ? game.player.pos : spawnPos));
    lurcher.los = false;
    lurcher.seeT = lurcher.noSeeT = 0;
    lurcher.exposure = 0;
    lurcher.senseT = rng() * 0.2;
    lurcher.hasToken = false;
    lurcher.patrolR = opts.patrolRadius ?? 7;
    lurcher.patrolLine = opts.patrolLine ?? null;
    lurcher.patrolI = 0;
    lurcher.lurcherPhase = 'move';
    lurcher.cool = 0.6 + rng();
    lurcher.lungeCd = 0.3;
    lurcher.hurt = 0;
    lurcher.breakCd = 0;
    lurcher.searchLeft = SEARCH.points;
    lurcher.searchAt.copy(lurcher.lastKnown);
    lurcher.tokenWaitT = 0;
    lurcher.path = null;
    lurcher.hasGoal = false;
    lurcher.waitT = rng() * 1.5;
    lurcher.planT = 0;
    lurcher.gait = createGait();
    lurcher.crouch = 0;
    lurcher.feelT = 0;
    lurcher.blocked = false;
    lurcher.flare = 0;
    lurcher.phase = rng() * 6.283;
    lurcher.dieT = 0;
    lurcher.tyaw = lurcher.hyaw = 0;
    lurcher.tpitch = lurcher.hpitch = 0;
    for (const spring of [
      lurcher.sY,
      lurcher.sP,
      lurcher.sR,
      lurcher.sL,
      lurcher.sA,
      lurcher.sA2,
    ]) {
      spring.x = 0;
      spring.v = 0;
    }
    for (let i = 0; i < 4; i += 1) {
      const footPos = readDefined(feet[i]).p;
      neutralFoot(footPos, i, LURCHER_DIMS, lurcher.pos.x, lurcher.pos.z, lurcher.yaw);
      footPos.y = game.physics.groundHeight(footPos.x, footPos.z, lurcher.pos.y + 0.6);
    }
    neckBone.rotation.set(0, 0, 0);
    gunBone.rotation.set(0, 0, 0);
    rig.group.visible = true;
    updatePose(0.016);
    if (game.audio?.loop && !lurcher.loop) {
      try {
        lurcher.loop = readDefined(game.audio).loop('lurcher_servo', {
          pos: lurcher.pos,
          gain: 0,
        });
      } catch {
        lurcher.loop = null;
      }
    }
  }

  function deactivate(): void {
    lurcher.active = false;
    lurcher.alive = false;
    lurcher.wreck = false;
    rig.group.visible = false;
    host.releaseToken(lurcher);
    if (lurcher.loop) {
      // LoopControl.stop() returns early once stopped and catches its own Web Audio errors
      lurcher.loop.stop();
      lurcher.loop = null;
    }
  }

  function raycast(origin: Vector3, dir: Vector3, maxDist: number, hit: SegmentHit): boolean {
    let didHit = false;
    if (raySphereHit(origin, dir, lurcher.headPos, LURCHER_HIT.weakRadius, maxDist, hit)) {
      hit.part = 'weak';
      hit.enemy = lurcher;
      didHit = true;
    }
    const cosYaw = Math.cos(lurcher.yaw);
    const sinYaw = Math.sin(lurcher.yaw);
    const bodyY = lurcher.pos.y + LURCHER_DIMS.stand + lurcher.sY.x - lurcher.crouch;
    scratchPosA.set(
      lurcher.pos.x - sinYaw * LURCHER_HIT.back,
      bodyY + LURCHER_HIT.upperY,
      lurcher.pos.z - cosYaw * LURCHER_HIT.back,
    );
    scratchPosB.set(
      lurcher.pos.x + sinYaw * LURCHER_HIT.front,
      bodyY + LURCHER_HIT.upperY,
      lurcher.pos.z + cosYaw * LURCHER_HIT.front,
    );
    if (rayCapsuleHit(origin, dir, scratchPosA, scratchPosB, LURCHER_HIT.upperR, maxDist, hit)) {
      hit.part = 'body';
      hit.enemy = lurcher;
      didHit = true;
    }
    scratchPosA.y = scratchPosB.y = lurcher.pos.y + (bodyY - lurcher.pos.y) * LURCHER_HIT.lowerAt;
    if (rayCapsuleHit(origin, dir, scratchPosA, scratchPosB, LURCHER_HIT.lowerR, maxDist, hit)) {
      hit.part = 'body';
      hit.enemy = lurcher;
      didHit = true;
    }
    return didHit;
  }

  function update(dt: number): void {
    // EP: For the last few seconds, nothing is done.
    if (lurcher.alive && lurcher.stunT > 0) {
      lurcher.stunT = Math.max(0, lurcher.stunT - dt);
      lurcher.speed = 0;
      // We're gonna get out of the way, throw out what we're trying to do or Elaboration. We're gonna get out of the way.
      host.releaseToken(lurcher);
      lurcher.lurcherPhase = 'move';
      lurcher.esT = 0;
      lensMat.color.setRGB(0.02, 0.02, 0.03);
      lurcher.loop?.setGain?.(0);
      return;
    }
    if (lurcher.alive) {
      updateAlive(dt);
    } else {
      updateCorpse(dt);
    }
  }

  function updateAlive(dt: number): void {
    lurcher.fwd.set(Math.sin(lurcher.yaw), 0, Math.cos(lurcher.yaw));
    lurcher.sensor.copy(lurcher.headPos);
    host.think(lurcher, dt, 0.55);
    lurcher.hurt = hurtDecay(lurcher.hurt, dt);
    lurcher.breakCd -= dt;
    if (lurcher.mode !== lurcher.modeSeen) {
      lurcher.modeSeen = lurcher.mode;
      brain.modeChanged();
    }
    const intent = brain.update(dt);
    motion.update(dt, intent);
    stepFeet(dt);
    motion.aim(dt, intent);

    const moveDirX = Math.sin(lurcher.yaw);
    const moveDirZ = Math.cos(lurcher.yaw);
    const bodyY = lurcher.pos.y + LURCHER_DIMS.stand + lurcher.sY.x - lurcher.crouch;
    updatePose(dt);

    const beaconPhase = (host.t * (lurcher.mode === 'patrol' ? 0.8 : 2.2) + lurcher.phase) % 1;
    // Longer engage strobe so dark-yard silhouettes keep a readable pulse.
    beaconBone.scale.setScalar(
      beaconPhase < 0.18 || (beaconPhase > 0.26 && beaconPhase < 0.4) ? 1 : 1e-4,
    );

    const lensTarget = lurcher.mode === 'engage' ? LENS_ENGAGE_RGB : LENS_PATROL_RGB;
    const lensBoost = 1 + lurcher.flare * runVariations.telegraph.flareEyeBoostLurcher;
    const lensAlpha = 1 - Math.exp(-8 * dt);
    for (let ch = 0; ch < 3; ch += 1) {
      const cur = readDefined(lurcher.lensC[ch]);
      lurcher.lensC[ch] = cur + (readDefined(lensTarget[ch]) - cur) * lensAlpha;
    }
    setLensColor(lensMat, lurcher.lensC, lensBoost, lurcher.elite !== null);
    setGlowTint(glowMat, lurcher.elite !== null);
    lurcher.flare = Math.max(0, lurcher.flare - dt * 2);

    if (lurcher.hp < lurcherStats.hp * lurcherStats.smokeBelow) {
      lurcher.smokeT -= dt;
      if (lurcher.smokeT <= 0) {
        lurcher.smokeT = 0.2;
        scratchPosA.set(
          lurcher.pos.x - moveDirX * 0.3,
          bodyY + 0.2,
          lurcher.pos.z - moveDirZ * 0.3,
        );
        callDefined(game.fx, 'smoke', scratchPosA, {
          size: 0.35,
          life: 1.3,
          color: 2_303_272,
          rise: 0.9,
        });
        if (rng() < 0.2) {
          callDefined(game.fx, 'sparks', scratchPosA, UP, 3);
        }
      }
    }

    if (lurcher.loop) {
      lurcher.loop.setPos(lurcher.pos);
      lurcher.loop.setGain(
        clamp(0.12 + lurcher.speed * 0.12 + Math.abs(lurcher.yawRate) * 0.1, 0, 0.8),
      );
      lurcher.loop.setPitch(0.8 + lurcher.speed * 0.08);
    }
  }

  function fireAt(player: WeaponPlayer): void {
    scratchOrigin.setFromMatrixPosition(gunBone.matrixWorld);
    if (scratchOrigin.lengthSq() < 1e-6 || Math.abs(scratchOrigin.x - lurcher.pos.x) > 2) {
      scratchOrigin.set(lurcher.pos.x, lurcher.pos.y + LURCHER_DIMS.stand + 0.25, lurcher.pos.z);
    }
    scratchTarget.set(player.pos.x, player.pos.y + 1, player.pos.z);
    scratchDir.copy(scratchTarget).sub(scratchOrigin).normalize();
    lurcher.muzzle.copy(scratchOrigin).addScaledVector(scratchDir, 0.43);

    const spread =
      (lurcherStats.spreadFar +
        (lurcherStats.spreadNear - lurcherStats.spreadFar) * lurcher.exposure) *
      (1 + host.playerSpeed * 0.3);
    scratchDir.x += (rng() - 0.5) * 2 * spread;
    scratchDir.y += (rng() - 0.5) * 2 * spread;
    scratchDir.z += (rng() - 0.5) * 2 * spread;
    scratchDir.normalize();

    const hit = game.physics.raycast(lurcher.muzzle, scratchDir, 200);
    const hitPlayer = game.combat.enemyShot(lurcher.muzzle, scratchDir, {
      damage: lurcherStats.shotDamage,
      range: 200,
      worldHit: hit,
    });
    const tracerLength = hitPlayer ? lurcher.muzzle.distanceTo(scratchTarget) : (hit?.dist ?? 90);
    scratchTracerEnd.copy(lurcher.muzzle).addScaledVector(scratchDir, tracerLength);

    // Luc MANAGEMENT'S LARCHER'S LAUGHTER'S Efficient.
    callDefined(game.fx, 'tracer', lurcher.muzzle, scratchTracerEnd, { width: 1.5, tracer: true });
    // The gun will light itself a lamp.
    callDefined(game.fx, 'muzzleFlash', lurcher.muzzle, scratchDir, { scale: 0.9 });
    game.events.emit(GameEvents.EnemyFire, {
      enemy: lurcher,
      pos: lurcher.muzzle,
      dir: scratchDir,
      type: 'lurcher',
    });
    lurcher.sP.v += 1.1;
    lurcher.sY.v -= 0.25;
  }

  /** Walking: Propulsive step (enemies/lurcher-gait.ts) with each pair of horny legs slamming.*/
  function stepFeet(dt: number): void {
    // The quick lurcher actually travels fast, so it's double the speed of the drop point.
    gaitMotion.x = lurcher.pos.x;
    gaitMotion.y = lurcher.pos.y;
    gaitMotion.z = lurcher.pos.z;
    gaitMotion.yaw = lurcher.yaw;
    gaitMotion.velX = Math.sin(lurcher.yaw) * lurcher.speed * lurcher.speedMul + lurcher.push.x;
    gaitMotion.velZ = Math.cos(lurcher.yaw) * lurcher.speed * lurcher.speedMul + lurcher.push.z;
    gaitMotion.yawRate = lurcher.yawRate;

    const landed = stepGait(lurcher.gait, feet, gaitMotion, LURCHER_DIMS, groundHeight, dt);
    // Left front (0 Examination) and right front Concerns leg: Figured one foot down and the fuselage down.
    for (let leg = 0; leg < 2; leg += 1) {
      if (landed & (1 << leg)) {
        lurcher.sY.v -= 0.08 + lurcher.speed * lurcher.speedMul * 0.02;
        game.events.emit(GameEvents.EnemyStep, {
          pos: readDefined(feet[leg]).p,
          type: 'lurcher',
          enemy: lurcher,
          speed: lurcher.speed,
        });
      }
    }
  }

  /**
   * Position Meeting: Airframes Takes 4 feet deals ( CRC/Lurcher-gait.ts) plus speed reduction nodes, turn sides,
   * Up and down in the run, through springs; turret Agreed, head, antenna; last four legs reached feet with IK. Dead position by updatecorpse to target.
   */
  function updatePose(dt: number): void {
    const accel = dt > 0 ? (lurcher.speed - lurcher.prevSpeed) / dt : 0;
    if (lurcher.alive) {
      const groundSpeed = lurcher.speed * lurcher.speedMul;
      const support = supportAttitude(
        supportState,
        feet,
        lurcher.pos.x,
        lurcher.pos.z,
        lurcher.yaw,
      );
      const lean = Math.atan((groundSpeed * lurcher.yawRate) / 9.8) * 0.5;
      const squat = clamp(Math.atan(accel / 9.8) * 0.5, -0.12, 0.12);
      const bob =
        GAIT.bob * Math.min(1, groundSpeed / 2) * Math.cos(4 * Math.PI * lurcher.gait.phase);
      const crouch = Math.min(GAIT.crouch.max, groundSpeed * GAIT.crouch.perSpeed);
      springDamp(lurcher.sY, support.height - lurcher.pos.y + bob - crouch, 150, 20, dt);
      springDamp(lurcher.sP, support.pitch - squat, 120, 18, dt);
      springDamp(lurcher.sR, support.roll + clamp(lean, -0.15, 0.15), 120, 18, dt);
      springDamp(lurcher.sL, 0, 110, 14, dt);
    }

    const breathe = lurcher.alive ? Math.sin(host.t * 1.7 + lurcher.phase) * 0.004 : 0;
    const bodyX = lurcher.sL.x;
    const bodyY = LURCHER_DIMS.stand + lurcher.sY.x - lurcher.crouch + breathe;
    const bodyPitch = lurcher.sP.x;
    const bodyRoll = lurcher.sR.x;

    rig.group.rotation.y = lurcher.yaw;
    bodyBone.position.set(bodyX, bodyY, 0);
    bodyBone.rotation.set(bodyPitch, 0, bodyRoll);
    turretBone.rotation.y = lurcher.tyaw;
    gunBone.rotation.x = lurcher.tpitch - bodyPitch * 0.5;
    headBone.rotation.set(lurcher.hpitch, lurcher.hyaw, 0);
    springDamp(lurcher.sA, clamp(-accel * 0.03 - bodyPitch, -0.6, 0.6), 60, 5, dt);
    springDamp(lurcher.sA2, clamp(lurcher.yawRate * 0.12 - bodyRoll, -0.6, 0.6), 60, 5, dt);
    antennaBone.rotation.set(lurcher.sA.x, 0, lurcher.sA2.x);

    poseLegs(bodyX, bodyY, bodyPitch, bodyRoll);
    rig.group.updateMatrixWorld(true);
    lurcher.headPos.setFromMatrixPosition(headBone.matrixWorld);
  }

  /**
   * Four legs to the foot: switch the world position of the foot to the coordinates of the bones of the fuselage.
   * Body skeletal transformation in the opposite order) Permits the location of the hip outreach joint to Authorized Leg. The end of the calf landed at 0.6 football radius from the ground.
   */
  function poseLegs(bodyX: number, bodyY: number, pitch: number, roll: number): void {
    const cy = Math.cos(lurcher.yaw);
    const sy = Math.sin(lurcher.yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    const foot = LURCHER_DIMS.footR * 0.6;
    const lower = LURCHER_DIMS.shinLen - foot;

    for (let leg = 0; leg < 4; leg += 1) {
      const p = readDefined(feet[leg]).p;
      const side = readDefined(LURCHER_DIMS.side[leg]);
      const dx = p.x - lurcher.pos.x;
      const dz = p.z - lurcher.pos.z;
      const gx = dx * cy - dz * sy - bodyX;
      const gy = p.y + foot - lurcher.pos.y - bodyY;
      const gz = dx * sy + dz * cy;
      const py = gy * cp + gz * sp;
      const pz = -gy * sp + gz * cp;
      const bx = gx * cr + py * sr;
      const by = -gx * sr + py * cr;

      solveLeg(
        scratchLegPose,
        bx - side * LURCHER_DIMS.hipX,
        by - LURCHER_DIMS.hipY,
        pz - readDefined(LURCHER_DIMS.fore[leg]) * LURCHER_DIMS.hipZ,
        side,
        LURCHER_DIMS.l0,
        LURCHER_DIMS.thighLen,
        lower,
      );
      readDefined(abdBones[leg]).rotation.z = scratchLegPose.abd;
      readDefined(thighBones[leg]).rotation.x = scratchLegPose.hip;
      readDefined(shinBones[leg]).rotation.x = scratchLegPose.knee;
    }
  }

  function kill(_impulse: { x: number; z: number } | null): void {
    lurcher.alive = false;
    // Explosive: Blow up when you die.
    if (lurcher.elite === 'volatile') {
      callDefined(game.fx, 'explosion', lurcher.pos, 1.1);
      game.combat?.explode?.(lurcher.pos, VOLATILE_RADIUS, VOLATILE_DAMAGE, 'enemy');
    }
    host.releaseToken(lurcher);
    lurcher.dieT = 0;
    lurcher.vy = 0;
    lurcher.lurcherPhase = 'move';
    beaconBone.scale.setScalar(1e-4);

    lurcher.dieRoll = (rng() < 0.5 ? -1 : 1) * (0.25 + rng() * 0.3);
    lurcher.diePitch = (rng() - 0.5) * 0.25;
    lurcher.sR.v += lurcher.dieRoll * 3;
    lurcher.sP.v += (rng() - 0.5) * 2;

    const cosYaw = Math.cos(lurcher.yaw);
    const sinYaw = Math.sin(lurcher.yaw);
    for (let i = 0; i < 4; i += 1) {
      const foot = readDefined(feet[i]);
      // Half-empty feet fall back on the ground.
      if (lurcher.gait.swinging[i]) {
        foot.p.y = lurcher.pos.y;
      }
      const slideSide = readDefined(LURCHER_DIMS.side[i]) * (0.16 + rng() * 0.2);
      const slideFore =
        readDefined(LURCHER_DIMS.fore[i]) * (0.05 + rng() * 0.22) + (rng() - 0.5) * 0.1;
      foot.slide.set(
        slideSide * cosYaw + slideFore * sinYaw,
        0,
        -slideSide * sinYaw + slideFore * cosYaw,
      );
    }

    lurcher.gait = createGait();
    lurcher.speed *= 0.3;
    scratchPosA.copy(lurcher.headPos);
    callDefined(game.fx, 'sparks', scratchPosA, UP, 16);
    callDefined(game.fx, 'debris', scratchPosA, { count: 4 });
    game.events.emit(GameEvents.EnemyKilled, {
      enemy: lurcher,
      pos: lurcher.pos,
      type: 'lurcher',
    });
    host.addWreck(lurcher);
  }

  function updateCorpse(dt: number): void {
    if (lurcher.sink > 0) {
      lurcher.sink += dt;
      lurcher.pos.y -= 0.22 * dt;
      if (lurcher.sink > 3.2) {
        host.retire(lurcher);
      }
      return;
    }

    lurcher.dieT += dt;
    const deadTime = lurcher.dieT;
    if (deadTime < 2.2) {
      const floorOffset = LURCHER_HIT.deadBodyY - LURCHER_DIMS.stand;
      lurcher.vy -= 9.8 * dt * (deadTime < 0.12 ? 0.3 : 1);
      lurcher.sY.x += lurcher.vy * dt;
      if (lurcher.sY.x < floorOffset) {
        lurcher.sY.x = floorOffset;
        if (lurcher.vy < -1.2) {
          game.events.emit(GameEvents.EnemyStep, {
            pos: lurcher.pos,
            type: 'lurcher',
            enemy: lurcher,
            speed: 5,
            crash: true,
          });
          callDefined(game.fx, 'dust', lurcher.pos, UP);
        }
        lurcher.vy = -lurcher.vy * 0.22;
      }
      springDamp(lurcher.sP, lurcher.diePitch, 60, 9, dt);
      springDamp(lurcher.sR, lurcher.dieRoll, 60, 9, dt);
      springDamp(lurcher.sL, 0, 40, 8, dt);

      const slideDecay = Math.exp(-3.2 * dt);
      for (let i = 0; i < 4; i += 1) {
        const foot = readDefined(feet[i]);
        foot.p.x += foot.slide.x * (1 - slideDecay);
        foot.p.z += foot.slide.z * (1 - slideDecay);
        foot.slide.multiplyScalar(slideDecay);
      }

      lurcher.pos.x += Math.sin(lurcher.yaw) * lurcher.speed * dt;
      lurcher.pos.z += Math.cos(lurcher.yaw) * lurcher.speed * dt;
      lurcher.speed *= Math.exp(-5 * dt);
      lurcher.hpitch += (0.55 - lurcher.hpitch) * (1 - Math.exp(-5 * dt));
      lurcher.hyaw += (lurcher.dieRoll - lurcher.hyaw) * (1 - Math.exp(-3 * dt));
      lurcher.tpitch += (0.3 - lurcher.tpitch) * (1 - Math.exp(-4 * dt));

      let lensFlicker = 0.02;
      if (deadTime < 1.2) {
        lensFlicker = Math.sin(deadTime * 60) > 0.2 ? 1 - deadTime / 1.2 : 0.05;
      }
      lensMat.color.setRGB(6 * lensFlicker + 0.05, 0.6 * lensFlicker + 0.01, 0.2 * lensFlicker);
      updatePose(dt);
    }

    if (deadTime < 6.5) {
      lurcher.smokeT -= dt;
      if (lurcher.smokeT <= 0) {
        lurcher.smokeT = deadTime < 2 ? 0.09 : 0.2;
        scratchPosA.set(
          lurcher.pos.x + (rng() - 0.5) * 0.4,
          lurcher.pos.y + 0.42,
          lurcher.pos.z + (rng() - 0.5) * 0.4,
        );
        callDefined(game.fx, 'smoke', scratchPosA, {
          size: 0.5 + rng() * 0.3,
          life: 1.8,
          color: 1_513_499,
          rise: 1.1,
        });
        if (deadTime < 4 && rng() < 0.55) {
          scratchPosB.set(rng() - 0.5, 1, rng() - 0.5).normalize();
          callDefined(game.fx, 'sparks', scratchPosA, scratchPosB, deadTime < 1 ? 8 : 3);
        }
        if (deadTime < 3.5 && rng() < 0.4) {
          callDefined(game.fx, 'smoke', scratchPosA, {
            size: 0.22,
            life: 0.45,
            color: 16_742_946,
            rise: 1.6,
          });
        }
      }
    } else if (!lurcher.wreck) {
      lurcher.wreck = true;
      if (lurcher.loop) {
        // LoopControl.stop() returns early once stopped and catches its own Web Audio errors
        lurcher.loop.stop();
        lurcher.loop = null;
      }
    }

    if (lurcher.loop) {
      lurcher.loop.setGain(Math.max(0, 0.4 - deadTime * 0.3));
    }
  }

  return lurcher;
}

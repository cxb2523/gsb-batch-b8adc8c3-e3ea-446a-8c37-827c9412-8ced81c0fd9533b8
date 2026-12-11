/**
 * Spatter Drone (Spotter) Body: Bones and materials assembled, life cycle (birth/release/injury/kill/wreck crash),
 * Spherical impact determination, suspension posture/swing/navigation lamps, cloud towers/detection Closer performance.
 * Flight decision-making and firing logic at `./spotter-flight.ts ' .
 */
import { Mesh, PlaneGeometry, Vector3 } from '../../three/binds';
import type { ShaderMaterial } from 'three';
import { GameEvents } from '../../core/events';
import { clamp } from '../../core/prelude';
import { coneGainForFlare, lerpTeleColor, runVariations } from '../../core/run-variations';
import { ARMOR_SPOTTER } from '../elites';
import { SPOTTER_HIT, SPOTTER_LAYOUT } from '../weapon/enemy-models';
import {
  callDefined,
  readDefined,
  type EnemyHost,
  type EnemyMaterials,
  type RigBuild,
  type SegmentHit,
  type SpawnOpts,
  type SpotterState,
} from '../weapon/types';
import { setGlowTint, setLensColor } from './appearance';
import { attachRig } from './rig';
import { createSpotterFlight, SPOTTER, type SpotterStats } from './spotter-flight';

const LENS_PATROL_RGB = [11, 5.5, 1.15] as const;
const LENS_ENGAGE_RGB = [26, 7, 1.35] as const;
const UP = new Vector3(0, 1, 0);
const DOWN = new Vector3(0, -1, 0);

const scratchVec = new Vector3();
const scratchDir = new Vector3();
const scratchAimTarget = new Vector3();

function wrapAngleDelta(target: number, current: number): number {
  let delta = (target - current) % (Math.PI * 2);
  if (delta > Math.PI) delta -= Math.PI * 2;
  else if (delta < -Math.PI) delta += Math.PI * 2;
  return delta;
}

/**
 * Spotterdone's truncable copy: Boots.ts began to rephrase the telegraph table of this game Normally, it's not possible to use the telegraph.
 * Read from here when firing on telegraph.
 */
export const spotterStats: SpotterStats = { ...SPOTTER };

export function createSpotter(
  host: EnemyHost,
  build: RigBuild,
  materials: EnemyMaterials,
  index: number,
): SpotterState {
  const game = host.G;
  const rng = host.rng;

  const lensMat = materials.lensBase.clone();
  const glowMat = materials.glow.clone();
  const coneMat = (materials.cone as ShaderMaterial).clone();
  const rig = attachRig(
    build,
    {
      shell: materials.shell,
      metal: materials.metal,
      glow: glowMat,
      lens: lensMat,
      disc: materials.disc,
      cone: coneMat,
    },
    {
      radius: 0.9,
      center: [0, 0, 0],
      extra: { def: readDefined(build.extra), radius: 10 },
    },
  );
  const bones = rig.bones;
  rig.group.rotation.order = 'YXZ';
  rig.group.visible = false;

  const label = game.mats.label(`G-${String(index + 11)}`, {
    color: 'black',
    font: 'stencil',
    distress: 0.35,
  });
  const labelWidth = 0.105;
  const labelHeight = Math.min(0.045, labelWidth / (label.aspect || 3));
  const labelGeo = new PlaneGeometry(labelWidth, labelHeight);
  labelGeo.rotateX(-Math.PI / 2);
  labelGeo.rotateY(Math.PI);
  const labelMesh = new Mesh(labelGeo, label.material);
  labelMesh.position.set(0, 0.0985, -0.085);
  labelMesh.castShadow = false;
  labelMesh.receiveShadow = true;
  bones['body']?.add(labelMesh);

  const spotter = {
    id: 0,
    type: 'spotter',
    elite: null,
    speedMul: 1,
    pos: rig.group.position,
    alive: false,
    active: false,
    rig,
    lens: lensMat,
    vel: new Vector3(),
    yaw: 0,
    pitch: 0,
    roll: 0,
    home: new Vector3(),
    lastKnown: new Vector3(),
    sensor: new Vector3(),
    fwd: new Vector3(0, 0, 1),
    muzzle: new Vector3(),
    mode: 'patrol',
    los: false,
    seeT: 0,
    noSeeT: 0,
    senseT: 0,
    exposure: 0,
    modeT: 0,
    passive: false,
    hasToken: false,
    orbitA: 0,
    orbitDir: 1,
    orbitR: 16,
    alt: 6,
    hoverY: 0,
    phase: 0,
    ceil: 1e9,
    ceilT: 0,
    flipT: 0,
    avoid: new Vector3(),
    reportT: 0,
    aimedT: 0,
    dodgeCd: 0,
    dodgeT: 0,
    dodge: new Vector3(),
    hideA: null,
    hideCheckT: 0,
    atk: 'idle',
    atkT: 0,
    cool: 1,
    shots: 0,
    smokeT: 0,
    feeler: 0,
    strobeT: 0,
    flare: 0,
    lensC: [LENS_PATROL_RGB[0], LENS_PATROL_RGB[1], LENS_PATROL_RGB[2]],
    dieT: 0,
    spin: 0,
    lostRotor: 0,
    gy: 0,
    gimbalPitch: 0,
    loop: null,
    sweep: 0,
    thr: 1,
    damage,
    _activate: activate,
    _deactivate: deactivate,
    _raycast: raycast,
    _update: update,
  } as unknown as SpotterState;

  const flight = createSpotterFlight(
    spotter,
    {
      rng,
      player: () => game.player,
      time: () => host.t,
      raycast: (origin, dir, length) => game.physics.raycast(origin, dir, length),
      lineOfSight: (from, to) => game.physics.lineOfSight(from, to),
      groundHeight: (x, z, hint) => game.physics.groundHeight(x, z, hint),
      report: (radius, target, type, again) => host.report(spotter, radius, target, type, again),
      requestToken: () => host.requestToken(spotter),
      releaseToken: () => host.releaseToken(spotter),
      telegraph: (time) =>
        game.events.emit(GameEvents.EnemyTelegraph, {
          enemy: spotter,
          type: 'spotter',
          time,
          pos: spotter.pos,
        }),
      flareRamp: () => runVariations.telegraph.flareTeleRampSpotter,
      playerSpeed: () => host.playerSpeed,
      fire: (dir) => {
        host.fireBolt(spotter.muzzle, dir, spotter);
        callDefined(game.fx, 'muzzleFlash', spotter.muzzle, dir, { scale: 0.55 });
        game.events.emit(GameEvents.EnemyFire, {
          enemy: spotter,
          pos: spotter.muzzle,
          dir,
          type: 'spotter',
        });
      },
    },
    spotterStats,
  );

  function damage(amount: number, point: Vector3, impulse: Vector3 | null, part: string): boolean {
    if (!spotter.alive) return false;
    spotter.hp -= amount * (spotter.elite === 'armored' ? ARMOR_SPOTTER : 1);
    game.events.emit(GameEvents.EnemyHit, {
      enemy: spotter,
      point,
      part: part || 'body',
    });
    if (impulse) {
      spotter.vel.addScaledVector(impulse, Math.min(3, amount * 0.09));
      spotter.roll += (rng() - 0.5) * 0.5;
      spotter.pitch += (rng() - 0.5) * 0.4;
    }
    host.provoke(spotter);
    if (spotter.hp <= 0) {
      kill(impulse);
      return true;
    }
    return false;
  }

  function activate(spawnPos: Vector3, opts: SpawnOpts = {}): void {
    spotter.active = true;
    spotter.alive = true;
    spotter.hp = spotterStats.hp;
    // # Elite by game.ts #
    spotter.elite = null;
    spotter.speedMul = 1;
    spotter.passive = Boolean(opts.passive);
    spotter.pos.copy(spawnPos);
    spotter.home.copy(spawnPos);
    spotter.vel.set(0, 0, 0);
    spotter.yaw = opts.yaw ?? rng() * 6.283;
    spotter.pitch = spotter.roll = 0;
    spotter.mode = opts.state === 'alert' ? 'investigate' : 'patrol';
    spotter.modeT = 8;
    spotter.lastKnown.copy(opts.target ?? (game.player ? game.player.pos : spawnPos));
    spotter.los = false;
    spotter.seeT = spotter.noSeeT = 0;
    spotter.exposure = 0;
    spotter.senseT = rng() * 0.2;
    spotter.hasToken = false;
    spotter.orbitDir = rng() < 0.5 ? 1 : -1;
    spotter.orbitR =
      spotterStats.rangeMin + 2 + rng() * (spotterStats.rangeMax - spotterStats.rangeMin - 5);
    spotter.alt =
      opts.hover ??
      spotterStats.altMin + 0.8 + rng() * (spotterStats.altMax - spotterStats.altMin - 1.6);
    spotter.hoverFixed = opts.hover !== null;
    spotter.patrolR = opts.patrolRadius ?? 4 + rng() * 5;
    spotter.phase = rng() * 6.283;
    spotter.orbitA = rng() * 6.283;
    spotter.ceil = 1e9;
    spotter.flipT = 3 + rng() * 4;
    spotter.reportT = 0;
    spotter.aimedT = 0;
    spotter.dodgeCd = 0;
    spotter.dodgeT = 0;
    spotter.hideA = null;
    spotter.hideCheckT = 0;
    spotter.atk = 'idle';
    spotter.cool = 1 + rng() * 1.5;
    spotter.dieT = 0;
    spotter.spin = 0;
    spotter.lostRotor = -1;
    spotter.flare = 0;
    spotter.thr = 1;
    for (let i = 0; i < 4; i += 1) {
      readDefined(bones[`rotor${i}`]).scale.setScalar(1);
    }
    bones['lamp']?.scale.setScalar(1);
    bones['body']?.rotation.set(0, 0, 0);
    rig.group.visible = true;
    rig.group.rotation.set(0, spotter.yaw, 0);
    if (game.audio?.loop && !spotter.loop) {
      try {
        spotter.loop = readDefined(game.audio).loop('spotter_rotor', {
          pos: spotter.pos,
          gain: 0.5,
        });
      } catch {
        spotter.loop = null;
      }
    }
  }

  function deactivate(): void {
    spotter.active = false;
    spotter.alive = false;
    rig.group.visible = false;
    host.releaseToken(spotter);
    if (spotter.loop) {
      // LoopControl.stop() returns early once stopped and catches its own Web Audio errors
      spotter.loop.stop();
      spotter.loop = null;
    }
  }

  function raycast(origin: Vector3, dir: Vector3, maxDist: number, hit: SegmentHit): boolean {
    const relX = origin.x - spotter.pos.x;
    const relY = (origin.y - spotter.pos.y + SPOTTER_HIT.yOffset) * SPOTTER_HIT.yScale;
    const relZ = origin.z - spotter.pos.z;
    const dirX = dir.x;
    const dirY = dir.y * SPOTTER_HIT.yScale;
    const dirZ = dir.z;
    const quadA = dirX * dirX + dirY * dirY + dirZ * dirZ;
    const quadB = relX * dirX + relY * dirY + relZ * dirZ;
    const quadC = relX * relX + relY * relY + relZ * relZ - SPOTTER_HIT.radius * SPOTTER_HIT.radius;
    const discriminant = quadB * quadB - quadA * quadC;
    if (discriminant < 0) return false;

    const hitDist = (-quadB - Math.sqrt(discriminant)) / quadA;
    if (hitDist < 0 || hitDist > maxDist || hitDist >= hit.dist) return false;

    hit.dist = hitDist;
    hit.part = 'body';
    hit.enemy = spotter;
    hit.point.copy(origin).addScaledVector(dir, hitDist);
    hit.normal.copy(hit.point).sub(spotter.pos);
    hit.normal.y *= SPOTTER_HIT.yScale;
    hit.normal.normalize();
    return true;
  }

  function kill(impulse: Vector3 | null): void {
    spotter.alive = false;
    host.releaseToken(spotter);
    spotter.dieT = 0;
    spotter.lostRotor = Math.floor(rng() * 4);
    readDefined(bones[`rotor${spotter.lostRotor}`]).scale.setScalar(1e-4);

    const lostPos = readDefined(SPOTTER_LAYOUT.rotors[spotter.lostRotor]);
    scratchVec
      .set(readDefined(lostPos[0]), 0.05, readDefined(lostPos[2]))
      .applyAxisAngle(UP, spotter.yaw)
      .add(spotter.pos);
    callDefined(game.fx, 'sparks', scratchVec, UP, 14);
    callDefined(game.fx, 'debris', scratchVec, { count: 3 });
    callDefined(game.fx, 'smoke', scratchVec, { size: 0.5, life: 1 });

    spotter.spin = (rng() < 0.5 ? -1 : 1) * (5 + rng() * 3);
    spotter.vel.y += 1.5;
    if (impulse) {
      spotter.vel.addScaledVector(impulse, 2.5);
    }
    bones['lamp']?.scale.setScalar(1e-4);
    bones['strobeG']?.scale.setScalar(1e-4);
    bones['strobeR']?.scale.setScalar(1e-4);
    bones['strobeW']?.scale.setScalar(1e-4);
    lensMat.color.setRGB(0.3, 0.05, 0.02);
    game.events.emit(GameEvents.EnemyKilled, {
      enemy: spotter,
      pos: spotter.pos,
      type: 'spotter',
    });
  }

  function updateCorpse(dt: number): void {
    spotter.dieT += dt;
    spotter.vel.y -= 9.5 * dt;
    spotter.vel.x *= 1 - 0.4 * dt;
    spotter.vel.z *= 1 - 0.4 * dt;
    spotter.spin += Math.sign(spotter.spin) * 7 * dt;
    spotter.yaw += spotter.spin * dt;
    spotter.roll += spotter.spin * 0.35 * dt;
    spotter.pitch += 0.9 * dt;

    const speed = spotter.vel.length();
    const stepDist = speed * dt;
    let crashed = spotter.dieT > 5 || spotter.pos.y < -3;
    if (!crashed && speed > 0.01) {
      scratchDir.copy(spotter.vel).multiplyScalar(1 / speed);
      const hit = game.physics.raycast(spotter.pos, scratchDir, stepDist + 0.3);
      if (hit) {
        spotter.pos.copy(hit.point).addScaledVector(hit.normal, 0.2);
        crashed = true;
      }
    }
    if (!crashed) {
      spotter.pos.addScaledVector(spotter.vel, dt);
    }
    rig.group.rotation.set(spotter.pitch, spotter.yaw, spotter.roll);

    for (let i = 0; i < 4; i += 1) {
      if (i !== spotter.lostRotor) {
        const dir = i % 3 === 0 ? 1 : -1;
        readDefined(bones[`rotor${i}`]).rotation.y +=
          dir * 30 * Math.max(0.2, 1 - spotter.dieT * 0.5) * dt;
      }
    }

    spotter.smokeT -= dt;
    if (spotter.smokeT <= 0) {
      spotter.smokeT = 0.045;
      callDefined(game.fx, 'smoke', spotter.pos, {
        size: 0.45,
        life: 1.3,
        color: 1_381_914,
        rise: 0.6,
      });
      if (rng() < 0.5) {
        scratchVec.set(rng() - 0.5, rng(), rng() - 0.5).normalize();
        callDefined(game.fx, 'sparks', spotter.pos, scratchVec, 3);
      }
    }

    if (spotter.loop) {
      spotter.loop.setPos(spotter.pos);
      spotter.loop.setPitch(Math.max(0.4, 1.25 - spotter.dieT * 0.4));
      spotter.loop.setGain(0.5);
    }

    if (crashed) {
      callDefined(game.fx, 'explosion', spotter.pos, 1.2);
      if (game.combat?.explode) {
        game.combat.explode(
          spotter.pos,
          spotterStats.explodeRadius,
          spotterStats.explodeDamage,
          'enemy',
        );
      }
      host.retire(spotter);
    }
  }

  function updateAlive(dt: number): void {
    const player = game.player;
    const time = host.t;
    spotter.fwd.set(Math.sin(spotter.yaw), 0, Math.cos(spotter.yaw));
    spotter.sensor
      .set(...SPOTTER_LAYOUT.eye)
      .applyAxisAngle(UP, spotter.yaw)
      .add(spotter.pos);
    host.think(spotter, dt, 0.4);

    const flown = flight.fly(dt);
    const { engaged, damaged, groundSpeed, steer } = flown;
    const cosYaw = Math.cos(spotter.yaw);
    const sinYaw = Math.sin(spotter.yaw);
    const forwardAccel = steer.x * sinYaw + steer.z * cosYaw;
    const sideAccel = steer.x * cosYaw - steer.z * sinYaw;

    let targetPitch = clamp(forwardAccel * 0.04, -0.42, 0.42);
    let targetRoll = clamp(-sideAccel * 0.04, -0.42, 0.42);
    if (damaged) {
      targetPitch += Math.sin(time * 11 + spotter.phase) * 0.1;
      targetRoll += Math.cos(time * 8.7 + spotter.phase * 2) * 0.13;
    }

    const tiltBlend = 1 - Math.exp(-7 * dt);
    spotter.pitch += (targetPitch - spotter.pitch) * tiltBlend;
    spotter.roll += (targetRoll - spotter.roll) * tiltBlend;
    rig.group.rotation.set(spotter.pitch, spotter.yaw, spotter.roll);

    if (bones['body']) {
      bones['body'].position.y =
        Math.sin(time * 2.1 + spotter.phase) * 0.045 +
        Math.sin(time * 3.7 + spotter.phase * 1.7) * 0.018;
    }
    spotter.thr +=
      (1 + clamp(steer.y * 0.03, -0.25, 0.4) + groundSpeed * 0.02 - spotter.thr) * tiltBlend;
    const rotorSpin = 41 * spotter.thr * dt;
    if (bones['rotor0']) bones['rotor0'].rotation.y += rotorSpin;
    if (bones['rotor1']) bones['rotor1'].rotation.y -= rotorSpin * 1.03;
    if (bones['rotor2']) bones['rotor2'].rotation.y -= rotorSpin * 0.98;
    if (bones['rotor3']) bones['rotor3'].rotation.y += rotorSpin * 1.01;

    const strobePhase = (time * 0.9 + spotter.phase * 0.1) % 1;
    const navStrobe = engaged
      ? strobePhase < 0.1 || (strobePhase > 0.18 && strobePhase < 0.28)
        ? 1
        : 1e-4
      : strobePhase < 0.05 || (strobePhase > 0.13 && strobePhase < 0.18)
        ? 1
        : 1e-4;
    bones['strobeR']?.scale.setScalar(navStrobe);
    bones['strobeG']?.scale.setScalar(navStrobe);
    const whiteStrobe = engaged
      ? strobePhase > 0.45 && strobePhase < 0.58
        ? 1
        : 1e-4
      : strobePhase > 0.5 && strobePhase < 0.56
        ? 1
        : 1e-4;
    bones['strobeW']?.scale.setScalar(whiteStrobe);

    if (engaged && player) {
      scratchAimTarget.set(player.pos.x, player.pos.y + 1.1, player.pos.z);
    } else if (spotter.mode !== 'patrol') {
      spotter.sweep += dt;
      scratchAimTarget.set(
        spotter.lastKnown.x + Math.sin(spotter.sweep * 0.9) * 3,
        spotter.lastKnown.y,
        spotter.lastKnown.z + Math.cos(spotter.sweep * 0.7) * 3,
      );
    } else {
      spotter.sweep += dt;
      const sweepYaw = spotter.yaw + Math.sin(spotter.sweep * 0.5 + spotter.phase) * 0.9;
      scratchAimTarget.set(
        spotter.pos.x + Math.sin(sweepYaw) * 5,
        spotter.pos.y - (spotter.hoverFixed ? 1.6 : 5),
        spotter.pos.z + Math.cos(sweepYaw) * 5,
      );
    }

    scratchVec.copy(scratchAimTarget).sub(spotter.sensor);
    const localX = scratchVec.x * cosYaw - scratchVec.z * sinYaw;
    const localZ = scratchVec.x * sinYaw + scratchVec.z * cosYaw;
    const aimYaw = Math.atan2(localX, localZ);
    const aimPitch = clamp(Math.atan2(-scratchVec.y, Math.hypot(localX, localZ)), -0.5, 1.5);
    const aimBlend = 1 - Math.exp(-9 * dt);
    spotter.gy += wrapAngleDelta(aimYaw, spotter.gy) * aimBlend;
    spotter.gimbalPitch += (aimPitch - spotter.gimbalPitch) * aimBlend;
    if (bones['gimbalYaw']) bones['gimbalYaw'].rotation.y = spotter.gy;
    if (bones['ball']) bones['ball'].rotation.x = spotter.gimbalPitch - spotter.pitch;
    if (bones['gun'])
      bones['gun'].rotation.x = clamp(spotter.gimbalPitch, -0.2, 1.3) - spotter.pitch;

    const lensTarget = engaged ? LENS_ENGAGE_RGB : LENS_PATROL_RGB;
    const teleFeel = runVariations.telegraph;
    const lensBoost =
      1 +
      spotter.flare * teleFeel.flareEyeBoostSpotter +
      (engaged ? 0 : Math.sin(time * 3 + spotter.phase) * 0.15);
    const lensBlend = 1 - Math.exp(-8 * dt);
    for (let ch = 0; ch < 3; ch += 1) {
      const cur = readDefined(spotter.lensC[ch]);
      spotter.lensC[ch] = cur + (readDefined(lensTarget[ch]) - cur) * lensBlend;
    }
    setLensColor(lensMat, spotter.lensC, lensBoost, spotter.elite !== null);
    setGlowTint(glowMat, spotter.elite !== null);

    const gain = coneGainForFlare(spotter.flare);
    const rgb = lerpTeleColor(teleFeel.coneIdleColor, teleFeel.coneTeleColor, spotter.flare);
    const uGain = coneMat.uniforms['uGain'];
    const uColor = coneMat.uniforms['uColor'];
    if (uGain) uGain.value = gain;
    if (uColor?.value?.setRGB) uColor.value.setRGB(rgb[0], rgb[1], rgb[2]);

    spotter.flare = Math.max(0, spotter.flare - dt * 1.5);
    spotter.muzzle
      .set(...SPOTTER_LAYOUT.muzzle)
      .applyAxisAngle(UP, spotter.yaw)
      .add(spotter.pos);
    flight.attack(dt, flown);

    if (damaged) {
      spotter.smokeT -= dt;
      if (spotter.smokeT <= 0) {
        spotter.smokeT = 0.16;
        callDefined(game.fx, 'smoke', spotter.pos, {
          size: 0.3,
          life: 1.1,
          color: 2_500_652,
          rise: 0.8,
        });
        if (rng() < 0.15) {
          callDefined(game.fx, 'sparks', spotter.pos, DOWN, 2);
        }
      }
    }

    if (spotter.loop) {
      spotter.loop.setPos(spotter.pos);
      spotter.loop.setPitch(0.85 + spotter.thr * 0.2 + (damaged ? Math.sin(time * 13) * 0.05 : 0));
    }
  }

  function update(dt: number): void {
    if (spotter.alive) updateAlive(dt);
    else updateCorpse(dt);
  }

  return spotter;
}

import { log } from '../core/log';
import { Euler, Vector3 } from '../three/binds';
import type { GameContext } from '../context';
import { saturate, playerDims, clamp, lerp, damp, smoothstep } from '../core/prelude';
import { inputMt, inputRC } from './input';
import { canAttemptSprint, nextJumpBuffer } from './player-intent';
import { motionScale } from './a11y';
import { GameEvents } from '../core/events';
import { assistLook, type AimCandidate } from './aim-assist';
import { ENEMY_REACH } from './enemies/reach';

interface PostState {
  damage: number;
  lowHealth: number;
  ads: number;
}
interface SpawnPoint {
  pos: Vector3;
  yaw?: number;
}
interface PhysBox {
  bulletOnly?: boolean;
  min: Vector3;
  max: Vector3;
}
interface CapsuleHit {
  onGround?: boolean;
  surface?: string;
}
interface PlayerHost {
  camera: {
    position: Vector3;
    rotation: { set: (x: number, y: number, z: number, order: string) => void };
    fov: number;
    updateProjectionMatrix: () => void;
  };
  render?: { post?: PostState };
  level?: {
    playerStart?: SpawnPoint;
    groundSurfaceAt?: (x: number, z: number) => string;
  };
  events: { emit: (name: string, payload?: object) => void };
  physics: {
    terrain: { quayX: number; seaY: number };
    boxes?: PhysBox[];
    bounds?: { min: Vector3; max: Vector3 };
    moveCapsule: (
      pos: Vector3,
      vel: Vector3,
      dt: number,
      radius: number,
      height: number,
      grounded: boolean,
    ) => CapsuleHit | undefined;
    lineOfSight?: (from: Vector3, to: AimCandidate) => boolean;
  };
  enemies?: {
    list: { alive?: boolean; type?: string; pos?: { x: number; y: number; z: number } }[];
  };
  ground?: { isPuddle?: (x: number, z: number) => boolean };
  input: {
    look: { dx: number; dy: number };
    move: { x: number; y: number };
    ads: boolean;
    sprint: boolean;
    crouch: boolean;
    fire: boolean;
    pressed: (action: string) => boolean;
    /** Settings → Aim assist (systems/aim-assist.ts). */
    aimAssist?: boolean;
  };
  /** `adsFov`: the active weapon's aimed field of view (a scope's magnification); default inputMt.fovAds. */
  weapon?: { stub?: boolean; ads?: number; adsFov?: number };
  params?: { fov?: string };
}
function createPlayer(raw: GameContext) {
  const ctx = raw as unknown as PlayerHost;
  /** Live enemies' aim points (body centre); reused objects, no per-frame allocation. */
  const aimPoints: AimCandidate[] = [];
  const aimCandidates = (): AimCandidate[] => {
    const list = ctx.enemies?.list ?? [];
    let n = 0;
    for (const e of list) {
      if (e.alive === false || !e.pos) continue;
      const p = (aimPoints[n] ??= { x: 0, y: 0, z: 0 });
      p.x = e.pos.x;
      p.y = e.pos.y + (ENEMY_REACH[e.type ?? '']?.lift ?? 1);
      p.z = e.pos.z;
      n += 1;
    }
    aimPoints.length = n;
    return aimPoints;
  };
  const camera = ctx.camera,
    getPost = () => (ctx.render && ctx.render.post) ?? fallbackPost,
    fallbackPost: PostState = { damage: 0, lowHealth: 0, ads: 0 };
  let eyeHeight = playerDims.eye,
    capsuleHeight = inputMt.standHeight,
    coyoteTime = 0,
    jumpBuffer = 0,
    wasOnGround = true,
    airTime = 0,
    maxFallSpeed = 0,
    stepPhase = 0,
    bobAmount = 0,
    bobX = 0,
    bobY = 0,
    strafeRoll = 0;
  const landSpring = { x: 0, v: 0 };
  const camImpP = { x: 0, v: 0 };
  const camImpY = { x: 0, v: 0 };
  const camImpR = { x: 0, v: 0 };
  let recoilPitchTarget = 0,
    recoilYawTarget = 0,
    recoilPitch = 0,
    recoilYaw = 0,
    recoilHoldTime = 0,
    shake = 0,
    shakeTime = 0,
    sinceHit = 99,
    hurt = 0,
    lowHealth = 0,
    deadTime = 0,
    currentFov = playerDims.fov,
    stubAds = 0,
    lastSurface = 'concrete';
  const wishVel = new Vector3(),
    viewEuler = new Euler(0, 0, 0, 'YXZ'),
    lastSafePos = new Vector3(),
    player = {
      pos: new Vector3(),
      eye: new Vector3(),
      vel: new Vector3(),
      forward: new Vector3(0, 0, -1),
      yaw: 0,
      pitch: 0,
      health: 100,
      maxHealth: 100,
      alive: true,
      onGround: true,
      sprinting: false,
      crouching: false,
      ads: 0,
      speed: 0,
      enabled: true,
      invulnerable: false,
      baseFov: playerDims.fov,
      hurtPulse: 0,
      lookScale: 1,
      lastSafe: lastSafePos,
      tuning: inputMt,
      reset(spawn?: SpawnPoint | null): void {
        const start = spawn ??
          (ctx.level && ctx.level.playerStart) ?? { pos: new Vector3(), yaw: 0 };
        player.pos.copy(start.pos);
        player.yaw = start.yaw || 0;
        player.pitch = 0;
        player.vel.set(0, 0, 0);
        player.health = player.maxHealth;
        player.alive = true;
        player.onGround = true;
        player.sprinting = false;
        player.crouching = false;
        player.invulnerable = false;
        player.speed = 0;
        eyeHeight = playerDims.eye;
        capsuleHeight = inputMt.standHeight;
        coyoteTime = 0;
        jumpBuffer = 0;
        wasOnGround = true;
        airTime = 0;
        maxFallSpeed = 0;
        stepPhase = 0;
        bobAmount = 0;
        bobX = bobY = 0;
        strafeRoll = 0;
        landSpring.x = landSpring.v = 0;
        camImpP.x = camImpP.v = 0;
        camImpY.x = camImpY.v = 0;
        camImpR.x = camImpR.v = 0;
        recoilPitchTarget = recoilYawTarget = recoilPitch = recoilYaw = 0;
        recoilHoldTime = 0;
        shake = 0;
        sinceHit = 99;
        hurt = 0;
        lowHealth = 0;
        deadTime = 0;
        player.hurtPulse = 0;
        lastSafePos.copy(player.pos);
        const post = getPost();
        post.damage = 0;
        post.lowHealth = 0;
        post.ads = 0;
        updateCamera(0);
      },
      damage(amount: number, fromPos: Vector3 | null): void {
        if (!(!player.alive || player.invulnerable || !(amount > 0))) {
          player.health = Math.max(0, player.health - amount);
          sinceHit = 0;
          hurt = Math.min(1, hurt + 0.35 + amount / 40);
          player.addShake(0.22 + amount / 70);
          ctx.events.emit(GameEvents.PlayerHit, { amount: amount, fromPos: fromPos });
          if (player.health <= 0) {
            player.alive = false;
            deadTime = 0;
            player.sprinting = false;
            ctx.events.emit(GameEvents.PlayerDead, {});
          }
        }
      },
      heal(amount: number): void {
        if (player.alive) {
          player.health = Math.min(player.maxHealth, player.health + amount);
        }
      },
      addRecoil(pitch: number = 0, yaw: number = 0): void {
        const keep = inputMt.recoilKeep;
        player.pitch = clamp(player.pitch + pitch * keep, -inputMt.pitchLimit, inputMt.pitchLimit);
        player.yaw += yaw * keep;
        recoilPitchTarget += pitch * (1 - keep);
        recoilYawTarget += yaw * (1 - keep);
        recoilPitchTarget = clamp(recoilPitchTarget, -0.3, 0.3);
        recoilYawTarget = clamp(recoilYawTarget, -0.2, 0.2);
        recoilHoldTime = inputMt.recoilHold;
      },
      addShake(amount: number = 0.3): void {
        const scale = motionScale();
        if (scale <= 0) {
          return;
        }
        shake = Math.min(1, shake + amount * scale);
      },
      /** Inject a subtle directional camera impulse (rad/s) for reloads, ADS settle, and weapon weight without altering aim direction. */
      addCameraImpulse(pitch: number = 0, yaw: number = 0, roll: number = 0): void {
        const scale = motionScale();
        if (scale <= 0) {
          return;
        }
        camImpP.v += clamp(pitch, -0.6, 0.6) * scale;
        camImpY.v += clamp(yaw, -0.6, 0.6) * scale;
        camImpR.v += clamp(roll, -0.8, 0.8) * scale;
      },
      setFov(fov: number): void {
        player.baseFov = clamp(fov || playerDims.fov, 55, 100);
      },
      update: updatePlayer,
    };
  raw.events?.on(GameEvents.Explosion, (payload?: unknown): void => {
    const explosion = payload as { pos?: Vector3; size?: number } | undefined;
    if (!explosion || !explosion.pos) {
      return;
    }
    const dist = player.eye.distanceTo(explosion.pos),
      size = explosion.size || 1,
      shakeAmount = saturate(1 - dist / (14 + size * 10)) * (0.35 + 0.35 * size);
    if (shakeAmount > 0.01) {
      player.addShake(shakeAmount);
    }
  });
  const canStandUp = function canStandUp(): boolean {
    const boxes = ctx.physics && ctx.physics.boxes;
    if (!boxes) {
      return true;
    }
    const probeRadius = playerDims.radius * 0.9,
      clearFrom = player.pos.y + inputMt.crouchHeight - 0.05,
      clearTo = player.pos.y + inputMt.standHeight;
    for (let i = 0; i < boxes.length; i += 1) {
      const box = boxes[i];
      if (!box) {
        continue;
      }
      if (
        !box.bulletOnly &&
        !(
          player.pos.x + probeRadius < box.min.x ||
          player.pos.x - probeRadius > box.max.x ||
          player.pos.z + probeRadius < box.min.z ||
          player.pos.z - probeRadius > box.max.z
        ) &&
        box.min.y < clearTo &&
        box.max.y > clearFrom
      ) {
        return false;
      }
    }
    return true;
  };
  const groundSurfaceAtFeet = function groundSurfaceAtFeet(): string {
    const x = player.pos.x,
      z = player.pos.z;
    try {
      if (ctx.ground && ctx.ground.isPuddle && player.pos.y < 0.05 && ctx.ground.isPuddle(x, z)) {
        return 'water';
      }
    } catch (error) {
      log.errorOnce('player: puddle surface', error);
    }
    if (lastSurface && lastSurface !== 'concrete') {
      return lastSurface;
    }
    try {
      return (
        (ctx.level && ctx.level.groundSurfaceAt && ctx.level.groundSurfaceAt(x, z)) ||
        lastSurface ||
        'concrete'
      );
    } catch {
      return lastSurface || 'concrete';
    }
  };
  function updatePlayer(dt: number): void {
    const input = ctx.input,
      weapon = ctx.weapon ?? {};
    ((): number => {
      if (weapon.stub || typeof weapon.ads !== 'number') {
        return (
          (stubAds = damp(stubAds, player.enabled && input.ads ? 1 : 0, 14, dt)),
          (player.ads = stubAds)
        );
      }
      return (player.ads = saturate(weapon.ads));
    })();
    if (!player.alive) {
      deadTime += dt;
      updateDeadPhysics(dt);
      updateCamera(dt);
      updateHurtFx(dt);
      return;
    }
    const enabled = player.enabled;
    // Aimed look speed follows the zoom: a narrower scope view turns proportionally slower
    const adsFov = ctx.weapon?.adsFov ?? inputMt.fovAds;
    player.lookScale = lerp(1, inputMt.adsLook * (adsFov / inputMt.fovAds), player.ads);
    if (enabled) {
      let lookDx = input.look.dx;
      let lookDy = input.look.dy;
      if (input.aimAssist) {
        const a = assistLook(
          player,
          {
            dx: lookDx,
            dy: lookDy,
            ads: player.ads,
            moving: input.move.x !== 0 || input.move.y !== 0,
            dt,
            // A scope magnifies the view: the assist acts in screen terms, so it shrinks with the zoom
            zoom: 1 + (inputMt.fovAds / adsFov - 1) * player.ads,
          },
          aimCandidates(),
          (p) => ctx.physics.lineOfSight?.(player.eye, p) ?? true,
        );
        lookDx = a.dx;
        lookDy = a.dy;
        // Pull is in view angles: yaw grows to the left, pitch up (aim-assist.ts)
        player.yaw += a.yaw;
        player.pitch += a.pitch;
      }
      player.yaw -= lookDx * player.lookScale;
      player.pitch = clamp(
        player.pitch - lookDy * player.lookScale,
        -inputMt.pitchLimit,
        inputMt.pitchLimit,
      );
      if (player.yaw > Math.PI * 4 || player.yaw < -Math.PI * 4) {
        player.yaw = player.yaw % (Math.PI * 2);
      }
    }
    if (enabled && input.crouch) {
      player.crouching = true;
    } else {
      if (player.crouching && canStandUp()) {
        player.crouching = false;
      }
    }
    capsuleHeight = player.crouching ? inputMt.crouchHeight : inputMt.standHeight;
    const moveX = enabled ? input.move.x : 0,
      moveY = enabled ? input.move.y : 0,
      hasMoveInput = moveX * moveX + moveY * moveY > 0.01,
      canSprint = canAttemptSprint({
        enabled: enabled,
        sprintHeld: input.sprint,
        forward: moveY,
        strafe: moveX,
        crouching: player.crouching,
        ads: player.ads,
        fireHeld: input.fire,
      });
    player.sprinting =
      (canSprint && player.onGround && player.speed > inputMt.walk * 0.6) ||
      (canSprint && !player.onGround && player.sprinting);
    let targetSpeed = inputMt.walk;
    if (player.crouching) {
      targetSpeed = inputMt.crouch;
    } else {
      if (canSprint) {
        targetSpeed = inputMt.sprint;
      }
    }
    targetSpeed = lerp(targetSpeed, Math.min(targetSpeed, inputMt.ads), player.ads);
    if (moveY < 0) {
      targetSpeed *= lerp(1, 0.82, -moveY);
    }
    const sinYaw = Math.sin(player.yaw),
      cosYaw = Math.cos(player.yaw);
    wishVel
      .set(moveX * cosYaw - moveY * sinYaw, 0, -moveX * sinYaw - moveY * cosYaw)
      .multiplyScalar(targetSpeed);
    const accel = player.onGround
      ? hasMoveInput
        ? inputMt.accelGround
        : inputMt.decelGround
      : hasMoveInput
        ? inputMt.accelAir
        : 0.6;
    let dvx = wishVel.x - player.vel.x,
      dvz = wishVel.z - player.vel.z;
    if (!player.onGround && !hasMoveInput) {
      dvx = -player.vel.x;
      dvz = -player.vel.z;
    }
    const dvLen = Math.hypot(dvx, dvz),
      maxDv = accel * dt;
    if (dvLen <= maxDv || dvLen < 1e-6) {
      if (player.onGround || hasMoveInput) {
        player.vel.x = wishVel.x;
        player.vel.z = wishVel.z;
      }
    } else {
      player.vel.x += (dvx / dvLen) * maxDv;
      player.vel.z += (dvz / dvLen) * maxDv;
    }
    coyoteTime = player.onGround ? inputMt.coyote : Math.max(0, coyoteTime - dt);
    jumpBuffer = nextJumpBuffer(
      { enabled: enabled, jumpPressed: input.pressed('jump') },
      jumpBuffer,
      dt,
      inputMt.jumpBuffer,
    );
    if (jumpBuffer > 0 && coyoteTime > 0 && (!player.crouching || canStandUp())) {
      player.vel.y = inputRC;
      jumpBuffer = 0;
      coyoteTime = 0;
      player.onGround = false;
      player.crouching = false;
      capsuleHeight = inputMt.standHeight;
      ctx.events.emit(GameEvents.PlayerJump, { pos: player.pos });
    }
    player.vel.y -= inputMt.gravity * dt * 0.5;
    if (player.vel.y < -40) {
      player.vel.y = -40;
    }
    const vyBefore = player.vel.y,
      hit =
        ctx.physics.moveCapsule(
          player.pos,
          player.vel,
          dt,
          playerDims.radius,
          capsuleHeight,
          wasOnGround,
        ) ?? {};
    if (!hit.onGround) {
      player.vel.y -= inputMt.gravity * dt * 0.5;
    }
    const bounds = ctx.physics.bounds;
    if (bounds) {
      player.pos.x = clamp(player.pos.x, bounds.min.x + 0.4, bounds.max.x - 0.4);
      player.pos.z = clamp(player.pos.z, bounds.min.z + 0.4, bounds.max.z - 0.4);
    }
    player.onGround = Boolean(hit.onGround);
    if (hit.surface) {
      lastSurface = hit.surface;
    }
    if (player.onGround) {
      if (!wasOnGround && airTime > 0.12) {
        const impactSpeed = Math.max(0, -vyBefore, maxFallSpeed);
        landSpring.v -= Math.min(impactSpeed * inputMt.landDip, 3.2);
        if (impactSpeed > 7.5) {
          player.addShake(Math.min(0.5, (impactSpeed - 7.5) * 0.06));
        }
        ctx.events.emit(GameEvents.PlayerLand, {
          speed: impactSpeed,
          surface: groundSurfaceAtFeet(),
          pos: player.pos,
        });
        if (impactSpeed > 13) {
          player.damage((impactSpeed - 13) * 7, null);
        }
        stepPhase = 0.35;
      }
      airTime = 0;
      maxFallSpeed = 0;
      if (player.pos.x <= ctx.physics.terrain.quayX - 1.2 && player.pos.y > -0.5) {
        lastSafePos.copy(player.pos);
      }
    } else {
      airTime += dt;
      maxFallSpeed = Math.max(maxFallSpeed, -player.vel.y);
    }
    wasOnGround = player.onGround;
    if (player.pos.y < ctx.physics.terrain.seaY - 2.2) {
      player.pos.copy(lastSafePos);
      player.vel.set(0, 0, 0);
      player.onGround = true;
      wasOnGround = true;
      shake = 0.6;
      player.yaw += Math.PI;
      player.damage(12, null);
      ctx.events.emit(GameEvents.PlayerRescued, {});
    }
    player.speed = Math.hypot(player.vel.x, player.vel.z);
    const strideLen = player.crouching
      ? inputMt.stride.crouch
      : player.sprinting
        ? inputMt.stride.sprint
        : inputMt.stride.walk;
    if (player.onGround && player.speed > 0.5) {
      const prevPhase = stepPhase;
      stepPhase += (player.speed * dt) / strideLen;
      if (Math.floor(stepPhase) > Math.floor(prevPhase)) {
        ctx.events.emit(GameEvents.PlayerStep, {
          surface: groundSurfaceAtFeet(),
          sprint: player.sprinting,
          pos: player.pos,
        });
      }
    } else {
      if (player.onGround) {
        stepPhase = damp(stepPhase, Math.round(stepPhase), 8, dt);
      }
    }
    const bobTarget = ((): number => {
      if (player.onGround) {
        return (
          saturate(player.speed / inputMt.walk) *
          (player.sprinting ? inputMt.bobSprint : 1) *
          lerp(1, inputMt.bobAds, player.ads) *
          (player.crouching ? 0.7 : 1)
        );
      }
      return 0;
    })();
    bobAmount = damp(bobAmount, bobTarget, 9, dt);
    bobY = -Math.cos(stepPhase * Math.PI * 2) * inputMt.bobY * bobAmount;
    bobX = Math.sin(stepPhase * Math.PI) * inputMt.bobX * bobAmount;
    const strafeSpeed = player.vel.x * cosYaw - player.vel.z * sinYaw;
    strafeRoll = damp(
      strafeRoll,
      (-strafeSpeed / inputMt.sprint) * inputMt.rollStrafe * lerp(1, 0.4, player.ads),
      8,
      dt,
    );
    sinceHit += dt;
    if (sinceHit > inputMt.regenDelay && player.health < player.maxHealth) {
      player.health = Math.min(player.maxHealth, player.health + inputMt.regenRate * dt);
    }
    updateCamera(dt);
    updateHurtFx(dt);
  }
  function updateDeadPhysics(dt: number): void {
    player.vel.x = damp(player.vel.x, 0, 5, dt);
    player.vel.z = damp(player.vel.z, 0, 5, dt);
    player.vel.y -= inputMt.gravity * dt;
    try {
      const hit = ctx.physics.moveCapsule(
        player.pos,
        player.vel,
        dt,
        playerDims.radius,
        0.6,
        wasOnGround,
      );
      wasOnGround = Boolean(hit && hit.onGround);
    } catch (error) {
      log.errorOnce('player: moveCapsule', error);
    }
    if (player.pos.y < ctx.physics.terrain.seaY - 1) {
      player.pos.y = ctx.physics.terrain.seaY - 1;
      player.vel.y = 0;
    }
    player.speed = 0;
    player.sprinting = false;
    bobAmount = damp(bobAmount, 0, 10, dt);
    bobX *= 0.9;
    bobY *= 0.9;
  }
  function updateCamera(dt: number): void {
    let targetEye = player.crouching ? playerDims.crouchEye : playerDims.eye,
      deathRoll = 0,
      deathPitch = 0;
    if (player.alive) {
      if (dt > 0) {
        eyeHeight = damp(eyeHeight, targetEye, inputMt.eyeRate, dt);
      } else {
        eyeHeight = targetEye;
      }
    } else {
      const deathT = smoothstep(0, 0.85, deadTime),
        deathEase = deathT * deathT;
      targetEye = lerp(playerDims.eye, 0.22, deathEase);
      eyeHeight = damp(eyeHeight, targetEye, 18, dt);
      deathRoll = 1.15 * deathEase;
      deathPitch = -0.25 * deathT + 0.12 * Math.sin(deathT * Math.PI);
    }
    if (dt > 0) {
      const springAccel = -landSpring.x * 150 - landSpring.v * 17;
      landSpring.v += springAccel * dt;
      landSpring.x += landSpring.v * dt;
      landSpring.x = clamp(landSpring.x, -inputMt.landDipMax, 0.05);
      recoilHoldTime -= dt;
      if (recoilHoldTime <= 0) {
        recoilPitchTarget = damp(recoilPitchTarget, 0, inputMt.recoilRecover, dt);
        recoilYawTarget = damp(recoilYawTarget, 0, inputMt.recoilRecover, dt);
      }
      recoilPitch = damp(recoilPitch, recoilPitchTarget, inputMt.recoilApply, dt);
      recoilYaw = damp(recoilYaw, recoilYawTarget, inputMt.recoilApply, dt);
      shake = Math.max(0, shake - inputMt.shakeDecay * dt);
      shakeTime += dt;
      // Second-order damped springs for directional reload/ADS camera impulses (k=200, c=21)
      const subSteps = dt > 0.012 ? Math.ceil(dt / 0.008) : 1;
      const subDt = dt / subSteps;
      for (let s = 0; s < subSteps; s += 1) {
        camImpP.v += (-200 * camImpP.x - 21 * camImpP.v) * subDt;
        camImpP.x += camImpP.v * subDt;
        camImpY.v += (-200 * camImpY.x - 21 * camImpY.v) * subDt;
        camImpY.x += camImpY.v * subDt;
        camImpR.v += (-180 * camImpR.x - 19 * camImpR.v) * subDt;
        camImpR.x += camImpR.v * subDt;
      }
      camImpP.x = clamp(camImpP.x, -0.06, 0.06);
      camImpY.x = clamp(camImpY.x, -0.06, 0.06);
      camImpR.x = clamp(camImpR.x, -0.08, 0.08);
    }
    const sinYaw = Math.sin(player.yaw),
      cosYaw = Math.cos(player.yaw);
    player.eye.set(
      player.pos.x + bobX * cosYaw,
      player.pos.y + eyeHeight + bobY + landSpring.x,
      player.pos.z - bobX * sinYaw,
    );
    const pitch = clamp(player.pitch + recoilPitch, -1.55, 1.55),
      yaw = player.yaw + recoilYaw;
    viewEuler.set(pitch, yaw, 0, 'YXZ');
    player.forward.set(0, 0, -1).applyEuler(viewEuler);
    const shakeAmp = shake * shake,
      shakeT = shakeTime,
      shakePitch =
        shakeAmp *
        inputMt.shakePitch *
        (Math.sin(shakeT * 43.1) + 0.6 * Math.sin(shakeT * 71.7 + 1.3)),
      shakeYaw =
        shakeAmp *
        inputMt.shakeYaw *
        (Math.sin(shakeT * 37.3 + 2.1) + 0.6 * Math.sin(shakeT * 83.9)),
      shakeRoll =
        shakeAmp *
        inputMt.shakeRoll *
        (Math.sin(shakeT * 29.7 + 0.7) + 0.5 * Math.sin(shakeT * 61.3 + 4));
    camera.position.copy(player.eye);
    camera.rotation.set(
      pitch + shakePitch + camImpP.x + deathPitch + landSpring.x * 0.12,
      yaw + shakeYaw + camImpY.x,
      strafeRoll + shakeRoll + camImpR.x + deathRoll + bobX * 0.35,
      'YXZ',
    );
    if (!ctx.params || !ctx.params.fov) {
      const targetFov = lerp(
        player.baseFov + (player.sprinting ? inputMt.fovSprint : 0),
        ctx.weapon?.adsFov ?? inputMt.fovAds,
        player.ads,
      );
      currentFov = ((): number => {
        if (dt > 0) {
          return damp(currentFov, targetFov, player.ads > 0.02 && player.ads < 0.98 ? 30 : 7, dt);
        }
        return targetFov;
      })();
      if (Math.abs(camera.fov - currentFov) > 0.01) {
        camera.fov = currentFov;
        camera.updateProjectionMatrix();
      }
    }
  }
  function updateHurtFx(dt: number): void {
    hurt = Math.max(0, hurt - dt * 1.9);
    player.hurtPulse = hurt;
    const lowHealthTarget = player.alive
      ? smoothstep(0.55, 0.12, player.health / player.maxHealth)
      : 1;
    lowHealth = damp(lowHealth, lowHealthTarget, 4, dt);
    const post = getPost();
    post.damage = hurt;
    post.lowHealth = lowHealth;
    post.ads = player.ads;
  }
  return player;
}
export { createPlayer };

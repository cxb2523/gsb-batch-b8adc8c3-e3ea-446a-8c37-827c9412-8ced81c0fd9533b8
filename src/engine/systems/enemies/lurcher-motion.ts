/**
 * Lurcher's movement (enemy AI 9d-2): how and how to turn the lurcer-brain.ts Exceptional speed limit into this frame.
 * (b) To move away from the other side, and tell the decision-making level 1,200 times;
 * Wider turn of the turret and head to the point of sight (the turret is aimed to fire, so it is part of the act).
 * The values follow the existing values (as specified in MOTION), which determine the touch and difficulty of lurcher.
 */
import type { Vector3 } from '../../three/binds';
import type { LurcherState } from '../weapon/types';
import { LURCHER, type LurcherIntent, type LurcherStats } from './lurcher-brain';
import { LURCHER_DIMS } from '../weapon/enemy-models';

/** Motion parameters (determination Expenses and difficulty).*/
export const MOTION = {
  /** Turn: Go to error and get the desired angle speed, up to LURCHER. turnRate, and jump out with the lungeTurn; the angle speed is smooth per second.*/
  yawGain: 6,
  yawSmooth: 10,
  lungeTurn: 2,
  /** How much faster is the slowdown?*/
  brake: 1.4,
  /** Among peers: less than apart of rice pushes, pushes thrust; and players pushes less than personal milligrams (without pushing); push declines per second decay.*/
  apart: 1.7,
  apartStrength: 2.2,
  personal: 1.25,
  personalStrength: 3,
  pushGain: 6,
  pushDecay: 5,
  /** Forward detection: every every second from the Earth's height-milion, ahead of reach + speed x per NAPed; below slow.*/
  feel: { every: 0.12, height: 0.55, reach: 0.75, perSpeed: 0.12, slow: 0.3 },
  /** Blocked: Speed times keep, turn one side (turn radians per second), jams more than stuck to the decision-making level. The last apologize stop will be blocked.*/
  blockedKeep: 0.6,
  blockedTurn: 4,
  stuck: 0.5,
  lungeStop: 0.3,
  /** Paste: The height follows the ground by following the follow.*/
  groundFollow: 12,
  crouchFollow: 12,
  /** Artillery turret rad: horizontally maximum truretrate per second, trarretPitchFollow; turret 127.*/
  turretRate: 4.5,
  turretPitchFollow: 10,
  turretPitch: [-0.9, 0.35] as const,
  turretHeight: 0.25,
  aimHeight: 1,
  /** Gun turrets sweep back and forth when no target: speed scanRate, range s Broad Reach.*/
  scanRate: 0.5,
  scanReach: 1.1,
  /** Head: Most around headYaw, headPitch down, press headFollow; look Height, head Height higher than the fuselage.*/
  headYaw: 1.2,
  headPitch: [-0.6, 0.5] as const,
  headFollow: 7,
  lookHeight: 1.2,
  headHeight: 0.2,
} as const;

/** Sport for the outside world.*/
export interface MotionWorld {
  player: () => { pos: Vector3 } | null;
  /** The enemy on the field.*/
  others: () => readonly { type?: string; active?: boolean; pos: Vector3 }[];
  isWalkable: (x: number, z: number) => boolean;
  /** From the origin along the dir to the length rice, touch something back true.*/
  hits: (ox: number, oy: number, oz: number, dx: number, dz: number, length: number) => boolean;
  groundHeight: (x: number, z: number, hint: number) => number;
  /** Game time (s), softly when the head is untargeted.*/
  time: () => number;
  /** It's stuck.*/
  stuck: () => void;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const angleDelta = (to: number, from: number) => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};
const follow = (rate: number, dt: number) => 1 - Math.exp(-rate * dt);

export const createLurcherMotion = (
  l: LurcherState,
  world: MotionWorld,
  stats: Pick<LurcherStats, 'turnRate' | 'accel'> = LURCHER,
) => {
  /** Turn and slow down Reiterating 104*/
  const steer = (dt: number, lunging: boolean) => {
    // First hit the normal ceiling, then double it as a whole (not double it): We'll double the minor angle.
    const wantRate =
      clamp(angleDelta(l.wantYaw, l.yaw) * MOTION.yawGain, -stats.turnRate, stats.turnRate) *
      (lunging ? MOTION.lungeTurn : 1);
    l.yawRate += (wantRate - l.yawRate) * follow(MOTION.yawSmooth, dt);
    l.yaw += l.yawRate * dt;
    l.prevSpeed = l.speed;
    if (lunging) return;
    const speeding = l.maxSpeed > l.speed,
      accel = speeding ? stats.accel : -stats.accel * MOTION.brake;
    l.speed = clamp(l.speed + accel * dt, 0, Math.max(l.maxSpeed, 0));
    // Slow down won't overwhelm: at the upper limit.
    if (!speeding && l.speed < l.maxSpeed) l.speed = l.maxSpeed;
  };

  /** Push: between peers, and between players (doesn't push players when you're out), Resuscitating.*/
  const separate = (dt: number, lunging: boolean) => {
    const gain = dt * MOTION.pushGain;
    for (const o of world.others()) {
      if (o === (l as unknown) || o.type !== 'lurcher' || !o.active) continue;
      const dx = l.pos.x - o.pos.x,
        dz = l.pos.z - o.pos.z,
        d = Math.hypot(dx, dz);
      if (d >= MOTION.apart || d <= 0.001) continue;
      const k = ((MOTION.apart - d) * MOTION.apartStrength) / d;
      l.push.x += dx * k * gain;
      l.push.z += dz * k * gain;
    }
    const player = world.player();
    if (player && !lunging) {
      const dx = l.pos.x - player.pos.x,
        dz = l.pos.z - player.pos.z,
        d = Math.hypot(dx, dz);
      if (d < MOTION.personal && d > 0.001) {
        const k = ((MOTION.personal - d) * MOTION.personalStrength) / d;
        l.push.x += dx * k * gain;
        l.push.z += dz * k * gain;
      }
    }
    l.push.multiplyScalar(Math.exp(-MOTION.pushDecay * dt));
  };

  /** Look ahead and see if there's something in the way.*/
  const feel = (dt: number, dirX: number, dirZ: number) => {
    const f = MOTION.feel;
    if ((l.feelT -= dt) <= 0 && l.speed > f.slow) {
      l.feelT = f.every;
      l.blocked = world.hits(
        l.pos.x,
        l.pos.y + f.height,
        l.pos.z,
        dirX,
        dirZ,
        f.reach + l.speed * l.speedMul * f.perSpeed,
      );
    } else if (l.speed <= f.slow) {
      l.blocked = false;
    }
  };

  /** One step: to be blocked, you'll just take the push and turn aside; to go where you can't, you'll slide along the axis that you can; and to tell the decision-making level.*/
  const advance = (dt: number, lunging: boolean) => {
    const dirX = Math.sin(l.yaw),
      dirZ = Math.cos(l.yaw);
    separate(dt, lunging);
    let x = l.pos.x + (dirX * l.speed * l.speedMul + l.push.x) * dt,
      z = l.pos.z + (dirZ * l.speed * l.speedMul + l.push.z) * dt;
    feel(dt, dirX, dirZ);
    const blocked = l.blocked && (!lunging || l.esT < MOTION.lungeStop);
    if (blocked || !world.isWalkable(x, z)) {
      if (l.blocked) {
        x = l.pos.x + l.push.x * dt;
        z = l.pos.z + l.push.z * dt;
        // Which side will you turn to this lurcher?
        l.yawRate += (l.phase > Math.PI ? 1 : -1) * MOTION.blockedTurn * dt;
      } else if (world.isWalkable(x, l.pos.z)) z = l.pos.z;
      else if (world.isWalkable(l.pos.x, z)) x = l.pos.x;
      else {
        x = l.pos.x;
        z = l.pos.z;
      }
      l.speed *= MOTION.blockedKeep;
      if ((l.stuckT += dt) > MOTION.stuck) {
        l.stuckT = 0;
        world.stuck();
      }
    }
    l.pos.x = x;
    l.pos.z = z;
    l.pos.y +=
      (world.groundHeight(x, z, l.pos.y + 0.6) - l.pos.y) * follow(MOTION.groundFollow, dt);
  };

  /** The turrets turn to the point of sight (without which they sweep back and forth) and their heads to Implications (without which they wave).*/
  const aim = (dt: number, intent: LurcherIntent) => {
    const c = Math.cos(l.yaw),
      s = Math.sin(l.yaw),
      bodyY = l.pos.y + LURCHER_DIMS.stand + l.sY.x - l.crouch,
      // Altitude in the world to the fuselage coordinates: the fuselage is +z.
      localYaw = (dx: number, dz: number) => Math.atan2(dx * c - dz * s, dx * s + dz * c);
    let turretYaw: number,
      turretPitch = 0,
      headYaw: number,
      headPitch = 0.05;
    if (intent.aimAt) {
      const dx = intent.aimAt.x - l.pos.x,
        dz = intent.aimAt.z - l.pos.z,
        dy = intent.aimAt.y + MOTION.aimHeight - (bodyY + MOTION.turretHeight);
      turretYaw = localYaw(dx, dz);
      turretPitch = clamp(Math.atan2(-dy, Math.hypot(dx, dz)), ...MOTION.turretPitch);
    } else {
      l.scan += dt * MOTION.scanRate;
      turretYaw = Math.sin(l.scan * 0.9 + l.phase) * MOTION.scanReach;
    }
    if (intent.lookAt) {
      const dx = intent.lookAt.x - l.pos.x,
        dz = intent.lookAt.z - l.pos.z,
        dy = intent.lookAt.y + MOTION.lookHeight - (bodyY + MOTION.headHeight);
      headYaw = clamp(localYaw(dx, dz), -MOTION.headYaw, MOTION.headYaw);
      headPitch = clamp(Math.atan2(-dy, Math.hypot(dx, dz)), ...MOTION.headPitch);
    } else {
      headYaw = Math.sin(world.time() * 0.7 + l.phase) * 0.5 + clamp(l.yawRate * 0.25, -0.6, 0.6);
    }
    const turn = clamp(MOTION.turretRate * dt, 0, 1);
    l.tyaw += clamp(angleDelta(turretYaw, l.tyaw), -turn, turn);
    l.tpitch += (turretPitch - l.tpitch) * follow(MOTION.turretPitchFollow, dt);
    const head = follow(MOTION.headFollow, dt);
    l.hyaw += (headYaw - l.hyaw) * head;
    l.hpitch += (headPitch - l.hpitch) * head;
  };

  return {
    /** A framework for decision-making: turn, slow, push, walk, lean, crouch. It then advances the pace and then adjusts the aim (preliminarily with the previous frame spring before the posture is updated).*/
    update(dt: number, intent: LurcherIntent) {
      steer(dt, intent.lunging);
      advance(dt, intent.lunging);
      l.crouch += (intent.crouch - l.crouch) * follow(MOTION.crouchFollow, dt);
    },
    aim,
  };
};

/**
 * Spotter flight and combat (enemy AI 9d-3): each frame picks where to fly, wall/ground avoidance, look direction, telegraph, burst timing, and aim.
 * Tuning from SPOTTER / FLIGHT; 9c tactics (report, dodge crosshair, hurt dodge, pathing) in spotter-tactics.ts.
 *
 * fly: flight goal (orbit player in combat, orbit last known pos when investigate/search, orbit home on patrol),
 * steering force + avoidance, integrate velocity, per-axis wall block, ground clamp, then look yaw.
 * Returns steering and horizontal speed (bank and rotor rate used in weapon/actors.ts).
 * attack: idle → telegraph → burst; lead player velocity + spread. world.fire handles projectile, muzzle flash, and fire event.
 */
import { Vector3 } from '../../three/binds';
import type { SpotterState, WeaponPlayer } from '../weapon/types';
import {
  BREAK_LOS,
  DODGE,
  dodgeDir,
  inCrosshair,
  LOOKAHEAD,
  pickHideAngle,
  REPORT,
} from './spotter-tactics';

/** Spotter parameter (decision difficulty).*/
export const SPOTTER = {
  hp: 45,
  boltDamage: 7,
  boltSpeed: 70,
  burst: 3,
  burstGap: 0.12,
  telegraph: 0.55,
  cooldown: [1.9, 3.3] as const,
  rangeMin: 12,
  rangeMax: 25,
  altMin: 4,
  altMax: 8,
  maxSpeed: 8,
  patrolSpeed: 3,
  accel: 11,
  spreadFar: 0.065,
  spreadNear: 0.018,
  fireRange: 42,
  explodeRadius: 3,
  explodeDamage: 30,
} as const;

/** The shape of the numeric table (can be changed: a modified copy is sent in by a changeable copy, and TUNE can adjust in real time when developed).*/
export type SpotterStats = {
  -readonly [K in keyof typeof SPOTTER]: (typeof SPOTTER)[K] extends readonly [number, number]
    ? readonly [number, number]
    : number;
};

/** Flight parameters.*/
export const FLIGHT = {
  /** He was wounded: the blood mass was below that rate, and the fire was dispersed by damagedSpread, flying around.*/
  damagedBelow: 0.5,
  damagedSpread: 1.5,
  /** Combat: The probability of flipChance shifting in the direction of the flip second (range) and randomly moving ±flipradius/2 around the radius; the speed of the line by which the flip is rounded (when the attack occurs, normally).*/
  flip: [3, 8] as const,
  flipChance: 0.6,
  flipRadius: 6,
  orbitSpeed: { attacking: 0.9, cruising: 3.6 },
  /** As long as you can't see the player (s) goes to the last known position (higher than lost Livet rice COMPANY).*/
  lostAfter: 1.5,
  lostLift: 1,
  /** View / Search: Speed, corner velocity and radius around last known position, Exchange height.*/
  search: { speed: 5.5, turn: 0.5, radius: 4.5, maxAlt: 5.5 },
  /** Patrol the roundabout speed.*/
  patrolTurn: 0.28,
  /** The lowest target Sustainability (except suspended)*/
  floor: 2.2,
  /** Shift forces: position gain, speed Approval.*/
  steer: { gain: 2.2, damp: 2.4, gainY: 5, dampY: 3.6 },
  /** Walls: rectangular + horizontal speed x perspeed rice, push away push, lift up lift (how close to the wall); turn around closer to the flipAt and above.*/
  wall: { minSpeed: 0.6, reach: 2.2, perSpeed: 0.5, push: 26, lift: 9, flipAt: 0.5, flipHold: 2.5 },
  /** Earth: Look down at rice, push harder up (push per metre).*/
  ground: { reach: 2.4, push: 10 },
  /** Top: Every every second (play time multiplied 3 by Share) goes up and leaves the upper limit for margin Resumed.*/
  ceiling: { every: 0.35, rate: 3, reach: 4, margin: 1.3 },
  /** Avoidance weakens every second.*/
  avoidDecay: 6,
  /** Serious injuries: Already horizontal, vertical.*/
  wobble: { x: 5, z: 5, y: 3 },
  /** Axle-by-axis wall: horizontally, vertically and vertically, how many gaps (m), bumps into speed, how many thrusts.*/
  clearance: { side: 0.62, up: 0.35 },
  bounce: 0.25,
  bump: 8,
  /** How high is the lowest distance (m).*/
  minHeight: 1.1,
  /** Turn: how many radians per second; horizontally faster than faceSpeed before moving in the direction of speed.*/
  turnRate: 3.2,
  faceSpeed: 0.4,
  /** Fire: early warning at less than radial error; predicting the percentage of player moving (range); pushing a Bolt back Municipalities.*/
  aimTolerance: 0.35,
  lead: [0.2, 0.85] as const,
  recoil: 0.35,
  /** How high is the aim player?*/
  aimHeight: 1.05,
  /** Players get a lot of spread per m/s.*/
  spreadPerSpeed: 0.45,
} as const;

/** The outer world of flying and firing (weapon/actors.ts from).*/
export interface SpotterWorld {
  rng: () => number;
  player: () => WeaponPlayer | null;
  time: () => number;
  raycast: (
    origin: Vector3,
    dir: Vector3,
    length: number,
  ) => { dist: number; normal: Vector3 } | null;
  lineOfSight: (from: Vector3, to: Vector3) => boolean;
  groundHeight: (x: number, z: number, hint: number) => number;
  /** This post is part of our special coverage Global Voices 2011.*/
  report: (radius: number, target: Vector3, type: string, again: number) => void;
  requestToken: () => boolean;
  releaseToken: () => void;
  telegraph: (time: number) => void;
  flareRamp: () => number;
  /** How fast a player runs (m/s, scattered).*/
  playerSpeed: () => number;
  /** One round was fired from the dir: a bullet, Marriage, fire.*/
  fire: (dir: Vector3) => void;
}

/** The result of this frame was a tilt towards the fuselage, a rotary wing and fire.*/
export interface FlightResult {
  engaged: boolean;
  damaged: boolean;
  /** What's the difference between direction and direction (the fire is small enough before turning).*/
  yawError: number;
  /** (c) The shift of this frame (m/s2), and horizontal velocity (before accumulation).*/
  steer: Vector3;
  groundSpeed: number;
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const angleDelta = (to: number, from: number) => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};
const between = (rng: () => number, r: readonly [number, number]) => r[0] + rng() * (r[1] - r[0]);
const UP = new Vector3(0, 1, 0),
  DOWN = new Vector3(0, -1, 0),
  AXES = [new Vector3(1, 0, 0), new Vector3(0, 1, 0), new Vector3(0, 0, 1)];

export const createSpotterFlight = (
  s: SpotterState,
  world: SpotterWorld,
  stats: SpotterStats = SPOTTER as unknown as SpotterStats,
) => {
  const steer = new Vector3(),
    probe = new Vector3(),
    spot = new Vector3(),
    aimAt = new Vector3(),
    dir = new Vector3(),
    result: FlightResult = { engaged: false, damaged: false, yawError: 0, steer, groundSpeed: 0 };

  /** Whether or not you can see the player's eyes around angle (orbitR rice, high alt).*/
  const hiddenAt = (player: WeaponPlayer, angle: number) => {
    spot.set(
      player.pos.x + Math.cos(angle) * s.orbitR,
      player.pos.y + s.alt,
      player.pos.z + Math.sin(angle) * s.orbitR,
    );
    return !world.lineOfSight(spot, player.eye ?? player.pos);
  };

  /** 9c Tactical: reporting point, flight from the stars, recovery from wounds.*/
  const tactics = (player: WeaponPlayer, attacking: boolean, damaged: boolean, dt: number) => {
    if ((s.reportT -= dt) <= 0 && s.los) {
      s.reportT = REPORT.interval;
      world.report(REPORT.radius, player.pos, 'lurcher', REPORT.again);
    }
    s.dodgeCd -= dt;
    s.dodgeT = attacking ? 0 : Math.max(0, s.dodgeT - dt);
    const aimed =
      s.los &&
      player.forward !== undefined &&
      inCrosshair(player.eye ?? player.pos, player.forward, s.pos, DODGE.cone);
    s.aimedT = aimed ? s.aimedT + dt : 0;
    if (s.aimedT > DODGE.after && s.dodgeCd <= 0 && !attacking) {
      const side = dodgeDir(player.pos, s.pos, world.rng() < 0.5 ? 1 : -1);
      s.dodge.set(side.x * DODGE.dist, 0, side.z * DODGE.dist);
      s.dodgeT = DODGE.time;
      s.dodgeCd = DODGE.cooldown;
      s.aimedT = 0;
    }
    if (!damaged || attacking || s.cool <= BREAK_LOS.leaveCool || s.noSeeT > BREAK_LOS.maxBlind) {
      // No more hiding: from the hiding place.
      if (s.hideA !== null) {
        s.orbitA = s.hideA;
        s.hideA = null;
      }
      return;
    }
    if ((s.hideCheckT -= dt) > 0) return;
    s.hideCheckT = BREAK_LOS.recheck;
    if (s.hideA !== null && hiddenAt(player, s.hideA)) return;
    s.hideA = pickHideAngle(s.orbitA, (a) => hiddenAt(player, a));
  };

  /** Where Ibid., at this speed limit.*/
  const target = (
    out: Vector3,
    player: WeaponPlayer | null,
    engaged: boolean,
    damaged: boolean,
    dt: number,
  ): number => {
    if (engaged && player) {
      const attacking = s.atk !== 'idle';
      tactics(player, attacking, damaged, dt);
      if ((s.flipT -= dt) <= 0) {
        s.flipT = between(world.rng, FLIGHT.flip);
        if (world.rng() < FLIGHT.flipChance) s.orbitDir = -s.orbitDir;
        s.orbitR = clamp(
          s.orbitR + (world.rng() - 0.5) * FLIGHT.flipRadius,
          stats.rangeMin + 1,
          stats.rangeMax - 2,
        );
      }
      if (s.hideA !== null) {
        // He's in hiding: the angle where he can't see a player on the circle.
        out.set(
          player.pos.x + Math.cos(s.hideA) * s.orbitR,
          player.pos.y + s.alt,
          player.pos.z + Math.sin(s.hideA) * s.orbitR,
        );
      } else if (s.noSeeT > FLIGHT.lostAfter) {
        out.set(s.lastKnown.x, s.lastKnown.y + s.alt + FLIGHT.lostLift, s.lastKnown.z);
        s.orbitA = Math.atan2(s.pos.z - s.lastKnown.z, s.pos.x - s.lastKnown.x);
      } else {
        const v = attacking ? FLIGHT.orbitSpeed.attacking : FLIGHT.orbitSpeed.cruising;
        s.orbitA += ((s.orbitDir * v) / s.orbitR) * dt;
        out.set(
          player.pos.x + Math.cos(s.orbitA) * s.orbitR,
          player.pos.y + s.alt,
          player.pos.z + Math.sin(s.orbitA) * s.orbitR,
        );
      }
      if (s.dodgeT > 0) {
        out.x += s.dodge.x;
        out.z += s.dodge.z;
      }
      return stats.maxSpeed;
    }
    if (s.mode === 'investigate' || s.mode === 'search') {
      const f = FLIGHT.search;
      s.orbitA += f.turn * dt;
      out.set(
        s.lastKnown.x + Math.cos(s.orbitA) * f.radius,
        s.lastKnown.y + Math.min(s.alt, f.maxAlt),
        s.lastKnown.z + Math.sin(s.orbitA) * f.radius,
      );
      return f.speed;
    }
    s.orbitA += FLIGHT.patrolTurn * dt * s.orbitDir;
    out.set(
      s.home.x + Math.cos(s.orbitA) * s.patrolR,
      s.hoverFixed ? s.alt : s.home.y,
      s.home.z + Math.sin(s.orbitA) * s.patrolR,
    );
    return stats.patrolSpeed;
  };

  /** The three frames rotate in one direction: along speed (walls, with a second glance at the target during combat), down (ground), up (top).*/
  const feel = (to: Vector3, engaged: boolean, groundSpeed: number, dt: number) => {
    s.feeler = (s.feeler + 1) % 3;
    if (s.feeler === 0 && groundSpeed > FLIGHT.wall.minSpeed) {
      const w = FLIGHT.wall;
      probe.set(s.vel.x / groundSpeed, 0, s.vel.z / groundSpeed);
      const reach = w.reach + groundSpeed * w.perSpeed,
        hit = world.raycast(s.pos, probe, reach);
      if (hit) {
        const near = 1 - hit.dist / reach;
        s.avoid.copy(hit.normal).multiplyScalar(w.push * near);
        s.avoid.y += w.lift * near;
        if (near > w.flipAt) {
          s.orbitDir = -s.orbitDir;
          s.flipT = w.flipHold;
        }
      }
      const aheadX = to.x - s.pos.x,
        aheadZ = to.z - s.pos.z,
        aheadLen = Math.hypot(aheadX, aheadZ),
        ahead = Math.min(LOOKAHEAD.max, aheadLen);
      if (engaged && ahead > LOOKAHEAD.min) {
        probe.set(aheadX / aheadLen, 0, aheadZ / aheadLen);
        const wall = world.raycast(s.pos, probe, ahead);
        if (wall) {
          const near = 1 - wall.dist / ahead;
          s.avoid.addScaledVector(wall.normal, LOOKAHEAD.push * near);
          s.avoid.y += LOOKAHEAD.lift * near;
        }
      }
    } else if (s.feeler === 1) {
      const g = FLIGHT.ground,
        floor = world.raycast(s.pos, DOWN, g.reach);
      if (floor && !s.hoverFixed) s.avoid.y += (g.reach - floor.dist) * g.push;
    } else if (s.feeler === 2) {
      const c = FLIGHT.ceiling;
      if ((s.ceilT -= dt * c.rate) <= 0) {
        s.ceilT = c.every;
        const top = world.raycast(s.pos, UP, c.reach);
        s.ceil = top ? s.pos.y + top.dist - c.margin : 1e9;
      }
    }
  };

  /** The speed is one step ahead of each of the three axes: it bounces back, pushes back, it's too close.*/
  const collide = (dt: number) => {
    for (let axis = 0; axis < 3; axis += 1) {
      const v = s.vel.getComponent(axis);
      if (Math.abs(v) < 0.02) continue;
      const sign = v > 0 ? 1 : -1,
        room = axis === 1 ? FLIGHT.clearance.up : FLIGHT.clearance.side;
      probe.copy(AXES[axis]!).multiplyScalar(sign);
      const hit = world.raycast(s.pos, probe, Math.abs(v) * dt + room);
      if (!hit) continue;
      s.vel.setComponent(axis, -v * FLIGHT.bounce);
      s.avoid.setComponent(axis, s.avoid.getComponent(axis) - sign * FLIGHT.bump);
      if (hit.dist < room)
        s.pos.setComponent(axis, s.pos.getComponent(axis) - sign * (room - hit.dist));
    }
  };

  return {
    /** Flying in one frame: targeting, power of diversion, evasiveness, speed, blocking of walls, slamming, turning.*/
    fly(dt: number): FlightResult {
      const player = world.player(),
        time = world.time(),
        engaged = s.mode === 'engage',
        damaged = s.hp < stats.hp * FLIGHT.damagedBelow;
      if (!engaged) {
        // Hiding and flashing will only be effective at the time of the war; the next battle will have to run from scratch
        s.hideA = null;
        s.dodgeT = 0;
      }
      let cap = target(aimAt, player, engaged, damaged, dt);
      if (aimAt.y > s.ceil) aimAt.y = s.ceil;
      if (!s.hoverFixed && aimAt.y < FLIGHT.floor) aimAt.y = FLIGHT.floor;
      const st = FLIGHT.steer;
      steer.set(
        (aimAt.x - s.pos.x) * st.gain - s.vel.x * st.damp,
        (aimAt.y - s.pos.y) * st.gainY - s.vel.y * st.dampY,
        (aimAt.z - s.pos.z) * st.gain - s.vel.z * st.damp,
      );
      const groundSpeed = Math.hypot(s.vel.x, s.vel.z);
      feel(aimAt, engaged, groundSpeed, dt);
      steer.add(s.avoid);
      s.avoid.multiplyScalar(Math.exp(-FLIGHT.avoidDecay * dt));
      if (damaged) {
        const w = FLIGHT.wobble;
        steer.x += Math.sin(time * 7.3 + s.phase) * w.x;
        steer.z += Math.cos(time * 6.1 + s.phase) * w.z;
        steer.y += Math.sin(time * 9.7) * w.y;
      }
      const force = steer.length();
      if (force > stats.accel) steer.multiplyScalar(stats.accel / force);
      s.vel.addScaledVector(steer, dt);
      cap *= s.speedMul;
      const speed = s.vel.length();
      if (speed > cap) s.vel.multiplyScalar(cap / speed);
      collide(dt);
      s.pos.addScaledVector(s.vel, dt);
      if (!s.hoverFixed) {
        const low = world.groundHeight(s.pos.x, s.pos.z, s.pos.y + 0.5) + FLIGHT.minHeight;
        if (s.pos.y < low) {
          s.pos.y = low;
          if (s.vel.y < 0) s.vel.y = 0;
        }
      }
      // Move to player or last known 40.
      let wantYaw = s.yaw;
      if ((engaged || s.mode === 'search' || s.mode === 'investigate') && player) {
        const look = engaged && s.noSeeT < FLIGHT.lostAfter ? player.pos : s.lastKnown;
        wantYaw = Math.atan2(look.x - s.pos.x, look.z - s.pos.z);
      } else if (groundSpeed > FLIGHT.faceSpeed) {
        wantYaw = Math.atan2(s.vel.x, s.vel.z);
      }
      const yawError = angleDelta(wantYaw, s.yaw);
      s.yaw += clamp(yawError, -FLIGHT.turnRate * dt, FLIGHT.turnRate * dt);
      result.engaged = engaged;
      result.damaged = damaged;
      result.yawError = yawError;
      result.groundSpeed = groundSpeed;
      return result;
    },

    /** One frame of fire: an open-air warning when available; a round after warning; and a cooling. S.muzle needs to put it down first.*/
    attack(dt: number, flight: FlightResult) {
      const player = world.player();
      s.cool -= dt;
      if (s.atk === 'idle') {
        if (
          flight.engaged &&
          s.los &&
          s.cool <= 0 &&
          player &&
          player.alive &&
          Math.abs(flight.yawError) < FLIGHT.aimTolerance &&
          s.pos.distanceTo(player.pos) < stats.fireRange &&
          world.requestToken()
        ) {
          s.atk = 'tele';
          s.atkT = stats.telegraph;
          world.telegraph(s.atkT);
        }
        return;
      }
      if (s.atk === 'tele') {
        s.atkT -= dt;
        s.flare = Math.min(1, s.flare + dt * world.flareRamp());
        if (!flight.engaged) {
          s.atk = 'idle';
          world.releaseToken();
        } else if (s.atkT <= 0) {
          s.atk = 'burst';
          s.shots = stats.burst;
          s.atkT = 0;
          s.lead = between(world.rng, FLIGHT.lead);
        }
        return;
      }
      if (s.atk !== 'burst') return;
      // Eject: one shot per burstGap second
      s.atkT -= dt;
      s.flare = 1;
      if (s.atkT > 0) return;
      s.atkT = stats.burstGap;
      s.shots -= 1;
      if (player) {
        // Fly Governing to Player t seconds: Lead x t seconds to Applying Player
        const t = s.muzzle.distanceTo(player.pos) / stats.boltSpeed;
        aimAt.set(
          player.pos.x + player.vel.x * t * s.lead,
          player.pos.y + FLIGHT.aimHeight,
          player.pos.z + player.vel.z * t * s.lead,
        );
        dir.copy(aimAt).sub(s.muzzle).normalize();
        const spread =
          (stats.spreadFar + (stats.spreadNear - stats.spreadFar) * s.exposure) *
          (1 + world.playerSpeed() * FLIGHT.spreadPerSpeed) *
          (flight.damaged ? FLIGHT.damagedSpread : 1);
        dir.x += (world.rng() - 0.5) * 2 * spread;
        dir.y += (world.rng() - 0.5) * 2 * spread;
        dir.z += (world.rng() - 0.5) * 2 * spread;
        dir.normalize();
        world.fire(dir);
        s.vel.addScaledVector(dir, -FLIGHT.recoil);
      }
      if (s.shots <= 0) {
        s.atk = 'idle';
        s.cool = between(world.rng, stats.cooldown);
        world.releaseToken();
      }
    },
  };
};

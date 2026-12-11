/**
 * At the end of Port 9 (Demf.mest): after completion of the crossover, the signal canal is open.
 * - Beating: three cores each have blood levels, bullets ahead of enemy and scene determination (combat.ts targets);
 * - searchlights: When no one is found, slowly turn around the tower, and when you sweep to the player ( Visiting in the beam's horizontal horn, distance enough, visible), you lock up and follow.
 *   A spotter was called Employer from near the mast in a few seconds during the lock-up period; it was released from sight for a while and then turned;
 * - The core was completely destroyed: the mast fell down and the departure Consultancy began; the time had elapsed before the launch (the countdown of the seconds on board was suspended).
 * Here's the status and determination, brush, text, settlement is handled by game.ts through hooks.
 */
import { Vector3 } from '../three/binds';

/** Parameters for searchlights: Rotation speed, tipping, distance to be found and angles to be inserted, distance to be called spotter under lock.*/
export const MAST_TUNE = {
  /** The core hit radius (m): A little thicker than the pole itself and counting near the hatch.*/
  coreHitR: 0.36,
  sweepSpeed: 0.42,
  /** It's not locked up on the ground how far from the tower (m).*/
  sweepReach: 22,
  seeRange: 55,
  /** The horizontal half-angular (radians) of beams: the difference between the player's position and the beam's direction is measured within this area.*/
  seeHalfAngle: 0.15,
  /** The number of seconds before the tabter for the first time after locking up, the intervals thereafter, and the whole scene, at most several times.*/
  firstCall: 1.4,
  callEvery: 7,
  maxCalls: 6,
  /** We can't see how many seconds we'll be free. Among other 3)*/
  loseAfter: 2.2,
} as const;

export type MastPhase = 'idle' | 'fight' | 'escape' | 'done';

export interface MastLevel {
  prop: { userData: Record<string, unknown> };
  pos: Vector3;
  cores: readonly Vector3[];
  head: Vector3;
  coreHp: number;
  escapeSeconds: number;
}

export interface MastHooks {
  /** Can't you see?*/
  lineOfSight(from: Vector3, to: Vector3): boolean;
  /** The light locks the player (one time at a time).*/
  onSpotted(): void;
  /** Call a spotter to pos.*/
  callSpotter(pos: Vector3): void;
  /** One core: left is a few left, and the pas is its location.*/
  onCore(left: number, pos: Vector3): void;
  /** The core was all knocked out, Governance was down and the evacuation began.*/
  onDown(): void;
  /** It's time to evacuate.*/
  onTimeout(): void;
}

const setState = (mast: MastLevel, state: string): void => {
  (mast.prop.userData['setState'] as ((s: string) => void) | undefined)?.(state);
};
const setCore = (mast: MastLevel, index: number, alive: boolean): void => {
  (mast.prop.userData['setCore'] as ((i: number, a: boolean) => void) | undefined)?.(index, alive);
};
const wrapAngle = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** yaw in world direction: 0 for +z and positive for +x (and +z for Objective 3D. Finally, +z for +z).*/
const yawTo = (from: Vector3, to: Vector3): number => Math.atan2(to.x - from.x, to.z - from.z);

export const createMastFight = function createMastFight(mast: MastLevel, hooks: MastHooks) {
  const hp = mast.cores.map(() => mast.coreHp),
    eye = new Vector3(),
    losFrom = new Vector3(),
    toCore = new Vector3(),
    point = new Vector3(),
    normal = new Vector3();
  const state = {
    phase: 'idle' as MastPhase,
    yaw: 0,
    pitch: Math.atan2(mast.head.y, MAST_TUNE.sweepReach),
    locked: false,
    unseenT: 0,
    callT: 0,
    calls: 0,
    escapeLeft: mast.escapeSeconds,
  };
  const coresLeft = (): number => hp.filter((value) => value > 0).length;
  const aim = (): void => {
    mast.prop.userData['aim'] = [state.yaw, state.pitch];
  };

  const fight = {
    state,
    coresLeft,
    reset(): void {
      hp.fill(mast.coreHp);
      Object.assign(state, {
        phase: 'idle',
        yaw: 0,
        pitch: Math.atan2(mast.head.y, MAST_TUNE.sweepReach),
        locked: false,
        unseenT: 0,
        callT: 0,
        calls: 0,
        escapeLeft: mast.escapeSeconds,
      });
      setState(mast, 'armed');
      aim();
    },
    start(): void {
      state.phase = 'fight';
      setState(mast, 'exposed');
    },
    /** The bullet determined that one of the most recent cores (only in the warring phase) had failed to return to Null.*/
    raycast(origin: Vector3, dir: Vector3, maxDist: number) {
      if (state.phase !== 'fight') {
        return null;
      }
      let best = -1,
        bestDist = maxDist;
      mast.cores.forEach((core, index) => {
        if (hp[index]! <= 0) {
          return;
        }
        toCore.copy(core).sub(origin);
        const along = toCore.dot(dir),
          missSq = toCore.lengthSq() - along * along,
          r = MAST_TUNE.coreHitR;
        if (along <= 0 || missSq > r * r) {
          return;
        }
        const dist = along - Math.sqrt(r * r - missSq);
        if (dist >= 0 && dist < bestDist) {
          best = index;
          bestDist = dist;
        }
      });
      if (best < 0) {
        return null;
      }
      const core = mast.cores[best]!;
      point.copy(origin).addScaledVector(dir, bestDist);
      normal.copy(point).sub(core).normalize();
      return {
        dist: bestDist,
        point: point.clone(),
        normal: normal.clone(),
        hit: (amount: number): boolean => fight.damage(best, amount),
      };
    },
    /** Put blood on the core of the index and go back to this down.*/
    damage(index: number, amount: number): boolean {
      if (state.phase !== 'fight' || !(hp[index]! > 0)) {
        return false;
      }
      hp[index] = Math.max(0, hp[index]! - amount);
      if (hp[index]! > 0) {
        return false;
      }
      setCore(mast, index, false);
      const left = coresLeft();
      hooks.onCore(left, mast.cores[index]!);
      if (left === 0) {
        state.phase = 'escape';
        state.locked = false;
        setState(mast, 'down');
        hooks.onDown();
      }
      return true;
    },
    /** Boarding: Players are on board the boat (in those seconds, no time for evacuation).*/
    update(dt: number, player: { pos: Vector3; alive: boolean }, boarding: boolean): void {
      if (state.phase === 'escape') {
        if (!boarding && player.alive) {
          state.escapeLeft = Math.max(0, state.escapeLeft - dt);
          if (state.escapeLeft <= 0) {
            state.phase = 'done';
            hooks.onTimeout();
          }
        }
        return;
      }
      if (state.phase !== 'fight') {
        return;
      }
      eye.copy(player.pos).setY(player.pos.y + 1.5);
      const dx = eye.x - mast.head.x,
        dz = eye.z - mast.head.z,
        flat = Math.hypot(dx, dz),
        bearing = yawTo(mast.head, eye),
        inRange = player.alive && flat < MAST_TUNE.seeRange && flat > 2,
        // Get out of the turret and look at it before you hit the mast.
        seen =
          inRange &&
          hooks.lineOfSight(
            losFrom.set(
              mast.head.x + (dx / flat) * 0.8,
              mast.head.y,
              mast.head.z + (dz / flat) * 0.8,
            ),
            eye,
          );
      if (state.locked) {
        state.unseenT = seen ? 0 : state.unseenT + dt;
        if (state.unseenT > MAST_TUNE.loseAfter) {
          state.locked = false;
        } else {
          // It's locked around people. The beam's on people.
          const follow = 1 - Math.exp(-4 * dt);
          state.yaw += wrapAngle(bearing - state.yaw) * follow;
          state.pitch += (Math.atan2(mast.head.y - eye.y, flat) - state.pitch) * follow;
          state.callT -= dt;
          if (seen && state.callT <= 0 && state.calls < MAST_TUNE.maxCalls) {
            state.calls += 1;
            state.callT = MAST_TUNE.callEvery;
            const side = state.calls % 2 ? 1 : -1;
            hooks.callSpotter(
              new Vector3(
                mast.pos.x + Math.cos(bearing) * 5 * side,
                mast.head.y - 3,
                mast.pos.z - Math.sin(bearing) * 5 * side,
              ),
            );
          }
        }
      } else {
        state.yaw = wrapAngle(state.yaw + MAST_TUNE.sweepSpeed * dt);
        state.pitch +=
          (Math.atan2(mast.head.y, MAST_TUNE.sweepReach) - state.pitch) * (1 - Math.exp(-2 * dt));
        if (seen && Math.abs(wrapAngle(bearing - state.yaw)) < MAST_TUNE.seeHalfAngle) {
          state.locked = true;
          state.unseenT = 0;
          state.callT = MAST_TUNE.firstCall;
          hooks.onSpotted();
        }
      }
      aim();
    },
  };
  fight.reset();
  return fight;
};

export type MastFight = ReturnType<typeof createMastFight>;

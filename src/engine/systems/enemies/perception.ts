/**
 * The enemy's senses and thoughts: can't you see the player, when he enters the war, when he turns to search, and hears the sound of it, and tells one another.
 * (See beginning of coming.ts).
 *
 * There are only four types: patrol patrol, viewing investigate, fighting engage.
 * {\cHFFFFFF}{\cH00FF00} Search and search for bear. The numbers are all coming.
 */
import type { Vector3 } from '../../three/binds';
import { between } from '../particles/sample';
import { ALERTED_REACTION, ENGAGE, HEARING, SEE_DECAY, SIGHT } from './tuning';

/** Perception of enemy fields to read and write (both in both COMMISSIONS). */
export interface Senser {
  alive: boolean;
  passive?: boolean;
  type: string;
  mode: string;
  modeT: number;
  pos: Vector3;
  /** The point at which you look at things (the lens, the head) and the face in the direction (the horizontal level). */
  sensor: Vector3;
  fwd: Vector3;
  los: boolean;
  seeT: number;
  noSeeT: number;
  senseT: number;
  exposure: number;
  lastKnown: Vector3;
  home: Vector3;
}

interface Player {
  alive?: boolean;
  pos: Vector3;
  eye?: Vector3;
}

export interface PerceptionDeps {
  rand: () => number;
  player: () => Player | null;
  lineOfSight: (from: Vector3, to: Vector3) => boolean;
  /** The enemy on the scene (to inform Eleven, to look at each other). */
  list: () => readonly Senser[];
  /** The enemy of the war lost the player: it returned the Timely Fire rescued. */
  stopFiring: (e: Senser) => void;
  /** An enemy identified the player (noise: just heard noises and got suspicious). */
  alerted: (e: Senser, noise: boolean) => void;
}

const COS_HALF_CONE = Math.cos(((SIGHT.coneDeg / 2) * Math.PI) / 180);

export const createPerception = (deps: PerceptionDeps) => {
  const span = (r: readonly [number, number]) => between(deps.rand, r[0], r[1]);
  // Last reported game Forests for each enemy (report)
  const reported = new WeakMap<Senser, number>();

  /** Tell Radius Minnet's uncommitted companions to go to target to check. */
  const rally = (from: Vector3, radius: number, target: Vector3, caller: Senser | null) => {
    for (const o of deps.list()) {
      if (o === caller || !o.alive || o.passive || o.mode === 'engage') continue;
      if (o.pos.distanceToSquared(from) > radius * radius) continue;
      o.lastKnown.copy(target);
      o.mode = 'investigate';
      o.modeT = span(HEARING.investigate);
    }
  };

  /** Can you see the player at this moment: there's nothing in the middle of a visible distance, in a vision (not looking in the middle of a fight or close to him). */
  const look = (e: Senser, p: Player) => {
    if (p.alive === false) return false;
    const eye = p.eye ?? p.pos,
      dx = eye.x - e.sensor.x,
      dy = eye.y - e.sensor.y,
      dz = eye.z - e.sensor.z,
      dist = Math.hypot(dx, dy, dz);
    if (dist >= SIGHT.range) return false;
    const flat = Math.hypot(dx, dz) || 1e-4,
      facing = (dx * e.fwd.x + dz * e.fwd.z) / flat;
    if (e.mode !== 'engage' && facing <= COS_HALF_CONE && dist >= SIGHT.near) return false;
    return deps.lineOfSight(e.sensor, eye);
  };

  return {
    /** Every frame: look, remember, think. Reaction is how long it takes to identify the player on such enemy patrols. */
    think(e: Senser, dt: number, reaction: number) {
      const p = deps.player();
      if (e.passive || !p) {
        e.los = false;
        return;
      }
      if ((e.senseT -= dt) <= 0) {
        e.senseT = span(SIGHT.interval);
        e.los = look(e, p);
      }
      if (e.los) {
        e.seeT += dt;
        e.noSeeT = 0;
        e.lastKnown.copy(p.pos);
        e.exposure = Math.min(1, e.exposure + dt * ENGAGE.exposureUp);
      } else {
        e.noSeeT += dt;
        e.seeT = Math.max(0, e.seeT - dt * SEE_DECAY);
        e.exposure = Math.max(0, e.exposure - dt * ENGAGE.exposureDown);
      }
      if (e.mode === 'engage') {
        if (e.noSeeT > ENGAGE.loseSight || p.alive === false) {
          e.mode = 'search';
          e.modeT = span(ENGAGE.searchTime);
          deps.stopFiring(e);
        }
        return;
      }
      const needed = e.mode === 'patrol' ? reaction : reaction * ALERTED_REACTION;
      if (e.los && e.seeT > needed) {
        e.mode = 'engage';
        e.noSeeT = 0;
        deps.alerted(e, false);
        rally(e.pos, HEARING.rally, p.pos, e);
        return;
      }
      if (e.mode !== 'patrol' && (e.modeT -= dt) <= 0) {
        // Check it out. Check it out.
        e.mode = 'patrol';
        e.home.x = e.pos.x;
        e.home.z = e.pos.z;
      }
    },
    /**
     * Point (9c, Spotter Drone to Lucer Drone Efforts): radius type, enemy on patrol or search to see attage; patrol is suspicious (alert).
     * I don't think I can't do it again.
     * He was told to leave and keep his eyes open. Now is game time.
     */
    report(
      caller: Senser,
      radius: number,
      target: Vector3,
      type: string,
      now: number,
      again: number,
    ) {
      for (const o of deps.list()) {
        if (o === caller || !o.alive || o.passive || o.type !== type) continue;
        if (o.mode !== 'patrol' && o.mode !== 'search') continue;
        if (o.pos.distanceToSquared(caller.pos) > radius * radius) continue;
        if (now - (reported.get(o) ?? -Infinity) < again) continue;
        reported.set(o, now);
        o.lastKnown.copy(target);
        if (o.mode === 'patrol') deps.alerted(o, true);
        o.mode = 'investigate';
        o.modeT = span(HEARING.investigate);
      }
    },
    /** He was beaten: he went to see where the player was and called his companion. */
    provoke(e: Senser) {
      const p = deps.player();
      if (!p || e.passive || !e.alive) return;
      if (e.mode !== 'engage') {
        e.lastKnown.copy(p.pos);
        e.mode = 'investigate';
        e.modeT = HEARING.provokeInvestigate;
        e.seeT = 1;
        e.senseT = 0;
      }
      rally(e.pos, HEARING.provoke, p.pos, e);
    },
    /** Motion (gunshots, explosions): Radius Mine was not at war to look at; he was suspected of patrolling. */
    alert(at: Vector3, radius: number) {
      for (const e of deps.list()) {
        if (!e.alive || e.passive || e.mode === 'engage') continue;
        if (e.pos.distanceToSquared(at) > radius * radius) continue;
        e.lastKnown.copy(at);
        // Most of the movement is at a standing altitude.
        e.lastKnown.y = Math.max(0, at.y - 1.6);
        if (e.mode === 'patrol') deps.alerted(e, true);
        e.mode = 'investigate';
        e.modeT = span(HEARING.investigate);
      }
    },
  };
};

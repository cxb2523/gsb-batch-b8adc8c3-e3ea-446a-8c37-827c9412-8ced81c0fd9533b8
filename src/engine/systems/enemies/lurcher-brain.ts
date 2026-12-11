/**
 * Lurcher's decision (enemy AI 9d-2): Each frame determines where to go, how fast, where to look, how low, whether to fire or jump.
 * Values follow existing values (see LURCHER 142) and the rule is the set set of 9b (lurcher-tactics.ts).
 *
 * Structure:
 * - Intensifying the approach of the mind (mode, sensed: patropol/investituate/search/engage);
 * - Phased (phase) during combat, with one processing function (PHASES) at each stage, and only enter(), where it is timed ;
 * - Navigation: goTo target, walk along the A* path to return true;
 * I'm at the end of the day.
 *   Aim, look, crouch Electorals, drop these in the returned Intent.
 * Shots (gun, ballistics, effects) were fired at the webon/actors.ts: it had to read bones Promoting bones. It's only at the moment of the fight.
 */
import { Vector3 } from '../../three/binds';
import type { LurcherState, WeaponPlayer } from '../weapon/types';
import {
  BREAK,
  scoreFireSpot,
  scoreHideSpot,
  SEARCH,
  shouldBreakOff,
  TOKEN_WAIT,
} from './lurcher-tactics';
import { ENGAGE } from './tuning';

/**
 * They determine the difficulty; 9d-2 is written only, and the difficulty is contrasted with seeds by scripts/ai-eval.mjs.
 */
export const LURCHER = {
  hp: 140,
  shotDamage: 5,
  burst: 4,
  burstGap: 0.11,
  telegraph: 0.5,
  cooldown: [1.8, 3] as const,
  runSpeed: 4.5,
  stalkSpeed: 2,
  patrolSpeed: 1.5,
  accel: 7,
  turnRate: 2.5,
  rangeMin: 8,
  rangeMax: 18,
  spreadFar: 0.12,
  spreadNear: 0.045,
  lungeRange: 3,
  lungeDamage: 15,
  lungeCooldown: 3.5,
  lungeSpeed: 9.5,
  /** How long (s), how long (m), how how long (s), how much time is left.*/
  lungeTime: 0.36,
  lungeHit: 1.35,
  recover: 0.55,
  lungeKeep: 0.3,
  replan: 0.6,
  smokeBelow: 0.4,
  /** How close is it to the target (m); how close is it to the last known position; and how close is it to slow down submerging (m).*/
  arrive: 0.45,
  lastKnownReach: 2.2,
  stalkWithin: 8,
  /** How long does the patrol stop after point (s, range random)*/
  patrolWait: [1.5, 4.5] as const,
  /** Step: at least as long as the walk is possible to stop firing (s); the probability of firing is to stop every second, at most as long as the walk (s); and how much is relaxed at both ends of the range (m).*/
  moveMin: 1.4,
  moveFireRate: 0.7,
  moveMax: 7,
  rangeSlack: [1, 2] as const,
  /** The player goes as far as (m) and repicks the shooting slot.*/
  replanFar: 7,
  /** Aim: Players change position as close as range (m), as long as they aim (s); fire at as much rad Peace; and change position as long as they do not see Globally.*/
  tooClose: 3,
  tooCloseAfter: 0.8,
  aimTolerance: 0.14,
  lostAfter: 1.1,
  aimMax: 3,
  /** For the end of the round, it's for the one for the one for the one, for the other, for the benefit of the one, for the benefit of the one, for the benefit of it, for the benefit of it, for the benefit of it, for the benefit of it, for the benefit of it, for it, for the benefit of for the for the for for the for' of for it, for Naturally, for it, for it, for the for it, for◦ for the benefit of the for the forn' of for the for the forn'''s for for the benefit of it, for it, for it, for it is for the for the good of the for the for for the for for, of, for the for it, for it, of for the for the for the for for for the for for the for for, of, for, for, for, for Workshops, for the for the for, for, for the for, of of, for the for the for for, of, for, for, for, for, for, for, for, for, for, for, for for for for for for for for, for, for for Presidium, of for for*/
  secondBurst: 0.4,
} as const;

/** The shape of the value table (which can be changed: a modified copy is sent in by the web/actors.ts, and TUNE can adjust in real time when developed).*/
export type LurcherStats = {
  -readonly [K in keyof typeof LURCHER]: (typeof LURCHER)[K] extends readonly [number, number]
    ? readonly [number, number]
    : number;
};

/** Lurcher looked at something / the height of the shot (m): standing by the player from the machine 0.95 m, crouching from LOW EYE.*/
const STAND_EYE = 0.95;
const LOW_EYE = 0.45;
/** The hidden Lucer found out how many seconds (s) it was before he sensed he would give up.*/
const HIDE_PEEK_MARGIN = 0.6;

/** The outside world for decision-making (weapon/actors.ts).*/
export interface LurcherWorld {
  rng: () => number;
  player: () => WeaponPlayer | null;
  findPath: (from: Vector3, to: Vector3) => Vector3[] | null;
  randomPoint: (center: Vector3, radius: number) => Vector3 | null;
  isWalkable: (x: number, z: number) => boolean;
  groundHeight: (x: number, z: number, hint: number) => number;
  lineOfSight: (from: Vector3, to: Vector3) => boolean;
  coverPoints: () => readonly Vector3[] | undefined;
  /** The enemy on the scene (showing the firing positions and avoiding the comrades).*/
  others: () => readonly {
    alive: boolean;
    type?: string;
    mode?: string;
    lurcherPhase?: string;
    firePos?: Vector3;
    pos: Vector3;
  }[];
  requestToken: () => boolean;
  releaseToken: () => void;
  /** Light warning (melee: early warning of bites).*/
  telegraph: (time: number, melee: boolean) => void;
  /** Pounce Sixteenth.*/
  bit: () => void;
  /** One shot.*/
  fire: () => void;
  /** How long (s) of the bite warning and how fast (s) the camera is lit (s): the warning form for the station (core/run-variations.ts).*/
  meleeTelegraph: () => number;
  flareRamp: () => number;
}

/** The part of the frame that is intended to be given to the caller (the direction and speed cap is written on the state wantYaw, maxSpeed).*/
export interface LurcherIntent {
  aimAt: Vector3 | null;
  lookAt: Vector3 | null;
  crouch: number;
  lunging: boolean;
}

type Phase = 'move' | 'aim' | 'cool' | 'tele' | 'burst' | 'wind' | 'lunge' | 'recover' | 'hide';

const between = (rng: () => number, range: readonly [number, number]) =>
  range[0] + rng() * (range[1] - range[0]);
const angleDelta = (to: number, from: number) => {
  const d = (to - from) % (Math.PI * 2);
  return d > Math.PI ? d - Math.PI * 2 : d < -Math.PI ? d + Math.PI * 2 : d;
};

export const createLurcherBrain = (
  l: LurcherState,
  world: LurcherWorld,
  stats: LurcherStats = LURCHER as unknown as LurcherStats,
) => {
  const intent: LurcherIntent = { aimAt: null, lookAt: null, crouch: 0, lunging: false },
    // The starting point of the line of sight, the candidate point for departing the player's circle: one for each table, not every new one
    eyeAt = new Vector3(),
    ringSpot = new Vector3();

  // — Navigation —

  /** Sets the target; force does not reset (without re Realizing Paths) when it is fake and the target is less than 0.5 m.*/
  const goTo = (to: Vector3, force: boolean) => {
    if (!force && l.hasGoal && l.goal.distanceToSquared(to) < 0.25) return;
    l.goal.copy(to);
    l.hasGoal = true;
    l.planT = 0;
    l.stuckT = 0;
  };

  const plan = () => {
    l.planT = stats.replan + world.rng() * 0.15;
    const path = world.findPath(l.pos, l.goal);
    l.path = path && path.length ? path : null;
    // The first point of the path is at the bottom: starting at the second. Come on.
    l.pathIdx = l.path && l.path.length > 1 && l.path[0]!.distanceToSquared(l.pos) < 0.36 ? 1 : 0;
  };

  /** Following the path towards the target, speed caps the speed page; back (or no target) to true. The turn was too quick to get ahead of the target and slowed down.*/
  const walk = (dt: number, speed: number): boolean => {
    if (!l.hasGoal) {
      l.maxSpeed = 0;
      return true;
    }
    if ((l.planT -= dt) <= 0) plan();
    let waypoint = l.goal;
    if (l.path) {
      const last = l.path.length - 1;
      while (l.pathIdx < last) {
        const p = l.path[l.pathIdx]!;
        if (Math.hypot(p.x - l.pos.x, p.z - l.pos.z) >= 0.55) break;
        l.pathIdx += 1;
      }
      waypoint = l.path[Math.min(l.pathIdx, last)] ?? l.goal;
    }
    const left = Math.hypot(l.goal.x - l.pos.x, l.goal.z - l.pos.z);
    if (left < stats.arrive) {
      l.hasGoal = false;
      l.maxSpeed = 0;
      return true;
    }
    l.wantYaw = Math.atan2(waypoint.x - l.pos.x, waypoint.z - l.pos.z);
    const turn = Math.abs(angleDelta(l.wantYaw, l.yaw));
    l.maxSpeed = turn > 1.1 ? 0 : Math.min(speed * (1 - turn * 0.5), 0.4 + left * 2.6);
    return false;
  };

  // — Picking position (lurcher-pacics.ts) —

  const viewFrom = (spot: Vector3, eye: Vector3, lowToo: boolean) => {
    eyeAt.set(spot.x, spot.y + STAND_EYE, spot.z);
    const standing = world.lineOfSight(eyeAt, eye);
    if (!standing || !lowToo) return { standing, low: false };
    eyeAt.set(spot.x, spot.y + LOW_EYE, spot.z);
    return { standing, low: world.lineOfSight(eyeAt, eye) };
  };

  /** Candidate Point: The bunker of the level mark (favorite 2 minutes) plus a random walk point around the radius mine samples ( Owing to the height Outlook).*/
  const candidates = (
    around: Vector3,
    radius: number,
    samples: number,
    consider: (spot: Vector3, bias: number) => void,
  ) => {
    for (const cover of world.coverPoints() ?? []) consider(cover, -2);
    for (let i = 0; i < samples; i += 1) {
      const p = world.randomPoint(around, radius);
      if (!p) continue;
      p.y = world.groundHeight(p.x, p.z, around.y + 1);
      consider(p, 0);
    }
  };

  /** ScorreFireSpot: dispersing, encapsulating, real sight, semi-shelter.*/
  const pickFireSpot = () => {
    const player = world.player();
    if (!player) return;
    const eye = player.eye ?? player.pos,
      allies: Vector3[] = [];
    for (const o of world.others()) {
      if (o === (l as unknown) || !o.alive || o.type !== 'lurcher' || o.mode !== 'engage') continue;
      allies.push(o.lurcherPhase === 'move' && o.firePos ? o.firePos : o.pos);
    }
    let best = Infinity;
    const consider = (spot: Vector3, bias: number) => {
      const range = Math.hypot(spot.x - player.pos.x, spot.z - player.pos.z);
      if (range < stats.rangeMin || range > stats.rangeMax) return;
      if (!world.isWalkable(spot.x, spot.z)) return;
      const score = scoreFireSpot(
        {
          spot,
          self: l.pos,
          player: player.pos,
          playerYaw: player.yaw ?? 0,
          allies,
          bias,
          noise: world.rng(),
          view: (s) => viewFrom(s, eye, true),
        },
        best,
      );
      if (score < best) {
        best = score;
        l.firePos.set(spot.x, spot.y, spot.z);
      }
    };
    candidates(player.pos, stats.rangeMax, 7, consider);
    // Scatter the half of the player: go around the side, not towards the player.
    const away = Math.atan2(l.pos.z - player.pos.z, l.pos.x - player.pos.x);
    for (let i = 0; i < 5; i += 1) {
      const a = away + (world.rng() - 0.5) * 2.6,
        r = stats.rangeMin + 1 + world.rng() * (stats.rangeMax - stats.rangeMin - 2),
        x = player.pos.x + Math.cos(a) * r,
        z = player.pos.z + Math.sin(a) * r;
      ringSpot.set(x, world.groundHeight(x, z, player.pos.y + 1), z);
      consider(ringSpot, 1);
    }
    if (best === Infinity) l.firePos.copy(l.pos);
    l.firePlayer.copy(player.pos);
    goTo(l.firePos, true);
    enter('move');
  };

  /** Several shots were fired: retreat to hide from sight (scoreHideSpot); beat as usual when there was no hiding nearby, and searched in a second.*/
  const breakOff = () => {
    const player = world.player();
    if (!player) return;
    const eye = player.eye ?? player.pos;
    let best = Infinity;
    candidates(l.pos, BREAK.reach, 6, (spot) => {
      const score = scoreHideSpot(
        {
          spot,
          self: l.pos,
          player: player.pos,
          noise: world.rng(),
          view: (s) => viewFrom(s, eye, false),
        },
        best,
      );
      if (score < best) {
        best = score;
        l.firePos.set(spot.x, spot.y, spot.z);
      }
    });
    if (best === Infinity) {
      l.breakCd = 1;
      return;
    }
    world.releaseToken();
    goTo(l.firePos, true);
    enter('hide');
    l.hurt = 0;
    l.breakCd = BREAK.cooldown;
  };

  // - The stage of the war —

  /** Change of stage: The time required for each phase is set here.*/
  const enter = (phase: Phase) => {
    l.lurcherPhase = phase;
    switch (phase) {
      case 'move':
        l.esT = 0;
        l.moveT = 0;
        l.bursts = 0;
        l.tokenWaitT = 0;
        break;
      case 'aim':
      case 'cool':
        l.esT = 0;
        l.hasGoal = false;
        break;
      case 'tele': {
        const time = stats.telegraph;
        l.esT = time;
        world.telegraph(time, false);
        break;
      }
      case 'burst':
        l.shots = stats.burst;
        l.esT = 0;
        break;
      case 'wind': {
        const time = world.meleeTelegraph();
        l.esT = time;
        world.releaseToken();
        world.telegraph(time, true);
        break;
      }
      case 'lunge':
        l.esT = stats.lungeTime;
        l.speed = stats.lungeSpeed;
        break;
      case 'recover':
        l.esT = stats.recover;
        l.lungeCd = stats.lungeCooldown;
        l.speed *= stats.lungeKeep;
        break;
      case 'hide':
        l.esT = between(world.rng, BREAK.hide);
        l.moveT = 0;
        break;
    }
  };

  interface Ctx {
    dt: number;
    player: WeaponPlayer;
    /** The horizontal distance and direction to the player (radians, and yaw).*/
    dist: number;
    toward: number;
  }

  const PHASES: Record<Phase, (c: Ctx) => void> = {
    move: (c) => {
      l.moveT += c.dt;
      const arrived = walk(c.dt, stats.runSpeed),
        inRange =
          c.dist > stats.rangeMin - stats.rangeSlack[0] &&
          c.dist < stats.rangeMax + stats.rangeSlack[1];
      if (
        arrived ||
        (l.moveT > stats.moveMin && l.los && inRange && world.rng() < c.dt * stats.moveFireRate) ||
        l.moveT > stats.moveMax
      ) {
        enter('aim');
      } else if (c.player.pos.distanceToSquared(l.firePlayer) > stats.replanFar ** 2) {
        pickFireSpot();
      }
    },
    aim: (c) => aimOrCool(c),
    cool: (c) => aimOrCool(c),
    tele: (c) => {
      l.wantYaw = c.toward;
      l.flare = Math.min(1, l.flare + c.dt * world.flareRamp());
      intent.crouch = 0.05;
      if ((l.esT -= c.dt) <= 0) enter('burst');
    },
    burst: (c) => {
      l.wantYaw = c.toward;
      l.flare = 1;
      intent.crouch = 0.05;
      if ((l.esT -= c.dt) <= 0) {
        l.esT = stats.burstGap;
        l.shots -= 1;
        world.fire();
      }
      if (l.shots > 0) return;
      world.releaseToken();
      l.cool = between(world.rng, stats.cooldown);
      l.bursts += 1;
      // After a round: Sometimes a round in place, or a different place.
      if (l.bursts >= 1 + (world.rng() < stats.secondBurst ? 1 : 0)) pickFireSpot();
      else enter('cool');
    },
    wind: (c) => {
      l.wantYaw = c.toward;
      intent.crouch = 0.16;
      l.sP.v += 3 * c.dt;
      if ((l.esT -= c.dt) <= 0) {
        enter('lunge');
        l.yaw = c.toward;
      }
    },
    lunge: (c) => {
      intent.lunging = true;
      l.wantYaw = c.toward;
      l.maxSpeed = stats.lungeSpeed;
      l.speed = stats.lungeSpeed;
      l.esT -= c.dt;
      if (c.dist < stats.lungeHit && c.player.alive) {
        c.player.damage(stats.lungeDamage, l.pos);
        world.bit();
        l.esT = 0;
        l.sP.v -= 4;
      }
      if (l.esT <= 0) enter('recover');
    },
    recover: (c) => {
      l.wantYaw = c.toward;
      if ((l.esT -= c.dt) <= 0) pickFireSpot();
    },
    hide: (c) => {
      // First you run to the hiding place, then you're crouching; and then you pick out the shooting slots.
      l.moveT += c.dt;
      if (walk(c.dt, stats.runSpeed)) {
        intent.crouch = 0.16;
        l.esT -= c.dt;
      }
      if (l.esT <= 0 || l.moveT > 6 || l.noSeeT > ENGAGE.loseSight - HIDE_PEEK_MARGIN) {
        pickFireSpot();
      }
    },
  };

  /** Aim / Cool: you can see, you can see, you can cool, you can get a light warning; you can't see, you can't see, you can't get too close, you can change places for too long.*/
  const aimOrCool = (c: Ctx) => {
    l.wantYaw = c.toward;
    l.esT += c.dt;
    if (!l.los) {
      if (l.noSeeT > stats.lostAfter || l.esT > stats.aimMax) pickFireSpot();
      return;
    }
    if (c.dist < stats.rangeMin - stats.tooClose && l.esT > stats.tooCloseAfter) {
      pickFireSpot();
      return;
    }
    const ready =
      l.cool <= 0 &&
      c.player.alive &&
      Math.abs(angleDelta(c.toward - l.yaw, l.tyaw)) < stats.aimTolerance;
    if (!ready) {
      l.tokenWaitT = 0;
      return;
    }
    if (world.requestToken()) {
      l.tokenWaitT = 0;
      enter('tele');
    } else if ((l.tokenWaitT += c.dt) > TOKEN_WAIT.wait) {
      // retains their seats: they wait too long to change places. Closing
      pickFireSpot();
    }
  };

  /** , and it's fine.*/
  const canLunge = (c: Ctx) =>
    (l.lurcherPhase === 'move' ||
      l.lurcherPhase === 'hide' ||
      l.lurcherPhase === 'aim' ||
      l.lurcherPhase === 'cool') &&
    c.dist < stats.lungeRange &&
    l.lungeCd <= 0 &&
    c.player.alive;

  // # When there's no war #

  const patrol = (dt: number) => {
    if (l.hasGoal) {
      if (walk(dt, stats.patrolSpeed)) l.waitT = between(world.rng, stats.patrolWait);
    } else l.waitT -= dt;
    if (l.waitT > 0) return;
    if (l.patrolLine) {
      l.patrolI = (l.patrolI + 1) % l.patrolLine.length;
      goTo(l.patrolLine[l.patrolI]!, true);
      return;
    }
    const p = world.randomPoint(l.home, l.patrolR);
    if (p) goTo(p, true);
    else l.waitT = 1;
  };

  /** View / Search: Go to the last known position (distant running approves) and no one is seen searching for a few more points in the vicinity (SEARC) and looking back.*/
  const search = (dt: number) => {
    intent.lookAt = l.lastKnown;
    if (l.lastKnown.distanceTo(l.searchAt) > SEARCH.moved) {
      l.searchAt.copy(l.lastKnown);
      l.searchLeft = SEARCH.points;
      l.hasGoal = false;
    }
    const toLastKnown = Math.hypot(l.lastKnown.x - l.pos.x, l.lastKnown.z - l.pos.z),
      sweeping = l.searchLeft < SEARCH.points;
    if (sweeping && l.hasGoal) {
      walk(dt, stats.stalkSpeed);
      intent.lookAt = null;
      return;
    }
    if (sweeping || toLastKnown <= stats.lastKnownReach) {
      const next = l.searchLeft > 0 ? world.randomPoint(l.searchAt, SEARCH.radius) : null;
      if (next) {
        l.searchLeft -= 1;
        goTo(next, true);
        return;
      }
      l.searchLeft = 0;
      l.hasGoal = false;
      l.scan += dt;
      l.wantYaw = l.yaw + Math.sin(l.scan * 0.8) * 0.9;
      intent.lookAt = null;
      return;
    }
    goTo(l.lastKnown, false);
    walk(dt, toLastKnown < stats.stalkWithin ? stats.stalkSpeed : stats.runSpeed);
  };

  return {
    /** The mind has changed: clear the navigation, pick the firing slots, close the round without fighting.*/
    modeChanged() {
      l.hasGoal = false;
      l.path = null;
      l.waitT = 0;
      l.searchLeft = SEARCH.points;
      l.searchAt.copy(l.lastKnown);
      if (l.mode === 'engage') pickFireSpot();
      else if (l.lurcherPhase === 'tele' || l.lurcherPhase === 'burst') {
        world.releaseToken();
        l.lurcherPhase = 'move';
      }
    },
    /** It's stuck: re-scrutinizing shooting positions in the middle of the fight or in hiding, moving points on patrol.*/
    stuck() {
      l.planT = 0;
      if (l.mode === 'engage' && (l.lurcherPhase === 'move' || l.lurcherPhase === 'hide'))
        pickFireSpot();
      else if (l.mode === 'patrol') l.hasGoal = false;
    },
    /** Think of it: write about Yaw, maxSpeed, go back to point, look, crouch, dot.*/
    update(dt: number): LurcherIntent {
      intent.aimAt = null;
      intent.lookAt = null;
      intent.crouch = 0;
      intent.lunging = false;
      l.wantYaw = l.yaw;
      l.maxSpeed = 0;
      l.cool -= dt;
      l.lungeCd -= dt;
      const player = world.player();
      if (l.mode === 'patrol') patrol(dt);
      else if (l.mode === 'investigate' || l.mode === 'search') search(dt);
      else if (player) {
        intent.aimAt = player.pos;
        intent.lookAt = player.pos;
        const c: Ctx = {
          dt,
          player,
          dist: Math.hypot(player.pos.x - l.pos.x, player.pos.z - l.pos.z),
          toward: Math.atan2(player.pos.x - l.pos.x, player.pos.z - l.pos.z),
        };
        if (player.alive && shouldBreakOff(l.hurt, stats.hp, l.lurcherPhase, l.breakCd)) breakOff();
        if (canLunge(c)) enter('wind');
        PHASES[l.lurcherPhase as Phase]?.(c);
      }
      return intent;
    },
  };
};

import { describe, expect, it } from 'vitest';
import { Vector3 } from '../../three/binds';
import type { LurcherState } from '../weapon/types';
import { createLurcherBrain, LURCHER, type LurcherWorld } from './lurcher-brain';
import { BREAK } from './lurcher-tactics';

const DT = 1 / 60;

/** Lurcher at origin facing +z (fields needed for brain tests only). */
const lurcher = (over: Partial<LurcherState> = {}): LurcherState =>
  ({
    pos: new Vector3(0, 0, 0),
    yaw: 0,
    speed: 0,
    goal: new Vector3(),
    hasGoal: false,
    planT: 0,
    stuckT: 0,
    path: null,
    pathIdx: 0,
    maxSpeed: 0,
    wantYaw: 0,
    firePos: new Vector3(),
    firePlayer: new Vector3(),
    lurcherPhase: 'move',
    esT: 0,
    moveT: 0,
    bursts: 0,
    tokenWaitT: 0,
    shots: 0,
    lungeCd: 0,
    cool: 0,
    flare: 0,
    sP: { x: 0, v: 0 },
    los: true,
    noSeeT: 0,
    hurt: 0,
    breakCd: 0,
    mode: 'engage',
    lastKnown: new Vector3(),
    searchAt: new Vector3(),
    searchLeft: 2,
    scan: 0,
    waitT: 0,
    patrolLine: null,
    patrolI: 0,
    home: new Vector3(),
    patrolR: 5,
    tyaw: 0,
    alive: true,
    ...over,
  }) as unknown as LurcherState;

/** Open flat world: player at (0, 0, playerZ); logs telegraphs, fire, lunges, tokens. */
const world = (playerZ: number, opts: { token?: boolean; clear?: boolean } = {}) => {
  const log = {
    telegraphs: [] as { time: number; melee: boolean }[],
    shots: 0,
    bites: 0,
    released: 0,
  };
  let hp = 100;
  const player = {
    alive: true,
    pos: new Vector3(0, 0, playerZ),
    eye: new Vector3(0, 1.6, playerZ),
    yaw: Math.PI,
    damage: (n: number) => {
      hp -= n;
    },
  };
  let seed = 1;
  const w: LurcherWorld = {
    rng: () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646,
    player: () => player as never,
    findPath: (_from, to) => [to.clone()],
    randomPoint: (c, r) => new Vector3(c.x + r * 0.5, 0, c.z),
    isWalkable: () => true,
    groundHeight: () => 0,
    lineOfSight: () => opts.clear ?? true,
    coverPoints: () => [],
    others: () => [],
    requestToken: () => opts.token ?? true,
    releaseToken: () => {
      log.released += 1;
    },
    telegraph: (time, melee) => log.telegraphs.push({ time, melee }),
    bit: () => {
      log.bites += 1;
    },
    fire: () => {
      log.shots += 1;
    },
    meleeTelegraph: () => 0.36,
    flareRamp: () => 6,
  };
  return { w, log, player, hp: () => hp };
};

const run = (brain: ReturnType<typeof createLurcherBrain>, seconds: number) => {
  for (let t = 0; t < seconds; t += DT) brain.update(DT);
};

describe('lurcher brain', () => {
  it('engage: picks in-range fire position and walks there', () => {
    const l = lurcher(),
      { w } = world(30),
      brain = createLurcherBrain(l, w);
    brain.modeChanged();
    expect(l.lurcherPhase).toBe('move');
    expect(l.hasGoal).toBe(true);
    const range = Math.hypot(l.firePos.x, l.firePos.z - 30);
    expect(range).toBeGreaterThanOrEqual(LURCHER.rangeMin);
    expect(range).toBeLessThanOrEqual(LURCHER.rangeMax);
  });

  it('on aim: telegraph then burst with burstGap spacing', () => {
    const l = lurcher({ lurcherPhase: 'aim' }),
      { w, log } = world(12),
      brain = createLurcherBrain(l, w);
    brain.update(DT);
    expect(l.lurcherPhase).toBe('tele');
    expect(log.telegraphs).toEqual([{ time: LURCHER.telegraph, melee: false }]);
    run(brain, LURCHER.telegraph + LURCHER.burst * LURCHER.burstGap + 0.05);
    expect(log.shots).toBe(LURCHER.burst);
    // releases token, enters cooldown (or repositions)
    expect(['cool', 'move']).toContain(l.lurcherPhase);
    expect(log.released).toBeGreaterThan(0);
  });

  it('after telegraph, two hits do not break burst', () => {
    const l = lurcher({ lurcherPhase: 'aim' }),
      { w, log } = world(12),
      brain = createLurcherBrain(l, w);
    brain.update(DT);
    expect(l.lurcherPhase).toBe('tele');
    l.hurt = 60;
    run(brain, LURCHER.telegraph + LURCHER.burst * LURCHER.burstGap + 0.05);
    expect(log.shots).toBe(LURCHER.burst);
  });

  it('while moving, two hits trigger hide; no second hide within 7 s', () => {
    const l = lurcher({ lurcherPhase: 'move', hasGoal: true }),
      { w } = world(12, { clear: false }),
      brain = createLurcherBrain(l, w);
    l.hurt = 52;
    brain.update(DT);
    expect(l.lurcherPhase).toBe('hide');
    expect(l.breakCd).toBeCloseTo(BREAK.cooldown, 5);
    // after hiding, two more hits ignored until cooldown expires
    l.lurcherPhase = 'move';
    l.breakCd = 3;
    l.hurt = 52;
    brain.update(DT);
    expect(l.lurcherPhase).not.toBe('hide');
  });

  it('player close: lunge telegraph, leap, damage, then recover', () => {
    const l = lurcher({ lurcherPhase: 'aim', cool: 5 }),
      { w, log, hp } = world(1),
      brain = createLurcherBrain(l, w);
    brain.update(DT);
    expect(l.lurcherPhase).toBe('wind');
    expect(log.telegraphs.at(-1)).toEqual({ time: 0.36, melee: true });
    run(brain, 0.4);
    expect(log.bites).toBe(1);
    expect(hp()).toBe(100 - LURCHER.lungeDamage);
    expect(['recover', 'move']).toContain(l.lurcherPhase);
    expect(l.lungeCd).toBeGreaterThan(0);
  });

  it('visible and cooled but no token: reposition after 2.5 s, no fire', () => {
    const l = lurcher({ lurcherPhase: 'aim' }),
      { w, log } = world(12, { token: false }),
      brain = createLurcherBrain(l, w);
    run(brain, 2.4);
    expect(l.lurcherPhase).toBe('aim');
    run(brain, 0.2);
    expect(l.lurcherPhase).toBe('move');
    expect(log.shots).toBe(0);
  });

  it('leaves engage: aborts burst, releases token', () => {
    const l = lurcher({ lurcherPhase: 'burst', mode: 'search' }),
      { w, log } = world(12),
      brain = createLurcherBrain(l, w);
    brain.modeChanged();
    expect(l.lurcherPhase).toBe('move');
    expect(log.released).toBe(1);
  });
});

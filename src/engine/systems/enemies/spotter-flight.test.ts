import { describe, expect, it } from 'vitest';
import { Vector3 } from '../../three/binds';
import type { SpotterState } from '../weapon/types';
import { createSpotterFlight, FLIGHT, SPOTTER, type SpotterWorld } from './spotter-flight';

const DT = 1 / 60;

const spotter = (over: Partial<SpotterState> = {}): SpotterState =>
  ({
    pos: new Vector3(0, 6, -15),
    vel: new Vector3(),
    yaw: 0,
    hp: SPOTTER.hp,
    mode: 'engage',
    los: true,
    noSeeT: 0,
    lastKnown: new Vector3(),
    home: new Vector3(0, 6, -15),
    orbitA: -Math.PI / 2,
    orbitDir: 1,
    orbitR: 15,
    alt: 6,
    hoverFixed: false,
    patrolR: 5,
    ceil: 1e9,
    ceilT: 0,
    flipT: 5,
    avoid: new Vector3(),
    reportT: 1,
    aimedT: 0,
    dodgeCd: 0,
    dodgeT: 0,
    dodge: new Vector3(),
    hideA: null,
    hideCheckT: 0,
    atk: 'idle',
    atkT: 0,
    cool: 0,
    shots: 0,
    lead: 0,
    flare: 0,
    exposure: 0,
    feeler: 0,
    phase: 0,
    speedMul: 1,
    muzzle: new Vector3(0, 6, -15),
    ...over,
  }) as unknown as SpotterState;

const world = (over: Partial<SpotterWorld> = {}) => {
  const log = { telegraphs: [] as number[], shots: [] as Vector3[], released: 0, reports: 0 };
  const player = {
    alive: true,
    pos: new Vector3(0, 0, 0),
    eye: new Vector3(0, 1.6, 0),
    vel: new Vector3(),
    forward: new Vector3(1, 0, 0),
  };
  let seed = 7;
  const w: SpotterWorld = {
    rng: () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646,
    player: () => player as never,
    time: () => 0,
    raycast: () => null,
    lineOfSight: () => true,
    groundHeight: () => 0,
    report: () => {
      log.reports += 1;
    },
    requestToken: () => true,
    releaseToken: () => {
      log.released += 1;
    },
    telegraph: (t) => log.telegraphs.push(t),
    flareRamp: () => 6,
    playerSpeed: () => 0,
    fire: (dir) => log.shots.push(dir.clone()),
    ...over,
  };
  return { w, log, player };
};

const step = (f: ReturnType<typeof createSpotterFlight>, seconds: number) => {
  for (let t = 0; t < seconds; t += DT) f.attack(DT, f.fly(DT));
};

describe('spotter flight', () => {
  it('engage: orbits player within range band near alt', () => {
    const s = spotter({ pos: new Vector3(0, 6, -30), home: new Vector3(0, 6, -30) }),
      { w } = world({ requestToken: () => false }),
      f = createSpotterFlight(s, w);
    step(f, 8);
    const d = Math.hypot(s.pos.x, s.pos.z);
    expect(d).toBeGreaterThan(SPOTTER.rangeMin - 2);
    expect(d).toBeLessThan(SPOTTER.rangeMax + 2);
    expect(Math.abs(s.pos.y - s.alt)).toBeLessThan(1.5);
  });

  it('on aim: telegraph, burst toward player, releases token and enters cooldown', () => {
    const s = spotter({ yaw: Math.atan2(0, 15) }),
      { w, log } = world(),
      f = createSpotterFlight(s, w);
    step(f, SPOTTER.telegraph + SPOTTER.burst * SPOTTER.burstGap + 0.1);
    expect(log.telegraphs).toEqual([SPOTTER.telegraph]);
    expect(log.shots).toHaveLength(SPOTTER.burst);
    for (const dir of log.shots) expect(dir.z).toBeGreaterThan(0.8);
    expect(s.atk).toBe('idle');
    expect(s.cool).toBeGreaterThanOrEqual(SPOTTER.cooldown[0] - 0.2);
    expect(log.released).toBe(1);
  });

  it('telegraph cancelled when not engaging: idle, release token, no shots', () => {
    const s = spotter({ yaw: Math.atan2(0, 15) }),
      { w, log } = world(),
      f = createSpotterFlight(s, w);
    f.attack(DT, f.fly(DT));
    expect(s.atk).toBe('tele');
    s.mode = 'search';
    f.attack(DT, f.fly(DT));
    expect(s.atk).toBe('idle');
    expect(log.released).toBe(1);
    expect(log.shots).toHaveLength(0);
  });

  it('reports player position about every 1.5 s while visible', () => {
    const s = spotter(),
      { w, log } = world({ requestToken: () => false }),
      f = createSpotterFlight(s, w);
    step(f, 4);
    expect(log.reports).toBeGreaterThanOrEqual(2);
    expect(log.reports).toBeLessThanOrEqual(3);
  });

  it('stays above minimum ground clearance and below ceiling', () => {
    const s = spotter({ pos: new Vector3(0, 0.5, -15), alt: 0 }),
      { w } = world({
        requestToken: () => false,
        raycast: (o, d, len) =>
          d.y > 0.5 && o.y + len > 5 ? { dist: 5 - o.y, normal: new Vector3(0, -1, 0) } : null,
      }),
      f = createSpotterFlight(s, w);
    for (let i = 0; i < 300; i += 1) {
      f.attack(DT, f.fly(DT));
      expect(s.pos.y).toBeGreaterThanOrEqual(FLIGHT.minHeight - 1e-9);
    }
    expect(s.pos.y).toBeLessThan(5);
  });
});

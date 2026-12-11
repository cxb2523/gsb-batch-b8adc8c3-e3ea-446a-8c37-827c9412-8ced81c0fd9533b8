import { describe, expect, it } from 'vitest';
import { Vector3 } from '../../three/binds';
import type { LurcherState } from '../weapon/types';
import { LURCHER } from './lurcher-brain';
import { createLurcherMotion, MOTION, type MotionWorld } from './lurcher-motion';

const DT = 1 / 60;
const intent = (over = {}) => ({ aimAt: null, lookAt: null, crouch: 0, lunging: false, ...over });
const lurcher = (over: Partial<LurcherState> = {}): LurcherState =>
  ({
    pos: new Vector3(),
    yaw: 0,
    yawRate: 0,
    wantYaw: 0,
    speed: 0,
    prevSpeed: 0,
    maxSpeed: 0,
    speedMul: 1,
    push: new Vector3(),
    feelT: 0,
    blocked: false,
    stuckT: 0,
    esT: 0,
    phase: 0,
    crouch: 0,
    sY: { x: 0, v: 0 },
    scan: 0,
    tyaw: 0,
    tpitch: 0,
    hyaw: 0,
    hpitch: 0,
    ...over,
  }) as unknown as LurcherState;
const world = (over: Partial<MotionWorld> = {}): MotionWorld => ({
  player: () => null,
  others: () => [],
  isWalkable: () => true,
  hits: () => false,
  groundHeight: () => 0,
  time: () => 0,
  stuck: () => {},
  ...over,
});

describe('lurcher motion', () => {
  it('accelerates to speed cap and moves along facing', () => {
    const l = lurcher({ maxSpeed: LURCHER.runSpeed }),
      m = createLurcherMotion(l, world());
    for (let i = 0; i < 120; i += 1) m.update(DT, intent());
    expect(l.speed).toBeCloseTo(LURCHER.runSpeed);
    expect(l.pos.z).toBeGreaterThan(5);
    expect(Math.abs(l.pos.x)).toBeLessThan(1e-6);
  });

  it('lunge doubles yaw correction rate after clamping (same small error)', () => {
    const turn = (lunging: boolean) => {
      const l = lurcher({ wantYaw: 0.3 }),
        m = createLurcherMotion(l, world());
      // first frame yaw rate proportional to error (then overshoots and oscillates)
      m.update(DT, intent({ lunging }));
      return l.yawRate;
    };
    expect(turn(true)).toBeCloseTo(turn(false) * MOTION.lungeTurn, 6);
  });

  it('blocked ahead: no forward move, yaw aside, report stuck to brain', () => {
    let stuck = 0;
    const l = lurcher({ maxSpeed: LURCHER.runSpeed, speed: 3 }),
      m = createLurcherMotion(
        l,
        world({
          hits: () => true,
          stuck: () => {
            stuck += 1;
          },
        }),
      );
    for (let i = 0; i < 60; i += 1) m.update(DT, intent());
    expect(l.pos.z).toBeLessThan(0.3);
    expect(stuck).toBeGreaterThan(0);
  });

  it('turret yaw rate capped at turretRate per second', () => {
    const l = lurcher(),
      m = createLurcherMotion(l, world());
    m.aim(0.1, intent({ aimAt: new Vector3(10, 0, 0) }));
    expect(l.tyaw).toBeCloseTo(MOTION.turretRate * 0.1);
  });
});

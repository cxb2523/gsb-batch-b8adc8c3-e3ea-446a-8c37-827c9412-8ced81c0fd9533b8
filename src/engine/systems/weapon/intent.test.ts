import { describe, expect, it } from 'vitest';

import {
  shouldResetIdleInspect,
  wantAds,
  wantFire,
  canStartReload,
  fireSpreadOffset,
  wantSprintPose,
  nextFireMode,
  semiShotQueued,
  type WeaponControlSample,
} from './intent';

const base = (overrides: Partial<WeaponControlSample> = {}): WeaponControlSample => ({
  fire: false,
  ads: false,
  sprinting: false,
  reloading: false,
  visible: true,
  noFire: false,
  sprintBlend: 0,
  ...overrides,
});

describe('weapon control intent polarity', () => {
  it('does not want fire while idle (guards the inverted !fire bug)', () => {
    expect(wantFire(base())).toBe(false);
  });

  it('wants fire only while fire is held and allowed', () => {
    expect(wantFire(base({ fire: true }))).toBe(true);
    expect(wantFire(base({ fire: true, visible: false }))).toBe(false);
    expect(wantFire(base({ fire: true, noFire: true }))).toBe(false);
  });

  it('does not want ADS while idle (guards the inverted !ads bug)', () => {
    expect(wantAds(base())).toBe(false);
  });

  it('wants ADS only while ads is held and not blocked', () => {
    expect(wantAds(base({ ads: true }))).toBe(true);
    expect(wantAds(base({ ads: true, reloading: true }))).toBe(false);
    expect(wantAds(base({ ads: true, sprintBlend: 0.4 }))).toBe(false);
  });

  it('does not want sprint pose while idle (guards inverted !sprinting)', () => {
    expect(wantSprintPose(base(), false)).toBe(false);
  });

  it('wants sprint pose only while sprinting and not firing/aiming/reloading', () => {
    expect(wantSprintPose(base({ sprinting: true }), false)).toBe(true);
    expect(wantSprintPose(base({ sprinting: true }), true)).toBe(false);
    expect(wantSprintPose(base({ sprinting: true, ads: true }), false)).toBe(false);
    expect(wantSprintPose(base({ sprinting: true, reloading: true }), false)).toBe(false);
  });

  it('resets idle inspect on any activity, stays quiet when truly idle', () => {
    expect(
      shouldResetIdleInspect({
        firing: false,
        ads: false,
        reloading: false,
        moveSpeed: 0,
        lookDelta: 0,
        sprintBlend: 0,
      }),
    ).toBe(false);
    expect(
      shouldResetIdleInspect({
        firing: true,
        ads: false,
        reloading: false,
        moveSpeed: 0,
        lookDelta: 0,
        sprintBlend: 0,
      }),
    ).toBe(true);
    expect(
      shouldResetIdleInspect({
        firing: false,
        ads: true,
        reloading: false,
        moveSpeed: 0,
        lookDelta: 0,
        sprintBlend: 0,
      }),
    ).toBe(true);
    expect(
      shouldResetIdleInspect({
        firing: false,
        ads: false,
        reloading: true,
        moveSpeed: 0,
        lookDelta: 0,
        sprintBlend: 0,
      }),
    ).toBe(true);
  });
});

describe('reload gate', () => {
  it('allows reload when mag has room and reserve remains', () => {
    expect(canStartReload({ reloading: false, ammo: 10, magSize: 30, reserve: 60 })).toBe(true);
  });

  it('blocks reload while already reloading or mag full or empty reserve', () => {
    expect(canStartReload({ reloading: true, ammo: 10, magSize: 30, reserve: 60 })).toBe(false);
    expect(canStartReload({ reloading: false, ammo: 30, magSize: 30, reserve: 60 })).toBe(false);
    expect(canStartReload({ reloading: false, ammo: 10, magSize: 30, reserve: 0 })).toBe(false);
  });
});

describe('fireSpreadOffset', () => {
  it('returns zero offset when unitRandom is 0', () => {
    expect(fireSpreadOffset(0, 0.5, 0)).toEqual({ x: 0, y: 0 });
  });

  it('scales along the angle for unitRandom 1', () => {
    const o = fireSpreadOffset(0, 0.25, 1);
    expect(o.x).toBeCloseTo(0.25);
    expect(o.y).toBeCloseTo(0);
  });
});

describe('fire mode', () => {
  it('toggles between auto and semi', () => {
    expect(nextFireMode('auto')).toBe('semi');
    expect(nextFireMode('semi')).toBe('auto');
  });

  it('queues a semi shot only on the frame the trigger goes down', () => {
    expect(semiShotQueued('semi', true, false)).toBe(true);
    expect(semiShotQueued('semi', true, true)).toBe(false);
    expect(semiShotQueued('semi', false, true)).toBe(false);
    expect(semiShotQueued('auto', true, false)).toBe(false);
  });
});

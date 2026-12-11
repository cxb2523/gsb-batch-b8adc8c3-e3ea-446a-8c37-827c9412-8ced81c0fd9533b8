import { describe, expect, it } from 'vitest';
import { BREAK_LOS, DODGE, dodgeDir, inCrosshair, pickHideAngle } from './spotter-tactics';

const eye = { x: 0, y: 1.6, z: 0 },
  forward = { x: 0, y: 0, z: -1 };

describe('inCrosshair', () => {
  it('counts as in crosshair when aligned; a few degrees off does not', () => {
    expect(inCrosshair(eye, forward, { x: 0, y: 1.6, z: -15 }, DODGE.cone)).toBe(true);
    // 15 m away, 0.5 m lateral ≈ 1.9°
    expect(inCrosshair(eye, forward, { x: 0.5, y: 1.6, z: -15 }, DODGE.cone)).toBe(true);
    // 15 m away, 2 m lateral ≈ 7.6°
    expect(inCrosshair(eye, forward, { x: 2, y: 1.6, z: -15 }, DODGE.cone)).toBe(false);
    expect(inCrosshair(eye, forward, { x: 0, y: 1.6, z: 15 }, DODGE.cone)).toBe(false);
  });
});

describe('dodgeDir', () => {
  it('flashes sideways from player view; opposite sides oppose; unit length', () => {
    const player = { x: 0, y: 0, z: 0 },
      self = { x: 0, y: 6, z: -15 },
      left = dodgeDir(player, self, 1),
      right = dodgeDir(player, self, -1);
    expect(Math.abs(left.z)).toBeLessThan(1e-9);
    expect(Math.hypot(left.x, left.z)).toBeCloseTo(1);
    expect(left.x).toBeCloseTo(-right.x);
  });
});

describe('pickHideAngle', () => {
  it('picks nearest angle where the player cannot see', () => {
    const blockedAbove = (angle: number) => angle > 1;
    expect(pickHideAngle(0, blockedAbove)).toBeCloseTo(BREAK_LOS.offsets[1]);
    expect(pickHideAngle(0, () => false)).toBeNull();
  });
});

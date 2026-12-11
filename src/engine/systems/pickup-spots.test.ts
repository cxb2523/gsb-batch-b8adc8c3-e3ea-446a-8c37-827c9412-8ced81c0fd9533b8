import { describe, expect, it } from 'vitest';
import { choosePickupSpots } from './pickup-spots';

const grid = Array.from({ length: 40 }, (_, i) => ({
  x: (i % 8) * 6,
  y: 0,
  z: Math.floor(i / 8) * 6,
}));
const seq = (seed: number) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
};

describe('choosePickupSpots', () => {
  it('places the asked number of each kind, spaced apart and out of the avoided circles', () => {
    const rules = { ammo: 3, med: 2, spacing: 10, avoid: [{ x: 0, z: 0, r: 12 }] };
    const spots = choosePickupSpots(grid, rules, seq(7));
    expect(spots.filter((s) => s.kind === 'ammo')).toHaveLength(3);
    expect(spots.filter((s) => s.kind === 'med')).toHaveLength(2);
    for (const s of spots) expect(Math.hypot(s.x, s.z)).toBeGreaterThanOrEqual(12);
    for (const a of spots)
      for (const b of spots)
        if (a !== b) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThanOrEqual(10);
  });

  it('places fewer when the points run out, never more', () => {
    const rules = { ammo: 10, med: 10, spacing: 30, avoid: [] };
    const spots = choosePickupSpots(grid, rules, seq(3));
    expect(spots.length).toBeGreaterThan(0);
    expect(spots.length).toBeLessThan(20);
  });

  it('gives the same spots for the same seed', () => {
    const rules = { ammo: 2, med: 2, spacing: 8, avoid: [] };
    expect(choosePickupSpots(grid, rules, seq(11))).toEqual(
      choosePickupSpots(grid, rules, seq(11)),
    );
  });
});

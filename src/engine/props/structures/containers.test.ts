import { describe, expect, it } from 'vitest';
import { SIDE, checkDigit, sheet } from './containers';

describe('containers', () => {
  it('ISO 6346 check digit matches the standard’s worked example', () => {
    // Example box number for ISO 6346 CSQU 305438 3
    expect(checkDigit('CSQU305438')).toBe(3);
  });

  it('corrugated sheet faces out (+z) on the outside skin and in (−z) on the inside skin', () => {
    const facing = (back: boolean) => {
      const geo = sheet(SIDE, 0, 1.2, [0, 1, 2], back),
        p = geo.getAttribute('position')!;
      let sum = 0;
      for (let i = 0; i < p.count; i += 3) {
        const ux = p.getX(i + 1) - p.getX(i),
          uy = p.getY(i + 1) - p.getY(i),
          vx = p.getX(i + 2) - p.getX(i),
          vy = p.getY(i + 2) - p.getY(i);
        sum += ux * vy - uy * vx;
      }
      return sum;
    };
    expect(facing(false)).toBeGreaterThan(0);
    expect(facing(true)).toBeLessThan(0);
  });

  it('corrugated sheet stays between the outer flat (z = 0) and the corrugation depth', () => {
    const p = sheet(SIDE, 0, 2, [0, 1]).getAttribute('position')!;
    for (let i = 0; i < p.count; i += 1) {
      expect(p.getZ(i)).toBeLessThanOrEqual(1e-6);
      expect(p.getZ(i)).toBeGreaterThanOrEqual(-SIDE.depth - 1e-6);
    }
  });
});

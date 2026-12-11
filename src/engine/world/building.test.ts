import { describe, expect, it } from 'vitest';
import { STOREY_HEIGHT, WINDOW, windowBays } from './building';
import type { BuildingOpening } from './levels/types';

const door = (side: BuildingOpening['side'], at: number): BuildingOpening => ({
  side,
  at,
  width: 2.2,
  y0: 0,
  y1: 2.2,
});

describe('windowBays', () => {
  it('keeps the bays above a ground-floor door on upper floors', () => {
    const doors = [door('e', 1.6)];
    const out = windowBays([10, 8], 2, ['e'], { doors });
    const ground = out.filter((o) => o.y0 < STOREY_HEIGHT);
    const upper = out.filter((o) => o.y0 >= STOREY_HEIGHT);
    expect(ground.every((o) => Math.abs(o.at - 1.6) > 1.1)).toBe(true);
    expect(upper.length).toBeGreaterThan(ground.length);
  });

  it('puts a breach on the first two upper floors only (Railyard office: door next to the breach bay)', () => {
    const doors = [door('e', 1.6), door('n', 0)];
    const four = windowBays([10, 8], 4, ['n', 'e'], { doors, breach: 'e' });
    const breaches = four.filter((o) => o.open);
    expect(breaches.map((o) => Math.round(o.y0 / STOREY_HEIGHT))).toEqual([1, 2]);
    for (const b of breaches) expect(b.y1 - b.y0).toBeGreaterThan(2.2);
  });

  it('places windows at sill and head height on every floor', () => {
    const out = windowBays([14, 12], 3, ['n']);
    for (const o of out) {
      const floor = Math.floor(o.y0 / STOREY_HEIGHT) * STOREY_HEIGHT;
      expect(o.y0 - floor).toBeCloseTo(WINDOW.sill, 9);
      expect(o.y1 - floor).toBeCloseTo(WINDOW.head, 9);
    }
    expect(new Set(out.map((o) => o.y0)).size).toBe(3);
  });
});

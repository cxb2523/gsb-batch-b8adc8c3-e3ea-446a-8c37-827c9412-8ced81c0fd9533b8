import { describe, expect, it } from 'vitest';
import { WIND_DIR, buildWaves, groupWeights, surfaceAt } from './sea-waves';
import { SKYLINE } from './harbour-skyline';

/** The effective wave height of a group of waves: Hs = 4√m0, m0 = Σ a²/2. */
const hs = (amps: number[]) => 4 * Math.sqrt(amps.reduce((s, a) => s + (a * a) / 2, 0));
const opts = { swell: true, quayX: 30 };

describe('sea waves', () => {
  const waves = buildWaves(true);

  it('keeps the harbour chop to the fetch-limited height of a 330 m fetch', () => {
    const chop = hs(waves.filter((w) => w.group === 2).map((w) => w.amp));
    expect(chop).toBeGreaterThan(0.05);
    expect(chop).toBeLessThan(0.2);
  });

  it('lets only part of the swell through the breakwater gap', () => {
    const { x, gap } = SKYLINE.breakwater;
    expect(groupWeights(x + 100, 0, true)).toEqual([1, 1, 0]);
    const atQuay = groupWeights(30, (gap[0] + gap[1]) / 2, true)[0];
    expect(atQuay).toBeGreaterThan(0.1);
    expect(atQuay).toBeLessThan(0.5);
    // The cover area (outside the door) is smaller than the one directly opposite the door
    expect(groupWeights(30, gap[0] - 200, true)[0]).toBeLessThan(atQuay);
  });

  it('never folds the surface over, even outside the breakwater', () => {
    // Walk a line along the wind direction: the order of points on the water surface remains unchanged after moving (Jacobian of the displacement field > 0), and the top of the wave will not roll over.
    const [dx, dz] = WIND_DIR;
    for (const [x0, z0] of [
      [31, 0],
      [600, 100],
    ] as const)
      for (let t = 0; t < 20; t += 1.3) {
        let last = -Infinity;
        for (let s = 0; s < 60; s += 0.05) {
          const x = x0 + dx * s,
            z = z0 + dz * s,
            d = surfaceAt(waves, x, z, t, opts),
            along = (x + d[0]) * dx + (z + d[2]) * dz;
          expect(along).toBeGreaterThan(last);
          last = along;
        }
      }
  });

  it('keeps the water the boat floats on within half a metre of sea level', () => {
    for (let t = 0; t < 120; t += 0.7)
      expect(Math.abs(surfaceAt(waves, 34, 20, t, opts)[1])).toBeLessThan(0.5);
  });

  it('has no swell on the riverbank', () => {
    expect(buildWaves(false).every((w) => w.group === 2)).toBe(true);
    expect(groupWeights(500, 0, false)).toEqual([0, 0, 1]);
  });
});

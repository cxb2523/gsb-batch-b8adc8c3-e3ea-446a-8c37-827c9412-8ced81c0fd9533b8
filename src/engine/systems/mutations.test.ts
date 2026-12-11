import { describe, expect, it } from 'vitest';
import {
  drawMutations,
  mutationKind,
  mutationMultiplier,
  parseMutations,
  runScore,
} from './mutations';

const seq = (seed: number) => {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) - 1) / 2147483646;
};

describe('mutations', () => {
  it('draws one or two warnings and at most one anomaly, no repeats', () => {
    for (let seed = 1; seed < 200; seed += 1) {
      const ids = drawMutations(seq(seed));
      const warnings = ids.filter((id) => mutationKind(id) === 'warning');
      const anomalies = ids.filter((id) => mutationKind(id) === 'anomaly');
      expect(warnings.length).toBeGreaterThanOrEqual(1);
      expect(warnings.length).toBeLessThanOrEqual(2);
      expect(anomalies.length).toBeLessThanOrEqual(1);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });

  it('draws the same cards for the same seed', () => {
    expect(drawMutations(seq(42))).toEqual(drawMutations(seq(42)));
  });

  it('parses the debug parameter, keeping limits', () => {
    expect(parseMutations('swarm,glass,bogus,swarm')).toEqual(['swarm', 'glass']);
    expect(parseMutations('swarm,patrol,downpour,glass,scarce')).toEqual([
      'swarm',
      'patrol',
      'glass',
    ]);
    expect(parseMutations('')).toEqual([]);
  });

  it('adds card bonuses to the multiplier and applies it to the score', () => {
    expect(mutationMultiplier([])).toBe(1);
    expect(mutationMultiplier(['swarm', 'glass'])).toBeCloseTo(1.6);
    expect(runScore(16, 0, 1)).toBe(3000);
    expect(runScore(8, 300, 1.5)).toBe(Math.round((1200 + 300) * 1.5));
    expect(runScore(0, 900, 1)).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import {
  TONE,
  mapSpreadToStrengths,
  meterBlend,
  meterRateForDirection,
  meterStep,
  toneSmooth01,
} from './tone-control';

describe('tone-control adaptive local exposure curve', () => {
  it('reproduces the shipped reference strengths at the reference spread', () => {
    const s = mapSpreadToStrengths(TONE.spreadRef);
    expect(s.highlight).toBeCloseTo(TONE.kHiRef, 6);
    expect(s.shadow).toBeCloseTo(TONE.kShRef, 6);
    expect(s.tFlat).toBeCloseTo(1, 6);
    expect(s.tWide).toBeCloseTo(0, 6);
  });

  it('weakens compression on flat scenes (no gray wash)', () => {
    const flat = mapSpreadToStrengths(0);
    expect(flat.highlight).toBeCloseTo(TONE.kHiFlat, 6);
    expect(flat.shadow).toBeCloseTo(TONE.kShFlat, 6);
    // k closer to 1 means less compression
    expect(flat.highlight).toBeGreaterThan(TONE.kHiRef);
    expect(flat.shadow).toBeGreaterThan(TONE.kShRef);
  });

  it('adds compression at the wide high-contrast port range and saturates', () => {
    const wide = mapSpreadToStrengths(TONE.spreadWide);
    expect(wide.highlight).toBeCloseTo(1 - (1 - TONE.kHiRef + TONE.hiBoost), 6);
    expect(wide.shadow).toBeCloseTo(1 - (1 - TONE.kShRef + TONE.shBoost), 6);
    const wider = mapSpreadToStrengths(12);
    expect(wider.highlight).toBe(wide.highlight);
    expect(wider.shadow).toBe(wide.shadow);
    // Stronger than the reference look.
    expect(wide.highlight).toBeLessThan(TONE.kHiRef);
    expect(wide.shadow).toBeLessThan(TONE.kShRef);
  });

  it('is monotonic: wider spread never weakens compression', () => {
    let prevHi = 1;
    let prevSh = 1;
    for (let s = 0; s <= 12; s += 0.25) {
      const cur = mapSpreadToStrengths(s);
      expect(cur.highlight).toBeLessThanOrEqual(prevHi + 1e-9);
      expect(cur.shadow).toBeLessThanOrEqual(prevSh + 1e-9);
      prevHi = cur.highlight;
      prevSh = cur.shadow;
    }
  });

  it('always stays inside the safety clamps and keeps detail semantics separate', () => {
    for (const s of [-5, 0, 1, 3, 4.5, 6, 8, 10, 99]) {
      const cur = mapSpreadToStrengths(s);
      expect(cur.highlight).toBeGreaterThanOrEqual(TONE.kHiFloor - 1e-9);
      expect(cur.highlight).toBeLessThanOrEqual(TONE.kHiCeil + 1e-9);
      expect(cur.shadow).toBeGreaterThanOrEqual(TONE.kShFloor - 1e-9);
      expect(cur.shadow).toBeLessThanOrEqual(TONE.kShCeil + 1e-9);
      expect(Number.isFinite(cur.highlight) && Number.isFinite(cur.shadow)).toBe(true);
    }
    expect(TONE.detail).toBe(1);
  });

  it('tolerates non-finite input by falling back to the reference spread', () => {
    const cur = mapSpreadToStrengths(Number.NaN);
    expect(cur.highlight).toBeCloseTo(TONE.kHiRef, 6);
    expect(cur.shadow).toBeCloseTo(TONE.kShRef, 6);
  });

  it('smoothstep is 0/1 at the guarded edges and Hermite in between', () => {
    expect(toneSmooth01(0, 1, 4.5)).toBe(0);
    expect(toneSmooth01(4.5, 1, 4.5)).toBe(1);
    expect(toneSmooth01(2.75, 1, 4.5)).toBeCloseTo(0.5, 6);
  });
});

describe('tone-control frame-rate-independent meter smoothing', () => {
  it('uses the fast brightening rate and slow darkening rate', () => {
    expect(meterRateForDirection(2, 1)).toBe(TONE.meterRateBright);
    expect(meterRateForDirection(0.5, 1)).toBe(TONE.meterRateDark);
    expect(meterRateForDirection(1, 1)).toBe(TONE.meterRateDark);
  });

  it('blend is the exponential weight and clamps long hitches', () => {
    expect(meterBlend(TONE.meterRateBright, 1 / 60)).toBeCloseTo(
      1 - Math.exp(-TONE.meterRateBright / 60),
      10,
    );
    expect(meterBlend(10, 0)).toBe(0);
    expect(meterBlend(10, 10)).toBeCloseTo(1 - Math.exp(-10 * TONE.dtClamp), 10);
    // A huge dt must not become an instant snap beyond the clamp.
    expect(meterBlend(10, 1000)).toBeCloseTo(1 - Math.exp(-10 * TONE.dtClamp), 10);
    expect(meterBlend(10, Number.NaN)).toBeCloseTo(1 - Math.exp(-10 / 60), 10);
  });

  it('meterStep converges toward the target without overshoot', () => {
    let v = 0;
    for (let i = 0; i < 120; i += 1) v = meterStep(v, 1, 1 / 60, TONE.meterRateBright);
    expect(v).toBeGreaterThan(0.999);
    expect(v).toBeLessThanOrEqual(1);
    const half = meterStep(0, 1, 0.1, TONE.meterRateBright);
    expect(half).toBeCloseTo(1 - Math.exp(-0.9), 6);
  });

  it('runs at the same wall-clock convergence at 30 and 120 Hz', () => {
    const run = (hz: number, seconds: number, rate: number) => {
      let v = 0;
      const steps = Math.round(hz * seconds);
      for (let i = 0; i < steps; i += 1) v = meterStep(v, 1, 1 / hz, rate);
      return v;
    };
    expect(run(30, 0.5, TONE.meterRateBright)).toBeCloseTo(run(120, 0.5, TONE.meterRateBright), 3);
  });
});

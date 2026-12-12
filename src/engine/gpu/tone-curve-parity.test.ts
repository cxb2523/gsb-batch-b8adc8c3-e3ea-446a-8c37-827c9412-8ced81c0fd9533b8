import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { TONE, mapSpreadToStrengths } from './tone-control';

/**
 * The adaptive curve exists twice by design:
 *  - tone-control.ts (unit-tested CPU oracle used by post.ts constants / QA)
 *  - wgsl/post/grade.wgsl (GPU mirror inside the assembled grade shader)
 *  - wgsl/post/adapt.wgsl (meter: spread statistic + dt-independent smoothing)
 *
 * These tests parse the WGSL literals and re-evaluate the shader formula in JS so
 * retuning one side without the other fails CI.
 */
const here = dirname(fileURLToPath(import.meta.url));
const gradeWgsl = readFileSync(join(here, 'wgsl/post/grade.wgsl'), 'utf8');
const adaptWgsl = readFileSync(join(here, 'wgsl/post/adapt.wgsl'), 'utf8');

const constNumber = (src: string, name: string): number => {
  const m = src.match(new RegExp(`const ${name} = ([0-9.]+);`));
  if (!m) throw new Error(`WGSL constant ${name} not found`);
  return Number(m[1]);
};

describe('grade.wgsl adaptive LE curve mirrors the TS oracle', () => {
  it('keeps every tuning constant in sync with TONE', () => {
    expect(constNumber(gradeWgsl, 'LE_SPREAD_FLAT')).toBe(TONE.spreadFlat);
    expect(constNumber(gradeWgsl, 'LE_SPREAD_REF')).toBe(TONE.spreadRef);
    expect(constNumber(gradeWgsl, 'LE_SPREAD_WIDE')).toBe(TONE.spreadWide);
    expect(constNumber(gradeWgsl, 'LE_SPREAD_MAX')).toBe(TONE.spreadMax);
    expect(constNumber(gradeWgsl, 'LE_K_HI_FLAT')).toBe(TONE.kHiFlat);
    expect(constNumber(gradeWgsl, 'LE_K_SH_FLAT')).toBe(TONE.kShFlat);
    expect(constNumber(gradeWgsl, 'LE_HI_BOOST')).toBe(TONE.hiBoost);
    expect(constNumber(gradeWgsl, 'LE_SH_BOOST')).toBe(TONE.shBoost);
    expect(constNumber(gradeWgsl, 'LE_K_HI_FLOOR')).toBe(TONE.kHiFloor);
    expect(constNumber(gradeWgsl, 'LE_K_HI_CEIL')).toBe(TONE.kHiCeil);
    expect(constNumber(gradeWgsl, 'LE_K_SH_FLOOR')).toBe(TONE.kShFloor);
    expect(constNumber(gradeWgsl, 'LE_K_SH_CEIL')).toBe(TONE.kShCeil);
  });

  it('evaluates the same strengths as mapSpreadToStrengths across the range', () => {
    // Transcription of leStrengths() in grade.wgsl; pu.a.y/z are TONE.kHiRef/kShRef
    // because post.ts passes them as the grade per-pass params.
    const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
    const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));
    const leSmooth01 = (x: number): number => {
      const t = clamp01(x);
      return t * t * (3 - 2 * t);
    };
    const wgslStrengths = (spreadArg: number): { highlight: number; shadow: number } => {
      const spread = clamp(spreadArg, 0, TONE.spreadMax);
      const tFlat = leSmooth01((spread - TONE.spreadFlat) / (TONE.spreadRef - TONE.spreadFlat));
      const tWide = clamp01((spread - TONE.spreadRef) / (TONE.spreadWide - TONE.spreadRef));
      const cHi =
        1 - TONE.kHiFlat + (1 - TONE.kHiRef - (1 - TONE.kHiFlat)) * tFlat + TONE.hiBoost * tWide;
      const cSh =
        1 - TONE.kShFlat + (1 - TONE.kShRef - (1 - TONE.kShFlat)) * tFlat + TONE.shBoost * tWide;
      return {
        highlight: clamp(1 - cHi, TONE.kHiFloor, TONE.kHiCeil),
        shadow: clamp(1 - cSh, TONE.kShFloor, TONE.kShCeil),
      };
    };
    for (const s of [0, 0.5, 1, 1.5, 2.75, 4.5, 5, 6, 7, 8, 9, 12]) {
      const ts = mapSpreadToStrengths(s);
      const gpu = wgslStrengths(s);
      expect(gpu.highlight).toBeCloseTo(ts.highlight, 6);
      expect(gpu.shadow).toBeCloseTo(ts.shadow, 6);
    }
  });

  it('uses the meter spread channel and keeps the detail multiplier on pu.a.w', () => {
    expect(gradeWgsl).toContain(
      'localExposure(col, vUv, log2(max(ad.r * expo, 1e-6)), log2(expo), ad.b)',
    );
    expect(gradeWgsl).toContain('let k = select(ks.y, ks.x, base > midLog);');
    expect(gradeWgsl).toContain('(l - base) * pu.a.w');
    // The old fixed-constant selection must be gone.
    expect(gradeWgsl).not.toContain('select(pu.a.z, pu.a.y, base > midLog)');
  });
});

describe('adapt.wgsl meter wiring matches the CPU timing contract', () => {
  it('computes a log2 spread from the metering grid', () => {
    expect(adaptWgsl).toContain('log2(lc)');
    expect(adaptWgsl).toContain('var2');
    expect(adaptWgsl).toContain('2.2 * sqrt(var2)');
    expect(adaptWgsl).toContain('vec4f(a, v, sp, 1.0)');
  });

  it('uses frame-rate-independent exponential blending with the dt clamp and asymmetric rates', () => {
    expect(adaptWgsl).toContain('min(max(pu.a.w, 0.0), 0.25)');
    expect(adaptWgsl).toContain('select(pu.a.z, pu.a.x, avg > prev.r)');
    expect(adaptWgsl).toContain('1.0 - exp(-keyRate * sdt)');
    expect(adaptWgsl).toContain('1.0 - exp(-pu.a.y * sdt)');
    // post.ts must feed the four rates/dt in the documented pu.a order.
    const postTs = readFileSync(join(here, 'post.ts'), 'utf8');
    expect(postTs).toContain('[TONE.meterRateBright, TONE.visRate, TONE.meterRateDark, inp.dt]');
  });

  it('seeds the spread channel when the ping-pong texel is uninitialized', () => {
    expect(adaptWgsl).toContain('if (!(prev.b > 0.0) || prev.b > 12.0) { sp = spreadTarget; }');
  });
});

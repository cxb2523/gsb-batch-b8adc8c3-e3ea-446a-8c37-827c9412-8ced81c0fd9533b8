import { describe, expect, it } from 'vitest';
import { applyDailyParams, dailyDate, dailyLevel, dailySeed, isDailyDate } from './daily';

describe('daily run', () => {
  it('uses the UTC date', () => {
    expect(dailyDate(new Date('2026-11-24T23:30:00-08:00'))).toBe('2026-11-25');
    expect(dailyDate(new Date('2026-11-24T00:10:00Z'))).toBe('2026-11-24');
  });

  it('gives a stable positive seed per date and different ones on different days', () => {
    expect(dailySeed('2026-11-24')).toBe(dailySeed('2026-11-24'));
    expect(dailySeed('2026-11-24')).not.toBe(dailySeed('2026-11-25'));
    for (const d of ['2026-01-01', '2026-11-24', '2030-12-31']) {
      expect(dailySeed(d)).toBeGreaterThan(0);
      expect(dailySeed(d)).toBeLessThan(2 ** 31);
    }
  });

  it('picks a map from the list', () => {
    expect(['berth4', 'office']).toContain(dailyLevel('2026-11-24', ['berth4', 'office']));
    expect(dailyLevel('2026-11-24', [])).toBe('railyard');
  });

  it('rewrites params for a valid date and strips manual overrides', () => {
    const params: Record<string, string> = {
      daily: '2026-11-24',
      pressure: 'hot',
      mutations: 'glass',
      eseed: '1',
      level: 'x',
    };
    expect(applyDailyParams(params, ['berth4', 'office'], '2026-11-24')).toBe(true);
    expect(params).toEqual({
      daily: '2026-11-24',
      seed: String(dailySeed('2026-11-24')),
      level: dailyLevel('2026-11-24', ['berth4', 'office']),
    });
  });

  it('ignores a malformed date', () => {
    const params: Record<string, string> = { daily: 'tomorrow', seed: '7' };
    expect(applyDailyParams(params, ['berth4'])).toBe(false);
    expect(params).toEqual({ seed: '7' });
    expect(isDailyDate('2026-13-40')).toBe(false);
    expect(isDailyDate('2026-02-30', '2026-12-31')).toBe(false);
    expect(isDailyDate('2026-02-28', '2026-12-31')).toBe(true);
  });

  it('refuses a date after today', () => {
    const params: Record<string, string> = { daily: '2026-11-25' };
    expect(applyDailyParams(params, ['berth4'], '2026-11-24')).toBe(false);
    expect(isDailyDate('2026-11-24', '2026-11-24')).toBe(true);
  });
});

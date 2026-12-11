import { describe, expect, it } from 'vitest';
import { DIRECTOR, holdSpawns, initialDirector, stepDirector } from './director';

const quiet = { damage: 0, kills: 0, engagedNear: 0 };

describe('director', () => {
  it('rises with damage and falls back when quiet', () => {
    let s = stepDirector(initialDirector(), { ...quiet, damage: 30 }, 0.016).state;
    expect(s.tension).toBeCloseTo(0.5, 1);
    for (let i = 0; i < 60 * 5; i += 1) s = stepDirector(s, quiet, 1 / 60).state;
    expect(s.tension).toBeLessThan(0.5);
    expect(s.phase).toBe('build');
  });

  it('peaks once, then relaxes and holds spawns, then builds again', () => {
    const hit = stepDirector(initialDirector(), { ...quiet, damage: 60 }, 0.016);
    expect(hit.peaked).toBe(true);
    let s = hit.state;
    expect(s.phase).toBe('peak');
    expect(holdSpawns(s)).toBe(false);
    let peaks = 0;
    for (let t = 0; t < DIRECTOR.peakSec + 0.1; t += 0.1) {
      const r = stepDirector(s, quiet, 0.1);
      s = r.state;
      peaks += r.peaked ? 1 : 0;
    }
    expect(peaks).toBe(0);
    expect(s.phase).toBe('relax');
    expect(holdSpawns(s)).toBe(true);
    for (let t = 0; t < DIRECTOR.relaxMaxSec + 0.2; t += 0.1) s = stepDirector(s, quiet, 0.1).state;
    expect(s.phase).toBe('build');
  });

  it('does not leave relax before the minimum even when calm', () => {
    let s = { tension: 0, phase: 'relax' as const, phaseT: 0 };
    for (let t = 0; t < DIRECTOR.relaxMinSec - 1; t += 0.1)
      s = stepDirector(s, quiet, 0.1).state as typeof s;
    expect(s.phase).toBe('relax');
  });

  it('builds tension from engaged enemies over time, capped per enemy count', () => {
    let a = initialDirector(),
      b = initialDirector();
    for (let i = 0; i < 20; i += 1) {
      a = stepDirector(a, { ...quiet, engagedNear: 4 }, 0.5).state;
      b = stepDirector(b, { ...quiet, engagedNear: 12 }, 0.5).state;
    }
    expect(a.tension).toBeGreaterThan(0.2);
    expect(b.tension).toBeCloseTo(a.tension, 5);
  });

  it('does not peak again right after relaxing under constant contact', () => {
    let s = stepDirector(initialDirector(), { ...quiet, damage: 60 }, 0.016).state;
    let peaks = 0;
    for (let t = 0; t < 40; t += 0.1) {
      const r = stepDirector(s, { damage: 0, kills: 0, engagedNear: 4 }, 0.1);
      s = r.state;
      peaks += r.peaked ? 1 : 0;
    }
    // After the first peak, 40 s surrounded by 4 enemies: at most one more peak, not every ~22 s
    expect(peaks).toBeLessThanOrEqual(1);
  });
});

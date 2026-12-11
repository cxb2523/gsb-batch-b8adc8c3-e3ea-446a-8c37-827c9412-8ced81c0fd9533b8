import { describe, expect, it } from 'vitest';
import { gradeRun, type RunSummary } from './grading';

const base: RunSummary = {
  time: 200,
  quietRelays: 3,
  relays: 3,
  accuracy: 0.5,
  damage: 30,
  retries: 0,
};

describe('gradeRun', () => {
  it('grades each dimension', () => {
    expect(gradeRun(base)).toEqual({ time: 3, stealth: 4, accuracy: 3, damage: 3, overall: 3 });
    expect(gradeRun({ ...base, time: 170, accuracy: 0.7, damage: 0 }).overall).toBe(4);
    expect(gradeRun({ ...base, time: 600, quietRelays: 0, accuracy: 0.1, damage: 300 })).toEqual({
      time: 0,
      stealth: 1,
      accuracy: 0,
      damage: 0,
      overall: 0,
    });
  });

  it('gives S for damage only when untouched', () => {
    expect(gradeRun({ ...base, damage: 0 }).damage).toBe(4);
    expect(gradeRun({ ...base, damage: 1 }).damage).toBe(3);
  });

  it('treats a run with no shots as a middle accuracy grade', () => {
    expect(gradeRun({ ...base, accuracy: null }).accuracy).toBe(2);
  });

  it('caps the overall grade at A after a death', () => {
    const perfect = { ...base, time: 100, accuracy: 0.9, damage: 0 };
    expect(gradeRun(perfect).overall).toBe(4);
    expect(gradeRun({ ...perfect, retries: 1 }).overall).toBe(3);
  });

  it('counts quiet relays as a share', () => {
    expect(gradeRun({ ...base, quietRelays: 2 }).stealth).toBe(3);
    expect(gradeRun({ ...base, quietRelays: 1 }).stealth).toBe(2);
  });
});

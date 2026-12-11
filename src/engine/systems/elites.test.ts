import { describe, expect, it } from 'vitest';
import { affixesFor, eliteChance, rollElite } from './elites';

describe('elites', () => {
  it('raises the chance with pressure and relays cut', () => {
    expect(eliteChance('calm', 0)).toBeCloseTo(0.05);
    expect(eliteChance('standard', 0)).toBeCloseTo(0.1);
    expect(eliteChance('hot', 2)).toBeCloseTo(0.28);
  });

  it('rolls nothing above the chance and an allowed affix below it', () => {
    expect(rollElite('lurcher', 0.1, () => 0.5)).toBe(null);
    const seq = [0.05, 0.99];
    expect(rollElite('lurcher', 0.1, () => seq.shift() ?? 0)).toBe('volatile');
    const spotter = [0.01, 0.99];
    expect(rollElite('spotter', 0.1, () => spotter.shift() ?? 0)).toBe('swift');
    expect(rollElite('drone', 1, () => 0)).toBe(null);
  });

  it('never gives spotters the volatile affix', () => {
    expect(affixesFor('spotter')).not.toContain('volatile');
    expect(affixesFor('lurcher')).toContain('volatile');
  });
});

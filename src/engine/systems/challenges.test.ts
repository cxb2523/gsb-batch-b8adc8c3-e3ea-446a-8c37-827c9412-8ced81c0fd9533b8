import { describe, expect, it } from 'vitest';
import {
  CHALLENGES,
  evaluateChallenges,
  parseChallengeState,
  unlockedLoadout,
  type RunFacts,
} from './challenges';

const facts: RunFacts = {
  level: 'berth4',
  pressure: 'standard',
  daily: false,
  time: 300,
  retries: 0,
  grades: { time: 2, stealth: 1, accuracy: 2, damage: 2, overall: 2 },
  score: 2000,
  mutations: [],
  shots: 40,
  hits: 12,
  autoShots: 40,
  kills: 8,
  meleeKills: 0,
  damage: 60,
  quietRelays: 0,
  relays: 3,
  pickups: 1,
  spotterTriple: false,
};

describe('challenges', () => {
  it('has 25 challenges with unique ids', () => {
    expect(CHALLENGES).toHaveLength(25);
    expect(new Set(CHALLENGES.map((c) => c.id)).size).toBe(25);
  });

  it('completes only what the run earned, and never twice', () => {
    expect(evaluateChallenges(facts, [])).toEqual(['first_clear', 'clear_berth4']);
    expect(evaluateChallenges(facts, ['first_clear'])).toEqual(['clear_berth4']);
  });

  it('recognises style challenges', () => {
    const quiet = {
      ...facts,
      shots: 0,
      hits: 0,
      autoShots: 0,
      meleeKills: 5,
      damage: 0,
      quietRelays: 3,
      pickups: 0,
      time: 170,
    };
    const ids = evaluateChallenges(quiet, []);
    for (const id of [
      'quiet_one',
      'quiet_all',
      'melee_only',
      'melee_kill',
      'melee_five',
      'untouched',
      'speed_270',
      'speed_180',
      'no_pickups',
    ])
      expect(ids).toContain(id);
    expect(ids).not.toContain('semi_only');
    expect(evaluateChallenges({ ...facts, autoShots: 0 }, [])).toContain('semi_only');
    expect(evaluateChallenges({ ...facts, shots: 20, hits: 12 }, [])).toContain('sharpshooter');
    expect(evaluateChallenges({ ...facts, mutations: ['swarm', 'patrol', 'glass'] }, [])).toEqual(
      expect.arrayContaining(['mutation_clear', 'three_cards', 'glass_clear']),
    );
  });

  it('unlocks gear and mods at 3, 5, 8, 10, 12 and 15', () => {
    expect(unlockedLoadout(2)).toEqual([]);
    expect(unlockedLoadout(5)).toEqual(['suppressor', 'extra_mag']);
    expect(unlockedLoadout(15)).toEqual([
      'suppressor',
      'extra_mag',
      'ap_rounds',
      'med_pouch',
      'launcher',
      'steady_grip',
    ]);
  });

  it('cleans stored state: unknown ids and gear that is not unlocked', () => {
    const raw = JSON.stringify({
      done: ['first_clear', 'bogus', 'first_clear'],
      equipped: ['suppressor', 'nope'],
    });
    expect(parseChallengeState(raw)).toEqual({ done: ['first_clear'], equipped: [] });
    expect(parseChallengeState('{bad')).toEqual({ done: [], equipped: [] });
  });
});

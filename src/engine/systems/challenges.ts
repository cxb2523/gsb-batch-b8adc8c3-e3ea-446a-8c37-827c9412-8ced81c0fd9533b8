/**
 * Advant Funding Challenge: Checking a single game (extract success) against this bureau and recording localStorage.
 * The number of completed cases reached 3 / 5 / 8 / 10 / 12 / 12 / 15 times unlocking equipment and rifle modifications and loaded into challenge panels (not effective in one station per day).
 * The rules/47 and induce locks are pure functions, which facilitate the task test; the situation in this instance is collected by run-facts.ts.
 */
import type { RunGrades } from './grading';

/** The situation at the end of the first round. */
export type RunFacts = {
  level: string;
  pressure: string;
  daily: boolean;
  time: number;
  retries: number;
  grades: RunGrades;
  score: number;
  mutations: readonly string[];
  shots: number;
  hits: number;
  /** Number of bullets fired in full-automatic mode. */
  autoShots: number;
  kills: number;
  meleeKills: number;
  damage: number;
  quietRelays: number;
  relays: number;
  pickups: number;
  /** There's no 5s inside this station to kill three Spotters alone. */
  spotterTriple: boolean;
};

export type ChallengeId =
  | 'first_clear'
  | 'clear_berth4'
  | 'clear_office'
  | 'clear_railyard'
  | 'quiet_one'
  | 'quiet_all'
  | 'semi_only'
  | 'melee_only'
  | 'spotter_triple'
  | 'melee_kill'
  | 'melee_five'
  | 'untouched'
  | 'sharpshooter'
  | 'speed_270'
  | 'speed_180'
  | 'no_pickups'
  | 'grade_a'
  | 'grade_s'
  | 'hot_clear'
  | 'mutation_clear'
  | 'three_cards'
  | 'glass_clear'
  | 'daily_clear'
  | 'kills_25'
  | 'score_4000';

export const CHALLENGES: ReadonlyArray<{ id: ChallengeId; check: (f: RunFacts) => boolean }> = [
  { id: 'first_clear', check: () => true },
  { id: 'clear_berth4', check: (f) => f.level === 'berth4' },
  { id: 'clear_office', check: (f) => f.level === 'office' },
  { id: 'clear_railyard', check: (f) => f.level === 'railyard' },
  { id: 'quiet_one', check: (f) => f.quietRelays >= 1 },
  { id: 'quiet_all', check: (f) => f.relays > 0 && f.quietRelays >= f.relays },
  { id: 'semi_only', check: (f) => f.shots > 0 && f.autoShots === 0 },
  { id: 'melee_only', check: (f) => f.shots === 0 },
  { id: 'spotter_triple', check: (f) => f.spotterTriple },
  { id: 'melee_kill', check: (f) => f.meleeKills >= 1 },
  { id: 'melee_five', check: (f) => f.meleeKills >= 5 },
  { id: 'untouched', check: (f) => f.damage <= 0 },
  { id: 'sharpshooter', check: (f) => f.shots >= 20 && f.hits / f.shots >= 0.6 },
  { id: 'speed_270', check: (f) => f.time < 270 },
  { id: 'speed_180', check: (f) => f.time < 180 },
  { id: 'no_pickups', check: (f) => f.pickups === 0 },
  { id: 'grade_a', check: (f) => f.grades.overall >= 3 },
  { id: 'grade_s', check: (f) => f.grades.overall >= 4 },
  { id: 'hot_clear', check: (f) => f.pressure === 'hot' },
  { id: 'mutation_clear', check: (f) => f.mutations.length >= 1 },
  { id: 'three_cards', check: (f) => f.mutations.length >= 3 },
  { id: 'glass_clear', check: (f) => f.mutations.includes('glass') },
  { id: 'daily_clear', check: (f) => f.daily },
  { id: 'kills_25', check: (f) => f.kills >= 25 },
  { id: 'score_4000', check: (f) => f.score >= 4000 },
];

export type LoadoutId =
  | 'suppressor'
  | 'extra_mag'
  | 'ap_rounds'
  | 'med_pouch'
  | 'launcher'
  | 'steady_grip';

/** The start-up equipment and reconciliation locks in the number of challenges it has to complete. */
export const LOADOUT: ReadonlyArray<{ id: LoadoutId; need: number }> = [
  // Suppressor: Gunshots no longer draw far-off enemies.
  { id: 'suppressor', need: 3 },
  // Additional cartridge: start up
  { id: 'extra_mag', need: 5 },
  // AP round: Armoured elite fully injured
  { id: 'ap_rounds', need: 8 },
  // First aid kit: life cap +20
  { id: 'med_pouch', need: 10 },
  // Moratorium: G key launch, 3 rounds per round
  { id: 'launcher', need: 12 },
  // Stable grips: bullets spread - 15%
  { id: 'steady_grip', need: 15 },
];

export type ChallengeState = { done: ChallengeId[]; equipped: LoadoutId[] };

export const CHALLENGES_KEY = 'cordon.challenges.v1';

/** New challenges (not counting in terms of previous ones). */
export const evaluateChallenges = (facts: RunFacts, done: readonly ChallengeId[]): ChallengeId[] =>
  CHALLENGES.filter((c) => !done.includes(c.id) && c.check(facts)).map((c) => c.id);

export const unlockedLoadout = (doneCount: number): LoadoutId[] =>
  LOADOUT.filter((l) => doneCount >= l.need).map((l) => l.id);

const challengeIds = new Set<string>(CHALLENGES.map((c) => c.id));
const loadoutIds = new Set<string>(LOADOUT.map((l) => l.id));

/** Crimes against humanity and humanity */
export const parseChallengeState = (raw: string | null): ChallengeState => {
  try {
    const parsed = raw ? (JSON.parse(raw) as Partial<Record<keyof ChallengeState, unknown>>) : null;
    const done = Array.isArray(parsed?.done)
      ? [
          ...new Set(
            parsed.done.filter(
              (id): id is ChallengeId => typeof id === 'string' && challengeIds.has(id),
            ),
          ),
        ]
      : [];
    const unlocked = new Set(unlockedLoadout(done.length));
    const equipped = Array.isArray(parsed?.equipped)
      ? [
          ...new Set(
            parsed.equipped.filter(
              (id): id is LoadoutId =>
                typeof id === 'string' && loadoutIds.has(id) && unlocked.has(id as LoadoutId),
            ),
          ),
        ]
      : [];
    return { done, equipped };
  } catch {
    return { done: [], equipped: [] };
  }
};

export const loadChallengeState = (): ChallengeState => {
  try {
    return parseChallengeState(localStorage.getItem(CHALLENGES_KEY));
  } catch {
    return { done: [], equipped: [] };
  }
};

export const saveChallengeState = (state: ChallengeState): void => {
  try {
    localStorage.setItem(CHALLENGES_KEY, JSON.stringify(state));
  } catch {
    // I can't save it.
  }
};

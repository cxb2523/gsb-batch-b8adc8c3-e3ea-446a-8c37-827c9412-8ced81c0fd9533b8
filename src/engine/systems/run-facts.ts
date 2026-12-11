/**
 * Per-run facts for challenges that are not tracked elsewhere: shots (incl. full-auto), kills, melee kills
 * (melee hit that killed), pickups, and whether three spotters died within 5 s. game.ts resets each run; snapshot at extract for challenges.ts.
 */
import { GameEvents } from '../core/events';

/** Spotter kills within this many seconds count toward the triple. */
const SPOTTER_WINDOW_SEC = 5,
  SPOTTER_COUNT = 3;

export type RunFactCounts = {
  shots: number;
  autoShots: number;
  kills: number;
  meleeKills: number;
  pickups: number;
  spotterTriple: boolean;
};

export const createRunFacts = (
  events: { on(event: string, fn: (payload?: unknown) => void): void },
  /** Run time in seconds; advances only while playing. */
  now: () => number,
  /** Current fire mode. */
  fireMode: () => string | undefined,
) => {
  let counts: RunFactCounts = {
    shots: 0,
    autoShots: 0,
    kills: 0,
    meleeKills: 0,
    pickups: 0,
    spotterTriple: false,
  };
  let spotterKills: number[] = [];
  events.on(GameEvents.WeaponFire, (): void => {
    counts = {
      ...counts,
      shots: counts.shots + 1,
      autoShots: counts.autoShots + (fireMode() === 'semi' ? 0 : 1),
    };
  });
  // Melee kill: melee hit that killed (PlayerHitEnemy with melee from combat.playerMelee)
  events.on(GameEvents.PlayerHitEnemy, (payload): void => {
    const hit = payload as { melee?: boolean; killed?: boolean } | undefined;
    if (hit?.melee && hit.killed) counts = { ...counts, meleeKills: counts.meleeKills + 1 };
  });
  events.on(GameEvents.EnemyKilled, (payload): void => {
    const t = now();
    const type = payload as { enemy?: { type?: string }; type?: string } | undefined;
    const kind = type?.enemy?.type ?? type?.type;
    if (kind === 'spotter')
      spotterKills = [...spotterKills.filter((k) => t - k < SPOTTER_WINDOW_SEC), t];
    counts = {
      ...counts,
      kills: counts.kills + 1,
      spotterTriple: counts.spotterTriple || spotterKills.length >= SPOTTER_COUNT,
    };
  });
  events.on(GameEvents.Pickup, (): void => {
    counts = { ...counts, pickups: counts.pickups + 1 };
  });
  return {
    reset(): void {
      counts = {
        shots: 0,
        autoShots: 0,
        kills: 0,
        meleeKills: 0,
        pickups: 0,
        spotterTriple: false,
      };
      spotterKills = [];
    },
    snapshot(): RunFactCounts {
      return { ...counts };
    },
  };
};

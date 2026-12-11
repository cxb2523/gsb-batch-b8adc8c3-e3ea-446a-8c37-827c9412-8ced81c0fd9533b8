/**
 * Daily run: UTC date fixes seed, map, and mutation draw so everyone gets the same run that day.
 * Pure functions for unit tests; boot.ts rewrites URL params, game.ts draws cards and records scores.
 */

/** UTC calendar date YYYY-MM-DD; same instant worldwide is the same day. */
export const dailyDate = (now: Date): string => now.toISOString().slice(0, 10);

/**
 * Valid daily date: must exist (2026-02-30 is inconsistent across browsers — rejected) and not after today (no future dailies).
 */
export const isDailyDate = (
  value: unknown,
  today: string = dailyDate(new Date()),
): value is string => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const time = Date.parse(`${value}T00:00:00Z`);
  return (
    !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === value && value <= today
  );
};

/**
 * Daily map rotation: only append after launch — reordering changes past dates and invalidates recorded scores.
 * (2026-11-24 story order change happened before daily shipped, so the list was updated in place.)
 */
export const DAILY_LEVELS = ['railyard', 'office', 'berth4'] as const;

/** FNV-1a hash of the date in 1…2^31−1 (boot seed must be a non-zero positive int). */
export const dailySeed = (date: string): number => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < date.length; i += 1) {
    hash ^= date.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return (hash % 2147483646) + 1;
};

/** Manual params ignored on daily (they would desync players); cleared when entering daily from the title screen too. */
export const DAILY_STRIPPED = ['pressure', 'mood', 'relayJitter', 'mutations', 'eseed'] as const;

/** Which level this date plays: seed cycles through the level list. */
export const dailyLevel = (date: string, levelIds: readonly string[]): string =>
  levelIds[dailySeed(date) % Math.max(1, levelIds.length)] ?? levelIds[0] ?? 'railyard';

/**
 * When `?daily=YYYY-MM-DD`, rewrite params: seed and map from the date; strip pressure, mood, relay jitter, mutations, etc.
 * so the same day stays in sync. Returns whether daily mode is active.
 */
export const applyDailyParams = (
  params: Record<string, string>,
  levelIds: readonly string[] = DAILY_LEVELS,
  today: string = dailyDate(new Date()),
): boolean => {
  const date = params['daily'];
  if (!isDailyDate(date, today)) {
    delete params['daily'];
    return false;
  }
  for (const key of DAILY_STRIPPED) delete params[key];
  params['seed'] = String(dailySeed(date));
  params['level'] = dailyLevel(date, levelIds);
  return true;
};

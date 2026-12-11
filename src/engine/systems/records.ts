/**
 * Personal bests: fastest time and highest grade per map and pressure tier in localStorage.
 * Pure logic except the two localStorage helpers; unit-testable.
 */

/** bestScore was added later (mutation score); missing on old entries reads as 0. */
export type RecordEntry = { bestTime: number; bestTier: number; bestScore: number; runs: number };
export type RecordBook = Record<string, RecordEntry>;
export type RunResult = { time: number; tier: number; score: number };
export type RecordOutcome = {
  /** Entry after recording this run. */
  entry: RecordEntry;
  /** Previous entry; null on first clear. */
  prev: RecordEntry | null;
  newTime: boolean;
  newTier: boolean;
  newScore: boolean;
};

/** v2: grades use grading.ts D–S (0–4); not mixed with v1’s 0–5 scale. */
export const RECORDS_KEY = 'cordon.records.v2';
/** Top letter grade (grading.ts S). */
export const MAX_TIER = 4;

/** One entry per map and pressure tier. */
export const recordKey = (levelId: string, pressure: string): string => `${levelId}:${pressure}`;

const isEntry = (value: unknown): value is RecordEntry => {
  const v = value as Partial<RecordEntry> | null;
  return (
    !!v &&
    Number.isFinite(v.bestTime) &&
    (v.bestTime ?? -1) > 0 &&
    Number.isInteger(v.bestTier) &&
    (v.bestTier ?? -1) >= 0 &&
    (v.bestTier ?? 99) <= MAX_TIER &&
    Number.isInteger(v.runs) &&
    (v.runs ?? -1) >= 0
  );
};

/** Sanitize parsed save: drop malformed entries. */
export const parseRecordBook = (raw: string | null): RecordBook => {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: RecordBook = {};
    for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
      if (isEntry(value)) {
        const score = (value as { bestScore?: unknown }).bestScore;
        out[key] = {
          ...value,
          bestScore: Number.isFinite(score) && (score as number) >= 0 ? (score as number) : 0,
        };
      }
    }
    return out;
  } catch {
    return {};
  }
};

/** Record a run: new records for faster time, higher tier, or higher score independently; first clear always counts. */
export const applyRun = (
  book: RecordBook,
  key: string,
  run: RunResult,
): { book: RecordBook; outcome: RecordOutcome } => {
  const prev = book[key] ?? null;
  const newTime = !prev || run.time < prev.bestTime;
  const newTier = !prev || run.tier > prev.bestTier;
  const newScore = !prev || run.score > prev.bestScore;
  const entry: RecordEntry = {
    bestTime: newTime ? run.time : (prev?.bestTime ?? run.time),
    bestTier: newTier ? run.tier : (prev?.bestTier ?? run.tier),
    bestScore: newScore ? run.score : (prev?.bestScore ?? run.score),
    runs: (prev?.runs ?? 0) + 1,
  };
  return { book: { ...book, [key]: entry }, outcome: { entry, prev, newTime, newTier, newScore } };
};

/** Load, apply, save; still returns comparison if storage fails. */
export const recordRun = (key: string, run: RunResult): RecordOutcome => {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(RECORDS_KEY);
  } catch {
    // Unreadable storage — treat as empty
  }
  const { book, outcome } = applyRun(parseRecordBook(raw), key, run);
  try {
    localStorage.setItem(RECORDS_KEY, JSON.stringify(book));
  } catch {
    // Save failure only affects next session
  }
  return outcome;
};

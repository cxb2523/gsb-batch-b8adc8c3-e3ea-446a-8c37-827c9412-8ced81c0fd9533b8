/**
 * Multi-axis grades: time, stealth, accuracy, damage taken (D C B A S each), then an overall grade.
 * Pure functions for unit tests; thresholds in docs/design-notes.md.
 */

/** 0 = D … 4 = S. */
export type Grade = 0 | 1 | 2 | 3 | 4;
export const GRADE_LETTERS = ['D', 'C', 'B', 'A', 'S'] as const;
export const MAX_GRADE: Grade = 4;

export type RunSummary = {
  /** Last attempt time, seconds. */
  time: number;
  /** Relays cut without raising an alert. */
  quietRelays: number;
  relays: number;
  /** Hit rate 0–1; null if no shots fired. */
  accuracy: number | null;
  /** Total damage taken on the last attempt. */
  damage: number;
  /** Death retry count. */
  retries: number;
};

export type RunGrades = {
  time: Grade;
  stealth: Grade;
  accuracy: Grade;
  damage: Grade;
  overall: Grade;
};

/** Lower value is better: thresholds are upper bounds from S down to C; below all is D. */
const lowerIsBetter = (
  value: number,
  thresholds: readonly [number, number, number, number],
): Grade => {
  const index = thresholds.findIndex((limit) => value < limit);
  return (index < 0 ? 0 : 4 - index) as Grade;
};

export const gradeRun = (run: RunSummary): RunGrades => {
  const time = lowerIsBetter(run.time, [180, 270, 400, 550]);
  const stealth = ((): Grade => {
    if (run.relays <= 0) return 2;
    const share = run.quietRelays / run.relays;
    return share >= 1 ? 4 : share >= 2 / 3 ? 3 : share >= 1 / 3 ? 2 : 1;
  })();
  // No shots fired (melee-only) is neutral
  const accuracy: Grade =
    run.accuracy === null
      ? 2
      : run.accuracy >= 0.6
        ? 4
        : run.accuracy >= 0.45
          ? 3
          : run.accuracy >= 0.3
            ? 2
            : run.accuracy >= 0.15
              ? 1
              : 0;
  // S only with zero damage; any HP lost caps at A
  const damage: Grade =
    run.damage <= 0 ? 4 : run.damage < 50 ? 3 : run.damage < 120 ? 2 : run.damage < 250 ? 1 : 0;
  const mean = (time + stealth + accuracy + damage) / 4;
  let overall: Grade = mean >= 3.5 ? 4 : mean >= 2.75 ? 3 : mean >= 2 ? 2 : mean >= 1.25 ? 1 : 0;
  // Top tier requires zero deaths
  if (run.retries > 0 && overall > 3) overall = 3;
  return { time, stealth, accuracy, damage, overall };
};

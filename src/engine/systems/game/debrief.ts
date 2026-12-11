import { translate } from '../../../i18n';
import { GRADE_LETTERS, type RunGrades } from '../grading';
import type { MutationId } from '../mutations';
import type { RecordOutcome } from '../records';

export function mutationNames(ids: readonly MutationId[]): string {
  return ids.map((id) => translate(`ui.mut.${id}` as const)).join(' · ');
}

export function scoreInfo(debrief: { score: number; multiplier: number; mutations: MutationId[] }) {
  return {
    score: debrief.score,
    multiplier: debrief.multiplier,
    cards: mutationNames(debrief.mutations),
  };
}

export function gradeLetters(grades: RunGrades) {
  return {
    time: GRADE_LETTERS[grades.time],
    stealth: GRADE_LETTERS[grades.stealth],
    accuracy: GRADE_LETTERS[grades.accuracy],
    damage: GRADE_LETTERS[grades.damage],
  };
}

export function ratingLabel(grade: number): string {
  const word =
    [
      translate('ui.ratingLoud'),
      translate('ui.ratingSteady'),
      translate('ui.ratingClean'),
      translate('ui.ratingSharp'),
      translate('ui.ratingSurgical'),
    ][grade] ?? translate('ui.ratingClean');
  return `${GRADE_LETTERS[grade as 0] ?? 'B'} · ${word}`;
}

export function bestInfo(record: RecordOutcome, pressure: string, dailyRun: string | null) {
  return {
    kicker: dailyRun
      ? `${translate('ui.records')} · ${translate('ui.daily')} ${dailyRun}`
      : `${translate('ui.records')} · ${translate(
          pressure === 'hot'
            ? 'ui.pressureHot'
            : pressure === 'calm'
              ? 'ui.pressureCalm'
              : 'ui.pressureStandard',
        )}`,
    time: record.entry.bestTime,
    rating: ratingLabel(record.entry.bestTier),
    score: record.entry.bestScore,
    newScore: record.prev !== null && record.newScore,
    // First clearance doesn't count as a "upload" record. It shows only results.
    newTime: record.prev !== null && record.newTime,
    newTier: record.prev !== null && record.newTier,
  };
}

export function debriefTakeaway(tier: number, retries: number): string {
  if (retries > 0) {
    return translate('ui.takeRetried', { n: retries });
  }
  if (tier >= 4) {
    return translate('ui.takeSurgical');
  }
  if (tier >= 2) {
    return translate('ui.takeSteady');
  }
  return translate('ui.takeLoud');
}

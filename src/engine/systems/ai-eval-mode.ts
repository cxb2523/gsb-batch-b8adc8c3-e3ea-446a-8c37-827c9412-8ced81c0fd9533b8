/**
 * AI eval bench mode (`?aieval=1`): director reinforcements off, scripted spawns only, for same-seed comparisons.
 * See docs/design-notes.md backlog and scripts/ai-eval.mjs.
 *
 */

export type AiEvalFocus = 'lurcher' | 'spotter';

/** Enabled only when URL has `aieval=1` (`aieval=0` is off). */
export const isAiEval = (params: Record<string, string | undefined> | null | undefined): boolean =>
  params?.['aieval'] === '1';

/** `aifocus=spotter` tests spotters; default lurcher (berth 9b main scene). */
export const aiEvalFocus = (
  params: Record<string, string | undefined> | null | undefined,
): AiEvalFocus => (params?.['aifocus'] === 'spotter' ? 'spotter' : 'lurcher');

/** Fixed patrol count at start (scripted player maintains count via KEEP). */
export const AI_EVAL_PATROL = 4 as const;

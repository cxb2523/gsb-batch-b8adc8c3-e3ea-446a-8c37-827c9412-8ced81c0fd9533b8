/**
 * Pure player locomotion intent — free of Three.js / DOM so polarity and
 * gate regressions can be unit-tested without booting the FPS loop.
 *
 * Same polarity convention as `weapon/intent.ts`:
 * - Positive holds stay positive (`sprintHeld`, `fireHeld`).
 * - Inhibit conditions negate inside the helper (`!fireHeld`), never as
 *   `!input.fire` at the call site (`guards.test.ts` checks that shape).
 */

export type SprintAttemptSample = {
  readonly enabled: boolean;
  readonly sprintHeld: boolean;
  readonly forward: number;
  readonly strafe: number;
  readonly crouching: boolean;
  /** ADS blend 0..1 — sprint only while nearly un-aimed. */
  readonly ads: number;
  readonly fireHeld: boolean;
};

/** True when the player may enter / keep a sprint attempt this frame. */
export const canAttemptSprint = (sample: SprintAttemptSample): boolean =>
  sample.enabled &&
  sample.sprintHeld &&
  sample.forward > 0.55 &&
  Math.abs(sample.strafe) < 0.6 &&
  !sample.crouching &&
  sample.ads < 0.35 &&
  !sample.fireHeld;

export type JumpBufferSample = {
  readonly enabled: boolean;
  readonly jumpPressed: boolean;
};

/**
 * Refresh or decay the coyote-style jump buffer.
 * Returns the next buffer value in seconds.
 */
export const nextJumpBuffer = (
  sample: JumpBufferSample,
  current: number,
  dt: number,
  bufferSeconds: number,
): number => {
  if (sample.enabled && sample.jumpPressed) {
    return bufferSeconds;
  }
  return Math.max(0, current - dt);
};

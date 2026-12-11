import { describe, expect, it } from 'vitest';

import { canAttemptSprint, nextJumpBuffer, type SprintAttemptSample } from './player-intent';

const base = (over: Partial<SprintAttemptSample> = {}): SprintAttemptSample => ({
  enabled: true,
  sprintHeld: true,
  forward: 1,
  strafe: 0,
  crouching: false,
  ads: 0,
  fireHeld: false,
  ...over,
});

describe('player sprint intent polarity', () => {
  it('allows sprint while moving forward unarmed', () => {
    expect(canAttemptSprint(base())).toBe(true);
  });

  it('blocks sprint while the trigger is held (not inverted idle)', () => {
    expect(canAttemptSprint(base({ fireHeld: true }))).toBe(false);
  });

  it('blocks sprint while ADS is blended in', () => {
    expect(canAttemptSprint(base({ ads: 0.5 }))).toBe(false);
  });

  it('blocks sprint while crouching or strafing hard', () => {
    expect(canAttemptSprint(base({ crouching: true }))).toBe(false);
    expect(canAttemptSprint(base({ strafe: 0.8 }))).toBe(false);
  });

  it('blocks sprint when controls are disabled', () => {
    expect(canAttemptSprint(base({ enabled: false }))).toBe(false);
  });
});

describe('jump buffer', () => {
  it('refreshes on jump press while enabled', () => {
    expect(nextJumpBuffer({ enabled: true, jumpPressed: true }, 0, 0.016, 0.12)).toBe(0.12);
  });

  it('decays when not pressed', () => {
    expect(nextJumpBuffer({ enabled: true, jumpPressed: false }, 0.1, 0.04, 0.12)).toBeCloseTo(
      0.06,
    );
  });

  it('ignores press while disabled', () => {
    expect(nextJumpBuffer({ enabled: false, jumpPressed: true }, 0.05, 0.02, 0.12)).toBeCloseTo(
      0.03,
    );
  });
});

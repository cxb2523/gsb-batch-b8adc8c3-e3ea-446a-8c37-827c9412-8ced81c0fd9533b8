import { describe, expect, it } from 'vitest';

import { wantInteract, wantPause, wantResume } from './game-intent';

describe('game-flow intent', () => {
  it('pauses only while playing', () => {
    expect(wantPause({ state: 'playing', pausePressed: true })).toBe(true);
    expect(wantPause({ state: 'playing', pausePressed: false })).toBe(false);
    expect(wantPause({ state: 'title', pausePressed: true })).toBe(false);
    expect(wantPause({ state: 'paused', pausePressed: true })).toBe(false);
  });

  it('resumes only from paused', () => {
    expect(wantResume({ state: 'paused', pausePressed: true })).toBe(true);
    expect(wantResume({ state: 'playing', pausePressed: true })).toBe(false);
  });

  it('interacts only with positive holds while playing', () => {
    expect(
      wantInteract({
        state: 'playing',
        interactHeld: true,
        inRange: true,
        facingOk: true,
        objectiveActive: true,
      }),
    ).toBe(true);
    expect(
      wantInteract({
        state: 'playing',
        interactHeld: false,
        inRange: true,
        facingOk: true,
        objectiveActive: true,
      }),
    ).toBe(false);
    expect(
      wantInteract({
        state: 'paused',
        interactHeld: true,
        inRange: true,
        facingOk: true,
        objectiveActive: true,
      }),
    ).toBe(false);
  });
});

/**
 * Pure game-flow intent — pause / resume / interact gates without DOM.
 * Same polarity convention as weapon/player intent helpers.
 */

export type GameFlowState =
  | 'title'
  | 'intro'
  | 'playing'
  | 'paused'
  | 'dead'
  | 'complete'
  | 'showcase'
  | string;

export type PauseIntentSample = {
  readonly state: GameFlowState;
  readonly pausePressed: boolean;
};

/** True when pause should open the pause menu this frame. */
export const wantPause = (sample: PauseIntentSample): boolean =>
  sample.state === 'playing' && sample.pausePressed;

export type ResumeIntentSample = {
  readonly state: GameFlowState;
  readonly pausePressed: boolean;
};

/** True when pause should leave the pause menu this frame. */
export const wantResume = (sample: ResumeIntentSample): boolean =>
  sample.state === 'paused' && sample.pausePressed;

export type InteractIntentSample = {
  readonly state: GameFlowState;
  readonly interactHeld: boolean;
  readonly inRange: boolean;
  readonly facingOk: boolean;
  readonly objectiveActive: boolean;
};

/** True while the player may advance a cut / interact objective. */
export const wantInteract = (sample: InteractIntentSample): boolean =>
  sample.state === 'playing' &&
  sample.interactHeld &&
  sample.inRange &&
  sample.facingOk &&
  sample.objectiveActive;

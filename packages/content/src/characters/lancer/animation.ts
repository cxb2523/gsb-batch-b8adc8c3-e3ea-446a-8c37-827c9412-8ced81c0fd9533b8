// Lancer's compact, deliberate movement gives its long spear thrust a
// clear windup without suggesting the slow, heavy commitment of Anchor.
import type { AnimationParams } from '../../animation/types.ts';

export const LANCER_ANIMATION: AnimationParams = {
  idleBreatheSpeed: 0.08,
  idleBreatheAmplitude: 0.025,

  runCycleSpeed: 0.85,
  runLimbSwing: 0.8,
  runBobAmplitude: 1.3,
  runLean: 0.12,

  windup: 0.8,
  swing: 1.3,
  attackTimingScale: 1.05,

  hitstunShake: 0.13,
};

/**
 * AI director (cf. Left 4 Dead): cycles tension through build → peak → relax.
 * Tension 0–1: damage, nearby engaging enemies, and kills raise it; otherwise it decays.
 * At 0.85 enter peak (thunder cue); after peak, relax: no new reinforcements for a breather.
 * Pure logic for unit tests; game.ts feeds per-frame input and uses holdSpawns for reinforcements.
 */

export type DirectorPhase = 'build' | 'peak' | 'relax';

export type DirectorInput = {
  /** Damage taken this frame. */
  damage: number;
  /** Kills this frame. */
  kills: number;
  /** Enemies in combat within 15 m. */
  engagedNear: number;
};

/** Tuning values in docs/design-notes.md. */
export const DIRECTOR = {
  /** Tension per damage point: 60 damage fills the bar. */
  perDamage: 1 / 60,
  perKill: 0.05,
  /** Tension per second per nearby engaged enemy, capped at 4 enemies. */
  // Surrounded-only takes 20+ s to peak; peak is mostly damage-driven
  perEngagedSec: 0.02,
  engagedCap: 4,
  /** Decay per second; faster during relax. */
  decay: 0.05,
  relaxDecay: 0.1,
  peakAt: 0.85,
  /** Peak duration, seconds. */
  peakSec: 4,
  /** Relax lasts at least/most this long; ends when tension ≤ relaxEnd after relaxMinSec. */
  relaxMinSec: 8,
  relaxMaxSec: 18,
  relaxEnd: 0.25,
  /** Max tension left when relax ends. */
  afterRelax: 0.5,
} as const;

export type DirectorState = { tension: number; phase: DirectorPhase; phaseT: number };

export const initialDirector = (): DirectorState => ({ tension: 0, phase: 'build', phaseT: 0 });

/** Advance one frame; returns new state and whether peak just started (thunder). */
export const stepDirector = (
  state: DirectorState,
  input: DirectorInput,
  dt: number,
): { state: DirectorState; peaked: boolean } => {
  // During relax, nearby combat does not add tension (otherwise relax never sticks and the next peak is instant)
  const engaged = state.phase === 'relax' ? 0 : Math.min(input.engagedNear, DIRECTOR.engagedCap);
  const rise =
    input.damage * DIRECTOR.perDamage +
    input.kills * DIRECTOR.perKill +
    engaged * DIRECTOR.perEngagedSec * dt;
  const decay = (state.phase === 'relax' ? DIRECTOR.relaxDecay : DIRECTOR.decay) * dt;
  const tension = Math.min(1, Math.max(0, state.tension + rise - decay));
  const phaseT = state.phaseT + dt;
  if (state.phase === 'build' && tension >= DIRECTOR.peakAt) {
    return { state: { tension, phase: 'peak', phaseT: 0 }, peaked: true };
  }
  if (state.phase === 'peak' && phaseT >= DIRECTOR.peakSec) {
    return { state: { tension, phase: 'relax', phaseT: 0 }, peaked: false };
  }
  if (
    state.phase === 'relax' &&
    (phaseT >= DIRECTOR.relaxMaxSec ||
      (phaseT >= DIRECTOR.relaxMinSec && tension <= DIRECTOR.relaxEnd))
  ) {
    // Returning to build caps tension at half — next peak must be earned again
    return {
      state: { tension: Math.min(tension, DIRECTOR.afterRelax), phase: 'build', phaseT: 0 },
      peaked: false,
    };
  }
  return { state: { tension, phase: state.phase, phaseT }, peaked: false };
};

/** No new reinforcements during relax. */
export const holdSpawns = (state: DirectorState): boolean => state.phase === 'relax';

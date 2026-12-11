/**
 * Staged reload checkpoint & shell-by-shell tube reload state machine.
 *
 * - Box-mag and pistol weapons persist reload checkpoints (`'none' | 'mag_out' | 'mag_in'`) when
 *   reloading is interrupted by weapon switch, sprint, or melee so resuming continues from the
 *   last completed mechanical step instead of replaying from scratch.
 * - Tube-fed shotguns iterate shell-by-shell (`enter → shell → pump? → exit`) and cleanly exit
 *   after the active shell seats if the player fires or aims down sights.
 */
import type { ReloadPlan } from './reload-anim';

/** Persistent reload progress for box-mag / pistol firearms. */
export type ReloadCheckpoint = 'none' | 'mag_out' | 'mag_in';

/** Compute which checkpoint has been reached at time `t` during a box/pistol reload. */
export function checkpointForTime(
  plan: ReloadPlan,
  t: number,
  empty: boolean,
  current: ReloadCheckpoint = 'none',
): ReloadCheckpoint {
  if (t >= plan.T) {
    return 'none';
  }
  if (empty && plan.cues.bolt !== undefined && t >= plan.cues.bolt) {
    return 'none';
  }
  if (t >= plan.cues.magin) {
    return empty ? 'mag_in' : 'none';
  }
  if (t >= plan.cues.magout) {
    return 'mag_out';
  }
  return current;
}

export interface StagedResume {
  /** Starting timestamp inside `plan` (seconds). */
  startTime: number;
  /** Cue flags already completed before `startTime` so audio/ammo do not re-trigger. */
  prefired: Record<string, number>;
}

/**
 * Resolve where a box/pistol reload should resume given a saved checkpoint.
 * - `'none'`: start from 0.
 * - `'mag_out'`: magazine is already out; resume from pouch fetch (`plan.fresh - 0.04`).
 * - `'mag_in'`: fresh magazine is already seated on an empty chamber; resume right before bolt/slide rack.
 */
export function resolveStagedResume(
  plan: ReloadPlan,
  checkpoint: ReloadCheckpoint,
  empty: boolean,
): StagedResume {
  if (checkpoint === 'none') {
    return { startTime: 0, prefired: {} };
  }
  const prefired: Record<string, number> = { magout: 1 };
  if (checkpoint === 'mag_out') {
    const startTime = Math.max(0, plan.fresh - 0.04);
    for (const cue of plan.camCues) {
      if (cue.t < startTime) prefired[`cam_${cue.id}`] = 1;
    }
    return { startTime, prefired };
  }
  // checkpoint === 'mag_in' (empty chamber still needs racking/slide release)
  prefired['fresh'] = 1;
  prefired['magin'] = 1;
  prefired['tap'] = 1;
  const rackStart =
    empty && plan.rack
      ? Math.max(plan.cues.tap + 0.04, plan.rack.grab - 0.14)
      : Math.max(plan.cues.tap + 0.02, plan.T - 0.25);
  for (const cue of plan.camCues) {
    if (cue.t < rackStart) prefired[`cam_${cue.id}`] = 1;
  }
  return { startTime: Math.min(rackStart, plan.T), prefired };
}

/** Phase of an iterative shell-by-shell tube shotgun reload. */
export type TubePhase = 'enter' | 'shell' | 'pump' | 'exit';

export interface TubeReloadState {
  phase: TubePhase;
  /** Elapsed time within the current phase (seconds). */
  phaseT: number;
  /** Whether the current shell in `'shell'` phase has already incremented ammo. */
  shellSeated: boolean;
  /** Whether the shotgun started empty and needs a pump cycle before exiting. */
  needsPump: boolean;
  /** Whether the player requested an interrupt (Fire / ADS) to exit right after this shell. */
  interrupt: boolean;
}

export const TUBE_TIMING = {
  enterSec: 0.24,
  shellSec: 0.44,
  shellSeatAt: 0.26,
  pumpSec: 0.36,
  pumpCueAt: 0.18,
  exitSec: 0.22,
} as const;

export interface TubeStepResult {
  done: boolean;
  /** True on the exact tick a shell is seated into the magazine tube. */
  seatedShell: boolean;
  /** True on the exact tick the chamber pump finishes on an empty reload. */
  pumpedChamber: boolean;
  /** Normalized pump travel 0..1 during `'pump'` phase. */
  pumpPull: number;
}

export function createTubeReload(wasEmpty: boolean): TubeReloadState {
  return {
    phase: 'enter',
    phaseT: 0,
    shellSeated: false,
    needsPump: wasEmpty,
    interrupt: false,
  };
}

/**
 * Advance a tube shotgun reload by `dt` seconds.
 * Returns events for the caller to update ammo, fire audio cues, and trigger camera impulses.
 */
export function stepTubeReload(
  state: TubeReloadState,
  dt: number,
  ammo: number,
  magSize: number,
  reserve: number,
): TubeStepResult {
  let seatedShell = false;
  let pumpedChamber = false;
  let pumpPull = 0;

  state.phaseT += dt;

  if (state.phase === 'enter') {
    if (state.phaseT >= TUBE_TIMING.enterSec) {
      state.phaseT -= TUBE_TIMING.enterSec;
      if (ammo < magSize && reserve > 0 && !state.interrupt) {
        state.phase = 'shell';
        state.shellSeated = false;
      } else if (state.needsPump && ammo > 0) {
        state.phase = 'pump';
      } else {
        state.phase = 'exit';
      }
    }
    return { done: false, seatedShell, pumpedChamber, pumpPull };
  }

  if (state.phase === 'shell') {
    if (!state.shellSeated && state.phaseT >= TUBE_TIMING.shellSeatAt) {
      state.shellSeated = true;
      seatedShell = true;
    }
    if (state.phaseT >= TUBE_TIMING.shellSec) {
      state.phaseT -= TUBE_TIMING.shellSec;
      const nextAmmo = ammo + (seatedShell ? 1 : 0);
      const nextReserve = reserve - (seatedShell ? 1 : 0);
      const wantAnother = !state.interrupt && nextAmmo < magSize && nextReserve > 0;
      if (wantAnother) {
        state.shellSeated = false;
      } else if (state.needsPump && nextAmmo > 0) {
        state.phase = 'pump';
      } else {
        state.phase = 'exit';
      }
    }
    return { done: false, seatedShell, pumpedChamber, pumpPull };
  }

  if (state.phase === 'pump') {
    const u = Math.min(1, state.phaseT / TUBE_TIMING.pumpSec);
    pumpPull = Math.sin(u * Math.PI);
    if (state.needsPump && state.phaseT >= TUBE_TIMING.pumpCueAt) {
      state.needsPump = false;
      pumpedChamber = true;
    }
    if (state.phaseT >= TUBE_TIMING.pumpSec) {
      state.phaseT -= TUBE_TIMING.pumpSec;
      state.phase = 'exit';
    }
    return { done: false, seatedShell, pumpedChamber, pumpPull };
  }

  // exit phase
  if (state.phaseT >= TUBE_TIMING.exitSec) {
    return { done: true, seatedShell, pumpedChamber, pumpPull: 0 };
  }
  return { done: false, seatedShell, pumpedChamber, pumpPull: 0 };
}

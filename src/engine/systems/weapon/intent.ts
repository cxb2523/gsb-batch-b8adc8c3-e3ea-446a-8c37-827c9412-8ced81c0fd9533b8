/**
 * Pure weapon control intent — kept free of Three.js / DOM so polarity
 * regressions can be unit-tested without booting the FPS loop.
 *
 * Polarity convention:
 * - Positive holds use the held flag as-is: `fire`, `ads`, `sprinting`.
 * - Inhibit flags use negation: `!noFire`, `!reloading`.
 * - Never write `!fire` / `!ads` / `!sprinting` for “while held” logic;
 *   that inverts the control and auto-fires / auto-aims on idle.
 */

export type WeaponControlSample = {
  readonly fire: boolean;
  readonly ads: boolean;
  readonly sprinting: boolean;
  readonly reloading: boolean;
  /** Viewmodel root visibility (usually true while playing). */
  readonly visible: boolean;
  /** Combat inhibit (scripted no-fire windows). */
  readonly noFire: boolean;
  /** Current sprint pose blend 0..1 (`sprintT`). */
  readonly sprintBlend: number;
};

export type IdleInspectSample = {
  readonly firing: boolean;
  readonly ads: boolean;
  readonly reloading: boolean;
  readonly moveSpeed: number;
  readonly lookDelta: number;
  readonly sprintBlend: number;
};

/** True while the trigger should be considered held for fireShot. */
export const wantFire = (sample: WeaponControlSample): boolean =>
  sample.fire && sample.visible && !sample.noFire;

/** True while ADS should blend in. */
export const wantAds = (sample: WeaponControlSample): boolean =>
  sample.ads && !sample.reloading && sample.sprintBlend < 0.35;

/** True while the sprint viewmodel pose should blend in. */
export const wantSprintPose = (sample: WeaponControlSample, firing: boolean): boolean => {
  // Bind before negate so call sites never write `!sample.ads` (`guards.test.ts` checks this).
  const adsHeld = sample.ads;
  const reloading = sample.reloading;
  return sample.sprinting && !firing && !adsHeld && !reloading;
};

/**
 * True when idle-inspect should reset (player is busy).
 * Idle only accumulates when every activity flag is quiet.
 */
export const shouldResetIdleInspect = (sample: IdleInspectSample): boolean =>
  sample.firing ||
  sample.ads ||
  sample.reloading ||
  sample.moveSpeed > 0.2 ||
  sample.lookDelta > 0.002 ||
  sample.sprintBlend > 0.1;

export type ReloadGateSample = {
  readonly reloading: boolean;
  readonly ammo: number;
  readonly magSize: number;
  readonly reserve: number;
};

/** True when a reload may begin (mag not full, reserve remains, not already reloading). */
export const canStartReload = (sample: ReloadGateSample): boolean =>
  !sample.reloading && sample.ammo < sample.magSize && sample.reserve > 0;

/** Unit-circle spread offset for a shot given random angle and cone radius. */
export const fireSpreadOffset = (
  angle: number,
  coneTan: number,
  unitRandom: number,
): { readonly x: number; readonly y: number } => {
  const radius = coneTan * Math.sqrt(Math.min(1, Math.max(0, unitRandom)));
  return { x: Math.cos(angle) * radius, y: Math.sin(angle) * radius };
};

export type FireMode = 'auto' | 'semi';

/** Toggle fire mode. */
export const nextFireMode = (mode: FireMode): FireMode => (mode === 'auto' ? 'semi' : 'auto');

/**
 * Semi-auto queues one shot on the trigger edge (fires when rate cooldown allows); full-auto fires continuously while held.
 */
export const semiShotQueued = (mode: FireMode, held: boolean, wasHeld: boolean): boolean =>
  mode === 'semi' && held && !wasHeld;

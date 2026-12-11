/**
 * Externalized gunfeel / camera kick / hit-feedback tuning.
 *
 * Designers can tweak `handfeel` (or call `patchHandfeel`) without hunting
 * magic numbers inside weapon/create, player, HUD, or combat. Pure helpers
 * below are unit-tested so polarity/feel regressions stay cheap.
 *
 * Runtime: `window.__handfeel` after boot (see boot.ts) mirrors this table.
 */

export type HitMarkerKind = 'hit' | 'weak' | 'kill';

export type HitMarkerProfile = {
  readonly scale: number;
  readonly durationMs: number;
};

export type HandfeelConfig = {
  readonly camera: {
    /** Fraction of recoil applied instantly to look angles. */
    recoilKeep: number;
    /** Damp rate pulling smoothed recoil toward the impulse. */
    recoilApply: number;
    /** Damp rate returning residual recoil to zero after hold. */
    recoilRecover: number;
    /** Seconds to hold residual recoil before recover. */
    recoilHold: number;
    shakeDecay: number;
    shakePitch: number;
    shakeYaw: number;
    shakeRoll: number;
  };
  readonly weapon: {
    damage: number;
    range: number;
    rpm: number;
    magSize: number;
    reserve: number;
    heatPerShot: number;
    heatCap: number;
    bloomPerShot: number;
    bloomDecay: number;
    bloomCap: number;
    /** Hip-fire cone (radians) at rest. */
    spreadHip: number;
    /** ADS cone at rest. */
    spreadAds: number;
    spreadMoveHip: number;
    spreadMoveAds: number;
    spreadBloomHip: number;
    spreadBloomAds: number;
    spreadAir: number;
    /** Subtracted from cone while crouching (hip only portion). */
    spreadCrouchCut: number;
    spreadDamp: number;
    /** Seconds to fully enter / exit ADS blend. */
    adsBlendSec: number;
    /** Base pitch impulse per shot (radians-ish look delta). */
    recoilPitch: number;
    /** Multiplier range: pitch *= lerp(min, max, unitRandom). */
    recoilPitchJitterMin: number;
    recoilPitchJitterMax: number;
    /** Early-burst yaw half-width (unitRandom centered). */
    recoilYawEarly: number;
    /** Late-burst yaw amplitude for sin walk. */
    recoilYawLate: number;
    recoilYawJitter: number;
    /** Burst count at/under which full pitch scale applies. */
    burstFullUntil: number;
    /** Pitch scale once burst exceeds burstFullUntil. */
    burstLateScale: number;
    /** Burst count where yaw switches to sin walk. */
    burstYawRampAt: number;
    /** ADS multiplies recoil/shake: lerp(1, adsRecoilScale, adsE). */
    adsRecoilScale: number;
    crouchRecoilScale: number;
    shakePerShot: number;
    springKickZ: number;
    springKickP: number;
    springKickY: number;
    springKickRoll: number;
    flashBase: number;
    flashJitter: number;
    muzzleLightColor: number;
    muzzleLightIntensity: number;
    muzzleLightDistance: number;
    muzzleLightDuration: number;
  };
  readonly combat: {
    /** Damage multiplier for weak-point hits. */
    weakMultiplier: number;
    /** Melee damage: one hit kills a spotter (45 HP); a lurcher (140 HP) needs three. */
    meleeDamage: number;
    /** Horizontal reach for melee, meters. */
    meleeRange: number;
    /** Half-angle of the melee cone, radians. */
    meleeHalfAngle: number;
    /** Max target height below the eyes for melee, meters. */
    meleeBelow: number;
    /** Max target height above the eyes for melee, meters (overhead spotters are out of reach). */
    meleeAbove: number;
    /** Minimum time between melee swings, seconds. */
    meleeCooldown: number;
  };
  readonly hitMarker: {
    readonly hit: HitMarkerProfile;
    readonly weak: HitMarkerProfile;
    readonly kill: HitMarkerProfile;
  };
};

/** Deep-partial for runtime patches (URL / debug). */
export type HandfeelPatch = {
  camera?: Partial<HandfeelConfig['camera']>;
  weapon?: Partial<HandfeelConfig['weapon']>;
  combat?: Partial<HandfeelConfig['combat']>;
  hitMarker?: {
    hit?: Partial<HitMarkerProfile>;
    weak?: Partial<HitMarkerProfile>;
    kill?: Partial<HitMarkerProfile>;
  };
};

/**
 * Sweeter defaults vs the buried legacy literals:
 * slightly stronger immediate kick, snappier recover, clearer weak/kill markers.
 * Numbers stay in the same order of magnitude so existing combat pacing holds.
 */
export const defaultHandfeel: HandfeelConfig = {
  camera: {
    recoilKeep: 0.4,
    recoilApply: 36,
    recoilRecover: 7.2,
    recoilHold: 0.08,
    shakeDecay: 1.85,
    shakePitch: 0.032,
    shakeYaw: 0.032,
    shakeRoll: 0.048,
  },
  weapon: {
    damage: 26,
    range: 300,
    rpm: 720,
    magSize: 30,
    reserve: 150,
    heatPerShot: 0.05,
    heatCap: 1.3,
    bloomPerShot: 0.19,
    bloomDecay: 1.55,
    bloomCap: 1,
    spreadHip: 0.0125,
    spreadAds: 0.0012,
    spreadMoveHip: 0.013,
    spreadMoveAds: 0.004,
    spreadBloomHip: 0.0065,
    spreadBloomAds: 0.0022,
    spreadAir: 0.022,
    spreadCrouchCut: 0.002,
    spreadDamp: 18,
    adsBlendSec: 0.16,
    recoilPitch: 0.0074,
    recoilPitchJitterMin: 0.88,
    recoilPitchJitterMax: 1.18,
    recoilYawEarly: 0.0024,
    recoilYawLate: 0.0044,
    recoilYawJitter: 0.002,
    burstFullUntil: 9,
    burstLateScale: 0.38,
    burstYawRampAt: 4,
    adsRecoilScale: 0.52,
    crouchRecoilScale: 0.85,
    shakePerShot: 0.145,
    springKickZ: 1.55,
    springKickP: 1.55,
    springKickY: 1.05,
    springKickRoll: 1.9,
    flashBase: 0.038,
    flashJitter: 0.02,
    muzzleLightColor: 16_756_832,
    muzzleLightIntensity: 48,
    muzzleLightDistance: 9,
    muzzleLightDuration: 0.05,
  },
  combat: {
    weakMultiplier: 2.35,
    meleeDamage: 50,
    meleeRange: 2.4,
    meleeHalfAngle: 0.96,
    meleeBelow: 1.8,
    meleeAbove: 0.8,
    meleeCooldown: 0.6,
  },
  hitMarker: {
    hit: { scale: 1.2, durationMs: 200 },
    weak: { scale: 1.65, durationMs: 280 },
    kill: { scale: 1.8, durationMs: 460 },
  },
};

type MutableHandfeel = {
  camera: HandfeelConfig['camera'];
  weapon: HandfeelConfig['weapon'];
  combat: HandfeelConfig['combat'];
  hitMarker: {
    hit: HitMarkerProfile;
    weak: HitMarkerProfile;
    kill: HitMarkerProfile;
  };
};

const copyInto = (target: MutableHandfeel, src: HandfeelConfig): void => {
  Object.assign(target.camera, src.camera);
  Object.assign(target.weapon, src.weapon);
  Object.assign(target.combat, src.combat);
  Object.assign(target.hitMarker.hit, src.hitMarker.hit);
  Object.assign(target.hitMarker.weak, src.hitMarker.weak);
  Object.assign(target.hitMarker.kill, src.hitMarker.kill);
};

/**
 * Live table — same object identity forever so `window.__handfeel` stays valid.
 * Mutate via `patchHandfeel` / `resetHandfeel`.
 */
export const handfeel: HandfeelConfig = {
  camera: { ...defaultHandfeel.camera },
  weapon: { ...defaultHandfeel.weapon },
  combat: { ...defaultHandfeel.combat },
  hitMarker: {
    hit: { ...defaultHandfeel.hitMarker.hit },
    weak: { ...defaultHandfeel.hitMarker.weak },
    kill: { ...defaultHandfeel.hitMarker.kill },
  },
};

/** Listeners notified when the table is patched (e.g. sync camera into inputMt). */
type HandfeelListener = (next: HandfeelConfig) => void;
const listeners = new Set<HandfeelListener>();

export const onHandfeelChange = (fn: HandfeelListener): (() => void) => {
  listeners.add(fn);
  return (): void => {
    listeners.delete(fn);
  };
};

const notify = (): void => {
  for (const fn of listeners) {
    fn(handfeel);
  }
};

export const resetHandfeel = (): HandfeelConfig => {
  copyInto(handfeel as MutableHandfeel, defaultHandfeel);
  notify();
  return handfeel;
};

export const patchHandfeel = (patch: HandfeelPatch): HandfeelConfig => {
  const live = handfeel as MutableHandfeel;
  if (patch.camera) {
    Object.assign(live.camera, patch.camera);
  }
  if (patch.weapon) {
    Object.assign(live.weapon, patch.weapon);
  }
  if (patch.combat) {
    Object.assign(live.combat, patch.combat);
  }
  if (patch.hitMarker?.hit) {
    Object.assign(live.hitMarker.hit, patch.hitMarker.hit);
  }
  if (patch.hitMarker?.weak) {
    Object.assign(live.hitMarker.weak, patch.hitMarker.weak);
  }
  if (patch.hitMarker?.kill) {
    Object.assign(live.hitMarker.kill, patch.hitMarker.kill);
  }
  notify();
  return handfeel;
};

/** ADS + crouch scale applied to camera recoil / shake / spring kicks. */
export const fireRecoilScale = (adsE: number, crouching: boolean): number => {
  const w = handfeel.weapon;
  const ads = 1 + (w.adsRecoilScale - 1) * Math.min(1, Math.max(0, adsE));
  return ads * (crouching ? w.crouchRecoilScale : 1);
};

/** Pitch scale drops after sustained burst (recoil pattern softening). */
export const burstPitchScale = (burst: number): number => {
  const w = handfeel.weapon;
  if (burst <= w.burstFullUntil) {
    return 1;
  }
  return w.burstLateScale;
};

export const firePitchImpulse = (scale: number, burstScale: number, unitRandom: number): number => {
  const w = handfeel.weapon;
  const t = Math.min(1, Math.max(0, unitRandom));
  const jitter = w.recoilPitchJitterMin + (w.recoilPitchJitterMax - w.recoilPitchJitterMin) * t;
  return w.recoilPitch * burstScale * scale * jitter;
};

export const fireYawImpulse = (
  burst: number,
  scale: number,
  unitRandom: number,
  phase: number,
): number => {
  const w = handfeel.weapon;
  const centered = unitRandom - 0.5;
  if (burst < w.burstYawRampAt) {
    return centered * w.recoilYawEarly * scale;
  }
  return (Math.sin(burst * 0.57 + phase) * w.recoilYawLate + centered * w.recoilYawJitter) * scale;
};

export type SpreadSample = {
  readonly adsE: number;
  /** Horizontal speed normalized by ~walk/sprint (caller uses speed/6). */
  readonly speedNorm: number;
  readonly bloom: number;
  readonly airborne: boolean;
  readonly crouching: boolean;
};

/** Target hip/ADS cone (radians) before damp toward current spread. */
export const targetSpreadCone = (sample: SpreadSample): number => {
  const w = handfeel.weapon;
  const ads = Math.min(1, Math.max(0, sample.adsE));
  const move = Math.min(1, Math.max(0, sample.speedNorm));
  const bloom = Math.min(1, Math.max(0, sample.bloom));
  const hipAds = (hip: number, adsV: number): number => hip + (adsV - hip) * ads;
  let cone =
    hipAds(w.spreadHip, w.spreadAds) +
    move * hipAds(w.spreadMoveHip, w.spreadMoveAds) +
    bloom * hipAds(w.spreadBloomHip, w.spreadBloomAds);
  if (sample.airborne) {
    cone += w.spreadAir;
  }
  if (sample.crouching) {
    cone -= w.spreadCrouchCut * (1 - ads);
  }
  return Math.max(0, cone);
};

export const hitMarkerProfile = (kind: HitMarkerKind): HitMarkerProfile => {
  const table = handfeel.hitMarker;
  if (kind === 'kill') {
    return table.kill;
  }
  if (kind === 'weak') {
    return table.weak;
  }
  return table.hit;
};

export const resolveHitMarkerKind = (
  payload:
    | {
        killed?: boolean;
        weak?: boolean;
        part?: string;
      }
    | null
    | undefined,
): HitMarkerKind => {
  if (payload?.killed) {
    return 'kill';
  }
  if (payload?.weak || payload?.part === 'weak') {
    return 'weak';
  }
  return 'hit';
};

/** Seconds between shots at current RPM. */
export const shotIntervalSec = (rpm: number = handfeel.weapon.rpm): number => 60 / Math.max(1, rpm);

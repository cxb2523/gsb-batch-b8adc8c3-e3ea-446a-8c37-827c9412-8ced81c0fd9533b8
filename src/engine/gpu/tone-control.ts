/**
 * Environment-adaptive local tone compression control (CPU oracle).
 *
 * The post chain's `adapt` 1x1 ping-pong meter measures, from the same coarse
 * luminance mip that drives eye adaptation:
 *   - `r` the weighted log-geometric scene key (pre-exposure linear luminance),
 *   - `g` sun-occlusion visibility,
 *   - `b` a weighted log2 luminance *spread* in stops (RMS deviation of the
 *     7x5 metering grid).
 * `grade.wgsl` maps that spread to the highlight/shadow compression factors
 * with the exact formula mirrored by {@link mapSpreadToStrengths}; the WGSL
 * constants are parity-checked by `tone-curve-parity.test.ts`.
 *
 * The mapping is a pure function of per-frame scene data. It never reads the
 * quality tier, render scale, MSAA or any preset flag, so switching high → low
 * and back on the same viewpoint cannot change the tone response: there is no
 * tier state to leak and no previous-tier strength to retain.
 *
 * The temporal meter blend is frame-rate independent (`1 - exp(-rate * dt)`),
 * with asymmetric rates like a camera iris: entering a brighter view closes
 * the exposure quickly (protects sodium-lit wet ground from clipping), while
 * entering a darker interior opens more slowly (avoids noise pumping).
 */

/** Tuning constants shared with `wgsl/post/adapt.wgsl` and `wgsl/post/grade.wgsl`. */
export const TONE = {
  /** Meter key rate when the instantaneous key is above the smoothed history (scene brightens), 1/s. */
  meterRateBright: 9,
  /** Meter key rate when the instantaneous key is below history (scene darkens), 1/s. */
  meterRateDark: 5,
  /** Sun-occlusion visibility smoothing rate, 1/s. */
  visRate: 6,
  /** Longest dt accepted by the exponential blend (tab-switch / hitch guard), seconds. */
  dtClamp: 0.25,

  /** Spread (stops) at/below which compression eases toward the flat-scene endpoints. */
  spreadFlat: 1,
  /** Spread (stops) at which the shipped reference strengths (0.75 / 0.90) apply. */
  spreadRef: 4.5,
  /** Spread (stops) at which the extra high-contrast compression saturates. */
  spreadWide: 8,
  /** Hard clamp for the measured spread fed to the curve (stops). */
  spreadMax: 12,

  /** Reference surviving base-distance fractions at {@link TONE.spreadRef} (the shipped LOOK values). */
  kHiRef: 0.75,
  kShRef: 0.9,
  /** Flat-scene endpoints: weak compression keeps a flat scene from turning gray. */
  kHiFlat: 0.88,
  kShFlat: 0.96,
  /** Extra compression *amount* (1 - k) added at the wide-spread saturation point. */
  hiBoost: 0.15,
  shBoost: 0.08,
  /** Safety clamps: highlights never collapse to white-flat, shadows never fully flatten. */
  kHiFloor: 0.58,
  kHiCeil: 0.95,
  kShFloor: 0.8,
  kShCeil: 0.99,
  /** Detail layer multiplier is always 1: high-frequency detail passes through untouched (no gray wash). */
  detail: 1,
} as const;

export type ToneStrengths = {
  /** Highlight base-distance multiplier kHi (smaller = stronger pull toward the anchor). */
  highlight: number;
  /** Shadow base-distance multiplier kSh (smaller = stronger lift toward the anchor). */
  shadow: number;
  /** Clamped spread actually used by the mapping (stops). */
  spread: number;
  /** Smoothstep position between the flat and reference spreads, 0..1. */
  tFlat: number;
  /** Clamped position between reference and wide spreads, 0..1. */
  tWide: number;
};

const clamp01 = (v: number): number => Math.min(1, Math.max(0, v));
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** Hermite smoothstep on [a, b] with guarded ascending edges. */
export const toneSmooth01 = (x: number, a: number, b: number): number => {
  const t = clamp01((x - a) / Math.max(1e-6, b - a));
  return t * t * (3 - 2 * t);
};

/**
 * Map a measured log2 luminance spread (stops) to local-exposure factors.
 *
 * The curve interpolates the compression *amount* `c = 1 - k` (not k itself):
 * flat scenes keep compression weak (`kHi≈0.88`, `kSh≈0.96`), the reference
 * port-ish spread reproduces the shipped `0.75 / 0.90` look, and the extreme
 * container-shadow → sodium-ground range adds compression up to
 * `kHi≈0.60 / kSh≈0.82` before the safety clamps.
 */
export const mapSpreadToStrengths = (
  spreadStops: number,
  refHighlight: number = TONE.kHiRef,
  refShadow: number = TONE.kShRef,
): ToneStrengths => {
  const spread = Number.isFinite(spreadStops)
    ? clamp(spreadStops, 0, TONE.spreadMax)
    : TONE.spreadRef;
  const tFlat = toneSmooth01(spread, TONE.spreadFlat, TONE.spreadRef);
  const tWide = clamp01((spread - TONE.spreadRef) / (TONE.spreadWide - TONE.spreadRef));

  const cHiFlat = 1 - TONE.kHiFlat;
  const cShFlat = 1 - TONE.kShFlat;
  const cHiRef = 1 - refHighlight;
  const cShRef = 1 - refShadow;
  const cHi = cHiFlat + (cHiRef - cHiFlat) * tFlat + TONE.hiBoost * tWide;
  const cSh = cShFlat + (cShRef - cShFlat) * tFlat + TONE.shBoost * tWide;

  return {
    highlight: clamp(1 - cHi, TONE.kHiFloor, TONE.kHiCeil),
    shadow: clamp(1 - cSh, TONE.kShFloor, TONE.kShCeil),
    spread,
    tFlat,
    tWide,
  };
};

/** Frame-rate-independent exponential blend weight `1 - exp(-rate * dt)`. */
export const meterBlend = (ratePerSecond: number, dtSeconds: number): number => {
  const dt = Number.isFinite(dtSeconds) ? clamp(dtSeconds, 0, TONE.dtClamp) : 1 / 60;
  return 1 - Math.exp(-Math.max(0, ratePerSecond) * dt);
};

/** Choose the asymmetric meter rate from the direction of the key change. */
export const meterRateForDirection = (targetKey: number, previousKey: number): number =>
  Number.isFinite(targetKey) && Number.isFinite(previousKey) && targetKey > previousKey
    ? TONE.meterRateBright
    : TONE.meterRateDark;

/**
 * One exponential smoothing step for a scalar meter value (CPU mirror of the
 * adapt.wgsl `mix(prev, target, blend)`).
 */
export const meterStep = (
  previous: number,
  target: number,
  dtSeconds: number,
  rate: number,
): number => previous + (target - previous) * meterBlend(rate, dtSeconds);

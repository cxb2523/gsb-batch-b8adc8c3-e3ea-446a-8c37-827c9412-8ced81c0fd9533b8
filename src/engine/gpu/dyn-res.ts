/**
 * Dynamic resolution decisions (called from renderer.ts updateDynamicResolution). Two input modes:
 * - With GPU timing (gpu-timer.ts span): judge against one display frame budget. Lower only when the player
 *   is actually missing frames (mean frame interval above budget × MISS_AT) and GPU time exceeds budget × DOWN_AT;
 *   raise only when GPU is below UP_AT. Budget is display refresh interval: 16.7 ms at 60 Hz, 8.3 ms at 120 Hz.
 *   GPU uses median over the window so loading spikes after entering the game should not drop a resolution step;
 * - Without: legacy updateDynRes rAF interval thresholds (> 21.5 ms down, < 17.4 ms up), tuned for 60 Hz.
 */

/** Lower when GPU time exceeds this fraction of budget — leaves 10% for CPU submit and compositor. */
const DOWN_AT = 0.9;
/** Raise only below this fraction of budget: one step up (0.1 scale ≈ ~20% more pixels) still under DOWN_AT, avoids oscillation. */
const UP_AT = 0.7;
/** Mean frame interval must exceed budget × this to count as missing frames (vsync jitter within ±5%). */
const MISS_AT = 1.05;
const FLOOR = 0.6;
const MAX_HZ = 120;

export type DynResInput = {
  scale: number;
  /** Mean rAF frame interval over this window, ms. */
  frameMs: number;
  /** Median GPU time over this window, ms; unused without GPU timing. */
  gpuMs: number;
  /** Milliseconds per display frame; undefined → no GPU timing, use legacy thresholds. */
  budgetMs: number | undefined;
};

/** Next resolution scale (0.6–1, step 0.1); down true when lowering due to slowness. */
export const dynResStep = ({
  scale,
  frameMs,
  gpuMs,
  budgetMs,
}: DynResInput): { next: number; down: boolean; canUp: boolean } => {
  const avgMs = budgetMs ? gpuMs : frameMs;
  const [downMs, upMs] = budgetMs ? [budgetMs * DOWN_AT, budgetMs * UP_AT] : [21.5, 17.4];
  const missing = budgetMs ? frameMs > budgetMs * MISS_AT : true;
  // Large overrun: drop two steps at once, or to floor. Legacy path: > 30 ms two steps, > 45 ms floor;
  // GPU path: > 1.4× budget two steps, > 2.1× budget floor
  const [twoMs, floorMs] = budgetMs ? [budgetMs * 1.4, budgetMs * 2.1] : [30, 45];
  if (missing && avgMs > downMs && scale > FLOOR) {
    const next = avgMs > floorMs ? FLOOR : Math.max(FLOOR, scale - (avgMs > twoMs ? 0.2 : 0.1));
    return { next: Math.round(next * 10) / 10, down: true, canUp: false };
  }
  return { next: scale, down: false, canUp: avgMs < upMs };
};

/**
 * Display refresh interval estimate: bucket rAF deltas by 0.25 ms, pick the shortest bucket with at least
 * MIN_SHARE of all samples, then snap to a common refresh rate.
 * Do not use the single shortest interval: after a slow frame, the next rAF often arrives immediately
 * (2026-11-26 headless Chrome at 60 Hz saw 8 ms gaps; using the minimum misread 60 Hz as 120 Hz and scale dropped to 0.7).
 * Callers only feed frames where GPU is not the bottleneck (renderer.ts: GPU time < 85% of frame interval):
 * at a GPU-bound 30 fps, 33 ms intervals do not indicate refresh rate and would mis-estimate 60 Hz as 30 Hz after minutes.
 */
const BIN = 0.25;
const MIN_MS = 4;
const MAX_MS = 40;
const MIN_SHARE = 0.05;
const MIN_COUNT = 30;
const DECAY_AT = 1200;
export const createRefreshEstimate = () => {
  const bins = new Uint32Array(Math.ceil((MAX_MS - MIN_MS) / BIN));
  let total = 0;
  const RATES = [240, 165, 144, 120, 90, 75, 60, 50, 30];
  return {
    sample(dtMs: number): void {
      if (dtMs < MIN_MS || dtMs >= MAX_MS) return;
      bins[Math.floor((dtMs - MIN_MS) / BIN)]! += 1;
      total += 1;
      // Exponential decay of old samples (~halve every DECAY_AT frames): track monitor changes or sustained low fps;
      // without decay the dominant refresh bin falls below 5% and budget doubles
      if (total >= DECAY_AT) {
        total = 0;
        for (let i = 0; i < bins.length; i += 1) {
          bins[i] = bins[i]! >> 1;
          total += bins[i]!;
        }
      }
    },
    /** Milliseconds per frame; undefined until enough samples. */
    ms(): number | undefined {
      const need = Math.max(MIN_COUNT, total * MIN_SHARE);
      const i = bins.findIndex((n) => n >= need);
      if (i < 0) return undefined;
      const seen = MIN_MS + (i + 0.5) * BIN;
      // Snap to nearest standard rate not faster than observed: 8.1 ms → 120 Hz, 16.4 ms → 60 Hz
      const hz = RATES.find((r) => 1000 / r >= seen * 0.97) ?? 30;
      // Target is 120 FPS (AGENTS.md): cap at 120 for 144/240 Hz displays or unlocked browsers — do not scale down for higher refresh alone
      return 1000 / Math.min(hz, MAX_HZ);
    },
  };
};

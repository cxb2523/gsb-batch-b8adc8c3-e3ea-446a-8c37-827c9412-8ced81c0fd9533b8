// CI guard for #135: fail if the in-match camera starts jerking again.
// Runs packages/render/src/camera-motion.ts -- the same measurement
// scripts/camera-motion-metrics.mjs prints -- over every stage (20 EASY
// bots, seeds 9100+i, real computeCamera + matchCameraConfig) and checks the
// ALL-stage averages against ceilings with headroom over today's numbers.
//
// 60 s per stage, deliberately: on main the 20 s run already sits over the
// zoom ceiling (ALL zoomMean 0.0905, jerksPerMin 7.0), so a short guard
// would fail with no regression at all. The 60 s numbers on main are ALL
// jerksPerMin 5.5, zoomMean 0.067, and the whole test runs in ~1.5 s.
//
// On failure the message carries the full per-stage table, so a regression
// shows which stage moved without re-running the script.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureCameraMotion, formatCameraMotionTable } from '../src/camera-motion.ts';
import { resetCameraSmoothing, setCameraReducedMotion } from '../src/camera.ts';
import { assignServerCharacters } from '../../../scripts/lib/bot-character-assignment.mjs';

const SECONDS = 60;
const MAX_JERKS_PER_MIN = 15;
const MAX_ZOOM_MEAN = 0.09;

test('camera motion across every stage stays under the jerk and zoom ceilings (60 s, 20 EASY bots)', () => {
  // Other render tests share this process (--test-isolation=none) and
  // flip the camera's module-level reduced-motion flag; measure the
  // default, full-motion camera regardless of test order.
  setCameraReducedMotion(false);
  let result;
  try {
    result = measureCameraMotion({ seconds: SECONDS, seedBase: 9100, assignCharacters: assignServerCharacters });
  } finally {
    resetCameraSmoothing();
  }
  const table = `\n${formatCameraMotionTable(result)}\n`;
  assert.ok(
    result.all.jerksPerMin < MAX_JERKS_PER_MIN,
    `ALL jerks/min ${result.all.jerksPerMin.toFixed(2)} is not < ${MAX_JERKS_PER_MIN}${table}`,
  );
  assert.ok(
    result.all.zoomMean < MAX_ZOOM_MEAN,
    `ALL zoomMean ${result.all.zoomMean.toFixed(4)} is not < ${MAX_ZOOM_MEAN}${table}`,
  );
});

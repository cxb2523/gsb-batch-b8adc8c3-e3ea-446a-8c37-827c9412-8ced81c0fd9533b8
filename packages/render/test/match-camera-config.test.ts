// Unit tests for packages/render/src/framing.ts's matchCameraConfig(), the
// in-match camera config shared by the renderer (index.ts) and the camera
// measurement scripts (issue #134). Same node:test + node:assert style as
// framing.test.ts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePopulationAwareFramingFloor,
  matchCameraConfig,
  type FramingStageBounds,
} from '../src/framing.ts';

// Wide enough for the 20-fighter slack trim to engage when a span hint is
// passed, so the arena checks below cover that branch too.
const stage: FramingStageBounds = {
  platforms: [
    { minX: -480, maxX: 480, y: 0 },
    { minX: -150, maxX: 150, y: 120 },
  ],
  blastMinX: -900,
  blastMaxX: 900,
  blastMinY: -500,
  blastMaxY: 700,
};

test('matchCameraConfig carries the fixed in-match camera tuning and the view size', () => {
  const cfg = matchCameraConfig(stage, 1080, 720);
  assert.equal(cfg.viewWidth, 1080);
  assert.equal(cfg.viewHeight, 720);
  assert.equal(cfg.minScale, 1.6);
  assert.equal(cfg.maxScale, 5.5);
  assert.equal(cfg.paddingWorld, 20);
});

test('matchCameraConfig clamps centering to the stage blast rect, not the framing floor', () => {
  const cfg = matchCameraConfig(stage, 1080, 720, 3);
  assert.deepEqual(cfg.clampBounds, { minX: -900, maxX: 900, minY: -500, maxY: 700 });
});

test('matchCameraConfig passes minFighterPx through, undefined by default', () => {
  assert.equal(matchCameraConfig(stage, 1080, 720).minFighterPx, undefined);
  assert.equal(matchCameraConfig(stage, 1080, 720, 20, undefined, 90).minFighterPx, 90);
});

test('matchCameraConfig arena is the population-aware framing floor, with livingCount defaulting to 20', () => {
  assert.deepEqual(
    matchCameraConfig(stage, 1080, 720).arena,
    computePopulationAwareFramingFloor(stage, 1080, 720, 20),
  );
  for (const [vw, vh, living, hint] of [
    [1080, 720, 20, 500],
    [390, 844, 12, 700],
    [1280, 720, 4, undefined],
    [256, 493, 2, 60],
  ] as const) {
    assert.deepEqual(
      matchCameraConfig(stage, vw, vh, living, hint).arena,
      computePopulationAwareFramingFloor(stage, vw, vh, living, hint),
      `${vw}x${vh} living=${living} hint=${hint}`,
    );
  }
});

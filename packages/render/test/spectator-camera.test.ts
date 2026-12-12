import { beforeEach, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  resetCameraSmoothing,
  setCameraReducedMotion,
} from '../src/camera.ts';
import {
  computeFollowCamera,
  computeOverviewCamera,
  SmoothedCamera,
} from '../src/spectator-camera.ts';

beforeEach(() => {
  resetCameraSmoothing();
  setCameraReducedMotion(false);
});

test('follow camera centers on the fighter with the configured vertical offset and scale', () => {
  const camera = computeFollowCamera(
    { x: 120, y: 80 },
    { viewWidth: 1280, viewHeight: 720, scale: 2.5, verticalOffset: 35 },
  );

  assert.deepEqual(camera, { centerX: 120, centerY: 115, scale: 2.5 });
});

test('overview camera frames every supplied position', () => {
  const arena = { minX: -500, maxX: 500, minY: -200, maxY: 600 };
  const positions = [
    { x: -300, y: 0 },
    { x: 250, y: 100 },
    { x: 30, y: 400 },
  ];
  const viewWidth = 1280;
  const viewHeight = 720;
  const camera = computeOverviewCamera(positions, arena, viewWidth, viewHeight, 0.1, 20, 30);
  const halfViewWorldX = viewWidth / 2 / camera.scale;
  const halfViewWorldY = viewHeight / 2 / camera.scale;

  for (const position of positions) {
    assert.ok(Math.abs(position.x - camera.centerX) <= halfViewWorldX);
    assert.ok(Math.abs(position.y - camera.centerY) <= halfViewWorldY);
  }
  assert.ok(camera.scale >= 0.1);
  assert.ok(camera.scale <= 20);
});

test('smoothed camera eases toward its target over successive updates', () => {
  const camera = new SmoothedCamera({ centerX: 0, centerY: 0, scale: 1 }, 2);
  const target = { centerX: 100, centerY: 50, scale: 3 };

  const first = camera.update(target, 0.5);
  assert.ok(first.centerX > 0 && first.centerX < target.centerX);
  assert.ok(first.centerY > 0 && first.centerY < target.centerY);
  assert.ok(first.scale > 1 && first.scale < target.scale);

  const second = camera.update(target, 0.5);
  assert.ok(second.centerX > first.centerX && second.centerX < target.centerX);
  assert.ok(second.centerY > first.centerY && second.centerY < target.centerY);
  assert.ok(second.scale > first.scale && second.scale < target.scale);
});

test('snapTo immediately resets the camera across a discontinuity', () => {
  const camera = new SmoothedCamera({ centerX: 0, centerY: 0, scale: 1 });
  const distantView = { centerX: 10_000, centerY: -5_000, scale: 4 };

  camera.snapTo(distantView);

  assert.deepEqual(camera.current, distantView);
});

test('a single huge frame delta is clamped so a stutter cannot jump the camera', () => {
  const rate = 7;
  const target = { centerX: 100, centerY: 0, scale: 2 };

  // A pathological frame (tab was backgrounded for a second) must only
  // advance by the clamped delta (0.1s), not the full second.
  const camera = new SmoothedCamera({ centerX: 0, centerY: 0, scale: 1 }, rate);
  const huge = camera.update(target, 1);
  const clampedFraction = 1 - Math.exp(-rate * 0.1);
  assert.ok(Math.abs(huge.centerX - 100 * clampedFraction) < 1e-9, `huge-frame centerX ${huge.centerX}`);

  // Without the clamp, a full 1s step would cover essentially the whole
  // distance -- proving the clamp, not the target size, limited the move.
  const unclampedFraction = 1 - Math.exp(-rate * 1);
  assert.ok(unclampedFraction > 0.99, 'test setup: 1s unclamped would nearly reach the target');
  assert.ok(clampedFraction < 0.55, 'a stutter frame must only advance one clamped step, not the full second');

  // One clamped 0.1s step equals ten normal 1/60s frames (0.1s total), since
  // the exponential blend depends only on total elapsed time.
  const camera2 = new SmoothedCamera({ centerX: 0, centerY: 0, scale: 1 }, rate);
  let last = camera2.current;
  for (let i = 0; i < 6; i++) last = camera2.update(target, 1 / 60);
  assert.ok(Math.abs(last.centerX - huge.centerX) < 1e-9, 'clamped step should match the same elapsed time in normal frames');
});

test('a negative frame delta is treated as no movement', () => {
  const camera = new SmoothedCamera({ centerX: 0, centerY: 0, scale: 1 });
  const view = camera.update({ centerX: 100, centerY: 0, scale: 2 }, -5);
  assert.deepEqual(view, { centerX: 0, centerY: 0, scale: 1 });
});

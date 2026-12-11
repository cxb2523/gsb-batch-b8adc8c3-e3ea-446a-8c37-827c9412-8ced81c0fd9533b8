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

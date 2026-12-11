import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BATTLE_ROYALE_20_ARENA as arena } from '@bash-fighter/content';
import { computeCurrentBlastRect, DEFAULT_MATCH_SETTINGS as settings, fixed as fx } from '@bash-fighter/sim';
import {
  currentArenaBounds,
  previewArenaBounds,
  PREVIEW_LOOKAHEAD_TICKS,
} from '../src/arena-preview.ts';

const fighterCount = 20;
const closingTick = settings.shrinkFullyClosedTick;
const ticks = [0, 1, closingTick / 2, closingTick * 3 / 4, closingTick - 180, closingTick, closingTick + 7200];
const aliveCounts = [20, 10, 4, 2, 1];

type Bounds = ReturnType<typeof currentArenaBounds>;

function assertContained(inner: Bounds, outer: Bounds): void {
  assert.ok(inner.minX >= outer.minX, 'left boundary must not expand');
  assert.ok(inner.maxX <= outer.maxX, 'right boundary must not expand');
  assert.ok(inner.minY >= outer.minY, 'bottom boundary must not expand');
  assert.ok(inner.maxY <= outer.maxY, 'top boundary must not expand');
}

test('current bounds convert the real arena blast rect into finite, ordered world coordinates', () => {
  for (const tick of ticks) {
    for (const alive of aliveCounts) {
      const rect = computeCurrentBlastRect(arena, tick, alive, fighterCount, settings);
      const bounds = currentArenaBounds(rect);
      assert.deepEqual(bounds, {
        minX: fx.toFloat(rect.minX),
        maxX: fx.toFloat(rect.maxX),
        minY: fx.toFloat(rect.minY),
        maxY: fx.toFloat(rect.maxY),
      });
      assert.ok(Object.values(bounds).every(Number.isFinite));
      assert.ok(bounds.minX < bounds.maxX);
      assert.ok(bounds.minY < bounds.maxY);
    }
  }
});

test('preview bounds match the actual bounds three seconds (180 ticks) later', () => {
  assert.equal(PREVIEW_LOOKAHEAD_TICKS, 180);
  for (const tick of ticks) {
    for (const alive of aliveCounts) {
      const future = computeCurrentBlastRect(arena, tick + 180, alive, fighterCount, settings);
      assert.deepEqual(
        previewArenaBounds(arena, tick, alive, fighterCount, settings),
        currentArenaBounds(future),
      );
    }
  }
  // Ensure the samples exercise a moving boundary: returning the current
  // rectangle instead of looking ahead must not pass this test.
  const tick = closingTick * 3 / 4;
  assert.notDeepEqual(
    previewArenaBounds(arena, tick, 1, fighterCount, settings),
    currentArenaBounds(computeCurrentBlastRect(arena, tick, 1, fighterCount, settings)),
  );
});

test('the preview stays inside the current blast rect before, during, and after closure', () => {
  for (const tick of ticks) {
    for (const alive of aliveCounts) {
      const current = currentArenaBounds(computeCurrentBlastRect(arena, tick, alive, fighterCount, settings));
      assertContained(previewArenaBounds(arena, tick, alive, fighterCount, settings), current);
    }
  }
});

test('fewer surviving fighters never expand the preview bounds', () => {
  for (const tick of ticks) {
    let previous = previewArenaBounds(arena, tick, fighterCount, fighterCount, settings);
    for (let alive = fighterCount - 1; alive >= 1; alive--) {
      const preview = previewArenaBounds(arena, tick, alive, fighterCount, settings);
      assertContained(preview, previous);
      previous = preview;
    }
  }
  assert.notDeepEqual(
    previewArenaBounds(arena, closingTick / 2, 1, fighterCount, settings),
    previewArenaBounds(arena, closingTick / 2, fighterCount, fighterCount, settings),
  );
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { recordTickDurationMs, resetTickMetrics, tickMetricsSnapshot } from '../src/tick-metrics.ts';

const RING_SIZE = 4096;

/** 1..n in a fixed shuffled order: Fisher-Yates driven by a seeded LCG, so no Math.random. */
function shuffledRange(n: number, seed: number): number[] {
  const values = Array.from({ length: n }, (_, i) => i + 1);
  let state = seed >>> 0;
  for (let i = n - 1; i > 0; i--) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    const j = state % (i + 1);
    [values[i], values[j]] = [values[j] as number, values[i] as number];
  }
  return values;
}

function assertEmpty(): void {
  const s = tickMetricsSnapshot();
  assert.equal(s.sampleCount, 0);
  assert.equal(s.meanMs, 0);
  assert.equal(s.maxMs, 0);
  assert.equal(s.p99Ms, 0);
  assert.equal(s.frameBudgetMs, 1000 / 60);
}

test('an empty snapshot reports zeros and the 60 Hz frame budget', () => {
  resetTickMetrics();
  assertEmpty();
});

test('a few samples give the expected mean, max, p99 and count', () => {
  resetTickMetrics();
  for (const ms of [1, 2, 3]) recordTickDurationMs(ms);
  const s = tickMetricsSnapshot();
  assert.equal(s.sampleCount, 3);
  assert.equal(s.meanMs, 2);
  assert.equal(s.maxMs, 3);
  assert.equal(s.p99Ms, 3);
});

test('p99 does not depend on the order samples arrive in', () => {
  resetTickMetrics();
  const hundred = shuffledRange(100, 123);
  assert.notDeepEqual(hundred, [...hundred].sort((a, b) => a - b), 'the shuffle should actually reorder');
  for (const ms of hundred) recordTickDurationMs(ms);
  assert.equal(tickMetricsSnapshot().p99Ms, 100);

  resetTickMetrics();
  for (const ms of shuffledRange(1000, 456)) recordTickDurationMs(ms);
  assert.equal(tickMetricsSnapshot().p99Ms, 991);
});

test('after the ring wraps, p99 is windowed but max and mean cover the whole lifetime', () => {
  resetTickMetrics();
  recordTickDurationMs(1000);
  for (let i = 0; i < RING_SIZE; i++) recordTickDurationMs(1);
  const s = tickMetricsSnapshot();
  assert.equal(s.sampleCount, RING_SIZE + 1);
  assert.equal(s.maxMs, 1000);
  // The 1000ms sample was overwritten, so it no longer counts toward p99...
  assert.equal(s.p99Ms, 1);
  // ...but the mean is lifetime sum / lifetime count, not a mean of the window.
  const lifetimeMean = (1000 + RING_SIZE) / (RING_SIZE + 1);
  assert.ok(Math.abs(s.meanMs - lifetimeMean) < 1e-9, `meanMs ${s.meanMs} should be ${lifetimeMean}`);
});

test('resetTickMetrics returns a used tracker to the empty state', () => {
  resetTickMetrics();
  for (const ms of [5, 50, 500]) recordTickDurationMs(ms);
  resetTickMetrics();
  assertEmpty();
});

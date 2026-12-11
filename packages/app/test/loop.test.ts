import assert from 'node:assert/strict';
import { test } from 'node:test';
import { FixedTimestepLoop } from '../src/loop.ts';

function withFakeRaf(fn: (controls: {
  step: (nowMs: number) => void;
  pendingCount: () => number;
  cancelled: number[];
}) => void): void {
  const origRaf = globalThis.requestAnimationFrame;
  const origCancel = globalThis.cancelAnimationFrame;
  let nextId = 1;
  const callbacks = new Map<number, FrameRequestCallback>();
  const cancelled: number[] = [];

  globalThis.requestAnimationFrame = ((cb: FrameRequestCallback): number => {
    const id = nextId++;
    callbacks.set(id, cb);
    return id;
  }) as typeof requestAnimationFrame;

  globalThis.cancelAnimationFrame = ((id: number): void => {
    cancelled.push(id);
    callbacks.delete(id);
  }) as typeof cancelAnimationFrame;

  try {
    fn({
      step(nowMs: number) {
        const entries = [...callbacks.entries()];
        callbacks.clear();
        for (const [, cb] of entries) {
          cb(nowMs);
        }
      },
      pendingCount: () => callbacks.size,
      cancelled,
    });
  } finally {
    globalThis.requestAnimationFrame = origRaf;
    globalThis.cancelAnimationFrame = origCancel;
  }
}

test('a 1000 ms span produces 60 ticks in total', () => {
  withFakeRaf(({ step }) => {
    let ticks = 0;
    const loop = new FixedTimestepLoop(() => { ticks++; }, () => {});
    loop.start();
    // Initial frame establishes lastTimeMs = 0, then 60 frames over 1000 ms (with tiny epsilon for IEEE-754 rounding).
    step(0);
    for (let i = 1; i <= 60; i++) {
      step((i * 1000) / 60 + 0.001);
    }
    loop.stop();
    assert.equal(ticks, 60);
  });
});

test('a huge gap caps catch-up ticks at MAX_TICKS_PER_FRAME', () => {
  withFakeRaf(({ step }) => {
    let ticks = 0;
    const loop = new FixedTimestepLoop(() => { ticks++; }, () => {});
    loop.start();
    step(0);
    step(10_000);
    loop.stop();
    assert.equal(ticks, 8);
  });
});

test('alpha stays in [0, 1] and is ~0.5 when half a tick is left over', () => {
  withFakeRaf(({ step }) => {
    const alphas: number[] = [];
    const loop = new FixedTimestepLoop(() => {}, (a) => alphas.push(a));
    loop.start();
    step(0);
    const halfTick = 1000 / 60 / 2;
    step(halfTick);
    loop.stop();
    assert.equal(alphas.length, 2);
    for (const a of alphas) {
      assert.ok(a >= 0 && a <= 1, `alpha out of range: ${a}`);
    }
    assert.ok(Math.abs(alphas[1]! - 0.5) < 1e-6, `expected ~0.5, got ${alphas[1]}`);
  });
});

test('stopping the loop cancels the pending animation frame', () => {
  withFakeRaf(({ step, pendingCount, cancelled }) => {
    const loop = new FixedTimestepLoop(() => {}, () => {});
    loop.start();
    assert.equal(pendingCount(), 1);
    step(0);
    assert.equal(pendingCount(), 1);
    loop.stop();
    assert.equal(pendingCount(), 0);
    assert.equal(cancelled.length, 1);
  });
});

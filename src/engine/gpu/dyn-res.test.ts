import { describe, expect, it } from 'vitest';
import { createRefreshEstimate, dynResStep } from './dyn-res';

describe('dynResStep with GPU timing', () => {
  const b120 = 1000 / 120;
  const b60 = 1000 / 60;

  it('drops resolution when the GPU misses a 120 Hz budget', () => {
    expect(dynResStep({ scale: 1, frameMs: 2 * b120, gpuMs: 8.4, budgetMs: b120 })).toMatchObject({
      next: 0.9,
      down: true,
    });
  });

  it('does not drop while frames arrive on time, whatever a GPU spike says', () => {
    expect(dynResStep({ scale: 1, frameMs: b60, gpuMs: 20, budgetMs: b60 })).toMatchObject({
      next: 1,
      down: false,
    });
  });

  it('keeps full resolution on a 60 Hz display at the same GPU time', () => {
    expect(dynResStep({ scale: 1, frameMs: 2 * b60, gpuMs: 8.4, budgetMs: b60 })).toMatchObject({
      next: 1,
      down: false,
    });
  });

  it('only allows going up well under the budget', () => {
    expect(dynResStep({ scale: 0.8, frameMs: 2 * b120, gpuMs: 7, budgetMs: b120 }).canUp).toBe(
      false,
    );
    expect(dynResStep({ scale: 0.8, frameMs: 2 * b120, gpuMs: 5.5, budgetMs: b120 }).canUp).toBe(
      true,
    );
  });

  it('takes bigger steps when far over budget and never goes under 0.6', () => {
    expect(dynResStep({ scale: 1, frameMs: 2 * b120, gpuMs: 13, budgetMs: b120 }).next).toBe(0.8);
    expect(dynResStep({ scale: 1, frameMs: 2 * b120, gpuMs: 20, budgetMs: b120 }).next).toBe(0.6);
    expect(dynResStep({ scale: 0.6, frameMs: 2 * b120, gpuMs: 20, budgetMs: b120 })).toMatchObject({
      next: 0.6,
      down: false,
    });
  });
});

describe('dynResStep without GPU timing (legacy thresholds)', () => {
  it('uses the frame-interval thresholds of the old updateDynRes', () => {
    expect(dynResStep({ scale: 1, frameMs: 22, gpuMs: NaN, budgetMs: undefined }).next).toBe(0.9);
    expect(dynResStep({ scale: 1, frameMs: 31, gpuMs: NaN, budgetMs: undefined }).next).toBe(0.8);
    expect(dynResStep({ scale: 1, frameMs: 46, gpuMs: NaN, budgetMs: undefined }).next).toBe(0.6);
    expect(dynResStep({ scale: 1, frameMs: 25, gpuMs: NaN, budgetMs: undefined }).next).toBe(0.9);
    expect(dynResStep({ scale: 1, frameMs: 36, gpuMs: NaN, budgetMs: undefined }).next).toBe(0.8);
    expect(dynResStep({ scale: 0.9, frameMs: 17, gpuMs: NaN, budgetMs: undefined }).canUp).toBe(
      true,
    );
    expect(dynResStep({ scale: 0.9, frameMs: 18, gpuMs: NaN, budgetMs: undefined }).canUp).toBe(
      false,
    );
  });
});

describe('createRefreshEstimate', () => {
  const feed = (r: ReturnType<typeof createRefreshEstimate>, ms: number, n: number): void => {
    for (let i = 0; i < n; i += 1) r.sample(ms + ((i % 5) - 2) * 0.1);
  };

  it('waits for enough samples', () => {
    const r = createRefreshEstimate();
    feed(r, 16.7, 10);
    expect(r.ms()).toBeUndefined();
  });

  it('ignores a few short intervals after slow frames on a 60 Hz display', () => {
    const r = createRefreshEstimate();
    feed(r, 16.7, 600);
    feed(r, 8, 12);
    feed(r, 25, 30);
    expect(r.ms()).toBeCloseTo(1000 / 60);
  });

  it('finds 120 Hz when a share of frames comes at 8.3 ms', () => {
    const r = createRefreshEstimate();
    feed(r, 8.3, 200);
    feed(r, 16.7, 800);
    expect(r.ms()).toBeCloseTo(1000 / 120);
  });

  it('follows a change after a long session instead of averaging it away', () => {
    const r = createRefreshEstimate();
    feed(r, 16.7, 5000);
    feed(r, 33.3, 20000);
    // Stale 16.7 ms samples have decayed; only 33 ms intervals remain
    expect(r.ms()).toBeCloseTo(1000 / 30);
  });

  it('never asks for more than 120 Hz', () => {
    const r = createRefreshEstimate();
    feed(r, 4.2, 300);
    expect(r.ms()).toBeCloseTo(1000 / 120);
  });
});

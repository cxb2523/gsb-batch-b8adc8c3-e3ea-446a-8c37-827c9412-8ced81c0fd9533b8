import { expect, test } from 'vitest';
import { PERIODS, TAPS, TAP_GAP, createTaps } from '../src/tempo.js';

test('the first tap of a run has no pace, and each one after gives the mean gap so far', () => {
  const taps = createTaps();
  expect(taps.tap(10)).toBeNull();
  expect(taps.tap(10.5)).toBeCloseTo(0.5);
  // Uneven taps average out.
  expect(taps.tap(11.1)).toBeCloseTo(0.55);
  expect(taps.tap(11.5)).toBeCloseTo(0.5);
});

test('only the latest taps count, so the pace follows a change', () => {
  const taps = createTaps();
  let at = 0;
  for (let i = 0; i < 6; i++) taps.tap((at += 0.6));
  let period = 0;
  for (let i = 0; i < TAPS; i++) period = taps.tap((at += 0.4));
  expect(period).toBeCloseTo(0.4);
});

test('a tap long after the last starts a new run, as does one out of order', () => {
  const taps = createTaps();
  taps.tap(1);
  expect(taps.tap(1.5)).toBeCloseTo(0.5);
  expect(taps.tap(1.5 + TAP_GAP + 0.01)).toBeNull();
  expect(taps.tap(1.5 + TAP_GAP + 0.01 + TAP_GAP)).toBeCloseTo(TAP_GAP);
  expect(taps.tap(0.2)).toBeNull();
  taps.tap(0.7);
  taps.reset();
  expect(taps.tap(1.2)).toBeNull();
});

test('the pace stays between 30 and 240 beats a minute', () => {
  expect(PERIODS).toEqual([0.25, 2]);
  const taps = createTaps();
  taps.tap(0);
  expect(taps.tap(0.05)).toBe(0.25);
});

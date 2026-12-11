// A touchscreen laptop reports touch points but its primary pointer is a
// fine trackpad/mouse, and its player uses the keyboard. Production data
// (Nov 2026) showed those players got the phone UI: on-screen stick over
// the stage, "tap Attack" hints, no key labels. prefersTouchUi keeps the
// touch UI for touch-first devices only.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { prefersTouchUi } from '../src/index.ts';

function fakeEnv(maxTouchPoints: number, media: Record<string, boolean> | null, search = '') {
  const nav = { maxTouchPoints } as Navigator;
  const win = {
    location: { search },
    ...(media ? { matchMedia: (q: string) => ({ matches: media[q] ?? false }) } : {}),
  } as unknown as Window;
  return [nav, win] as const;
}

test('phone or tablet (coarse primary pointer) gets the touch UI', () => {
  assert.equal(prefersTouchUi(...fakeEnv(5, { '(pointer: coarse)': true, '(any-pointer: fine)': false })), true);
});

test('touchscreen laptop (fine primary pointer) gets the keyboard UI', () => {
  assert.equal(prefersTouchUi(...fakeEnv(10, { '(pointer: coarse)': false, '(any-pointer: fine)': true })), false);
});

test('plain desktop gets the keyboard UI', () => {
  assert.equal(prefersTouchUi(...fakeEnv(0, { '(pointer: coarse)': false, '(any-pointer: fine)': true })), false);
});

test('touch device without matchMedia keeps the touch UI', () => {
  assert.equal(prefersTouchUi(...fakeEnv(5, null)), true);
});

test('?forceTouch=1 still forces the touch UI', () => {
  assert.equal(prefersTouchUi(...fakeEnv(0, { '(pointer: coarse)': false, '(any-pointer: fine)': true }, '?forceTouch=1')), true);
});

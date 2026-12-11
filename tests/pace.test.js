import { expect, test } from 'vitest';
import { LEAST_SCALE, createPace } from '../src/scene/pace.js';

// Feeds `count` frames of `ms` each; gives every change of scale it answered with.
const run = (pace, ms, count) => Array.from({ length: count }, () => pace.feed(ms)).filter((scale) => scale !== null);

test('a look that keeps up stays at full resolution', () => {
  const pace = createPace();
  expect(run(pace, 16.7, 600)).toEqual([]);
  expect(run(pace, 8.3, 600)).toEqual([]);
  expect(pace.scale).toBe(1);
});

test('a slow look is drawn smaller, by about as much as it is slow', () => {
  const pace = createPace();
  const [first] = run(pace, 33.3, 30);
  // Twice too slow wants about half the pixels: 0.65 each way.
  expect(first).toBeGreaterThan(0.6);
  expect(first).toBeLessThan(0.7);
  expect(pace.scale).toBe(first);
});

test('a very slow look goes to the least scale and no further', () => {
  const pace = createPace();
  expect(run(pace, 90, 200)).toEqual([LEAST_SCALE]);
});

test('it never goes back up while the look is on, and a new look starts at full', () => {
  const pace = createPace();
  run(pace, 40, 30);
  const lowered = pace.scale;
  expect(lowered).toBeLessThan(1);
  expect(run(pace, 8, 600)).toEqual([]);
  expect(pace.scale).toBe(lowered);
  expect(pace.reset()).toBe(true);
  expect(pace.scale).toBe(1);
  expect(pace.reset()).toBe(false);
});

test('stalls and nonsense are not a pace', () => {
  const pace = createPace();
  // A look being built, a tab coming back, a stamp that did not move.
  expect(run(pace, 900, 100)).toEqual([]);
  expect(run(pace, 0, 100)).toEqual([]);
  expect(run(pace, NaN, 100)).toEqual([]);
  expect(pace.scale).toBe(1);
});

test('one long frame among quick ones changes nothing', () => {
  const pace = createPace();
  const changes = [];
  for (let i = 0; i < 400; i++) changes.push(pace.feed(i % 12 === 0 ? 120 : 16.7));
  expect(changes.every((scale) => scale === null)).toBe(true);
});

test('the frames straight after a new look are left out', () => {
  const pace = createPace();
  run(pace, 16.7, 50);
  pace.reset();
  // Eight slow frames while the look settles, then quick ones.
  expect(run(pace, 200, 8)).toEqual([]);
  expect(run(pace, 16.7, 100)).toEqual([]);
});

test('on a screen that has shown it goes faster, anything under 60 a second is slow', () => {
  const pace = createPace();
  // A 120 a second screen: a look at 60 a second is left alone, one at 50 is not.
  expect(run(pace, 8.3, 100)).toEqual([]);
  expect(run(pace, 16.7, 300)).toEqual([]);
  const [first] = run(pace, 20, 30);
  expect(first).toBeGreaterThan(0.8);
  expect(first).toBeLessThan(0.9);
});

test('a screen that is itself slower than 60 a second is not a slow look', () => {
  for (const screen of [20, 20.8]) {
    const pace = createPace();
    expect(run(pace, screen, 600)).toEqual([]);
    // What it has learnt of the screen outlasts the look.
    pace.reset();
    expect(run(pace, screen, 600)).toEqual([]);
    // A look that misses every other frame of that screen is slow all the same.
    expect(run(pace, screen * 2, 30)[0]).toBeLessThan(1);
  }
});

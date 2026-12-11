import { expect, test } from 'vitest';
import { FASTEST, GRAVITY, ride } from '../src/looks/object/riders.js';

const STEP = 1 / 60;
const fresh = () => ({ high: null, rising: 0, aloft: false, ground: null });

test('a bike on level or steadily rising ground stays on it', () => {
  const bike = fresh();
  for (let n = 0; n < 120; n++) {
    const ground = n < 60 ? 2 : 2 + (n - 60) * 5 * STEP;
    expect(ride(bike, ground, STEP)).toBeNull();
    expect(bike.aloft).toBe(false);
    expect(bike.high).toBe(ground);
  }
  expect(bike.rising).toBeCloseTo(5, 5);
});

test('a bike is thrown off the top of a rise, falls as anything does and lands on its wheels', () => {
  const bike = fresh();
  // A ramp that rises at 8 world units a second for half a second and then ends.
  const groundAt = (t) => Math.min(t, 0.5) * 8;
  let highest = 0;
  let landedAt = null;
  let hit = null;
  let leftAt = null;
  for (let n = 0; n <= 150 && landedAt === null; n++) {
    const t = n * STEP;
    const landed = ride(bike, groundAt(t), STEP);
    expect(bike.high).toBeGreaterThanOrEqual(groundAt(t));
    if (bike.aloft && leftAt === null) leftAt = t;
    highest = Math.max(highest, bike.high);
    if (landed !== null) {
      landedAt = t;
      hit = landed;
    }
  }
  expect(leftAt).toBeGreaterThan(0.49);
  expect(leftAt).toBeLessThan(0.55);
  // As high over the ramp's top as a thing thrown up at that speed goes, and as long in the air.
  expect(highest - 4).toBeCloseTo((8 * 8) / (2 * GRAVITY), 0);
  expect(landedAt - leftAt).toBeCloseTo((2 * 8) / GRAVITY, 1);
  expect(hit).toBeGreaterThan(6);
  expect(bike.aloft).toBe(false);
  expect(bike.high).toBe(4);
});

test('a bike never leaves the ground faster than its fastest, however fast the ground rose', () => {
  const bike = fresh();
  const groundAt = (t) => Math.min(t, 0.2) * 60;
  let highest = 0;
  for (let n = 0; n <= 200; n++) {
    ride(bike, groundAt(n * STEP), STEP);
    highest = Math.max(highest, bike.high);
  }
  expect(highest - 12).toBeLessThanOrEqual((FASTEST * FASTEST) / (2 * GRAVITY) + 0.01);
  expect(highest - 12).toBeGreaterThan(1);
  expect(bike.aloft).toBe(false);
});

test('ground that drops away under a level bike leaves it in the air until it falls that far', () => {
  const bike = fresh();
  ride(bike, 5, STEP);
  ride(bike, 5, STEP);
  expect(ride(bike, 0, STEP)).toBeNull();
  // Carried down with the ground, not thrown: it was not rising.
  expect(bike.high).toBe(0);
});

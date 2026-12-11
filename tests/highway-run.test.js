import { beforeEach, describe, expect, it } from 'vitest';
import { WRAP } from '../src/looks/lib/frets.js';
import { advance, now, restart, run } from '../src/looks/lib/highway-run.js';

const STEP = 1 / 60;
let clock = 0;
const board = { rows: 36, spacing: 0.6, speed: 10 };
// Advances from the clock for `seconds`.
function play(seconds, more = {}) {
  const from = clock;
  for (let t = STEP; t <= seconds + 1e-9; t += STEP) {
    clock = from + t;
    advance(clock, { ...board, ...more });
  }
}

describe('the run of the highway', () => {
  beforeEach(() => {
    clock += 100;
    restart();
    advance(clock, board);
  });

  it('starts again at nothing', () => {
    expect(now.total).toBe(0);
    expect(now.dt).toBe(0);
  });

  it('scrolls at 0.55 of the rows speed', () => {
    play(1);
    expect(now.total).toBeCloseTo(1 * 10 * 0.6 * 0.55, 3);
    expect(run.travel.value).toBeCloseTo(now.total, 5);
  });

  it('a second advance at the same time changes nothing', () => {
    play(6);
    const before = now.total;
    for (let i = 0; i < 5; i++) advance(clock, { ...board, speed: 80 });
    expect(now.total).toBe(before);
  });

  it('the board runs 30 past the rows and is never shorter than 75', () => {
    play(0.1);
    expect(now.long).toBe(75);
    expect(run.long.value).toBe(75);
    play(0.1, { rows: 200, spacing: 0.37 });
    expect(now.long).toBeCloseTo(104);
  });

  it('a slow frame moves on by no more than a quarter of a second', () => {
    play(1);
    const before = now.total;
    clock += 0.5;
    advance(clock, board);
    expect(now.dt).toBe(0.25);
    expect(now.total - before).toBeCloseTo(0.25 * 10 * 0.6 * 0.55, 6);
  });

  it('a long time away is a pause, not a new start', () => {
    play(5);
    const before = now.total;
    // Five seconds with no frames (a hidden tab, a stall).
    clock += 5;
    advance(clock, board);
    expect(now.dt).toBe(0);
    expect(now.total).toBe(before);
    // Time going backwards is taken the same way.
    clock -= 50;
    advance(clock, board);
    expect(now.total).toBe(before);
  });

  it('restart() starts it again', () => {
    play(5);
    restart();
    clock += 0.01;
    advance(clock, board);
    expect(now.total).toBe(0);
    expect(now.dt).toBe(0);
  });

  it('wraps the uniform, not the total', () => {
    play(20, { speed: 4000, spacing: 0.6 });
    expect(now.total).toBeGreaterThan(WRAP);
    expect(run.travel.value).toBeCloseTo(now.total % WRAP, 2);
    expect(run.travel.value).toBeLessThan(WRAP);
  });
});

import { describe, expect, test } from 'vitest';
import { FrameRing, LAG_TOLERANCE_SEC, MOST_HOLD_SEC, READ_BEHIND_SEC, STALE_SEC } from '../src/audio/frame-ring.js';

const WIDTH = 128;
const RATE = 240;
const filled = (value) => new Float32Array(WIDTH).fill(value);

// Pushes one frame whose page-time arrival is its audio position plus four seconds.
function push(ring, position, value) {
  ring.push(position, filled(value), 0, position + 4);
}

function twoFrames(gap) {
  const ring = new FrameRing(WIDTH, RATE, 2);
  push(ring, 1.0, 0);
  push(ring, 1.0 + gap, 1);
  return ring;
}

describe('FrameRing', () => {
  test('a read between two frames interpolates', () => {
    const ring = twoFrames(1 / RATE);
    const out = new Float32Array(WIDTH);
    expect(ring.read(5.0 + READ_BEHIND_SEC + 0.5 / RATE, out)).toBe(true);
    for (const value of out) expect(Math.abs(value - 0.5)).toBeLessThan(0.02);
  });

  test('a held read gives the frame from that long before, up to the most allowed', () => {
    const ring = new FrameRing(WIDTH, RATE, 2);
    // A ramp: each frame's value is its audio position.
    for (let i = 0; i <= RATE * 1.5; i++) push(ring, 1 + i / RATE, 1 + i / RATE);
    const out = new Float32Array(WIDTH);
    const t = 2.5 + 4 + READ_BEHIND_SEC;
    expect(ring.read(t, out)).toBe(true);
    expect(out[0]).toBeCloseTo(2.5, 3);
    ring.hold = 0.2;
    expect(ring.read(t, out)).toBe(true);
    expect(out[0]).toBeCloseTo(2.3, 3);
    ring.hold = 5;
    expect(ring.read(t, out)).toBe(true);
    expect(out[0]).toBeCloseTo(2.5 - MOST_HOLD_SEC, 3);
    ring.hold = -1;
    expect(ring.read(t, out)).toBe(true);
    expect(out[0]).toBeCloseTo(2.5, 3);
  });

  test('a read past the newest frame returns the newest', () => {
    const ring = twoFrames(1 / RATE);
    const out = new Float32Array(WIDTH);
    const newest = 1.0 + 1 / RATE;
    const t = newest + 4 + READ_BEHIND_SEC + LAG_TOLERANCE_SEC * 0.5;
    expect(ring.read(t, out)).toBe(true);
    for (const value of out) expect(value).toBe(1);
  });

  test('nothing is read once frames stop arriving', () => {
    const ring = twoFrames(1 / RATE);
    const out = new Float32Array(WIDTH).fill(-1);
    const arrival = 5.0 + 1 / RATE;
    expect(ring.read(arrival + STALE_SEC + 0.1, out)).toBe(false);
    for (const value of out) expect(value).toBe(-1);
  });

  test('a gap in the audio is not interpolated across', () => {
    const ring = twoFrames(0.1);
    const out = new Float32Array(WIDTH);
    expect(ring.read(5.05 + READ_BEHIND_SEC, out)).toBe(true);
    for (const value of out) expect(value).toBe(0);
  });

  test('after the audio clock stands still, frames are read again as soon as they come', () => {
    for (const gap of [0.2, 1, 5]) {
      const ring = new FrameRing(WIDTH, RATE, 2);
      const out = new Float32Array(WIDTH);
      let i = 0;
      for (; i < RATE * 3; i++) ring.push(i / RATE, filled(0), 0, 10 + i / RATE);
      // The audio stops for `gap` seconds of page time, then carries on from where it was.
      const at = 10 + i / RATE + gap;
      ring.push(i / RATE, filled(1), 0, at);
      expect(ring.read(at, out), String(gap)).toBe(true);
    }
  });

  test('frames held up by a busy page and handed over together are read at once', () => {
    const ring = new FrameRing(WIDTH, RATE, 2);
    const out = new Float32Array(WIDTH);
    let i = 0;
    for (; i < RATE * 3; i++) ring.push(i / RATE, filled(0), 0, 10.003 + i / RATE);
    // The page is busy for 300 ms, and the frames made meanwhile arrive together.
    const end = i + RATE * 0.3;
    const at = 10.003 + end / RATE;
    for (; i < end; i++) ring.push(i / RATE, filled(1), 0, at);
    expect(ring.read(at, out)).toBe(true);
    expect(out[0]).toBe(1);
  });

  test('a clock that drifts against the page clock is followed, with no read missed', () => {
    for (const ppm of [-500, 500]) {
      const ring = new FrameRing(WIDTH, RATE, 2);
      const frame = filled(0);
      const out = new Float32Array(WIDTH);
      let missed = 0;
      let mostBehind = 0;
      for (let i = 0; i < RATE * 600; i++) {
        const position = i / RATE;
        // Ten minutes of arrivals a few ms late by varying amounts, on a page clock that
        // runs `ppm` parts in a million faster or slower than the audio clock.
        const at = 100 + position * (1 + ppm * 1e-6) + 0.002 + (0.003 * ((i * 7919) % 13)) / 13;
        frame.fill(position);
        ring.push(position, frame, 0, at);
        if (i % 4 !== 0) continue;
        if (!ring.read(at, out)) missed += 1;
        else mostBehind = Math.max(mostBehind, position - out[0]);
      }
      expect(missed, String(ppm)).toBe(0);
      expect(mostBehind, String(ppm)).toBeLessThan(0.02);
    }
  });

  test('takeLateness reports the mean lateness since the last call', () => {
    const ring = new FrameRing(WIDTH, RATE, 2);
    ring.push(1.0, filled(0), 0, 5.0);
    ring.push(1.0 + 1 / RATE, filled(0), 0, 5.0 + 1 / RATE + 0.01);
    expect(ring.takeLateness()).toBeCloseTo(5, 5);
    expect(ring.takeLateness()).toBe(0);
  });
});

import { describe, expect, it } from 'vitest';
import { cornersLayout } from '../src/looks/lib/filter-osd.js';

const THIRTY = { columns: 12, rows: 2 };
// The dot-matrix letters' own measures: five dots across and seven down, a dot three
// canvas pixels square, and two pixels of dark edge round every dot.
const DOT = 3;
const CAP = 7 * DOT;
const ADVANCE = (5 + 1) * DOT;
const ROW = CAP + 2 * 2 + 4;
const wanted = 12 * ADVANCE + 4;

describe('the corners layout', () => {
  it('sizes the dots from the screen height, so the lettering keeps its share of the picture', () => {
    // A screen 16 times as tall takes many more device pixels a dot, round as the whole
    // pixels allow, so the lettering covers the same share of the picture.
    const taller = cornersLayout(3840, 2160, THIRTY);
    const biggest = cornersLayout(30720, 17280, THIRTY);
    expect(biggest.dots).toBeGreaterThan(taller.dots);
    // The scale a capital takes of the picture's height is about `cap`, at any size above
    // the bottom of one device pixel a dot.
    for (const h of [2160, 4320, 8640, 17280]) expect(Math.abs((cornersLayout((h * 16) / 9, h, THIRTY).dots * CAP) / h - 0.026)).toBeLessThan(0.004);
  });

  it('the room at the edges keeps its share of the screen, so the blocks stay in their corners', () => {
    const small = cornersLayout(1920, 1080, THIRTY);
    const large = cornersLayout(3840, 2160, THIRTY);
    expect(large.room[0]).toBe(small.room[0] * 2);
    // The height's room is a share of the height, whole pixels: within a pixel of twice.
    expect(Math.abs(large.room[1] - small.room[1] * 2)).toBeLessThanOrEqual(1);
  });

  it('keeps the two blocks apart across the width, so the lettering is not cut off', () => {
    // Every size the page is likely to be drawn at: from a small window to a large one, at
    // up to twice the density the page allows.
    for (const [w, h] of [[640, 360], [720, 1280], [1280, 720], [1920, 1080], [2560, 1440], [3840, 2160]]) {
      const laid = cornersLayout(w, h, THIRTY);
      const across = w - laid.room[0] * 2;
      expect(laid.width * laid.dots * 2, `${w}x${h}`).toBeLessThanOrEqual(across);
      expect(laid.dots, `${w}x${h}`).toBeGreaterThanOrEqual(1);
    }
  });

  it('never shrinks a dot below one device pixel, however small the screen', () => {
    for (const [w, h] of [[80, 60], [160, 120], [320, 240], [480, 854]]) expect(cornersLayout(w, h, THIRTY).dots).toBeGreaterThanOrEqual(1);
  });

  it('the blocks are their columns wide and their rows tall, whatever the dots', () => {
    const laid = cornersLayout(1920, 1080, THIRTY);
    expect(laid.width).toBe(wanted);
    expect(laid.height).toBe(2 * ROW);
  });
});

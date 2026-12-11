import { describe, expect, it } from 'vitest';
import {
  PUDDLE_DEPTH,
  createWater,
  fillMask,
  heightAt,
  HEIGHT_MIN,
  HEIGHT_SPAN,
} from './apron-field';
import { QUAY } from './quay';

const yard = { rect: { x0: -44, z0: -40, w: 76, h: 80 }, quayX: 30, yard: true };
const office = { ...yard, yard: false };

/** When the water level is level, what proportion of the ground on the site is puddles. */
const wetShare = (opts: typeof yard, level: number) => {
  let wet = 0,
    all = 0;
  for (let x = -40; x < 28; x += 0.5)
    for (let z = -35; z < 35; z += 0.5) {
      all += 1;
      if (level - heightAt(x, z, opts) > PUDDLE_DEPTH) wet += 1;
    }
  return wet / all;
};
/** The amount of rainfall is the water level after seconds seconds (the start is based on the balance of start). */
const levelAfter = (start: number, rain: number, seconds: number) => {
  const water = createWater(start);
  for (let t = 0; t < seconds; t += 1 / 30) water.update(1 / 30, rain);
  return water.level;
};

describe('apron water', () => {
  it('fills only the yard pits in a drizzle and spreads in a downpour', () => {
    const drizzle = wetShare(yard, levelAfter(0, 0, 600)),
      opening = wetShare(yard, createWater(0.6).level),
      downpour = wetShare(yard, levelAfter(0.6, 1, 600));
    expect(drizzle).toBeGreaterThan(0.002);
    expect(drizzle).toBeLessThan(0.04);
    expect(opening).toBeGreaterThan(drizzle);
    expect(downpour).toBeGreaterThan(0.12);
    // There are no puddles in the office: the light rain is almost dry, and there are scattered puddles at the beginning.
    expect(wetShare(office, levelAfter(0, 0, 600))).toBeLessThan(0.005);
    expect(wetShare(office, createWater(0.6).level)).toBeGreaterThan(0.005);
  });

  it('rises within a minute when the rain gets heavy and falls back slowly', () => {
    const start = createWater(0.6).level,
      risen = levelAfter(0.6, 1, 60),
      full = levelAfter(0.6, 1, 600);
    expect(risen - start).toBeGreaterThan(0.5 * (full - start));
    expect(levelAfter(1, 0, 30)).toBeGreaterThan(createWater(0).level);
  });

  it('keeps the quay edge drained', () => {
    const level = levelAfter(0.6, 1, 600);
    for (let z = -30; z < 30; z += 0.7)
      expect(level - heightAt(29.8, z, yard)).toBeLessThan(PUDDLE_DEPTH);
  });

  it('stores the height so the shader and isPuddle agree to half a millimetre', () => {
    const { data, w, h } = fillMask(0.5, yard, QUAY.rails);
    for (const [x, z] of [
      [-26.8, 3.4],
      [4, 3.4],
      [-10, -10],
    ] as const) {
      const c = Math.round((x - yard.rect.x0) / 0.5 - 0.5),
        r = Math.round((z - yard.rect.z0) / 0.5 - 0.5),
        stored = HEIGHT_MIN + (data[(r * w + c) * 4]! / 255) * HEIGHT_SPAN,
        cx = yard.rect.x0 + (c + 0.5) * (yard.rect.w / w),
        cz = yard.rect.z0 + (r + 0.5) * (yard.rect.h / h);
      expect(Math.abs(stored - heightAt(cx, cz, yard))).toBeLessThan(0.0005);
    }
  });
});

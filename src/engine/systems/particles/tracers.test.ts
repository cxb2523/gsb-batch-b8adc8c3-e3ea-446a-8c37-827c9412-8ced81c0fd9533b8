import { describe, expect, it } from 'vitest';
import { ParticleStore } from './store';
import { createTracers } from './tracers';

const still = { x: 0, y: 0, z: 0 };
/** One frame like in-game: emit segments, then step both layers. */
const frame = (
  t: ReturnType<typeof createTracers>,
  glow: ParticleStore,
  haze: ParticleStore,
  dt: number,
) => {
  t.update(dt);
  glow.step(dt, still, 0);
  haze.step(dt, still, 0);
};

describe('tracers', () => {
  it('draws a glowing line only for tracer rounds and lays vapor behind every round', () => {
    const glow = new ParticleStore(512),
      haze = new ParticleStore(512),
      t = createTracers(glow, haze);
    t.fire({ x: 0, y: 1, z: 0 }, { x: 40, y: 1, z: 0 }, { tracer: false });
    frame(t, glow, haze, 1 / 60);
    expect(glow.count).toBe(0);
    expect(haze.count).toBeGreaterThan(0);
    frame(t, glow, haze, 1);
    t.fire({ x: 0, y: 1, z: 0 }, { x: 40, y: 1, z: 0 }, { tracer: true });
    frame(t, glow, haze, 1 / 60);
    expect(glow.count).toBeGreaterThan(0);
  });

  it('joins the glowing line from frame to frame without gaps or overlaps', () => {
    const glow = new ParticleStore(512),
      haze = new ParticleStore(512),
      t = createTracers(glow, haze),
      covered: [number, number][] = [];
    t.fire({ x: 0, y: 0, z: 0 }, { x: 200, y: 0, z: 0 }, { trail: false });
    for (let n = 0; n < 6; n += 1) {
      frame(t, glow, haze, 1 / 60);
      // Brightest segment each frame is what was swept this frame
      let best = 0;
      for (let i = 1; i < glow.count; i += 1)
        if (glow.f.r[i]! > glow.f.r[best]! && Math.abs(glow.f.nx[i]!) > 1) best = i;
      const half = Math.abs(glow.f.nx[best]!) / 2;
      covered.push([glow.f.px[best]! - half, glow.f.px[best]! + half]);
    }
    for (let n = 1; n < covered.length; n += 1)
      expect(covered[n]![0]).toBeCloseTo(covered[n - 1]![1], 3);
  });

  it('draws the glowing line only along the path the bullet has flown', () => {
    const glow = new ParticleStore(512),
      haze = new ParticleStore(512),
      t = createTracers(glow, haze);
    t.fire({ x: 0, y: 0, z: 0 }, { x: 100, y: 0, z: 0 });
    frame(t, glow, haze, 1 / 60);
    // 900 m/s for 1/60 s → 15 m
    for (let i = 0; i < glow.count; i += 1) {
      const half = Math.abs(glow.f.nx[i]!) / 2;
      expect(glow.f.px[i]! + half).toBeLessThanOrEqual(15.01);
      expect(glow.f.px[i]! - half).toBeGreaterThanOrEqual(0);
    }
  });

  it('forgets a round once it has landed and its afterglow has faded', () => {
    const glow = new ParticleStore(512),
      haze = new ParticleStore(512),
      t = createTracers(glow, haze);
    t.fire({ x: 0, y: 0, z: 0 }, { x: 20, y: 0, z: 0 });
    frame(t, glow, haze, 1 / 60);
    expect(t.count).toBe(1);
    for (let n = 0; n < 60; n += 1) frame(t, glow, haze, 1 / 60);
    expect(t.count).toBe(0);
    frame(t, glow, haze, 1 / 60);
    expect(glow.count).toBe(0);
  });
});

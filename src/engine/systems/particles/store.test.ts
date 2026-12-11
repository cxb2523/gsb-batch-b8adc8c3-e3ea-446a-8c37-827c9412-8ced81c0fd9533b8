import { describe, expect, it } from 'vitest';
import { Floor, ParticleStore, emberColor } from './store';

const still = { x: 0, y: 0, z: 0 };
const run = (s: ParticleStore, seconds: number, dt = 1 / 60, wind = still) => {
  for (let t = 0; t < seconds; t += dt) s.step(dt, wind, t);
};
const alive = (s: ParticleStore) => Array.from({ length: s.count }, (_, i) => s.f.px[i]);

describe('particle store', () => {
  it('drops particles when their life runs out and keeps the rest', () => {
    const s = new ParticleStore(8);
    s.spawn(1, 1, 0, 0.5, 0.1);
    s.spawn(7, 1, 0, 2, 0.1);
    run(s, 1);
    expect(alive(s)).toEqual([7]);
  });

  it('makes room for a new particle by dropping the one furthest through its life', () => {
    const s = new ParticleStore(2);
    s.spawn(1, 0, 0, 1, 0.1);
    s.spawn(2, 0, 0, 10, 0.1);
    run(s, 0.5);
    s.spawn(3, 0, 0, 1, 0.1);
    expect(alive(s).sort()).toEqual([2, 3]);
  });

  it('falls under gravity and bounces about e² as high each time', () => {
    const s = new ParticleStore(1),
      i = s.spawn(0, 2, 0, 10, 0.01);
    s.f.fall[i] = 9.81;
    s.f.floorY[i] = 0;
    s.f.bounce[i] = 0.4;
    s.u.floor[i] = Floor.Bounce;
    const peaks: number[] = [];
    let peak = 0;
    for (let t = 0; t < 3; t += 1 / 240) {
      const before = s.f.vy[0]!;
      s.step(1 / 240, still, t);
      expect(s.f.py[0]).toBeGreaterThanOrEqual(0);
      // The highest point of this jump at each landing (with a positive negative velocity) starts at the next drop. Down
      if (before < 0 && s.f.vy[0]! > 0) peak = 0;
      peak = Math.max(peak, s.f.py[0]!);
      if (before > 0 && s.f.vy[0]! <= 0) peaks.push(peak);
    }
    expect(peaks.length).toBeGreaterThan(1);
    expect(peaks[0]! / 2).toBeCloseTo(0.16, 1);
    expect(peaks[1]!).toBeLessThan(peaks[0]!);
  });

  it('keeps bouncing particles moving when they touch the floor going up', () => {
    const s = new ParticleStore(1),
      i = s.spawn(0, -0.01, 0, 5, 0.01);
    s.f.vy[i] = 2;
    s.f.vx[i] = 1;
    s.f.floorY[i] = 0;
    s.u.floor[i] = Floor.Bounce;
    run(s, 0.05);
    expect(s.f.vy[0]).toBeGreaterThan(1.9);
    expect(s.f.vx[0]).toBeCloseTo(1, 5);
  });

  it('settles at the wind speed minus the drag-limited fall speed', () => {
    const s = new ParticleStore(1),
      i = s.spawn(0, 100, 0, 10, 0.1);
    s.f.drag[i] = 12;
    s.f.fall[i] = 9.81;
    run(s, 2, 1 / 30, { x: 3, y: 0, z: 0 });
    expect(s.f.vx[0]).toBeCloseTo(3, 3);
    expect(s.f.vy[0]).toBeCloseTo(-9.81 / 12, 3);
  });

  it('cools hot particles until their red glow is gone', () => {
    const s = new ParticleStore(1),
      i = s.spawn(0, 0, 0, 5, 0.01);
    s.f.temp0[i] = 2_000;
    s.f.cool[i] = 0.2;
    const [r0, g0, b0] = emberColor(s.temperature(i), 2_000);
    expect(r0).toBeCloseTo(1, 5);
    expect(r0).toBeGreaterThan(g0);
    expect(g0).toBeGreaterThan(b0);
    run(s, 0.25);
    const [r1, g1] = emberColor(s.temperature(0), 2_000);
    expect(r1).toBeLessThan(r0);
    expect(g1 / r1).toBeLessThan(g0 / r0);
    // 900 K's red light is about one in a million of 2,000 K's.
    expect(emberColor(900, 2_000)[0]).toBeLessThan(1e-5);
    // 6,500 K approaches white
    const [rw, , bw] = emberColor(6_500, 6_500);
    expect(bw / rw).toBeGreaterThan(0.8);
  });

  it('draws a one-frame flash at least once even when the frame is longer than its life', () => {
    const s = new ParticleStore(4);
    s.spawn(0, 0, 0, 1 / 60, 0.1);
    // 30 frames per second: one step beyond life, but this frame has to be painted.
    s.step(1 / 30, still, 0);
    expect(s.count).toBe(1);
    s.step(1 / 30, still, 0);
    expect(s.count).toBe(0);
  });
});

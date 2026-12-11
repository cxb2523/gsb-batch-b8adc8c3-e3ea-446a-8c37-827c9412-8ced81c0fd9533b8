import { describe, expect, it } from 'vitest';
import { createLightPool, type PoolLight } from './light-pool';

const mk = (): PoolLight & { at: number[]; col: number } => {
  const l = {
    at: [0, 0, 0],
    col: 0,
    distance: 0,
    intensity: 5,
    position: { set: (x: number, y: number, z: number) => void (l.at = [x, y, z]) },
    color: { set: (c: number) => void (l.col = c) },
  };
  return l;
};

describe('light pool', () => {
  it('flashes a light that fades to zero over its duration', () => {
    const lights = [mk(), mk()];
    const pool = createLightPool(lights);
    expect(lights[0]!.intensity).toBe(0);
    pool.flash({ x: 1, y: 2, z: 3 }, 0xff0000, 40, 9, 0.1);
    expect(lights[0]).toMatchObject({ at: [1, 2, 3], col: 0xff0000, distance: 9, intensity: 40 });
    pool.update(0.05);
    expect(lights[0]!.intensity).toBeCloseTo(20);
    pool.update(0.06);
    expect(lights[0]!.intensity).toBe(0);
  });

  it('lends held lights that flashes never steal, and takes them back on release', () => {
    const lights = [mk(), mk()];
    const pool = createLightPool(lights);
    const held = pool.acquire();
    expect(held?.light).toBe(lights[0]);
    pool.flash({ x: 0, y: 0, z: 0 }, 0xffffff, 10, 5, 1);
    pool.flash({ x: 9, y: 9, z: 9 }, 0xffffff, 10, 5, 1);
    expect(lights[0]!.at).toEqual([0, 0, 0]);
    expect(lights[1]!.at).toEqual([9, 9, 9]);
    expect(pool.acquire()).toBe(null);
    if (held?.light) {
      held.light.intensity = 7;
    }
    pool.update(10);
    expect(lights[0]!.intensity).toBe(7);
    held?.release();
    expect(lights[0]!.intensity).toBe(0);
    expect(pool.acquire()?.light).toBe(lights[0]);
  });
});

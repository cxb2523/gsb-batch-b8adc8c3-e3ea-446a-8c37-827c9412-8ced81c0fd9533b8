import { describe, expect, it } from 'vitest';

import { CUBE_FACES } from './sky';

/** WebGPU / GL cubemap sampling: major axis picks face, (sc, tc) / |ma| → in-face (s, t), t downward. */
const sampleFace = (d: number[]): { face: number; s: number; t: number } => {
  const [x, y, z] = d as [number, number, number];
  const ax = Math.abs(x);
  const ay = Math.abs(y);
  const az = Math.abs(z);
  if (ax >= ay && ax >= az)
    return x > 0 ? { face: 0, s: -z / ax, t: -y / ax } : { face: 1, s: z / ax, t: -y / ax };
  if (ay >= az)
    return y > 0 ? { face: 2, s: x / ay, t: z / ay } : { face: 3, s: x / ay, t: -z / ay };
  return z > 0 ? { face: 4, s: x / az, t: -y / az } : { face: 5, s: -x / az, t: -y / az };
};

describe('cube face bases match cube sampling', () => {
  it('ndc (x, y) on face f samples face f at s = x, t = -y', () => {
    CUBE_FACES.forEach(([r, u, f], face) => {
      for (const [nx, ny] of [
        [0, 0],
        [0.5, 0.25],
        [-0.7, 0.6],
        [0.9, -0.8],
      ] as const) {
        const d = [0, 1, 2].map((i) => f[i]! + nx * r[i]! + ny * u[i]!);
        const got = sampleFace(d);
        expect(got.face).toBe(face);
        expect(got.s).toBeCloseTo(nx, 10);
        expect(got.t).toBeCloseTo(-ny, 10);
      }
    });
  });
});

import { describe, expect, it } from 'vitest';
import { fillRainOcclusion, RAIN_OCC_MAX_H } from './rain-occlusion';

describe('rain occlusion height map', () => {
  it('encodes highest overhead box height and ignores low curbs <= 0.5 m', () => {
    const rect = { x0: -10, z0: -10, w: 20, h: 20 };
    const data = fillRainOcclusion(
      [
        // Low curb (0.3 m): should be ignored
        { min: { x: -8, y: 0, z: -8 }, max: { x: -4, y: 0.3, z: -4 } },
        // Container (2.6 m)
        { min: { x: -2, y: 0, z: -2 }, max: { x: 2, y: 2.6, z: 2 } },
        // Taller crane deck overlapping part of container (12.0 m)
        { min: { x: 0, y: 11.5, z: -2 }, max: { x: 2, y: 12.0, z: 2 } },
      ],
      rect,
      0,
      20,
    );

    const sampleAt = (x: number, z: number): number => {
      const c = Math.floor(x - rect.x0);
      const r = Math.floor(z - rect.z0);
      return (data[(r * 20 + c) * 4]! / 255) * RAIN_OCC_MAX_H;
    };

    // Open sky & low curb stay 0
    expect(sampleAt(-9, -9)).toBe(0);
    expect(sampleAt(-6, -6)).toBe(0);
    // Container top encodes ~2.6 m
    expect(sampleAt(-1, 0)).toBeCloseTo(2.6, 0);
    // Overlapping crane deck takes the maximum (~12.0 m)
    expect(sampleAt(1, 0)).toBeCloseTo(12.0, 0);
  });
});

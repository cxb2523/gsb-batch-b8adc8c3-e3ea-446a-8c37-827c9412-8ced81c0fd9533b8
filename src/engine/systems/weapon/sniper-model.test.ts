import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from '../../three/binds';
import { buildSniperModel, SNIPER } from './sniper-model';

const tris = (geo: BufferGeometry): number =>
  (geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0)) / 3;

const bounds = (geo: BufferGeometry) => {
  const pos = geo.getAttribute('position')!,
    min: [number, number, number] = [Infinity, Infinity, Infinity],
    max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i += 1) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let k = 0; k < 3; k += 1) {
      min[k] = Math.min(min[k]!, p[k]!);
      max[k] = Math.max(max[k]!, p[k]!);
    }
  }
  return { min, max };
};

describe('KR-338 Warden model', () => {
  const geos = buildSniperModel();

  it('stays inside the triangle budget', () => {
    const total = Object.values(geos).reduce((sum, g) => sum + tris(g), 0);
    expect(total).toBeGreaterThan(2000);
    // Rounded 3-segment bevels and filleted outlines (model-kit EDGE_SEGMENTS) roughly triple the faces; one viewmodel on screen
    expect(total).toBeLessThanOrEqual(24000);
  });

  it('keeps every channel finite and clear of the near plane', () => {
    const local = { mag: SNIPER.magPos, round: SNIPER.magPos } as Record<string, readonly number[]>;
    for (const [name, geo] of Object.entries(geos)) {
      const pos = geo.getAttribute('position')!;
      expect(pos.count).toBeGreaterThan(0);
      const dz = local[name]?.[2] ?? 0;
      for (let i = 0; i < pos.count; i += 1) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i))).toBe(true);
        expect(pos.getZ(i) + dz).toBeLessThan(0.17);
      }
    }
  });

  it('ends the barrel at the muzzle anchor, the front of the whole gun', () => {
    expect(bounds(geos.gun).min[2]).toBeCloseTo(SNIPER.muzzle[2], 3);
    for (const geo of Object.values(geos)) {
      expect(bounds(geo).min[2]).toBeGreaterThanOrEqual(SNIPER.muzzle[2] - 1e-6);
    }
  });

  it('puts the bolt handle and its knob on the right side', () => {
    const { min, max } = bounds(geos.handle);
    expect(SNIPER.handlePos[0]).toBeGreaterThan(0);
    expect(max[0]).toBeGreaterThan(0.06);
    expect(min[0]).toBeGreaterThan(-0.012);
    const [hx, hy, hz] = SNIPER.handlePos;
    expect(hx).toBeLessThan(max[0]);
    expect(hy).toBeGreaterThan(min[1]);
    expect(hz).toBeGreaterThan(min[2]);
    expect(hz).toBeLessThan(max[2]);
  });
});

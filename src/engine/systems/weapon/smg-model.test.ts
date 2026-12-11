import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from '../../three/binds';
import { buildSmgModel, SMG } from './smg-model';

const tris = (geo: BufferGeometry): number =>
  (geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0)) / 3;

/** Axis-aligned bounds of a channel: [min, max] per axis. */
const bounds = (geo: BufferGeometry) => {
  const pos = geo.getAttribute('position')!,
    min = [Infinity, Infinity, Infinity],
    max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i += 1) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let a = 0; a < 3; a += 1) {
      min[a] = Math.min(min[a]!, p[a]!);
      max[a] = Math.max(max[a]!, p[a]!);
    }
  }
  return { min, max };
};

describe('VX-9 Kestrel model', () => {
  const geos = buildSmgModel();

  it('stays inside the triangle budget', () => {
    const total = Object.values(geos).reduce((sum, g) => sum + tris(g), 0);
    expect(total).toBeGreaterThan(1500);
    // Rounded 3-segment bevels and filleted outlines (model-kit EDGE_SEGMENTS) roughly triple the faces; one viewmodel on screen
    expect(total).toBeLessThanOrEqual(25000);
  });

  it('keeps every channel finite and clear of the near plane', () => {
    const local = { mag: SMG.magPos, round: SMG.magPos } as Record<string, readonly number[]>;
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

  it('ends the barrel at the muzzle anchor', () => {
    expect(bounds(geos.gun).min[2]).toBeCloseTo(SMG.muzzle[2], 3);
  });

  it('tops the front post and the rear aperture on the sight line', () => {
    // Nothing of the gun rises far above the iron-sight line (the front hood rings it)
    const top = Math.max(bounds(geos.ano).max[1]!, bounds(geos.gun).max[1]!);
    expect(top).toBeGreaterThan(SMG.sightY);
    expect(top).toBeLessThan(SMG.sightY + 0.009);
  });

  it('puts the charging handle at its anchor on the left of the cocking tube', () => {
    const { min, max } = bounds(geos.handle);
    const [hx, hy, hz] = SMG.handlePos;
    expect(min[0]).toBeLessThan(hx);
    expect(max[0]).toBeLessThan(0);
    expect(min[1]).toBeLessThan(hy);
    expect(max[1]).toBeGreaterThan(hy);
    expect(min[2]).toBeLessThan(hz);
    expect(max[2]).toBeGreaterThan(hz);
  });

  it('hangs a magazine of the declared length that curves forward', () => {
    const { min, max } = bounds(geos.mag);
    expect(max[1]).toBeLessThan(0.01);
    expect(-min[1]!).toBeGreaterThan(SMG.magLen * 0.9);
    // The floorplate sits ahead of the feed lips (toward -Z)
    expect(min[2]).toBeLessThan(-0.03);
  });
});

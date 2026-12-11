import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from '../../three/binds';
import { buildShotgunModel, SHOTGUN } from './shotgun-model';

const tris = (g: BufferGeometry): number =>
  (g.index ? g.index.count : (g.getAttribute('position')?.count ?? 0)) / 3;

describe('M87 Breacher (870-pattern pump gun) model', () => {
  it('keeps the rig anchors that hands, pump and shell loading are tuned to', () => {
    expect(SHOTGUN).toEqual({
      name: 'M87 Breacher',
      muzzle: [0, 0.008, -0.578],
      eject: [0.022, 0.008, -0.035],
      sightY: 0.048,
      magPos: [0, -0.032, -0.055],
      boltTravel: 0.088,
      grip: [0, -0.095, 0.072],
      foregrip: [-0.018, -0.044, -0.305],
      handlePos: [-0.024, -0.018, -0.305],
    });
  });

  it('stays within the triangle budget and the stock envelope', () => {
    const geos = buildShotgunModel();
    let total = 0;
    for (const g of Object.values(geos)) {
      total += tris(g);
      const pos = g.getAttribute('position');
      expect(pos?.count ?? 0).toBeGreaterThan(0);
      for (let i = 0; i < (pos?.count ?? 0); i += 1) {
        expect(Number.isFinite(pos!.getX(i) + pos!.getY(i) + pos!.getZ(i))).toBe(true);
      }
    }
    // Rounded 3-segment bevels and filleted outlines (model-kit EDGE_SEGMENTS) roughly triple the faces; one viewmodel on screen
    expect(total).toBeLessThanOrEqual(22000);
    for (const key of ['ano', 'gun', 'poly', 'plain', 'bolt', 'handle'] as const) {
      const pos = geos[key].getAttribute('position')!;
      let maxZ = -Infinity,
        minZ = Infinity;
      for (let i = 0; i < pos.count; i += 1) {
        maxZ = Math.max(maxZ, pos.getZ(i));
        minZ = Math.min(minZ, pos.getZ(i));
      }
      expect(maxZ, key).toBeLessThan(0.17);
      expect(minZ, key).toBeGreaterThanOrEqual(SHOTGUN.muzzle[2] - 1e-6);
    }
  });
});

import { describe, expect, it } from 'vitest';
import type { BufferGeometry } from '../../three/binds';
import { buildPistolModel, PISTOL } from './pistol-model';

const tris = (geo: BufferGeometry): number => {
  const idx = geo.index;
  return idx ? idx.count / 3 : (geo.getAttribute('position')?.count ?? 0) / 3;
};

const bounds = (geo: BufferGeometry) => {
  const pos = geo.getAttribute('position')!;
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i += 1) {
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let k = 0; k < 3; k += 1) {
      min[k] = Math.min(min[k]!, p[k]!);
      max[k] = Math.max(max[k]!, p[k]!);
    }
  }
  return { min, max };
};

describe('P12 pistol model', () => {
  const geos = buildPistolModel();

  it('keeps the rig anchors other systems read', () => {
    expect(PISTOL).toMatchObject({
      muzzle: [0, 0.006, -0.172],
      eject: [0.015, 0.01, -0.032],
      sightY: 0.028,
      magPos: [0, -0.028, 0.022],
      magLen: 0.118,
      magUpper: 0.046,
      magHalf: 0.01,
      magRake: -0.26,
      boltTravel: 0.044,
      grip: [0, -0.078, 0.038],
      foregrip: [-0.018, -0.062, 0.015],
      handlePos: [-0.017, 0.004, -0.03],
    });
  });

  it('stays inside the triangle budget with every channel filled', () => {
    let total = 0;
    for (const [key, geo] of Object.entries(geos)) {
      const n = tris(geo);
      expect(n, key).toBeGreaterThan(0);
      total += n;
    }
    // Rounded 3-segment bevels and filleted outlines (model-kit EDGE_SEGMENTS) roughly triple the faces; one viewmodel on screen
    expect(total).toBeLessThanOrEqual(21000);
  });

  it('keeps the muzzle ahead of the gun and everything behind the near plane limit', () => {
    for (const key of ['ano', 'gun', 'poly', 'plain', 'bolt', 'handle'] as const) {
      const { min, max } = bounds(geos[key]);
      expect(min[2]!, key).toBeGreaterThanOrEqual(PISTOL.muzzle[2]);
      expect(max[2]!, key).toBeLessThan(0.17);
    }
  });

  it('puts the sights on the sight line', () => {
    const { max } = bounds(geos.bolt);
    expect(max[1]!).toBeGreaterThan(PISTOL.sightY);
    expect(max[1]!).toBeLessThan(PISTOL.sightY + 0.006);
  });
});

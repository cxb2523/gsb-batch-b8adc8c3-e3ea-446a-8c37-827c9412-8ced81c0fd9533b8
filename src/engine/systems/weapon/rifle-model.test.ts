import { describe, expect, it } from 'vitest';
import { Vector3, type BufferGeometry } from '../../three/binds';
import { buildRifleModel, buildRifleSelector, MAG, RIFLE } from './rifle-model';
import { TR4_RIG_SPEC } from './rig-spec';

const tris = (geo: BufferGeometry): number =>
  (geo.index ? geo.index.count : (geo.getAttribute('position')?.count ?? 0)) / 3;

const bounds = (geo: BufferGeometry) => {
  const pos = geo.getAttribute('position')!;
  const min: [number, number, number] = [Infinity, Infinity, Infinity],
    max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.count; i += 1) {
    const v = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let k = 0; k < 3; k += 1) {
      min[k] = Math.min(min[k]!, v[k]!);
      max[k] = Math.max(max[k]!, v[k]!);
    }
  }
  return { min, max };
};

describe('slot-1 rifle model', () => {
  const geos = buildRifleModel();
  const body = [geos.ano, geos.gun, geos.poly, geos.plain];

  it('stays inside the triangle budget', () => {
    const total =
      Object.values(geos).reduce((sum, g) => sum + tris(g), 0) + tris(buildRifleSelector());
    expect(total).toBeGreaterThan(2500);
    // Rounded 3-segment bevels and filleted outlines (model-kit EDGE_SEGMENTS) roughly triple the faces; one viewmodel on screen
    expect(total).toBeLessThanOrEqual(25000);
  });

  it('keeps every channel finite, non-empty and clear of the near plane', () => {
    const local = { mag: RIFLE.magPos, round: RIFLE.magPos } as Record<string, readonly number[]>;
    for (const [name, geo] of Object.entries(geos)) {
      const pos = geo.getAttribute('position')!;
      expect(pos.count, name).toBeGreaterThan(0);
      const dz = local[name]?.[2] ?? 0;
      for (let i = 0; i < pos.count; i += 1) {
        expect(Number.isFinite(pos.getX(i) + pos.getY(i) + pos.getZ(i)), name).toBe(true);
        expect(pos.getZ(i) + dz, name).toBeLessThan(0.17);
      }
    }
  });

  it('puts the muzzle at the front of the gun', () => {
    const minZ = Math.min(...body.map((g) => bounds(g).min[2]!));
    expect(RIFLE.muzzle[2]).toBeLessThan(RIFLE.frontSight[2]);
    expect(Math.abs(minZ - RIFLE.muzzle[2])).toBeLessThan(0.01);
  });

  it('carries the charging handle, ejection port and selector on the right side', () => {
    expect(RIFLE.handlePos[0]).toBeGreaterThan(0);
    expect(bounds(geos.handle).min[0]).toBeGreaterThan(0.008);
    expect(RIFLE.eject[0]).toBeGreaterThan(0);
    expect(RIFLE.selector.pivot[0]).toBeGreaterThan(0);
    expect(bounds(buildRifleSelector()).min[0]).toBeGreaterThan(0);
  });

  it('puts the rear notch and the front post tops on the sight line', () => {
    const pos = geos.gun.getAttribute('position')!;
    const topNear = (z: number) => {
      let top = -Infinity;
      for (let i = 0; i < pos.count; i += 1) {
        if (Math.abs(pos.getX(i)) < 0.0012 && Math.abs(pos.getZ(i) - z) < 0.002) {
          top = Math.max(top, pos.getY(i));
        }
      }
      return top;
    };
    expect(topNear(RIFLE.frontSight[2])).toBeCloseTo(RIFLE.sightY, 3);
    // Inside the notch the blade is cut down, its shoulders reach the line.
    expect(topNear(RIFLE.rearSight[2])).toBeLessThan(RIFLE.sightY - 0.002);
    // Nothing between the sights pokes above the line in the notch's width.
    for (const z of [-0.25, -0.3, -0.4, -0.47, -0.53]) {
      expect(topNear(z)).toBeLessThan(RIFLE.sightY - 0.005);
    }
  });

  it('curves the magazine forward below its straight top', () => {
    const { min, max } = bounds(geos.mag);
    expect(max[1] - min[1]).toBeGreaterThan(MAG.len * 0.9);
    // The floor plate sits well ahead (toward -z) of the top's rear edge.
    expect(min[2]).toBeLessThan(-MAG.front - 0.03);
    expect(max[2]).toBeLessThan(MAG.rear + 0.008);
  });

  it('leaves the magazine opening hollow up to the dark roof under the bolt', () => {
    // Möller–Trumbore, double-sided: distance to the first body triangle along +y.
    const firstHit = (origin: Vector3): number => {
      const dir = new Vector3(0, 1, 0),
        a = new Vector3(),
        b = new Vector3(),
        c = new Vector3(),
        e1 = new Vector3(),
        e2 = new Vector3(),
        p = new Vector3(),
        t = new Vector3(),
        q = new Vector3();
      let best = Infinity;
      for (const geo of body) {
        const pos = geo.getAttribute('position')!,
          idx = geo.index,
          n = (idx ? idx.count : pos.count) / 3;
        for (let k = 0; k < n; k += 1) {
          a.fromBufferAttribute(pos, idx ? idx.getX(k * 3) : k * 3);
          b.fromBufferAttribute(pos, idx ? idx.getX(k * 3 + 1) : k * 3 + 1);
          c.fromBufferAttribute(pos, idx ? idx.getX(k * 3 + 2) : k * 3 + 2);
          e1.subVectors(b, a);
          e2.subVectors(c, a);
          p.crossVectors(dir, e2);
          const det = e1.dot(p);
          if (Math.abs(det) < 1e-12) continue;
          t.subVectors(origin, a);
          const u = t.dot(p) / det;
          if (u < 0 || u > 1) continue;
          q.crossVectors(t, e1);
          const v = dir.dot(q) / det;
          if (v < 0 || u + v > 1) continue;
          const d = e2.dot(q) / det;
          if (d > 1e-5 && d < best) best = d;
        }
      }
      return best;
    };
    const [, , mz] = RIFLE.magPos;
    for (const [ox, oz] of [
      [0, 0],
      [0.006, 0.02],
      [-0.006, -0.03],
    ] as const) {
      const depth = firstHit(new Vector3(ox, -0.042, mz + oz));
      expect(depth).toBeGreaterThan(0.026);
      expect(depth).toBeLessThan(0.034);
    }
  });

  it('drops the stock comb out of the ADS sight picture', () => {
    const pos = geos.poly.getAttribute('position')!,
      eyeZ = -TR4_RIG_SPEC.ads.p[2];
    let worst = Infinity;
    for (let i = 0; i < pos.count; i += 1) {
      const z = pos.getZ(i),
        y = pos.getY(i);
      // From 3 mm behind the receiver's rear face: the fillet points at the joint lie on edges that were always there
      if (z <= 0.003) continue;
      // Behind the receiver every bit of wood sits ≥ 3 cm under the sight line.
      expect(y).toBeLessThanOrEqual(RIFLE.sightY - 0.03);
      worst = Math.min(worst, Math.atan2(RIFLE.sightY - y, eyeZ - z));
    }
    // Steeper than ~13° below the axis (vertical half FOV at ADS is 22°): only the bottom band of the view.
    expect(worst).toBeGreaterThan(0.22);
  });
});

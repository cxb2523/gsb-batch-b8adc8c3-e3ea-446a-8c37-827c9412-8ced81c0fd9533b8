import { describe, expect, it } from 'vitest';
import { Object3D, Vector3 } from '../../three/binds';
import { getWeaponDef, WEAPON_CATALOG } from './catalog';

const VIEW_NEAR = 0.01;

describe('multi-weapon catalog', () => {
  it('registers 5 distinct weapons across slots 1..5 with valid specs and ballistics', () => {
    expect(WEAPON_CATALOG).toHaveLength(5);
    const ids = new Set(WEAPON_CATALOG.map((w) => w.id));
    const slots = WEAPON_CATALOG.map((w) => w.slot);
    expect(ids.size).toBe(5);
    expect(slots).toEqual([1, 2, 3, 4, 5]);
    expect(getWeaponDef('awm').boltAction).toBeDefined();
    expect(getWeaponDef('awm').adsFov).toBeLessThan(20);
    expect(getWeaponDef('m87').ballistics.pellets).toBeGreaterThan(1);
    expect(getWeaponDef('unknown').id).toBe('tr4');
  });

  it('builds valid non-empty geometry channels for every weapon that clear VIEW_NEAR at idle and ADS', () => {
    const v = new Vector3();
    for (const def of WEAPON_CATALOG) {
      const geos = def.model.build();
      for (const key of [
        'ano',
        'gun',
        'poly',
        'plain',
        'bolt',
        'mag',
        'round',
        'handle',
      ] as const) {
        const pos = geos[key].getAttribute('position');
        expect(pos?.count ?? 0, `${def.id}.${key}`).toBeGreaterThan(0);
      }

      for (const [poseName, pose] of [
        ['idle', def.rig.idle],
        ['ads', def.rig.ads],
      ] as const) {
        const root = new Object3D();
        root.position.set(pose.p[0], pose.p[1], pose.p[2]);
        root.rotation.set(pose.r[0], pose.r[1], pose.r[2], 'YXZ');
        root.updateMatrixWorld(true);

        let minDepth = Infinity;
        for (const key of ['ano', 'gun', 'poly', 'plain', 'bolt', 'handle'] as const) {
          const pos = geos[key].getAttribute('position')!;
          for (let i = 0; i < pos.count; i += 1) {
            v.fromBufferAttribute(pos, i).applyMatrix4(root.matrixWorld);
            minDepth = Math.min(minDepth, -v.z);
          }
        }
        expect(minDepth, `${def.id}@${poseName}`).toBeGreaterThanOrEqual(VIEW_NEAR);
      }
    }
  });

  it('keeps magazine wells and shotgun loading port genuinely hollow and unobstructed', () => {
    // Möller–Trumbore ray-triangle hit distance (double-sided so plugged faces are always caught).
    const firstHit = (
      geos: readonly ReturnType<(typeof WEAPON_CATALOG)[number]['model']['build']>[keyof ReturnType<
        (typeof WEAPON_CATALOG)[number]['model']['build']
      >][],
      origin: Vector3,
      dir: Vector3,
    ): number => {
      const a = new Vector3();
      const b = new Vector3();
      const c = new Vector3();
      const e1 = new Vector3();
      const e2 = new Vector3();
      const pvec = new Vector3();
      const tvec = new Vector3();
      const qvec = new Vector3();
      let best = Infinity;

      for (const geo of geos) {
        const pos = geo.getAttribute('position');
        if (!pos) continue;
        const idx = geo.index;
        const triCount = idx ? idx.count / 3 : pos.count / 3;
        for (let t = 0; t < triCount; t += 1) {
          const i0 = idx ? idx.getX(t * 3) : t * 3;
          const i1 = idx ? idx.getX(t * 3 + 1) : t * 3 + 1;
          const i2 = idx ? idx.getX(t * 3 + 2) : t * 3 + 2;
          a.fromBufferAttribute(pos, i0);
          b.fromBufferAttribute(pos, i1);
          c.fromBufferAttribute(pos, i2);
          e1.subVectors(b, a);
          e2.subVectors(c, a);
          pvec.crossVectors(dir, e2);
          const det = e1.dot(pvec);
          if (Math.abs(det) < 1e-10) continue;
          const invDet = 1 / det;
          tvec.subVectors(origin, a);
          const u = tvec.dot(pvec) * invDet;
          if (u < 0 || u > 1) continue;
          qvec.crossVectors(tvec, e1);
          const v = dir.dot(qvec) * invDet;
          if (v < 0 || u + v > 1) continue;
          const dist = e2.dot(qvec) * invDet;
          if (dist > 1e-5 && dist < best) best = dist;
        }
      }
      return best;
    };

    // Cast rays from just outside each weapon's open mouth straight up into the cavity.
    const up = new Vector3(0, 1, 0);
    const pistolUp = new Vector3(0, Math.cos(0.26), -Math.sin(0.26)).normalize();
    const checks: ReadonlyArray<{
      id: string;
      mouth: Vector3;
      dir: Vector3;
      minDepth: number;
      maxDepth: number;
      sampleOffsets: readonly (readonly [number, number])[];
    }> = [
      {
        id: 'tr4',
        // AK magazine opening: mouth at y = -0.042, z = -0.179 (rifle-model.ts magPos), ~3 cm deep to the roof
        mouth: new Vector3(0, -0.042, -0.179),
        dir: up,
        minDepth: 0.026,
        maxDepth: 0.034,
        sampleOffsets: [
          [0, 0],
          [0.006, 0.02],
          [-0.006, -0.03],
        ],
      },
      {
        id: 'vx9',
        // VX-9 magwell mouth at y = -0.053, z = -0.063; cavity roof at y = -0.013 (~4.0 cm deep)
        mouth: new Vector3(0, -0.054, -0.063),
        dir: up,
        minDepth: 0.036,
        maxDepth: 0.05,
        sampleOffsets: [
          [0, 0],
          [0.005, 0.008],
          [-0.005, -0.008],
        ],
      },
      {
        id: 'm87',
        // M87 bottom loading port at y = -0.024, z = -0.055; recessed carrier/roof >= 1.2 cm deep
        mouth: new Vector3(0, -0.025, -0.055),
        dir: up,
        minDepth: 0.012,
        maxDepth: 0.03,
        sampleOffsets: [
          [0, 0],
          [0.005, -0.015],
          [-0.005, 0.015],
        ],
      },
      {
        id: 'p12',
        // P12 angled grip mouth centered at (0, -0.124, 0.047), shooting up the grip chute
        mouth: new Vector3(0, -0.125, 0.0472),
        dir: pistolUp,
        minDepth: 0.085,
        maxDepth: 0.12,
        sampleOffsets: [
          [0, 0],
          [0.004, 0.006],
          [-0.004, -0.006],
        ],
      },
    ];

    for (const c of checks) {
      const def = getWeaponDef(c.id);
      const geos = def.model.build();
      const body = [geos.ano, geos.gun, geos.poly, geos.plain];
      for (const [ox, oz] of c.sampleOffsets) {
        const origin = c.mouth.clone().add(new Vector3(ox, 0, oz));
        const depth = firstHit(body, origin, c.dir);
        expect(depth, `${c.id} cavity depth at offset (${ox}, ${oz})`).toBeGreaterThanOrEqual(
          c.minDepth,
        );
        expect(depth, `${c.id} cavity roof closed at offset (${ox}, ${oz})`).toBeLessThanOrEqual(
          c.maxDepth,
        );
      }
    }
  });
});

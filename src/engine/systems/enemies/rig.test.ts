import { describe, expect, it } from 'vitest';
import type { Material } from 'three';
import { BoxGeometry, MeshBasicMaterial, PlaneGeometry } from '../../three/binds';
import { attachRig, RigBuilder } from './rig';

describe('RigBuilder', () => {
  it('bone world position sums parent chain offsets', () => {
    const rig = new RigBuilder();
    rig.bone('root', '', 0, 1, 0);
    rig.bone('arm', 'root', 0.5, 0, 0);
    const hand = rig.bone('hand', 'arm', 0, -0.25, 0.1);
    expect(hand.world).toEqual([0.5, 0.75, 0.1]);
    expect(hand.parent).toBe(1);
    expect(() => rig.bone('x', 'nope')).toThrow();
  });

  it('parts attach to bone transforms, single-bone skinning, upward faces brighter', () => {
    const rig = new RigBuilder();
    rig.bone('root', '');
    rig.bone('top', 'root', 0, 2, 0);
    rig.add('shell', 'top', new PlaneGeometry(1, 1).rotateX(-Math.PI / 2), [0.5, 1, 1]);
    rig.add('shell', 'top', new PlaneGeometry(1, 1).rotateX(Math.PI / 2), [0.5, 1, 1]);
    const { geometry } = rig.build();
    const pos = geometry.attributes['position']!,
      color = geometry.attributes['color']!,
      skin = geometry.attributes['skinIndex']!,
      weight = geometry.attributes['skinWeight']!;
    for (let v = 0; v < pos.count; v += 1) {
      expect(pos.getY(v)).toBeCloseTo(2);
      expect(skin.getX(v)).toBe(1);
      expect(weight.getX(v)).toBe(1);
    }
    // first patch up: 0.5 × 1; second down: 0.5 × 0.74
    expect(color.getX(0)).toBeCloseTo(0.5);
    expect(color.getX(pos.count - 1)).toBeCloseTo(0.5 * 0.74);
  });

  it('groups by material slot in requested order; empty slots omitted', () => {
    const rig = new RigBuilder();
    rig.bone('root', '');
    rig.add('metal', 'root', new BoxGeometry(1, 1, 1));
    rig.add('shell', 'root', new BoxGeometry(1, 1, 1));
    rig.add('shell', 'root', new BoxGeometry(1, 1, 1));
    const def = rig.build(['shell', 'glow', 'metal']);
    expect(def.slots).toEqual(['shell', 'metal']);
    expect(def.geometry.groups.map((g) => g.materialIndex)).toEqual([0, 1]);
    expect(def.geometry.groups[0]!.count).toBe(2 * def.geometry.groups[1]!.count);
    expect(def.tris).toBe(36);
    expect(def.geometry.index).toBeNull();
  });
});

describe('attachRig', () => {
  it('builds matching Bone tree, binds mesh to skeleton, finds bones by name', () => {
    const rig = new RigBuilder();
    rig.bone('root', '');
    rig.bone('body', 'root', 0, 0.5, 0);
    rig.bone('head', 'body', 0, 0.3, 0.2);
    rig.add('shell', 'head', new BoxGeometry(0.2, 0.2, 0.2));
    const mat = new MeshBasicMaterial() as unknown as Material,
      attached = attachRig(rig.build(), { shell: mat }, { radius: 2, center: [0, 1, 0] });
    const bones = attached.bones as unknown as Record<
      string,
      { parent: unknown; position: { y: number } }
    >;
    expect(bones['head']!.parent).toBe(bones['body']);
    expect(bones['head']!.position.y).toBeCloseTo(0.3);
    expect(attached.skeleton.bones).toHaveLength(3);
    expect(attached.mesh.boundingSphere?.radius).toBe(2);
    expect(attached.mesh.boundingSphere?.center.y).toBe(1);
    expect(() => attachRig(rig.build(), {})).toThrow();
  });
});

/** Geometry fingerprint: attribute bytes (FNV-1a), groups, triangle count. */
const fingerprint = (def: ReturnType<RigBuilder['build']>) => {
  let h = 0x811c9dc5;
  const g = def.geometry;
  for (const name of Object.keys(g.attributes).sort()) {
    const a = g.attributes[name]!.array as ArrayLike<number> & {
      buffer: ArrayBufferLike;
      byteOffset: number;
      byteLength: number;
    };
    const bytes = new Uint8Array(a.buffer, a.byteOffset, a.byteLength);
    for (let i = 0; i < bytes.length; i += 1) h = Math.imul(h ^ bytes[i]!, 0x01000193) >>> 0;
  }
  return {
    hash: h.toString(16),
    groups: g.groups.map((x) => [x.start, x.count, x.materialIndex]),
    tris: def.tris,
  };
};

describe('enemy models', () => {
  // expectations from prior builder (9d-4a byte compare); update snapshot when model/builder changes intentionally
  it('spotter and lurcher geometry matches baseline', async () => {
    const { buildLurcher, buildSpotter } = await import('../weapon/enemy-models');
    const spotter = buildSpotter(),
      lurcher = buildLurcher();
    expect({
      spotter: fingerprint(spotter),
      cone: spotter.extra ? fingerprint(spotter.extra) : null,
      lurcher: fingerprint(lurcher),
    }).toMatchInlineSnapshot(`
      {
        "cone": {
          "groups": [
            [
              0,
              672,
              0,
            ],
            [
              672,
              660,
              1,
            ],
          ],
          "hash": "f123d97b",
          "tris": 444,
        },
        "lurcher": {
          "groups": [
            [
              0,
              11628,
              0,
            ],
            [
              11628,
              16476,
              1,
            ],
            [
              28104,
              1188,
              2,
            ],
            [
              29292,
              924,
              3,
            ],
          ],
          "hash": "2b93cebd",
          "tris": 10072,
        },
        "spotter": {
          "groups": [
            [
              0,
              15168,
              0,
            ],
            [
              15168,
              18036,
              1,
            ],
            [
              33204,
              912,
              2,
            ],
            [
              34116,
              504,
              3,
            ],
          ],
          "hash": "e162c134",
          "tris": 11540,
        },
      }
    `);
  });
});

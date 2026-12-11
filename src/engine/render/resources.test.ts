import { describe, expect, it } from 'vitest';

import { createResourceTable } from './resources';

const attr = (values: number[], itemSize = 3) => ({
  count: values.length / itemSize,
  itemSize,
  array: Float32Array.from(values),
  needsUpdate: false,
  getX(i: number) {
    return this.array[i * itemSize]!;
  },
  getY(i: number) {
    return this.array[i * itemSize + 1]!;
  },
  getZ(i: number) {
    return this.array[i * itemSize + 2]!;
  },
});

const triangle = () => ({
  attributes: { position: attr([0, 0, 0, 2, 0, 0, 0, 2, 0]), uv: attr([0, 0, 1, 0, 0, 1], 2) },
  index: null,
});

describe('createResourceTable', () => {
  it('sends a geometry once, then again only after needsUpdate', () => {
    const res = createResourceTable();
    const geo = triangle();
    const id = res.geometry(geo);
    expect(res.geometry(geo)).toBe(id);
    const first = res.take().geometries;
    expect(first).toHaveLength(1);
    expect(first[0]!.id).toBe(id);
    expect(first[0]!.vertex).toHaveLength(3 * 11);
    expect(Array.from(first[0]!.vertex.subarray(11, 19))).toEqual([2, 0, 0, 0, 0, 0, 1, 0]);

    res.geometry(geo);
    expect(res.take().geometries).toHaveLength(0);

    geo.attributes.position.array[3] = 4;
    geo.attributes.position.needsUpdate = true;
    res.geometry(geo);
    const again = res.take().geometries;
    expect(again[0]!.vertex[11]).toBe(4);
    expect(geo.attributes.position.needsUpdate).toBe(false);
  });

  it('releases the buffers of a geometry that became empty', () => {
    const res = createResourceTable();
    const geo = triangle();
    const id = res.geometry(geo);
    res.take();
    geo.attributes.position = attr([]);
    res.geometry(geo);
    expect(res.take().released).toEqual([id]);
  });

  it('does not release a geometry that was emptied and refilled before take()', () => {
    const res = createResourceTable();
    const geo = triangle();
    const id = res.geometry(geo);
    res.take();
    const pos = geo.attributes.position;
    geo.attributes.position = attr([]);
    res.geometry(geo);
    geo.attributes.position = pos;
    res.geometry(geo);
    const u = res.take();
    expect(u.released).toEqual([]);
    expect(u.geometries.map((g) => g.id)).toEqual([id]);
  });

  it('retries a texture until its image can be uploaded', () => {
    const res = createResourceTable();
    const tex: { image: unknown; needsUpdate?: boolean; colorSpace?: string } = {
      image: null,
      colorSpace: 'srgb',
    };
    const id = res.texture(tex);
    expect(res.take().textures).toHaveLength(0);
    tex.image = { data: new Uint8Array(16), width: 2, height: 2 };
    expect(res.texture(tex)).toBe(id);
    expect(res.take().textures).toMatchObject([
      { id, width: 2, height: 2, srgb: true, flipY: false, external: false },
    ]);
    res.texture(tex);
    expect(res.take().textures).toHaveLength(0);
  });

  it('keeps a swapped-in image pending until it can be uploaded', () => {
    const res = createResourceTable();
    const tex: { image: unknown; needsUpdate?: boolean } = {
      image: { data: new Uint8Array(16), width: 2, height: 2 },
    };
    res.texture(tex);
    res.take();
    // Swap to a not-yet-loaded image: skip this frame upload but do not drop tracking
    tex.image = { width: 0, height: 0 };
    tex.needsUpdate = true;
    res.texture(tex);
    expect(res.take().textures).toHaveLength(0);
    tex.image = { data: new Uint8Array(64), width: 4, height: 4 };
    res.texture(tex);
    expect(res.take().textures).toMatchObject([{ width: 4, height: 4 }]);
  });

  it('gives materials, objects and textures one shared id space', () => {
    const res = createResourceTable();
    const a = {};
    const t = { image: null };
    expect(res.id(a)).toBe(res.id(a));
    expect(res.texture(t)).toBe(res.id(t));
    expect(res.id(a)).not.toBe(res.id(t));
  });
});

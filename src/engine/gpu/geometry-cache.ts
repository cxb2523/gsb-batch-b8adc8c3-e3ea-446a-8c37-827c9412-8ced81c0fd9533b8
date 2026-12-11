/** Geometry payload (GeometryData from render/resources.ts) → GPU buffers, cached by resource id. */

import type { GeometryData, ResourceId } from './render-list';

/** Interleaved vertex layout: position 3 + normal 3 + uv 2 + color 3 = 11 floats. Missing attributes padded with 0 / 1. */
export const VERTEX_FLOATS = 11;
/** Skinning: skinIndex 4 + skinWeight 4 (indices stored as float). */
export const SKIN_FLOATS = 8;

/** Non-standard attributes for custom materials (e.g. aSeed, aLamp): one float32 buffer each. */
export type ExtraAttribute = {
  buffer: GPUBuffer;
  itemSize: number;
  instanced: boolean;
  count: number;
};

export type GeometryGpu = {
  vertex: GPUBuffer;
  skin: GPUBuffer | null;
  index: GPUBuffer | null;
  indexFormat: GPUIndexFormat;
  /** Drawable element count: index count when indexed, else vertex count. */
  count: number;
  hasNormal: boolean;
  /** Local bounding sphere (cx, cy, cz, r) for frustum culling. */
  sphere: readonly [number, number, number, number];
  extra: Map<string, ExtraAttribute>;
};

/** writeBuffer requires byte length multiple of 4 (odd uint16 index counts fail) — pad first. */
const upload = (device: GPUDevice, data: ArrayBufferView, usage: number): GPUBuffer => {
  const size = Math.max(4, Math.ceil(data.byteLength / 4) * 4);
  const buffer = device.createBuffer({ size, usage: usage | GPUBufferUsage.COPY_DST });
  let bytes = new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
  if (bytes.byteLength !== size) {
    const padded = new Uint8Array(size);
    padded.set(bytes);
    bytes = padded;
  }
  device.queue.writeBuffer(buffer, 0, bytes as unknown as GPUAllowSharedBufferSource);
  return buffer;
};

export type GeometryCache = {
  /** Create or update geometry (in-place write when buffer size unchanged). */
  update(data: GeometryData): void;
  get(id: ResourceId): GeometryGpu | undefined;
  /** Release buffers for id (geometry recycled or cleared). */
  drop(id: ResourceId): void;
  /** Total cached GPU bytes (stats). */
  bytes(): number;
  /** 释放全部缓存的 GPU 缓冲。 */
  dispose(): void;
};

export const createGeometryCache = (device: GPUDevice): GeometryCache => {
  const cache = new Map<ResourceId, GeometryGpu>();
  let totalBytes = 0;
  const sizeOf = (g: GeometryGpu): number => {
    let bytes = g.vertex.size + (g.skin?.size ?? 0) + (g.index?.size ?? 0);
    for (const e of g.extra.values()) bytes += e.buffer.size;
    return bytes;
  };

  /** Same size → write into existing buffer (per-frame animated geo, e.g. finger bend); else recreate. */
  const reuse = (
    old: GPUBuffer | null | undefined,
    data: ArrayBufferView,
    usage: number,
  ): GPUBuffer => {
    if (
      old &&
      old.size === Math.max(4, Math.ceil(data.byteLength / 4) * 4) &&
      data.byteLength % 4 === 0
    ) {
      device.queue.writeBuffer(old, 0, data as unknown as GPUAllowSharedBufferSource);
      return old;
    }
    old?.destroy();
    return upload(device, data, usage);
  };

  const buildExtra = (
    data: GeometryData,
    prev: GeometryGpu | undefined,
  ): Map<string, ExtraAttribute> => {
    const out = new Map<string, ExtraAttribute>();
    for (const e of data.extra) {
      const buffer = reuse(prev?.extra.get(e.name)?.buffer, e.data, GPUBufferUsage.VERTEX);
      out.set(e.name, { buffer, itemSize: e.itemSize, instanced: e.instanced, count: e.count });
    }
    for (const [name, e] of prev?.extra ?? []) if (!out.has(name)) e.buffer.destroy();
    return out;
  };

  const destroyEntry = (g: GeometryGpu): void => {
    g.vertex.destroy();
    g.skin?.destroy();
    g.index?.destroy();
    for (const e of g.extra.values()) e.buffer.destroy();
  };

  return {
    update(data) {
      const prev = cache.get(data.id);
      if (prev) totalBytes -= sizeOf(prev);
      const vertex = reuse(prev?.vertex, data.vertex, GPUBufferUsage.VERTEX);
      const skin = data.skin ? reuse(prev?.skin, data.skin, GPUBufferUsage.VERTEX) : null;
      if (!data.skin) prev?.skin?.destroy();
      const index = data.index ? reuse(prev?.index, data.index, GPUBufferUsage.INDEX) : null;
      if (!data.index) prev?.index?.destroy();
      const fresh: GeometryGpu = {
        vertex,
        skin,
        index,
        indexFormat: data.index instanceof Uint32Array ? 'uint32' : 'uint16',
        count: data.index ? data.index.length : data.vertex.length / VERTEX_FLOATS,
        hasNormal: data.hasNormal,
        sphere: data.sphere,
        extra: buildExtra(data, prev),
      };
      totalBytes += sizeOf(fresh);
      cache.set(data.id, fresh);
    },
    get: (id) => cache.get(id),
    drop(id) {
      const g = cache.get(id);
      if (!g) return;
      totalBytes -= sizeOf(g);
      destroyEntry(g);
      cache.delete(id);
    },
    bytes: () => totalBytes,
    dispose() {
      for (const g of cache.values()) destroyEntry(g);
      cache.clear();
      totalBytes = 0;
    },
  };
};

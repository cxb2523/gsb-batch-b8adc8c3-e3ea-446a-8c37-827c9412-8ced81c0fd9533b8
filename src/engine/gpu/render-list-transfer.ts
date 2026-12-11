/**
 * Zero-copy Worker transfer codec for RenderList:
 * Packs matrices, point lights, custom shader spec keys (resolved from CUSTOM_SPECS on the worker side),
 * skin bone matrices, and instance buffers into flat typed arrays + Transferable[] so a Web Worker
 * driving an OffscreenCanvas WebGPU renderer can receive frames without structured-cloning large objects.
 */

import type { CustomSpec } from './custom';
import { CUSTOM_SPECS } from './custom-specs';
import type {
  CustomDraw,
  DrawBlend,
  DrawShading,
  DrawVariant,
  InstanceData,
  PointLightItem,
  RenderDraw,
  RenderList,
  ResourceId,
  SamplerDesc,
  SkinData,
  Surface,
  SurfaceTextures,
} from './render-list';

const SPEC_BY_KEY = new Map<string, CustomSpec>(CUSTOM_SPECS.map((s) => [s.key, s]));

export type PackedCustomDraw = {
  key: ResourceId;
  specKey: string;
  uniformData: Float32Array;
  textures: ReadonlyArray<ResourceId | null>;
  samplers: ReadonlyArray<SamplerDesc>;
  blend: GPUBlendState | undefined;
};

export type PackedSkinData = {
  key: ResourceId;
  bindMatrix: Float32Array;
  bindMatrixInverse: Float32Array;
  boneMatrices: Float32Array;
};

export type PackedDrawMeta = {
  owner: ResourceId;
  geometry: ResourceId;
  geometryInstances: number | undefined;
  start: number;
  count: number;
  variant: DrawVariant;
  shading: DrawShading;
  blend: DrawBlend;
  cull: GPUCullMode;
  depthWrite: boolean;
  depthBias: number;
  depthBiasSlope: number;
  castShadow: boolean;
  shadowCutout: boolean;
  viewmodel: boolean;
  renderOrder: number;
  frustumCulled: boolean;
  surface: Surface;
  textures: SurfaceTextures;
  custom: PackedCustomDraw | null;
  skin: PackedSkinData | null;
  instances: InstanceData | null;
  lod?: { geometry: ResourceId | null; distance: number } | null;
};

export type PackedRenderList = {
  /** Contiguous 16 floats per draw (world matrices). */
  worlds: Float32Array;
  /** Contiguous 8 floats per point light (x, y, z, range, r, g, b, decay). */
  lights: Float32Array;
  draws: PackedDrawMeta[];
  skipped: Record<string, number>;
};

const toF32 = (src: ArrayLike<number>): Float32Array => {
  const out = new Float32Array(src.length);
  for (let i = 0; i < src.length; i += 1) out[i] = src[i]!;
  return out;
};

/** Pack a RenderList into a Worker-transferable payload and collect all owned ArrayBuffers for zero-copy postMessage. */
export const packRenderList = (
  list: RenderList,
): { packed: PackedRenderList; transfer: ArrayBuffer[] } => {
  const n = list.draws.length;
  const worlds = new Float32Array(n * 16);
  const lights = new Float32Array(list.lights.length * 8);
  const transfer: ArrayBuffer[] = [worlds.buffer, lights.buffer];
  const seen = new Set<ArrayBuffer>(transfer);
  const addBuf = (arr: Float32Array | null | undefined): void => {
    if (!arr) return;
    const buf = arr.buffer as ArrayBuffer;
    if (!seen.has(buf)) {
      seen.add(buf);
      transfer.push(buf);
    }
  };

  for (let i = 0; i < list.lights.length; i += 1) {
    const l = list.lights[i]!;
    const o = i * 8;
    lights[o] = l.x;
    lights[o + 1] = l.y;
    lights[o + 2] = l.z;
    lights[o + 3] = l.range;
    lights[o + 4] = l.r;
    lights[o + 5] = l.g;
    lights[o + 6] = l.b;
    lights[o + 7] = l.decay;
  }

  const draws: PackedDrawMeta[] = new Array<PackedDrawMeta>(n);
  for (let i = 0; i < n; i += 1) {
    const d = list.draws[i]!;
    const o = i * 16;
    for (let k = 0; k < 16; k += 1) worlds[o + k] = d.world[k]!;

    let custom: PackedCustomDraw | null = null;
    if (d.custom) {
      const uniformData = new Float32Array(d.custom.uniformData);
      addBuf(uniformData);
      custom = {
        key: d.custom.key,
        specKey: d.custom.spec.key,
        uniformData,
        textures: d.custom.textures,
        samplers: d.custom.samplers,
        blend: d.custom.blend,
      };
    }

    let skin: PackedSkinData | null = null;
    if (d.skin) {
      const bindMatrix = toF32(d.skin.bindMatrix);
      const bindMatrixInverse = toF32(d.skin.bindMatrixInverse);
      const boneMatrices = new Float32Array(d.skin.boneMatrices);
      addBuf(bindMatrix);
      addBuf(bindMatrixInverse);
      addBuf(boneMatrices);
      skin = { key: d.skin.key, bindMatrix, bindMatrixInverse, boneMatrices };
    }

    let instances: InstanceData | null = null;
    if (d.instances) {
      const matrices = new Float32Array(d.instances.matrices);
      const colors = d.instances.colors ? new Float32Array(d.instances.colors) : null;
      addBuf(matrices);
      addBuf(colors);
      instances = { key: d.instances.key, matrices, colors, count: d.instances.count };
    }

    draws[i] = {
      owner: d.owner,
      geometry: d.geometry,
      geometryInstances: d.geometryInstances,
      start: d.start,
      count: d.count,
      variant: d.variant,
      shading: d.shading,
      blend: d.blend,
      cull: d.cull,
      depthWrite: d.depthWrite,
      depthBias: d.depthBias,
      depthBiasSlope: d.depthBiasSlope,
      castShadow: d.castShadow,
      shadowCutout: d.shadowCutout,
      viewmodel: d.viewmodel,
      renderOrder: d.renderOrder,
      frustumCulled: d.frustumCulled,
      surface: d.surface,
      textures: d.textures,
      custom,
      skin,
      instances,
      lod: d.lod ?? null,
    };
  }

  return { packed: { worlds, lights, draws, skipped: list.skipped }, transfer };
};

/** Reconstruct a RenderList inside the renderer Worker, resolving CustomSpec references by key. */
export const unpackRenderList = (
  packed: PackedRenderList,
  specLookup: ReadonlyMap<string, CustomSpec> = SPEC_BY_KEY,
): RenderList => {
  const n = packed.draws.length;
  const draws: RenderDraw[] = new Array<RenderDraw>(n);
  for (let i = 0; i < n; i += 1) {
    const m = packed.draws[i]!;
    let custom: CustomDraw | null = null;
    if (m.custom) {
      const spec = specLookup.get(m.custom.specKey);
      if (!spec)
        throw new Error(`[render-list-transfer] unknown custom spec "${m.custom.specKey}"`);
      custom = {
        key: m.custom.key,
        spec,
        uniformData: m.custom.uniformData,
        textures: m.custom.textures,
        samplers: m.custom.samplers,
        blend: m.custom.blend,
      };
    }
    const skin: SkinData | null = m.skin
      ? {
          key: m.skin.key,
          bindMatrix: m.skin.bindMatrix,
          bindMatrixInverse: m.skin.bindMatrixInverse,
          boneMatrices: m.skin.boneMatrices,
        }
      : null;

    draws[i] = {
      owner: m.owner,
      geometry: m.geometry,
      geometryInstances: m.geometryInstances,
      start: m.start,
      count: m.count,
      variant: m.variant,
      shading: m.shading,
      blend: m.blend,
      cull: m.cull,
      depthWrite: m.depthWrite,
      depthBias: m.depthBias,
      depthBiasSlope: m.depthBiasSlope,
      castShadow: m.castShadow,
      shadowCutout: m.shadowCutout,
      viewmodel: m.viewmodel,
      renderOrder: m.renderOrder,
      frustumCulled: m.frustumCulled,
      world: packed.worlds.subarray(i * 16, i * 16 + 16),
      surface: m.surface,
      textures: m.textures,
      custom,
      skin,
      instances: m.instances,
      lod: m.lod ?? null,
    };
  }

  const lightCount = packed.lights.length / 8;
  const lights: PointLightItem[] = new Array<PointLightItem>(lightCount);
  for (let i = 0; i < lightCount; i += 1) {
    const o = i * 8;
    lights[i] = {
      x: packed.lights[o]!,
      y: packed.lights[o + 1]!,
      z: packed.lights[o + 2]!,
      range: packed.lights[o + 3]!,
      r: packed.lights[o + 4]!,
      g: packed.lights[o + 5]!,
      b: packed.lights[o + 6]!,
      decay: packed.lights[o + 7]!,
    };
  }

  return { draws, lights, skipped: packed.skipped };
};

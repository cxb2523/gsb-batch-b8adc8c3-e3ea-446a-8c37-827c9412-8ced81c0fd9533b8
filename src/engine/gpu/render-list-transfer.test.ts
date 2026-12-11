import { describe, expect, it } from 'vitest';
import { CUSTOM_SPECS } from './custom-specs';
import type { RenderList, Surface } from './render-list';
import { packRenderList, unpackRenderList } from './render-list-transfer';

const BASE_SURFACE: Surface = {
  color: [1, 1, 1, 1],
  emissive: [0, 0, 0],
  roughness: 0.7,
  metalness: 0.1,
  flags: 4,
  alphaTest: 0,
  aoIntensity: 1,
  envIntensity: 1,
  rifleKind: 0,
  rifleRain: 0,
  uv: [1, 0, 0, 0, 1, 0],
  normalScale: [1, 1],
  decal: [],
};

describe('render-list-transfer (Worker zero-copy codec)', () => {
  it('round-trips static, instanced, skinned, custom-shader, LOD, and point lights with transferable buffers', () => {
    const spec = CUSTOM_SPECS[0]!;
    const list: RenderList = {
      draws: [
        {
          owner: 1,
          geometry: 10,
          geometryInstances: undefined,
          start: 0,
          count: 36,
          variant: 'static',
          shading: 'pbr',
          blend: 'opaque',
          cull: 'back',
          depthWrite: true,
          depthBias: 0,
          depthBiasSlope: 0,
          castShadow: true,
          shadowCutout: false,
          viewmodel: false,
          renderOrder: 0,
          frustumCulled: true,
          world: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 5, 2, -3, 1],
          surface: BASE_SURFACE,
          textures: { key: 1, map: 2, normal: null, orm: null, sampler: null },
          custom: null,
          skin: null,
          instances: null,
          lod: { geometry: 11, distance: 45 },
        },
        {
          owner: 2,
          geometry: 20,
          geometryInstances: 100,
          start: 0,
          count: 6,
          variant: 'instanced',
          shading: 'custom',
          blend: 'alpha',
          cull: 'none',
          depthWrite: false,
          depthBias: 0,
          depthBiasSlope: 0,
          castShadow: false,
          shadowCutout: false,
          viewmodel: false,
          renderOrder: 2,
          frustumCulled: false,
          world: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
          surface: BASE_SURFACE,
          textures: { key: 2, map: null, normal: null, orm: null, sampler: null },
          custom: {
            key: 5,
            spec,
            uniformData: new Float32Array([1.5, 2.5, 3.5, 4.5]),
            textures: [null],
            samplers: [{}],
            blend: undefined,
          },
          skin: {
            key: 6,
            bindMatrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
            bindMatrixInverse: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
            boneMatrices: new Float32Array(32),
          },
          instances: {
            key: 7,
            matrices: new Float32Array(16),
            colors: new Float32Array([1, 0.5, 0.25]),
            count: 1,
          },
        },
      ],
      lights: [{ x: 10, y: 6, z: -4, range: 20, r: 2.5, g: 1.5, b: 0.4, decay: 2 }],
      skipped: { Helper: 1 },
    };

    const { packed, transfer } = packRenderList(list);
    expect(transfer.length).toBeGreaterThanOrEqual(8);
    expect(packed.worlds.length).toBe(32);
    expect(packed.lights.length).toBe(8);

    const restored = unpackRenderList(packed);
    expect(restored.draws.length).toBe(2);
    expect(restored.draws[0]!.world[12]).toBe(5);
    expect(restored.draws[0]!.lod).toEqual({ geometry: 11, distance: 45 });
    expect(restored.draws[1]!.custom!.spec).toBe(spec);
    expect(Array.from(restored.draws[1]!.custom!.uniformData)).toEqual([1.5, 2.5, 3.5, 4.5]);
    expect(restored.draws[1]!.skin!.boneMatrices.length).toBe(32);
    expect(restored.draws[1]!.instances!.count).toBe(1);
    expect(restored.lights).toHaveLength(1);
    expect(restored.lights[0]!.x).toBe(10);
    expect(restored.lights[0]!.y).toBe(6);
    expect(restored.lights[0]!.z).toBe(-4);
    expect(restored.lights[0]!.range).toBe(20);
    expect(restored.lights[0]!.r).toBeCloseTo(2.5, 5);
    expect(restored.lights[0]!.g).toBeCloseTo(1.5, 5);
    expect(restored.lights[0]!.b).toBeCloseTo(0.4, 5);
    expect(restored.lights[0]!.decay).toBe(2);
    expect(restored.skipped).toEqual({ Helper: 1 });
  });
});

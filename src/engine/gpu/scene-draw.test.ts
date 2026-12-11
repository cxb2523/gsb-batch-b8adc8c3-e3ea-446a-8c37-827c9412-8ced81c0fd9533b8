import { describe, expect, it, vi } from 'vitest';
import type { RenderDraw, RenderList } from './render-list';
import { createSceneDraw } from './scene-draw';
import type { TextureStore } from './textures';

function makeMockDevice() {
  let bundleCreates = 0;
  const bundleEncCalls: string[] = [];
  const makeBuffer = () => ({ destroy: vi.fn() });
  const device = {
    createShaderModule: vi.fn(() => ({})),
    createBindGroupLayout: vi.fn(() => ({})),
    createPipelineLayout: vi.fn(() => ({})),
    createRenderPipeline: vi.fn((desc: unknown) => ({ desc })),
    createBuffer: vi.fn(() => makeBuffer()),
    createSampler: vi.fn(() => ({})),
    createTexture: vi.fn(() => ({
      createView: vi.fn(() => ({})),
      destroy: vi.fn(),
    })),
    createBindGroup: vi.fn((desc: unknown) => ({ desc })),
    createRenderBundleEncoder: vi.fn(() => {
      bundleCreates += 1;
      const enc = {
        setBindGroup: vi.fn((idx: number) => bundleEncCalls.push(`bg:${idx}`)),
        setPipeline: vi.fn(() => bundleEncCalls.push('pipe')),
        setVertexBuffer: vi.fn((slot: number) => bundleEncCalls.push(`vb:${slot}`)),
        setIndexBuffer: vi.fn(() => bundleEncCalls.push('ib')),
        draw: vi.fn((_c: number, _ic?: number, _fv?: number, fi?: number) =>
          bundleEncCalls.push(`draw:${fi ?? 0}`),
        ),
        drawIndexed: vi.fn((_c: number, _ic?: number, _fi?: number, _bv?: number, inst?: number) =>
          bundleEncCalls.push(`drawIndexed:${inst ?? 0}`),
        ),
        finish: vi.fn(() => ({ __bundle: bundleCreates })),
      };
      return enc;
    }),
    queue: {
      writeBuffer: vi.fn(),
    },
  };
  return {
    device: device as unknown as GPUDevice,
    getBundleCreates: () => bundleCreates,
    bundleEncCalls,
  };
}

function makeTextures(): TextureStore {
  const view = {} as GPUTextureView;
  const sampler = {} as GPUSampler;
  return {
    white: view,
    black: view,
    flatNormal: view,
    update: vi.fn(),
    drop: vi.fn(),
    view: vi.fn(() => view),
    sampler: vi.fn(() => sampler),
    dispose: vi.fn(),
  } as unknown as TextureStore;
}

function identity4(): Float32Array {
  const m = new Float32Array(16);
  m[0] = m[5] = m[10] = m[15] = 1;
  return m;
}

function makeDraw(geometry: number, matKey: number, cull: GPUCullMode = 'back'): RenderDraw {
  return {
    owner: geometry,
    geometry,
    start: 0,
    count: 3,
    variant: 'static',
    shading: 'pbr',
    blend: 'opaque',
    cull,
    depthWrite: true,
    depthBias: 0,
    depthBiasSlope: 0,
    renderOrder: 0,
    viewmodel: false,
    castShadow: true,
    shadowCutout: false,
    frustumCulled: false,
    world: identity4(),
    surface: {
      color: [1, 1, 1, 1],
      emissive: [0, 0, 0],
      roughness: 0.5,
      metalness: 0,
      flags: 0,
      alphaTest: 0,
      aoIntensity: 1,
      envIntensity: 1,
      rifleKind: 0,
      rifleRain: 0,
      uv: [1, 1, 0, 0, 0, 0],
      normalScale: [1, 1],
      decal: new Array<number>(16).fill(0),
    },
    textures: {
      key: matKey,
      map: null,
      normal: null,
      orm: null,
      sampler: null,
    },
    skin: null,
    instances: null,
    custom: null,
    geometryInstances: undefined,
  };
}

describe('scene-draw RenderBundle & state deduplication', () => {
  it('records static opaque world draws into a RenderBundle and reuses it on unchanged frames', () => {
    // WebGPU constants used by geometry-cache
    const g = globalThis as Record<string, unknown>;
    g['GPUBufferUsage'] ??= {
      VERTEX: 0x20,
      INDEX: 0x10,
      UNIFORM: 0x40,
      STORAGE: 0x80,
      COPY_DST: 0x08,
    };
    g['GPUShaderStage'] ??= {
      VERTEX: 1,
      FRAGMENT: 2,
    };
    g['GPUTextureUsage'] ??= {
      TEXTURE_BINDING: 4,
    };

    const { device, getBundleCreates, bundleEncCalls } = makeMockDevice();
    const sd = createSceneDraw(device, {
      hdrFormat: 'rgba16float',
      shadowView: {} as GPUTextureView,
      textures: makeTextures(),
    });

    sd.applyUpdates({
      geometries: [
        {
          id: 1,
          vertex: new Float32Array(33),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, 0, 1],
          extra: [],
        },
        {
          id: 2,
          vertex: new Float32Array(33),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, 0, 1],
          extra: [],
        },
      ],
      textures: [],
      released: [],
    });

    const list: RenderList = {
      draws: [makeDraw(1, 10, 'back'), makeDraw(2, 10, 'back')],
      lights: [],
      skipped: {},
    };
    const view = { view: identity4(), proj: identity4(), camPos: [0, 0, 0] as const, height: 720 };
    const lighting = {
      sunDir: [0, 1, 0] as const,
      sunColor: [1, 1, 1] as const,
      sunIntensity: 1,
      envIntensity: 1,
      viewmodelEnvIntensity: 1,
      viewmodelInterior: false,
      lvp0: identity4(),
      lvp1: identity4(),
      cascadeSplit: 20,
      shadowExtent: [20, 80, 100] as const,
      time: 0,
    };

    const makePass = () => {
      const executeBundles = vi.fn();
      const setPipeline = vi.fn();
      const setBindGroup = vi.fn();
      const setVertexBuffer = vi.fn();
      const draw = vi.fn();
      return {
        pass: {
          executeBundles,
          setPipeline,
          setBindGroup,
          setVertexBuffer,
          setIndexBuffer: vi.fn(),
          draw,
          drawIndexed: vi.fn(),
        } as unknown as GPURenderPassEncoder,
        executeBundles,
        setPipeline,
        setBindGroup,
        draw,
      };
    };

    // Frame 1: records bundle and deduplicates pipeline + material inside it
    sd.prepare(list, view, view, lighting);
    const p1 = makePass();
    sd.encodeWorld(p1.pass);
    expect(getBundleCreates()).toBe(1);
    expect(p1.executeBundles).toHaveBeenCalledTimes(1);
    expect(sd.stats().bundleHit).toBe(false);
    expect(sd.stats().bundleDraws).toBe(2);
    // Both draws share the same pipeline, object storage buffer, and material:
    // only 1 setPipeline, 1 bg:1, and 1 bg:2 recorded, with firstInstance = slot (0, 1)
    expect(bundleEncCalls.filter((c) => c === 'pipe').length).toBe(1);
    expect(bundleEncCalls.filter((c) => c === 'bg:1').length).toBe(1);
    expect(bundleEncCalls.filter((c) => c === 'bg:2').length).toBe(1);
    expect(bundleEncCalls.filter((c) => c.startsWith('draw:'))).toEqual(['draw:0', 'draw:1']);

    // Frame 2: same static opaque set -> hits cached RenderBundle without re-recording
    sd.prepare(list, view, view, lighting);
    const p2 = makePass();
    sd.encodeWorld(p2.pass);
    expect(getBundleCreates()).toBe(1);
    expect(p2.executeBundles).toHaveBeenCalledTimes(1);
    expect(sd.stats().bundleHit).toBe(true);
    expect(sd.stats().commands).toBe(1);

    // Shadow pass deduplicates pipeline and binds object storage group 1 once across both draws
    const sh = makePass();
    sd.encodeShadow(sh.pass, 0);
    expect(sh.setPipeline).toHaveBeenCalledTimes(1);
    expect(sh.setBindGroup.mock.calls.filter((c) => c[0] === 1).length).toBe(1);
    expect(sh.draw).toHaveBeenCalledTimes(2);
    expect(sh.draw.mock.calls.map((c) => c[3])).toEqual([0, 1]);

    // Sample count change invalidates bundle and re-records on next frame
    sd.setSampleCount(4);
    sd.prepare(list, view, view, lighting);
    const p3 = makePass();
    sd.encodeWorld(p3.pass);
    expect(getBundleCreates()).toBe(2);
    expect(sd.stats().bundleHit).toBe(false);

    // End-of-frame toggle to sampleCount=1 (reflection/post) then back to 4 preserves the 4x bundle
    sd.setSampleCount(1);
    sd.setSampleCount(4);
    sd.prepare(list, view, view, lighting);
    const p4 = makePass();
    sd.encodeWorld(p4.pass);
    expect(getBundleCreates()).toBe(2);
    expect(sd.stats().bundleHit).toBe(true);

    sd.dispose();
  });

  it('caches static shadow cascades and invalidates when lvp or static transforms change', () => {
    const g = globalThis as Record<string, unknown>;
    g['GPUBufferUsage'] ??= {
      VERTEX: 0x20,
      INDEX: 0x10,
      UNIFORM: 0x40,
      STORAGE: 0x80,
      COPY_DST: 0x08,
    };
    g['GPUShaderStage'] ??= { VERTEX: 1, FRAGMENT: 2 };
    g['GPUTextureUsage'] ??= { TEXTURE_BINDING: 4 };

    const { device } = makeMockDevice();
    const sd = createSceneDraw(device, {
      hdrFormat: 'rgba16float',
      shadowView: {} as GPUTextureView,
      textures: makeTextures(),
    });
    sd.applyUpdates({
      geometries: [
        {
          id: 1,
          vertex: new Float32Array(33),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, 0, 1],
          extra: [],
        },
      ],
      textures: [],
      released: [],
    });

    const staticDraw = makeDraw(1, 10, 'back');
    const list: RenderList = { draws: [staticDraw], lights: [], skipped: {} };
    const view = { view: identity4(), proj: identity4(), camPos: [0, 0, 0] as const, height: 720 };
    const lvp0 = identity4();
    const lighting = {
      sunDir: [0, 1, 0] as const,
      sunColor: [1, 1, 1] as const,
      sunIntensity: 1,
      envIntensity: 1,
      viewmodelEnvIntensity: 1,
      viewmodelInterior: false,
      lvp0,
      lvp1: identity4(),
      cascadeSplit: 20,
      shadowExtent: [20, 80, 100] as const,
      time: 0,
    };

    sd.prepare(list, view, view, lighting);
    expect(sd.shadowStaticMatches(0, lvp0)).toBe(false);
    expect(sd.hasDynamicShadow(0)).toBe(false);
    sd.markShadowStaticBaked(0, lvp0);

    // Same lvp & static transforms -> cache hit
    sd.prepare(list, view, view, lighting);
    expect(sd.shadowStaticMatches(0, lvp0)).toBe(true);
    expect(sd.stats().shadowCacheHits[0]).toBe(true);

    // Moving a static caster invalidates cache
    (staticDraw.world as Float32Array)[12] = 1.5;
    sd.prepare(list, view, view, lighting);
    expect(sd.shadowStaticMatches(0, lvp0)).toBe(false);
    sd.markShadowStaticBaked(0, lvp0);

    // Uploading an unrelated (dynamic) geometry keeps the cache
    const geo = (id: number) => ({
      id,
      vertex: new Float32Array(33),
      skin: null,
      index: null,
      hasNormal: true,
      sphere: [0, 0, 0, 1] as const,
      extra: [],
    });
    sd.applyUpdates({ geometries: [geo(2)], textures: [], released: [] });
    sd.prepare(list, view, view, lighting);
    expect(sd.shadowStaticMatches(0, lvp0)).toBe(true);

    // Re-uploading the static caster's own geometry invalidates cache
    sd.applyUpdates({ geometries: [geo(1)], textures: [], released: [] });
    sd.prepare(list, view, view, lighting);
    expect(sd.shadowStaticMatches(0, lvp0)).toBe(false);
    sd.markShadowStaticBaked(0, lvp0);

    // Changing cascade lvp invalidates cache
    lvp0[12] = 0.25;
    sd.prepare(list, view, view, lighting);
    expect(sd.shadowStaticMatches(0, lvp0)).toBe(false);

    sd.dispose();
  });

  it('sorts static opaque draws front-to-back by 16m bounding-sphere depth buckets for Early-Z', () => {
    const g = globalThis as Record<string, unknown>;
    g['GPUBufferUsage'] ??= {
      VERTEX: 0x20,
      INDEX: 0x10,
      UNIFORM: 0x40,
      STORAGE: 0x80,
      COPY_DST: 0x08,
    };
    g['GPUShaderStage'] ??= { VERTEX: 1, FRAGMENT: 2 };
    g['GPUTextureUsage'] ??= { TEXTURE_BINDING: 4 };

    const { device, bundleEncCalls } = makeMockDevice();
    const sd = createSceneDraw(device, {
      hdrFormat: 'rgba16float',
      shadowView: {} as GPUTextureView,
      textures: makeTextures(),
    });
    // Geometry 1 is far (z = -60, bucket 3), Geometry 2 is near (z = -8, bucket 0);
    // both have identity world matrices (simulating 24m merged static cells).
    sd.applyUpdates({
      geometries: [
        {
          id: 1,
          vertex: new Float32Array(33),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, -60, 4],
          extra: [],
        },
        {
          id: 2,
          vertex: new Float32Array(33),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, -8, 4],
          extra: [],
        },
      ],
      textures: [],
      released: [],
    });

    const farDraw = makeDraw(1, 10, 'back');
    farDraw.frustumCulled = true;
    const nearDraw = makeDraw(2, 10, 'back');
    nearDraw.frustumCulled = true;
    const list: RenderList = { draws: [farDraw, nearDraw], lights: [], skipped: {} };
    // Projection that keeps both z=-8 and z=-60 inside clip space
    const proj = new Float32Array(16);
    proj[0] = 1;
    proj[5] = 1;
    proj[10] = -0.01;
    proj[14] = 0.01;
    proj[15] = 1;
    const view = { view: identity4(), proj, camPos: [0, 0, 0] as const, height: 720 };
    const lighting = {
      sunDir: [0, 1, 0] as const,
      sunColor: [1, 1, 1] as const,
      sunIntensity: 1,
      envIntensity: 1,
      viewmodelEnvIntensity: 1,
      viewmodelInterior: false,
      lvp0: identity4(),
      lvp1: identity4(),
      cascadeSplit: 20,
      shadowExtent: [20, 80, 100] as const,
      time: 0,
    };
    const pass = {
      executeBundles: vi.fn(),
      setPipeline: vi.fn(),
      setBindGroup: vi.fn(),
      setVertexBuffer: vi.fn(),
      setIndexBuffer: vi.fn(),
      draw: vi.fn(),
      drawIndexed: vi.fn(),
    } as unknown as GPURenderPassEncoder;

    sd.prepare(list, view, view, lighting);
    sd.encodeWorld(pass);
    // Near draw (slot 1) is recorded before far draw (slot 0)
    expect(bundleEncCalls.filter((c) => c.startsWith('draw:'))).toEqual(['draw:1', 'draw:0']);

    sd.dispose();
  });

  it('switches to discrete LOD1 geometry or culls detail draws beyond lod.distance', () => {
    const g = globalThis as Record<string, unknown>;
    g['GPUBufferUsage'] ??= {
      VERTEX: 0x20,
      INDEX: 0x10,
      UNIFORM: 0x40,
      STORAGE: 0x80,
      COPY_DST: 0x08,
    };
    g['GPUShaderStage'] ??= { VERTEX: 1, FRAGMENT: 2 };
    g['GPUTextureUsage'] ??= { TEXTURE_BINDING: 4 };

    const { device } = makeMockDevice();
    const sd = createSceneDraw(device, {
      hdrFormat: 'rgba16float',
      shadowView: {} as GPUTextureView,
      textures: makeTextures(),
    });
    // Geo 1 = high-poly LOD0 (6 verts = 2 tris) at z = -70; Geo 2 = low-poly LOD1 (3 verts = 1 tri)
    sd.applyUpdates({
      geometries: [
        {
          id: 1,
          vertex: new Float32Array(66),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, -70, 2],
          extra: [],
        },
        {
          id: 2,
          vertex: new Float32Array(33),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, -70, 2],
          extra: [],
        },
      ],
      textures: [],
      released: [],
    });

    const containerDraw = makeDraw(1, 10, 'back');
    containerDraw.count = Infinity;
    containerDraw.frustumCulled = true;
    containerDraw.lod = { geometry: 2, distance: 55 };

    const detailDraw = makeDraw(1, 11, 'back');
    detailDraw.count = Infinity;
    detailDraw.frustumCulled = true;
    detailDraw.lod = { geometry: null, distance: 55 };

    const list: RenderList = { draws: [containerDraw, detailDraw], lights: [], skipped: {} };
    const proj = new Float32Array(16);
    proj[0] = 1;
    proj[5] = 1;
    proj[10] = -0.01;
    proj[14] = 0.01;
    proj[15] = 1;
    const lighting = {
      sunDir: [0, 1, 0] as const,
      sunColor: [1, 1, 1] as const,
      sunIntensity: 1,
      envIntensity: 1,
      viewmodelEnvIntensity: 1,
      viewmodelInterior: false,
      lvp0: identity4(),
      lvp1: identity4(),
      cascadeSplit: 20,
      shadowExtent: [20, 80, 100] as const,
      time: 0,
    };
    const pass = {
      executeBundles: vi.fn(),
      setPipeline: vi.fn(),
      setBindGroup: vi.fn(),
      setVertexBuffer: vi.fn(),
      setIndexBuffer: vi.fn(),
      draw: vi.fn(),
      drawIndexed: vi.fn(),
    } as unknown as GPURenderPassEncoder;

    // Camera at origin: distance = 70 >= 55 -> detailDraw culled, containerDraw uses LOD1 (1 tri)
    sd.prepare(
      list,
      { view: identity4(), proj, camPos: [0, 0, 0] as const, height: 720 },
      { view: identity4(), proj, camPos: [0, 0, 0] as const, height: 720 },
      lighting,
    );
    sd.encodeWorld(pass);
    expect(sd.stats().bundleDraws).toBe(1);
    expect(sd.stats().tris).toBe(1);

    // Camera at z = -50: distance = 20 < 55 -> both draws use LOD0 (2 + 2 = 4 tris)
    sd.prepare(
      list,
      { view: identity4(), proj, camPos: [0, 0, -50] as const, height: 720 },
      { view: identity4(), proj, camPos: [0, 0, -50] as const, height: 720 },
      lighting,
    );
    sd.encodeWorld(pass);
    expect(sd.stats().bundleDraws).toBe(2);
    expect(sd.stats().tris).toBe(4);

    sd.dispose();
  });

  it('keeps worldBundle stable when transient blended draws appear before static opaque draws', () => {
    const { device, getBundleCreates } = makeMockDevice();
    const sd = createSceneDraw(device, {
      hdrFormat: 'rgba16float',
      shadowView: {} as GPUTextureView,
      textures: makeTextures(),
    });
    sd.applyUpdates({
      geometries: [
        {
          id: 1,
          vertex: new Float32Array(33),
          skin: null,
          index: null,
          hasNormal: true,
          sphere: [0, 0, 0, 1],
          extra: [],
        },
      ],
      textures: [],
      released: [],
    });
    const staticA = makeDraw(1, 10, 'back');
    const staticB = makeDraw(1, 11, 'back');
    const fx = { ...makeDraw(1, 12, 'none'), blend: 'additive' as const, depthWrite: false };
    const view = { view: identity4(), proj: identity4(), camPos: [0, 0, 0] as const, height: 720 };
    const lighting = {
      sunDir: [0, 1, 0] as const,
      sunColor: [1, 1, 1] as const,
      sunIntensity: 1,
      envIntensity: 1,
      viewmodelEnvIntensity: 1,
      viewmodelInterior: false,
      lvp0: identity4(),
      lvp1: identity4(),
      cascadeSplit: 20,
      shadowExtent: [20, 80, 100] as const,
      time: 0,
    };
    const pass = {
      executeBundles: vi.fn(),
      setPipeline: vi.fn(),
      setBindGroup: vi.fn(),
      setVertexBuffer: vi.fn(),
      setIndexBuffer: vi.fn(),
      draw: vi.fn(),
      drawIndexed: vi.fn(),
    } as unknown as GPURenderPassEncoder;

    // Frame 1: only static opaque draws
    sd.prepare({ draws: [staticA, staticB], lights: [], skipped: {} }, view, view, lighting);
    sd.encodeWorld(pass);
    expect(getBundleCreates()).toBe(1);
    expect(sd.stats().bundleHit).toBe(false);

    // Frame 2: transient additive FX inserted BEFORE static draws — static slots must stay [0, 1]
    sd.prepare({ draws: [fx, staticA, staticB], lights: [], skipped: {} }, view, view, lighting);
    sd.encodeWorld(pass);
    expect(getBundleCreates()).toBe(1);
    expect(sd.stats().bundleHit).toBe(true);

    sd.dispose();
  });
});

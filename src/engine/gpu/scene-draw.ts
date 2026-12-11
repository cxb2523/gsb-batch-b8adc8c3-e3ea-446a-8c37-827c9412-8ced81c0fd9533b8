/**
 * Encode RenderList (render-list.ts) draws into shadow / world / viewmodel passes.
 * Uniform layout matches scene-shaders.ts Frame / Obj / Skin structures one-to-one.
 */

import { ENV_LEVELS } from './sky';
import {
  createGeometryCache,
  SKIN_FLOATS,
  VERTEX_FLOATS,
  type GeometryGpu,
} from './geometry-cache';
import {
  ENV_INTENSITY_INDOORS,
  type CustomDraw,
  type DrawVariant,
  type InstanceData,
  type RenderDraw,
  type RenderList,
  type ResourceId,
  type ResourceUpdates,
  type SkinData,
  type SurfaceTextures,
} from './render-list';
import { SCENE_DRAW_SHADER, SCENE_LIGHTING_WGSL, SCENE_SHADOW_SHADER } from './scene-shaders';
import { customShaderSource, uniformLayout, type CustomSpec } from './custom';
import type { TextureStore } from './textures';

/** Viewmodel key + rim light strength, relative to the scene's ambient irradiance (draw.wgsl "viewmodel light rig"). */
const VIEWMODEL_RIG = 1;
/** materials SL_ACUT (cutout) flag in decal patch param bit 11, same as render/extract.ts. */
const SL_ACUT_BIT = 8;
/** Axis-aligned box of one building's interior (world metres). */
export type InteriorProbeBox = {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
};
/** Frame uniform (wgsl/scene/common.wgsl `Frame`): 896 bytes plus 4 interior probe boxes (min / max vec4 each). */
const FRAME_BYTES = 1024;
const FRAME_PROBE_FLOAT = 224;
/** Interior probes per frame (cube array layers / 6); matches the 4 interior boxes vol / composite take. */
export const MAX_INTERIOR_PROBES = 4;
/** Offset of Frame.view: after points (16 × 8 floats). */
const FRAME_VIEW_FLOAT = 204;
const FRAME_POINTS_FLOAT = 76;
const MAX_POINT_LIGHTS = 16;
/** Storage slot per draw: Obj is exactly 256 bytes (meets minStorageBufferOffsetAlignment). */
const OBJECT_STRIDE = 256;
const OBJECT_BYTES = 256;

/** height: render target height in pixels (custom materials derive world size per pixel). */
export type ViewSetup = {
  view: Float32Array;
  proj: Float32Array;
  camPos: readonly [number, number, number];
  height: number;
};
export type LightingSetup = {
  sunDir: readonly [number, number, number];
  sunColor: readonly [number, number, number];
  sunIntensity: number;
  /** scene.environmentIntensity (legacy envIntensityOutdoors). */
  envIntensity: number;
  /** Viewmodel pass: env intensity (× viewFill) and whether to use interior probe (camera inside box). */
  viewmodelEnvIntensity: number;
  viewmodelInterior: boolean;
  /** Capturing interior probe. */
  capturingInterior?: boolean;
  lvp0: Float32Array;
  lvp1: Float32Array;
  cascadeSplit: number;
  /** Near width, far width, depth span (meters); PCSS penumbra in meters. */
  shadowExtent: readonly [number, number, number];
  time: number;
};

const mul4 = (out: Float32Array, a: ArrayLike<number>, b: ArrayLike<number>): Float32Array => {
  for (let c = 0; c < 4; c += 1) {
    for (let r = 0; r < 4; r += 1) {
      let s = 0;
      for (let k = 0; k < 4; k += 1) s += (a[k * 4 + r] as number) * (b[c * 4 + k] as number);
      out[c * 4 + r] = s;
    }
  }
  return out;
};

/** Transpose inverse of model upper-left 3×3, written by columns to out[o..o+11] (three vec4). */
const writeNormalMatrix = (out: Float32Array, o: number, e: ArrayLike<number>): void => {
  const e0 = e[0] as number;
  const e1 = e[1] as number;
  const e2 = e[2] as number;
  const e4 = e[4] as number;
  const e5 = e[5] as number;
  const e6 = e[6] as number;
  const e8 = e[8] as number;
  const e9 = e[9] as number;
  const e10 = e[10] as number;
  if (
    e0 === 1 &&
    e5 === 1 &&
    e10 === 1 &&
    e1 === 0 &&
    e2 === 0 &&
    e4 === 0 &&
    e6 === 0 &&
    e8 === 0 &&
    e9 === 0
  ) {
    out[o] = 1;
    out[o + 1] = 0;
    out[o + 2] = 0;
    out[o + 3] = 0;
    out[o + 4] = 0;
    out[o + 5] = 1;
    out[o + 6] = 0;
    out[o + 7] = 0;
    out[o + 8] = 0;
    out[o + 9] = 0;
    out[o + 10] = 1;
    out[o + 11] = 0;
    return;
  }
  const c00 = e5 * e10 - e9 * e6;
  const c01 = -(e1 * e10 - e9 * e2);
  const c02 = e1 * e6 - e5 * e2;
  const c10 = -(e4 * e10 - e8 * e6);
  const c11 = e0 * e10 - e8 * e2;
  const c12 = -(e0 * e6 - e4 * e2);
  const c20 = e4 * e9 - e8 * e5;
  const c21 = -(e0 * e9 - e8 * e1);
  const c22 = e0 * e5 - e4 * e1;
  const det = e0 * c00 + e4 * c01 + e8 * c02;
  const k = det !== 0 ? 1 / det : 0;
  // Transpose inverse = cofactor matrix / det; column c is (C0c, C1c, C2c)
  out[o] = c00 * k;
  out[o + 1] = c10 * k;
  out[o + 2] = c20 * k;
  out[o + 3] = 0;
  out[o + 4] = c01 * k;
  out[o + 5] = c11 * k;
  out[o + 6] = c21 * k;
  out[o + 7] = 0;
  out[o + 8] = c02 * k;
  out[o + 9] = c12 * k;
  out[o + 10] = c22 * k;
  out[o + 11] = 0;
};

/** Max planar reflections per frame (quay apron, sea). */
export const MAX_REFLECTIONS = 2;

export type SceneDraw = {
  /** Apply resource changes between extractions: upload geometry/textures, release recycled ids (before prepare). */
  applyUpdates(updates: ResourceUpdates): void;
  /** Called each frame: upload geometry, instances, skin, uniforms. */
  /** reflections: planar reflection cameras (one frame uniform each, up to MAX_REFLECTIONS; slot when encodeWorld only). */
  prepare(
    list: RenderList,
    world: ViewSetup,
    viewmodel: ViewSetup,
    lighting: LightingSetup,
    reflections?: ReadonlyArray<ViewSetup | null>,
  ): void;
  encodeShadow(
    pass: GPURenderPassEncoder,
    cascade: 0 | 1,
    filter?: 'all' | 'static' | 'dynamic',
  ): void;
  /** Whether static shadow cache for cascade is still valid (lvp and visible static casters unchanged). */
  shadowStaticMatches(cascade: 0 | 1, lvp: Float32Array): boolean;
  /** Mark cascade static shadow bake complete; record current lvp and static caster signature. */
  markShadowStaticBaked(cascade: 0 | 1, lvp: Float32Array): void;
  /** Whether cascade has visible dynamic casters this frame (skinned / instanced). */
  hasDynamicShadow(cascade: 0 | 1): boolean;
  /** Invalidate both static shadow caches (e.g. after interior probe overwrites shadow map). */
  invalidateShadowCache(): void;
  /** Set true when capturing cubemap (left-handed view, front-face winding flipped). */
  setMirrored(on: boolean): void;
  /** Sample count for subsequent encode targets (pipelines key off this). */
  setSampleCount(n: number): void;
  /** Sky env map / interior probe (prefiltered cubemap, ENV_LEVELS mips). */
  /** `interior` is a cube-array view with one probe (6 layers) per box of `probes`, in the same order. */
  setEnvironment(
    env: GPUTextureView | null,
    interior: GPUTextureView | null,
    probes?: readonly InteriorProbeBox[],
  ): void;
  /** only：只画这些物体（平面反射时可见的那些），并用反射相机的帧 uniform；betweenOpaqueAndBlended 在不透明与半透明之间插入绘制（天空 Early-Z）。 */
  encodeWorld(
    pass: GPURenderPassEncoder,
    only?: ReadonlySet<ResourceId>,
    slot?: number,
    betweenOpaqueAndBlended?: () => void,
  ): void;
  encodeViewmodel(pass: GPURenderPassEncoder): void;
  stats(): {
    draws: number;
    /** All draws including shadow, all set* / draw* commands, pipeline switches (frame so far). */
    allDraws: number;
    commands: number;
    pipelineChanges: number;
    tris: number;
    items: number;
    lights: number;
    geometryBytes: number;
    skipped: Record<string, number>;
    /** Custom materials: draw count per kind (instances). */
    custom: Record<string, number>;
    /** Whether static opaque world RenderBundle cache hit this frame and draw count in bundle. */
    bundleHit: boolean;
    bundleDraws: number;
    /** Per-cascade (0/1) static shadow cache hits this frame. */
    shadowCacheHits: [boolean, boolean];
  };
  dispose(): void;
};

export const createSceneDraw = (
  device: GPUDevice,
  opts: { hdrFormat: GPUTextureFormat; shadowView: GPUTextureView; textures: TextureStore },
): SceneDraw => {
  const textures = opts.textures;
  const geometries = createGeometryCache(device);
  const drawModule = device.createShaderModule({ code: SCENE_DRAW_SHADER });
  const shadowModule = device.createShaderModule({ code: SCENE_SHADOW_SHADER });

  const frameLayout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'uniform' },
      },
      {
        binding: 1,
        // Also read in vertex stage: particles compute sun on a puff via shadow map in vertex (gpu/wgsl/custom/particle.wgsl)
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'depth', viewDimension: '2d-array' },
      },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'comparison' } },
      {
        binding: 3,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float', viewDimension: 'cube' },
      },
      { binding: 4, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      {
        binding: 5,
        visibility: GPUShaderStage.FRAGMENT,
        texture: { sampleType: 'float', viewDimension: 'cube-array' },
      },
    ],
  });
  const shadowFrameLayout = device.createBindGroupLayout({
    entries: [{ binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'uniform' } }],
  });
  const objectStorageLayout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'read-only-storage' },
      },
    ],
  });
  const objectDynamicLayout = device.createBindGroupLayout({
    entries: [
      {
        binding: 0,
        visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
        buffer: { type: 'read-only-storage', hasDynamicOffset: true, minBindingSize: OBJECT_BYTES },
      },
    ],
  });
  const skinLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.VERTEX, buffer: { type: 'read-only-storage' } },
    ],
  });
  const materialLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
    ],
  });
  // Shadow skinned pipeline group-2 placeholder (bind group indices must be contiguous; skin at group 3)
  const emptyLayout = device.createBindGroupLayout({ entries: [] });
  const emptyGroup = device.createBindGroup({ layout: emptyLayout, entries: [] });

  const baseVertex: GPUVertexBufferLayout = {
    arrayStride: VERTEX_FLOATS * 4,
    attributes: [
      { shaderLocation: 0, offset: 0, format: 'float32x3' },
      { shaderLocation: 1, offset: 12, format: 'float32x3' },
      { shaderLocation: 2, offset: 24, format: 'float32x2' },
      { shaderLocation: 3, offset: 32, format: 'float32x3' },
    ],
  };
  const vertexBuffers = (variant: DrawVariant): GPUVertexBufferLayout[] => {
    if (variant === 'instanced') {
      return [
        baseVertex,
        {
          arrayStride: 64,
          stepMode: 'instance',
          attributes: [0, 1, 2, 3].map((i) => ({
            shaderLocation: 4 + i,
            offset: i * 16,
            format: 'float32x4' as const,
          })),
        },
        {
          arrayStride: 12,
          stepMode: 'instance',
          attributes: [{ shaderLocation: 8, offset: 0, format: 'float32x3' }],
        },
      ];
    }
    if (variant === 'skinned') {
      return [
        baseVertex,
        {
          arrayStride: SKIN_FLOATS * 4,
          attributes: [
            { shaderLocation: 4, offset: 0, format: 'float32x4' },
            { shaderLocation: 5, offset: 16, format: 'float32x4' },
          ],
        },
      ];
    }
    return [baseVertex];
  };
  const layoutFor = (
    variant: DrawVariant,
    frame: GPUBindGroupLayout,
    shadow: boolean,
    cutout = false,
  ): GPUPipelineLayout => {
    const objLayout = variant === 'instanced' ? objectDynamicLayout : objectStorageLayout;
    if (shadow && cutout)
      return device.createPipelineLayout({
        bindGroupLayouts: [frame, objLayout, materialLayout],
      });
    const third = shadow ? emptyLayout : materialLayout;
    const groups =
      variant === 'skinned'
        ? [frame, objLayout, third, skinLayout]
        : shadow
          ? [frame, objLayout]
          : [frame, objLayout, third];
    return device.createPipelineLayout({ bindGroupLayouts: groups });
  };

  let mirrored = false;
  /** Sample count for current targets (main 4× MSAA, reflection / probe 1). */
  let samples = 1;
  const pipelines = new Map<string, GPURenderPipeline>();
  const pipelineFor = (item: RenderDraw, variant: DrawVariant): GPURenderPipeline => {
    // Cutout materials (chain link etc.) use alpha-to-coverage on MSAA targets: mesh fades by coverage, not per-pixel dither
    const coverage =
      samples > 1 && item.blend === 'opaque' && ((item.surface.decal[11] ?? 0) & SL_ACUT_BIT) !== 0;
    const key = `${variant}|${item.shading}|${item.blend}|${item.cull}|${item.depthWrite}|${item.depthBias}|${item.depthBiasSlope}|${mirrored}|${samples}|${coverage}`;
    let p = pipelines.get(key);
    if (p) return p;
    const blend: GPUBlendState | undefined =
      item.blend === 'additive'
        ? {
            color: { srcFactor: 'src-alpha', dstFactor: 'one' },
            alpha: { srcFactor: 'one', dstFactor: 'one' },
          }
        : item.blend === 'alpha'
          ? {
              color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
              alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
            }
          : undefined;
    p = device.createRenderPipeline({
      layout: layoutFor(variant, frameLayout, false),
      vertex: { module: drawModule, entryPoint: `vs_${variant}`, buffers: vertexBuffers(variant) },
      fragment: {
        module: drawModule,
        entryPoint: item.shading === 'telegraph' ? 'fs_telegraph' : 'fs_pbr',
        targets: [{ format: opts.hdrFormat, ...(blend ? { blend } : {}) }],
        ...(coverage && item.shading !== 'telegraph' ? { constants: { ALPHA_COVERAGE: 1 } } : {}),
      },
      // Cubemap faces are left-handed: mirrored render flips front-face winding
      primitive: {
        topology: 'triangle-list',
        cullMode: item.cull,
        frontFace: mirrored ? 'cw' : 'ccw',
      },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: item.depthWrite,
        depthCompare: 'less',
        depthBias: item.depthBias,
        depthBiasSlopeScale: item.depthBiasSlope,
      },
      multisample: { count: samples, alphaToCoverageEnabled: coverage },
    });
    pipelines.set(key, p);
    return p;
  };
  const shadowPipelines = new Map<string, GPURenderPipeline>();
  const shadowPipelineFor = (variant: DrawVariant, cutout: boolean): GPURenderPipeline => {
    const key = `${variant}|${cutout}`;
    let p = shadowPipelines.get(key);
    if (p) return p;
    p = device.createRenderPipeline({
      layout: layoutFor(variant, shadowFrameLayout, true, cutout),
      vertex: {
        module: shadowModule,
        entryPoint: cutout ? `vs_${variant}_cut` : `vs_${variant}`,
        buffers: vertexBuffers(variant),
      },
      ...(cutout ? { fragment: { module: shadowModule, entryPoint: 'fs_cut', targets: [] } } : {}),
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: {
        format: 'depth32float',
        depthWriteEnabled: true,
        depthCompare: 'less',
        depthBias: 2,
        depthBiasSlopeScale: 2,
      },
    });
    shadowPipelines.set(key, p);
    return p;
  };

  const uniform = (size: number): GPUBuffer =>
    device.createBuffer({ size, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST });
  const shadowCompare = device.createSampler({
    compare: 'less',
    magFilter: 'linear',
    minFilter: 'linear',
  });
  const worldFrame = uniform(FRAME_BYTES);
  const viewFrame = uniform(FRAME_BYTES);
  const reflFrames = Array.from({ length: MAX_REFLECTIONS }, () => uniform(FRAME_BYTES));
  const envSampler = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  });
  // Black cubemap placeholder until env ready (also not sampled when envAux.x = 0)
  const blackCubeTex = device.createTexture({
    size: [1, 1, 6],
    format: 'rgba16float',
    usage: GPUTextureUsage.TEXTURE_BINDING,
  });
  const blackCube = blackCubeTex.createView({ dimension: 'cube' });
  const blackCubeArray = blackCubeTex.createView({ dimension: 'cube-array' });
  let envView: GPUTextureView | null = null;
  let interiorView: GPUTextureView | null = null;
  /** Interior probe boxes, in cube array layer order (6 layers each). */
  let probeBoxes: readonly InteriorProbeBox[] = [];
  const frameGroup = (buf: GPUBuffer): GPUBindGroup =>
    device.createBindGroup({
      layout: frameLayout,
      entries: [
        { binding: 0, resource: { buffer: buf } },
        { binding: 1, resource: opts.shadowView },
        { binding: 2, resource: shadowCompare },
        { binding: 3, resource: envView ?? blackCube },
        { binding: 4, resource: envSampler },
        { binding: 5, resource: interiorView ?? blackCubeArray },
      ],
    });
  let worldGroup = frameGroup(worldFrame);
  let viewGroup = frameGroup(viewFrame);
  let reflGroups = reflFrames.map(frameGroup);
  const shadowFrames = [uniform(64), uniform(64)] as const;
  const shadowGroups = shadowFrames.map((b) =>
    device.createBindGroup({
      layout: shadowFrameLayout,
      entries: [{ binding: 0, resource: { buffer: b } }],
    }),
  );

  let objectCapacity = 0;
  let objectBuffer: GPUBuffer | null = null;
  let objectStorageGroup: GPUBindGroup | null = null;
  let objectDynamicGroup: GPUBindGroup | null = null;
  let objectData = new Float32Array(0);
  const ensureObjects = (n: number): void => {
    if (n <= objectCapacity && objectBuffer) return;
    objectCapacity = Math.max(64, 2 ** Math.ceil(Math.log2(Math.max(1, n))));
    objectBuffer?.destroy();
    objectBuffer = device.createBuffer({
      size: objectCapacity * OBJECT_STRIDE,
      usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    });
    objectStorageGroup = device.createBindGroup({
      layout: objectStorageLayout,
      entries: [{ binding: 0, resource: { buffer: objectBuffer } }],
    });
    objectDynamicGroup = device.createBindGroup({
      layout: objectDynamicLayout,
      entries: [{ binding: 0, resource: { buffer: objectBuffer, size: OBJECT_BYTES } }],
    });
    objectData = new Float32Array((objectCapacity * OBJECT_STRIDE) / 4);
    invalidateBundle();
  };

  let nextObjId = 1;
  const objIds = new WeakMap<object, number>();
  const idOf = (obj: object): number => {
    let id = objIds.get(obj);
    if (id === undefined) {
      id = nextObjId;
      nextObjId += 1;
      objIds.set(obj, id);
    }
    return id;
  };

  type BundleEntry = {
    slot: number;
    pipeline: GPURenderPipeline;
    material: GPUBindGroup;
    vertex: GPUBuffer;
    index: GPUBuffer | null;
    start: number;
    count: number;
    instanceCount: number;
  };
  type CachedBundle = {
    bundle: GPURenderBundle;
    frameGroup: GPUBindGroup;
    objectGroup: GPUBindGroup;
    samples: number;
    mirrored: boolean;
    entries: BundleEntry[];
    draws: number;
    tris: number;
  };
  let worldBundle: CachedBundle | null = null;
  let bundleHit = false;
  let bundleDraws = 0;
  const invalidateBundle = (): void => {
    worldBundle = null;
  };

  const f32Bits = new Float32Array(1);
  const u32Bits = new Uint32Array(f32Bits.buffer);
  const hashFloat = (h: number, v: number): number => {
    f32Bits[0] = v;
    h ^= u32Bits[0]!;
    return Math.imul(h, 16_777_619);
  };
  const hashInt = (h: number, v: number): number => {
    h ^= v | 0;
    return Math.imul(h, 16_777_619);
  };

  type ShadowCacheSlot = {
    valid: boolean;
    hash: number;
    count: number;
    lvp: Float32Array;
  };
  const shadowCache: [ShadowCacheSlot, ShadowCacheSlot] = [
    { valid: false, hash: 0, count: 0, lvp: new Float32Array(16) },
    { valid: false, hash: 0, count: 0, lvp: new Float32Array(16) },
  ];
  const shadowCacheHits: [boolean, boolean] = [false, false];
  const frameShadowSig: [
    { hash: number; count: number } | null,
    { hash: number; count: number } | null,
  ] = [null, null];

  const computeStaticShadowSig = (cascade: 0 | 1): { hash: number; count: number } => {
    const cached = frameShadowSig[cascade];
    if (cached) return cached;
    const cull = planes.shadow[cascade] ?? null;
    let h = 2_166_136_261;
    let count = 0;
    for (let i = 0; i < prepared.length; i += 1) {
      const p = prepared[i]!;
      if (!p.item.castShadow || p.item.viewmodel || p.variant !== 'static' || !visible(p, cull)) {
        continue;
      }
      count += 1;
      // Identity of the GPU geometry actually drawn: geometries.update() makes a new object, and LOD swaps change it,
      // so a static caster's content change rebakes without uploads of unrelated (dynamic) geometry clearing the cache
      h = hashInt(h, idOf(p.geo));
      h = hashInt(h, p.item.start);
      h = hashInt(h, p.item.count);
      if (p.item.shadowCutout) {
        h = hashInt(h, idOf(p.material));
      }
      const w = p.item.world;
      for (let j = 0; j < 16; j += 1) {
        h = hashFloat(h, w[j] as number);
      }
    }
    const res = { hash: h >>> 0, count };
    frameShadowSig[cascade] = res;
    return res;
  };

  const lvpEqual = (a: Float32Array, b: Float32Array): boolean => {
    for (let i = 0; i < 16; i += 1) {
      if (a[i] !== b[i]) return false;
    }
    return true;
  };

  const invalidateShadowCache = (): void => {
    shadowCache[0].valid = false;
    shadowCache[1].valid = false;
  };

  // One texture bind group per material; rebuild when view changes (texture re-upload)
  type MatGroup = {
    group: GPUBindGroup;
    views: [GPUTextureView, GPUTextureView, GPUTextureView];
    sampler: GPUSampler;
  };
  const materialGroups = new Map<ResourceId, MatGroup>();
  const fallbackSampler = device.createSampler({
    addressModeU: 'repeat',
    addressModeV: 'repeat',
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  });
  const texView = (v: ResourceId | null, fallback: GPUTextureView): GPUTextureView =>
    v !== null ? (textures.view(v) ?? fallback) : fallback;
  const materialGroup = (t: SurfaceTextures): GPUBindGroup => {
    const map = texView(t.map, textures.white);
    const normal = texView(t.normal, textures.flatNormal);
    const orm = texView(t.orm, textures.white);
    const sampler = t.sampler ? textures.sampler(t.sampler) : fallbackSampler;
    const cached = materialGroups.get(t.key);
    if (
      cached &&
      cached.sampler === sampler &&
      cached.views[0] === map &&
      cached.views[1] === normal &&
      cached.views[2] === orm
    )
      return cached.group;
    const group = device.createBindGroup({
      layout: materialLayout,
      entries: [
        { binding: 0, resource: map },
        { binding: 1, resource: normal },
        { binding: 2, resource: orm },
        { binding: 3, resource: sampler },
      ],
    });
    materialGroups.set(t.key, { group, views: [map, normal, orm], sampler });
    return group;
  };

  type Skin = { buffer: GPUBuffer; group: GPUBindGroup; data: Float32Array };
  const skins = new Map<ResourceId, Skin>();
  /** colored: color buffer holds instanceColor now (false = white). true when new; first without color writes white. */
  type Instances = { matrix: GPUBuffer; color: GPUBuffer; capacity: number; colored: boolean };
  const instances = new Map<ResourceId, Instances>();

  type Prepared = {
    item: RenderDraw;
    geo: GeometryGpu;
    slot: number;
    variant: DrawVariant;
    instanceCount: number;
    depth: number;
    depthBucket: number;
    material: GPUBindGroup;
    custom: GPUBindGroup | null;
    /** World bounding sphere (reused per pooled entry); only meaningful when `hasSphere`. */
    sphere: [number, number, number, number];
    /** false = no cull (frustumCulled false, skinned, instanced). */
    hasSphere: boolean;
  };
  // ---- Custom materials (custom.ts): one shader module per kind, uniform + bind group per material ----
  const customModules = new Map<string, GPUShaderModule>();
  const customLayouts = new Map<string, GPUBindGroupLayout>();
  const customLayout = (spec: CustomSpec): GPUBindGroupLayout => {
    let l = customLayouts.get(spec.key);
    if (!l) {
      l = device.createBindGroupLayout({
        entries: [
          {
            binding: 0,
            visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
            buffer: { type: 'uniform' },
          },
          ...spec.textures.flatMap((_, i) => [
            {
              binding: 1 + i * 2,
              visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
              texture: { sampleType: 'float' as const },
            },
            {
              binding: 2 + i * 2,
              visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
              sampler: { type: 'filtering' as const },
            },
          ]),
        ],
      });
      customLayouts.set(spec.key, l);
    }
    return l;
  };
  const customModule = (spec: CustomSpec): GPUShaderModule => {
    let m = customModules.get(spec.key);
    if (!m) {
      m = device.createShaderModule({
        label: `custom-${spec.key}`,
        code: customShaderSource(spec, SCENE_LIGHTING_WGSL),
      });
      customModules.set(spec.key, m);
    }
    return m;
  };
  type CustomRes = {
    /** Spec when resource was built: full rebuild if spec changes (uniform size, texture count). */
    spec: CustomDraw['spec'];
    buffer: GPUBuffer;
    data: Float32Array;
    group: GPUBindGroup | null;
    views: GPUTextureView[];
    samplers: GPUSampler[];
  };
  const customRes = new Map<ResourceId, CustomRes>();
  const customGroup = (c: CustomDraw): GPUBindGroup => {
    const spec = c.spec;
    let r = customRes.get(c.key);
    if (r && r.spec !== spec) {
      r.buffer.destroy();
      r = undefined;
    }
    if (!r) {
      const size = uniformLayout(spec.uniforms).size;
      r = {
        spec,
        buffer: uniform(size),
        data: new Float32Array(size / 4),
        group: null,
        views: [],
        samplers: [],
      };
      customRes.set(c.key, r);
    }
    r.data.set(c.uniformData);
    device.queue.writeBuffer(r.buffer, 0, r.data as unknown as GPUAllowSharedBufferSource);
    // Missing texture (or not rendered yet, e.g. first-frame reflection) → black; legacy uRefl default was black
    const texs = c.textures;
    const views = texs.map((t) => (t !== null ? textures.view(t) : null) ?? textures.black);
    // Per-texture sampler from its wrap / anisotropy (reflection, mask use clamp)
    const samplers = c.samplers.map((d) => textures.sampler(d));
    if (
      !r.group ||
      views.some((v, i) => v !== r!.views[i]) ||
      samplers.some((x, i) => x !== r!.samplers[i])
    ) {
      r.group = device.createBindGroup({
        layout: customLayout(spec),
        entries: [
          { binding: 0, resource: { buffer: r.buffer } },
          ...views.flatMap((v, i) => [
            { binding: 1 + i * 2, resource: v },
            { binding: 2 + i * 2, resource: samplers[i]! },
          ]),
        ],
      });
      r.views = views;
      r.samplers = samplers;
    }
    return r.group;
  };
  const customPipelines = new Map<string, GPURenderPipeline>();
  const customPipelineFor = (item: RenderDraw, geo: GeometryGpu): GPURenderPipeline => {
    const spec = item.custom!.spec;
    const blend = item.custom!.blend;
    let steps = '';
    for (const [n] of spec.attributes) steps += geo.extra.get(n)?.instanced ? 'i' : 'v';
    const blendKey = blend
      ? `${blend.color.srcFactor},${blend.color.dstFactor},${blend.color.operation ?? ''},${blend.alpha.srcFactor},${blend.alpha.dstFactor},${blend.alpha.operation ?? ''}`
      : '-';
    const key = `${spec.key}|${blendKey}|${item.cull}|${item.depthWrite}|${steps}|${mirrored}|${samples}`;
    let p = customPipelines.get(key);
    if (p) return p;
    const module = customModule(spec);
    p = device.createRenderPipeline({
      label: `custom-${spec.key}`,
      layout: device.createPipelineLayout({
        bindGroupLayouts: [frameLayout, objectDynamicLayout, customLayout(spec)],
      }),
      vertex: {
        module,
        entryPoint: 'vs_main',
        buffers: [
          baseVertex,
          ...spec.attributes.map(([name, format], i) => {
            const e = geo.extra.get(name)!;
            return {
              arrayStride: e.itemSize * 4,
              stepMode: e.instanced ? ('instance' as const) : ('vertex' as const),
              attributes: [{ shaderLocation: 4 + i, offset: 0, format }],
            };
          }),
        ],
      },
      fragment: {
        module,
        entryPoint: 'fs_main',
        targets: [{ format: opts.hdrFormat, ...(blend ? { blend } : {}) }],
      },
      primitive: {
        topology: 'triangle-list',
        cullMode: item.cull,
        frontFace: mirrored ? 'cw' : 'ccw',
      },
      depthStencil: {
        format: 'depth24plus',
        depthWriteEnabled: item.depthWrite,
        depthCompare: 'less',
      },
      multisample: { count: samples },
    });
    customPipelines.set(key, p);
    return p;
  };
  /** Instance count from per-instance attrs: min of InstancedBufferGeometry.instanceCount and attr lengths. */
  const customInstances = (item: RenderDraw, geo: GeometryGpu): number => {
    let n = Infinity;
    for (const [name] of item.custom!.spec.attributes) {
      const e = geo.extra.get(name);
      if (e?.instanced) n = Math.min(n, e.count);
    }
    const ic = item.geometryInstances;
    if (typeof ic === 'number') n = Math.min(n, ic);
    return Number.isFinite(n) ? Math.max(0, n) : 1;
  };

  /** Six clip planes (WebGPU z ∈ [0, w]), normalized into out[0..23]: groups of (nx, ny, nz, d). */
  const writePlane = (
    out: Float32Array,
    offset: number,
    a: number,
    b: number,
    c: number,
    d: number,
  ): void => {
    const inv = 1 / (Math.hypot(a, b, c) || 1);
    out[offset] = a * inv;
    out[offset + 1] = b * inv;
    out[offset + 2] = c * inv;
    out[offset + 3] = d * inv;
  };
  const planesOf = (out: Float32Array, m: ArrayLike<number>): Float32Array => {
    const m0 = m[0] as number;
    const m1 = m[1] as number;
    const m2 = m[2] as number;
    const m3 = m[3] as number;
    const m4 = m[4] as number;
    const m5 = m[5] as number;
    const m6 = m[6] as number;
    const m7 = m[7] as number;
    const m8 = m[8] as number;
    const m9 = m[9] as number;
    const m10 = m[10] as number;
    const m11 = m[11] as number;
    const m12 = m[12] as number;
    const m13 = m[13] as number;
    const m14 = m[14] as number;
    const m15 = m[15] as number;
    writePlane(out, 0, m3 + m0, m7 + m4, m11 + m8, m15 + m12);
    writePlane(out, 4, m3 - m0, m7 - m4, m11 - m8, m15 - m12);
    writePlane(out, 8, m3 + m1, m7 + m5, m11 + m9, m15 + m13);
    writePlane(out, 12, m3 - m1, m7 - m5, m11 - m9, m15 - m13);
    writePlane(out, 16, m2, m6, m10, m14);
    writePlane(out, 20, m3 - m2, m7 - m6, m11 - m10, m15 - m14);
    return out;
  };
  const visible = (p: Prepared, pArr: Float32Array | null): boolean => {
    if (!p.hasSphere || !pArr) return true;
    const s = p.sphere;
    const sx = s[0];
    const sy = s[1];
    const sz = s[2];
    const sr = -s[3];
    for (let i = 0; i < 24; i += 4) {
      if (pArr[i]! * sx + pArr[i + 1]! * sy + pArr[i + 2]! * sz + pArr[i + 3]! < sr) return false;
    }
    return true;
  };
  const vpScratch = new Float32Array(16);
  const worldPlanesBuf = new Float32Array(24);
  const reflPlanesBufs = Array.from({ length: MAX_REFLECTIONS }, () => new Float32Array(24));
  const shadowPlanesBufs = [new Float32Array(24), new Float32Array(24)] as const;
  const planes = {
    world: null as Float32Array | null,
    refl: Array.from({ length: MAX_REFLECTIONS }, () => null as Float32Array | null),
    shadow: [null, null] as (Float32Array | null)[],
  };
  const prepared: Prepared[] = [];
  /** Prepared entries are reused across frames; `prepared` holds this frame's first n of them. */
  const preparedPool: Prepared[] = [];
  let customCounts: Record<string, number> = {};
  let skipped: Record<string, number> = {};
  let lightCount = 0;
  let draws = 0;
  /** Commands (set* and draw*), draws (incl. shadow), pipeline switches across all passes this frame. */
  let commands = 0;
  let allDraws = 0;
  let pipelineChanges = 0;
  let tris = 0;

  type EncoderState = {
    pipeline: GPURenderPipeline | null;
    group1Mode: 'none' | 'storage' | 'dynamic';
    group2: GPUBindGroup | null;
    vertex0: GPUBuffer | null;
    index: GPUBuffer | null;
    indexFormat: GPUIndexFormat | null;
  };
  const passState: EncoderState = {
    pipeline: null,
    group1Mode: 'none',
    group2: null,
    vertex0: null,
    index: null,
    indexFormat: null,
  };
  const resetState = (st: EncoderState): void => {
    st.pipeline = null;
    st.group1Mode = 'none';
    st.group2 = null;
    st.vertex0 = null;
    st.index = null;
    st.indexFormat = null;
  };

  type SortItem = { p: Prepared; pipe: GPURenderPipeline; pipeId: number; matId: number };
  const staticOpaqueBuf: SortItem[] = [];
  const otherOpaqueBuf: SortItem[] = [];
  const blendedBuf: SortItem[] = [];
  const shadowBuf: SortItem[] = [];
  /** SortItems reused across passes; each encode call takes from the start again (items live only within one pass). */
  const sortPool: SortItem[] = [];
  let sortUsed = 0;
  const takeSortItem = (p: Prepared, pipe: GPURenderPipeline, matId: number): SortItem => {
    let it = sortPool[sortUsed];
    if (it) {
      it.p = p;
      it.pipe = pipe;
      it.pipeId = idOf(pipe);
      it.matId = matId;
    } else {
      it = { p, pipe, pipeId: idOf(pipe), matId };
      sortPool[sortUsed] = it;
    }
    sortUsed += 1;
    return it;
  };
  const cmpOpaque = (a: SortItem, b: SortItem): number =>
    a.p.item.renderOrder - b.p.item.renderOrder ||
    a.pipeId - b.pipeId ||
    a.p.depthBucket - b.p.depthBucket ||
    a.matId - b.matId ||
    a.p.item.geometry - b.p.item.geometry;
  const cmpBlended = (a: SortItem, b: SortItem): number =>
    a.p.item.renderOrder - b.p.item.renderOrder || b.p.depth - a.p.depth;
  const cmpShadow = (a: SortItem, b: SortItem): number =>
    a.pipeId - b.pipeId || a.matId - b.matId || a.p.item.geometry - b.p.item.geometry;

  const uploadSkin = (sk: SkinData): Skin => {
    const floats = 32 + sk.boneMatrices.length;
    let s = skins.get(sk.key);
    if (!s || s.data.length !== floats) {
      s?.buffer.destroy();
      const buffer = device.createBuffer({
        size: floats * 4,
        usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
      });
      s = {
        buffer,
        group: device.createBindGroup({
          layout: skinLayout,
          entries: [{ binding: 0, resource: { buffer } }],
        }),
        data: new Float32Array(floats),
      };
      skins.set(sk.key, s);
    }
    s.data.set(sk.bindMatrix, 0);
    s.data.set(sk.bindMatrixInverse, 16);
    s.data.set(sk.boneMatrices, 32);
    device.queue.writeBuffer(s.buffer, 0, s.data as unknown as GPUAllowSharedBufferSource);
    return s;
  };

  const uploadInstances = (d: InstanceData): Instances | null => {
    const m = d.matrices;
    const count = d.count;
    if (count <= 0) return null;
    let inst = instances.get(d.key);
    if (!inst || inst.capacity < count) {
      inst?.matrix.destroy();
      inst?.color.destroy();
      const vb = (bytes: number): GPUBuffer =>
        device.createBuffer({
          size: bytes,
          usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST,
        });
      // Allocate to InstancedMesh capacity (matrix array length); no rebuild when count stays within capacity
      const capacity = Math.max(count, Math.floor(m.length / 16));
      inst = { matrix: vb(capacity * 64), color: vb(capacity * 12), capacity, colored: true };
      instances.set(d.key, inst);
    }
    device.queue.writeBuffer(
      inst.matrix,
      0,
      m as unknown as GPUAllowSharedBufferSource,
      0,
      count * 16,
    );
    const colors = d.colors;
    if (colors) {
      device.queue.writeBuffer(
        inst.color,
        0,
        colors as unknown as GPUAllowSharedBufferSource,
        0,
        count * 3,
      );
      inst.colored = true;
    } else if (inst.colored) {
      // Without instanceColor buffer is white; if colors existed before, rewrite white once
      device.queue.writeBuffer(
        inst.color,
        0,
        new Float32Array(inst.capacity * 3).fill(1) as unknown as GPUAllowSharedBufferSource,
      );
      inst.colored = false;
    }
    return inst;
  };

  // Frame uniform written 2–3× per frame: shared staging, copied after writeBuffer
  const frameScratch = new Float32Array(FRAME_BYTES / 4);
  const put4 = (d: Float32Array, at: number, a: number, b: number, c: number, e: number): void => {
    d[at] = a;
    d[at + 1] = b;
    d[at + 2] = c;
    d[at + 3] = e;
  };
  const writeFrame = (
    buf: GPUBuffer,
    v: ViewSetup,
    l: LightingSetup,
    shadowOn: boolean,
    lights: RenderList['lights'],
    env: { intensity: number; interior: boolean; capturing?: boolean; rig?: number },
  ): void => {
    const d = frameScratch;
    d.fill(0);
    mul4(d.subarray(0, 16), v.proj, v.view);
    put4(d, 16, v.camPos[0], v.camPos[1], v.camPos[2], 1);
    put4(d, 20, l.sunDir[0], l.sunDir[1], l.sunDir[2], l.sunIntensity);
    put4(d, 24, l.sunColor[0], l.sunColor[1], l.sunColor[2], 1);
    put4(
      d,
      28,
      env.intensity,
      ENV_INTENSITY_INDOORS,
      env.interior && interiorView ? 1 : 0,
      ENV_LEVELS - 1,
    );
    const probes = interiorView ? probeBoxes.length : 0;
    put4(d, 32, envView ? 1 : 0, probes, env.capturing ? 1 : 0, mirrored ? -1 : 1);
    for (let i = 0; i < MAX_INTERIOR_PROBES; i += 1) {
      const b = probeBoxes[i];
      put4(d, FRAME_PROBE_FLOAT + i * 4, b?.min[0] ?? 0, b?.min[1] ?? 0, b?.min[2] ?? 0, 0);
      put4(d, FRAME_PROBE_FLOAT + 16 + i * 4, b?.max[0] ?? 0, b?.max[1] ?? 0, b?.max[2] ?? 0, 0);
    }
    d.set(l.lvp0, 36);
    d.set(l.lvp1, 52);
    const n = Math.min(lights.length, MAX_POINT_LIGHTS);
    put4(d, 68, l.cascadeSplit, shadowOn ? 1 : 0, l.time, n);
    put4(d, 72, l.shadowExtent[0], l.shadowExtent[1], l.shadowExtent[2], 0);
    for (let i = 0; i < n; i += 1) {
      const p = lights[i]!;
      const at = FRAME_POINTS_FLOAT + i * 8;
      put4(d, at, p.x, p.y, p.z, p.range);
      put4(d, at + 4, p.r, p.g, p.b, p.decay);
    }
    d.set(v.view, FRAME_VIEW_FLOAT);
    put4(d, FRAME_VIEW_FLOAT + 16, v.height, v.proj[5] as number, env.rig ?? 0, 0);
    device.queue.writeBuffer(buf, 0, d as unknown as GPUAllowSharedBufferSource);
  };

  const bundleMatches = (
    cached: CachedBundle,
    items: readonly SortItem[],
    frame: GPUBindGroup,
  ): boolean => {
    if (
      cached.frameGroup !== frame ||
      cached.objectGroup !== objectStorageGroup ||
      cached.samples !== samples ||
      cached.mirrored !== mirrored ||
      cached.entries.length !== items.length
    ) {
      return false;
    }
    for (let i = 0; i < items.length; i += 1) {
      const cur = items[i]!;
      const prev = cached.entries[i]!;
      const { geo, item } = cur.p;
      const start = Math.max(0, item.start);
      const count = Math.min(item.count, geo.count - start);
      if (
        prev.slot !== cur.p.slot ||
        prev.pipeline !== cur.pipe ||
        prev.material !== cur.p.material ||
        prev.vertex !== geo.vertex ||
        prev.index !== geo.index ||
        prev.start !== start ||
        prev.count !== count ||
        prev.instanceCount !== cur.p.instanceCount
      ) {
        return false;
      }
    }
    return true;
  };

  const recordStaticBundle = (items: readonly SortItem[], frame: GPUBindGroup): CachedBundle => {
    const enc = device.createRenderBundleEncoder({
      colorFormats: [opts.hdrFormat],
      depthStencilFormat: 'depth24plus',
      sampleCount: samples,
    });
    enc.setBindGroup(0, frame);
    enc.setBindGroup(1, objectStorageGroup!);
    const st: EncoderState = {
      pipeline: null,
      group1Mode: 'storage',
      group2: null,
      vertex0: null,
      index: null,
      indexFormat: null,
    };
    const entries: BundleEntry[] = [];
    let bDraws = 0;
    let bTris = 0;
    for (let i = 0; i < items.length; i += 1) {
      const { p, pipe } = items[i]!;
      const { geo, item } = p;
      const start = Math.max(0, item.start);
      const count = Math.min(item.count, geo.count - start);
      entries.push({
        slot: p.slot,
        pipeline: pipe,
        material: p.material,
        vertex: geo.vertex,
        index: geo.index,
        start,
        count,
        instanceCount: p.instanceCount,
      });
      if (count <= 0) continue;
      if (pipe !== st.pipeline) {
        enc.setPipeline(pipe);
        st.pipeline = pipe;
      }
      if (p.material !== st.group2) {
        enc.setBindGroup(2, p.material);
        st.group2 = p.material;
      }
      if (geo.vertex !== st.vertex0) {
        enc.setVertexBuffer(0, geo.vertex);
        st.vertex0 = geo.vertex;
      }
      if (geo.index) {
        if (geo.index !== st.index || geo.indexFormat !== st.indexFormat) {
          enc.setIndexBuffer(geo.index, geo.indexFormat);
          st.index = geo.index;
          st.indexFormat = geo.indexFormat;
        }
        enc.drawIndexed(count, p.instanceCount, start, 0, p.slot);
      } else {
        enc.draw(count, p.instanceCount, start, p.slot);
      }
      bDraws += 1;
      bTris += Math.floor(count / 3) * p.instanceCount;
    }
    return {
      bundle: enc.finish(),
      frameGroup: frame,
      objectGroup: objectStorageGroup!,
      samples,
      mirrored,
      entries,
      draws: bDraws,
      tris: bTris,
    };
  };

  const encode = (
    pass: GPURenderPassEncoder,
    group: GPUBindGroup,
    viewmodel: boolean,
    only?: ReadonlySet<ResourceId>,
    cull: Float32Array | null = null,
    betweenOpaqueAndBlended?: () => void,
  ): void => {
    if (!objectStorageGroup || !objectDynamicGroup) return;
    staticOpaqueBuf.length = 0;
    sortUsed = 0;
    otherOpaqueBuf.length = 0;
    blendedBuf.length = 0;
    const canBundle =
      !viewmodel &&
      !only &&
      typeof device.createRenderBundleEncoder === 'function' &&
      typeof pass.executeBundles === 'function';

    for (let i = 0; i < prepared.length; i += 1) {
      const p = prepared[i]!;
      if (
        p.item.viewmodel !== viewmodel ||
        (only && !only.has(p.item.owner)) ||
        !visible(p, cull)
      ) {
        continue;
      }
      const pipe = p.custom ? customPipelineFor(p.item, p.geo) : pipelineFor(p.item, p.variant);
      const entry = takeSortItem(p, pipe, idOf(p.custom ?? p.material));
      if (p.item.blend === 'opaque') {
        if (canBundle && p.item.renderOrder === 0 && !p.custom && p.variant === 'static') {
          staticOpaqueBuf.push(entry);
        } else {
          otherOpaqueBuf.push(entry);
        }
      } else {
        blendedBuf.push(entry);
      }
    }

    staticOpaqueBuf.sort(cmpOpaque);
    otherOpaqueBuf.sort(cmpOpaque);
    blendedBuf.sort(cmpBlended);

    if (canBundle && staticOpaqueBuf.length > 0) {
      let cached = worldBundle;
      if (cached && bundleMatches(cached, staticOpaqueBuf, group)) {
        bundleHit = true;
      } else {
        cached = recordStaticBundle(staticOpaqueBuf, group);
        worldBundle = cached;
        bundleHit = false;
      }
      bundleDraws = cached.draws;
      pass.executeBundles([cached.bundle]);
      commands += 1;
      allDraws += cached.draws;
      draws += cached.draws;
      tris += cached.tris;
    }

    if (otherOpaqueBuf.length > 0) {
      pass.setBindGroup(0, group);
      commands += 1;
      resetState(passState);
      for (let i = 0; i < otherOpaqueBuf.length; i += 1) {
        const e = otherOpaqueBuf[i]!;
        drawOne(pass, e.p, e.pipe, true, passState);
      }
    }

    if (betweenOpaqueAndBlended) {
      betweenOpaqueAndBlended();
    }

    if (blendedBuf.length > 0) {
      if (betweenOpaqueAndBlended || otherOpaqueBuf.length === 0) {
        pass.setBindGroup(0, group);
        commands += 1;
        resetState(passState);
      }
      for (let i = 0; i < blendedBuf.length; i += 1) {
        const e = blendedBuf[i]!;
        drawOne(pass, e.p, e.pipe, true, passState);
      }
    }
  };

  const drawOne = (
    pass: GPURenderPassEncoder,
    p: Prepared,
    pipeline: GPURenderPipeline,
    counted = true,
    st: EncoderState = passState,
  ): void => {
    const { geo, item } = p;
    const start = Math.max(0, item.start);
    const count = Math.min(item.count, geo.count - start);
    if (count <= 0) return;
    if (pipeline !== st.pipeline) {
      pass.setPipeline(pipeline);
      st.pipeline = pipeline;
      pipelineChanges += 1;
      commands += 1;
    }
    const isCustom = counted && p.custom !== null;
    const useDynamic = isCustom || p.variant === 'instanced';
    if (useDynamic) {
      if (st.group1Mode !== 'dynamic') st.group2 = null;
      pass.setBindGroup(1, objectDynamicGroup!, [p.slot * OBJECT_STRIDE]);
      st.group1Mode = 'dynamic';
      commands += 1;
    } else if (st.group1Mode !== 'storage') {
      st.group2 = null;
      pass.setBindGroup(1, objectStorageGroup!);
      st.group1Mode = 'storage';
      commands += 1;
    }
    if (isCustom) {
      if (p.custom !== st.group2) {
        pass.setBindGroup(2, p.custom!);
        st.group2 = p.custom;
        commands += 1;
      }
      const attrs = item.custom!.spec.attributes;
      for (let i = 0; i < attrs.length; i += 1) {
        pass.setVertexBuffer(1 + i, geo.extra.get(attrs[i]![0])!.buffer);
        commands += 1;
      }
    } else if (counted || (p.item.shadowCutout && p.variant !== 'skinned')) {
      if (p.material !== st.group2) {
        pass.setBindGroup(2, p.material);
        st.group2 = p.material;
        commands += 1;
      }
    } else if (p.variant === 'skinned') {
      if (emptyGroup !== st.group2) {
        pass.setBindGroup(2, emptyGroup);
        st.group2 = emptyGroup;
        commands += 1;
      }
    }
    if (geo.vertex !== st.vertex0) {
      pass.setVertexBuffer(0, geo.vertex);
      st.vertex0 = geo.vertex;
      commands += 1;
    }
    if (p.variant === 'skinned') {
      const s = skins.get(item.skin!.key)!;
      pass.setBindGroup(3, s.group);
      pass.setVertexBuffer(1, geo.skin!);
      commands += 2;
    } else if (p.variant === 'instanced') {
      const inst = instances.get(item.instances!.key)!;
      pass.setVertexBuffer(1, inst.matrix);
      pass.setVertexBuffer(2, inst.color);
      commands += 2;
    }
    const firstInstance = useDynamic ? 0 : p.slot;
    if (geo.index) {
      if (geo.index !== st.index || geo.indexFormat !== st.indexFormat) {
        pass.setIndexBuffer(geo.index, geo.indexFormat);
        st.index = geo.index;
        st.indexFormat = geo.indexFormat;
        commands += 1;
      }
      pass.drawIndexed(count, p.instanceCount, start, 0, firstInstance);
    } else {
      pass.draw(count, p.instanceCount, start, firstInstance);
    }
    commands += 1;
    allDraws += 1;
    if (counted) {
      draws += 1;
      tris += Math.floor(count / 3) * p.instanceCount;
    }
  };

  return {
    applyUpdates(u) {
      // One failed upload (e.g. cross-origin image) drops only itself; rest of batch and releases proceed
      const each = <T extends { id: ResourceId }>(
        items: readonly T[],
        apply: (item: T) => void,
      ): void => {
        for (const item of items) {
          try {
            apply(item);
          } catch (err: unknown) {
            console.warn(
              `[gpu] resource ${item.id} upload failed: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
        }
      };
      if (u.geometries.length > 0 || u.textures.length > 0 || u.released.length > 0) {
        invalidateBundle();
      }
      each(u.geometries, (g) => geometries.update(g));
      each(u.textures, (t) => textures.update(t));
      for (const id of u.released) {
        geometries.drop(id);
        textures.drop(id);
        materialGroups.delete(id);
        skins.get(id)?.buffer.destroy();
        skins.delete(id);
        const inst = instances.get(id);
        inst?.matrix.destroy();
        inst?.color.destroy();
        instances.delete(id);
        customRes.get(id)?.buffer.destroy();
        customRes.delete(id);
      }
    },
    prepare(list, world, viewmodel, lighting, reflections = []) {
      skipped = { ...list.skipped };
      customCounts = {};
      lightCount = list.lights.length;
      prepared.length = 0;
      draws = 0;
      commands = 0;
      allDraws = 0;
      pipelineChanges = 0;
      tris = 0;
      bundleHit = false;
      bundleDraws = 0;
      shadowCacheHits[0] = false;
      shadowCacheHits[1] = false;
      frameShadowSig[0] = null;
      frameShadowSig[1] = null;
      ensureObjects(list.draws.length);
      const camFor = (vm: boolean): readonly [number, number, number] =>
        vm ? viewmodel.camPos : world.camPos;
      for (let i = 0; i < list.draws.length; i += 1) {
        const item = list.draws[i]!;
        let geo = geometries.get(item.geometry);
        if (!geo) continue;
        let variant = item.variant;
        let instanceCount = 1;
        if (variant === 'skinned') {
          if (geo.skin && item.skin) uploadSkin(item.skin);
          else variant = 'static';
        }
        let custom: GPUBindGroup | null = null;
        if (item.custom) {
          // 缺少着色器要的属性就不画（几何体还没建好）
          if (item.custom.spec.attributes.some(([n]) => !geo!.extra.has(n))) continue;
          instanceCount = customInstances(item, geo);
          if (instanceCount <= 0) continue;
          variant = 'static';
          custom = customGroup(item.custom);
          const key = item.custom.spec.key;
          customCounts[key] = (customCounts[key] ?? 0) + instanceCount;
        }
        if (variant === 'instanced') {
          const inst = item.instances ? uploadInstances(item.instances) : null;
          if (!inst) continue;
          instanceCount = item.instances!.count;
        }
        const e = item.world;
        const n = prepared.length;
        let entry = preparedPool[n];
        if (!entry) {
          entry = {
            item,
            geo,
            slot: 0,
            variant,
            instanceCount,
            depth: 0,
            depthBucket: 0,
            material: null as unknown as GPUBindGroup,
            custom: null,
            sphere: [0, 0, 0, 0],
            hasSphere: false,
          };
          preparedPool[n] = entry;
        }
        const sphere = entry.sphere;
        const hasSphere =
          variant === 'static' && item.frustumCulled && !(item.custom && instanceCount > 1);
        if (hasSphere) {
          const [lx, ly, lz, lr] = geo.sphere;
          const k = Math.sqrt(
            Math.max(
              (e[0] as number) ** 2 + (e[1] as number) ** 2 + (e[2] as number) ** 2,
              (e[4] as number) ** 2 + (e[5] as number) ** 2 + (e[6] as number) ** 2,
              (e[8] as number) ** 2 + (e[9] as number) ** 2 + (e[10] as number) ** 2,
            ),
          );
          sphere[0] =
            (e[0] as number) * lx +
            (e[4] as number) * ly +
            (e[8] as number) * lz +
            (e[12] as number);
          sphere[1] =
            (e[1] as number) * lx +
            (e[5] as number) * ly +
            (e[9] as number) * lz +
            (e[13] as number);
          sphere[2] =
            (e[2] as number) * lx +
            (e[6] as number) * ly +
            (e[10] as number) * lz +
            (e[14] as number);
          sphere[3] = lr * k;
        }
        const c = camFor(item.viewmodel);
        // Merged 24 m static chunks have zeroed world translation; use sphere center for camera distance for opaque near→far sort and LOD
        const px = hasSphere ? sphere[0] : (e[12] as number);
        const py = hasSphere ? sphere[1] : (e[13] as number);
        const pz = hasSphere ? sphere[2] : (e[14] as number);
        const depth = Math.hypot(px - c[0], py - c[1], pz - c[2]);
        if (item.lod && depth >= item.lod.distance) {
          if (item.lod.geometry === null) continue;
          const lodGeo = geometries.get(item.lod.geometry);
          if (lodGeo) geo = lodGeo;
        }
        entry.item = item;
        entry.geo = geo;
        entry.slot = 0;
        entry.variant = variant;
        entry.instanceCount = instanceCount;
        entry.depth = depth;
        entry.depthBucket = Math.floor(depth / 16);
        entry.material = materialGroup(item.textures);
        entry.custom = custom;
        entry.hasSphere = hasSphere;
        prepared.push(entry);
      }
      // 先给可进静态不透明世界 RenderBundle 的项连续分配槽位，再给其余动态/自定义/半透明/视图模型项分配，
      // 避免动态物体（子弹、特效、敌人等）增减导致静态项 slot 整体右移、白白重建 RenderBundle
      let nextSlot = 0;
      const writeObjectSlot = (p: Prepared): void => {
        const slot = nextSlot;
        nextSlot += 1;
        p.slot = slot;
        const o = (slot * OBJECT_STRIDE) / 4;
        const item = p.item;
        const e = item.world;
        const sf = item.surface;
        objectData.set(e, o);
        writeNormalMatrix(objectData, o + 16, e);
        objectData.set(sf.color, o + 28);
        // n0.w: interior probe intensity; n1.w / n2.w: rifle detail kind and rain amount
        objectData[o + 19] = sf.envIntensity;
        if (sf.rifleKind || sf.rifleRain) {
          objectData[o + 23] = sf.rifleKind;
          objectData[o + 27] = sf.rifleRain;
        }
        objectData.set(sf.emissive, o + 32);
        objectData[o + 35] = sf.aoIntensity;
        objectData[o + 36] = sf.roughness;
        objectData[o + 37] = sf.metalness;
        objectData[o + 38] = sf.flags;
        objectData[o + 39] = sf.alphaTest;
        const uv = sf.uv;
        const ns = sf.normalScale;
        objectData[o + 40] = uv[0] ?? 0;
        objectData[o + 41] = uv[1] ?? 0;
        objectData[o + 42] = uv[2] ?? 0;
        objectData[o + 43] = ns[0] ?? 1;
        objectData[o + 44] = uv[3] ?? 0;
        objectData[o + 45] = uv[4] ?? 0;
        objectData[o + 46] = uv[5] ?? 0;
        objectData[o + 47] = ns[1] ?? 1;
        objectData.set(sf.decal, o + 48);
      };
      for (let i = 0; i < prepared.length; i += 1) {
        const p = prepared[i]!;
        if (
          !p.item.viewmodel &&
          p.item.blend === 'opaque' &&
          p.item.renderOrder === 0 &&
          !p.custom &&
          p.variant === 'static'
        ) {
          writeObjectSlot(p);
        }
      }
      for (let i = 0; i < prepared.length; i += 1) {
        const p = prepared[i]!;
        if (
          p.item.viewmodel ||
          p.item.blend !== 'opaque' ||
          p.item.renderOrder !== 0 ||
          p.custom ||
          p.variant !== 'static'
        ) {
          writeObjectSlot(p);
        }
      }
      if (objectBuffer && prepared.length > 0) {
        device.queue.writeBuffer(
          objectBuffer,
          0,
          objectData as unknown as GPUAllowSharedBufferSource,
          0,
          (prepared.length * OBJECT_STRIDE) / 4,
        );
      }
      writeFrame(worldFrame, world, lighting, true, list.lights, {
        intensity: lighting.envIntensity,
        interior: false,
        capturing: lighting.capturingInterior === true,
      });
      writeFrame(viewFrame, viewmodel, lighting, false, list.lights, {
        intensity: lighting.viewmodelEnvIntensity,
        interior: lighting.viewmodelInterior,
        rig: VIEWMODEL_RIG,
      });
      reflections.forEach((reflection, i) => {
        if (reflection && reflFrames[i])
          writeFrame(reflFrames[i], reflection, lighting, true, list.lights, {
            intensity: lighting.envIntensity,
            interior: false,
          });
      });
      planes.world = planesOf(worldPlanesBuf, mul4(vpScratch, world.proj, world.view));
      for (let i = 0; i < MAX_REFLECTIONS; i += 1) {
        const reflection = reflections[i];
        planes.refl[i] = reflection
          ? planesOf(reflPlanesBufs[i]!, mul4(vpScratch, reflection.proj, reflection.view))
          : null;
      }
      planes.shadow[0] = planesOf(shadowPlanesBufs[0], lighting.lvp0);
      planes.shadow[1] = planesOf(shadowPlanesBufs[1], lighting.lvp1);
      device.queue.writeBuffer(
        shadowFrames[0],
        0,
        lighting.lvp0 as unknown as GPUAllowSharedBufferSource,
      );
      device.queue.writeBuffer(
        shadowFrames[1],
        0,
        lighting.lvp1 as unknown as GPUAllowSharedBufferSource,
      );
    },
    encodeShadow(pass, cascade, filter = 'all') {
      if (!objectStorageGroup || !objectDynamicGroup) return;
      pass.setBindGroup(0, shadowGroups[cascade]!);
      commands += 1;
      resetState(passState);
      const cull = planes.shadow[cascade] ?? null;
      shadowBuf.length = 0;
      sortUsed = 0;
      for (let i = 0; i < prepared.length; i += 1) {
        const p = prepared[i]!;
        if (!p.item.castShadow || p.item.viewmodel || !visible(p, cull)) continue;
        const isStatic = p.variant === 'static';
        if (filter === 'static' && !isStatic) continue;
        if (filter === 'dynamic' && isStatic) continue;
        const cutout = p.item.shadowCutout && p.variant !== 'skinned';
        const pipe = shadowPipelineFor(p.variant, cutout);
        shadowBuf.push(takeSortItem(p, pipe, cutout ? idOf(p.material) : 0));
      }
      shadowBuf.sort(cmpShadow);
      for (let i = 0; i < shadowBuf.length; i += 1) {
        const e = shadowBuf[i]!;
        drawOne(pass, e.p, e.pipe, false, passState);
      }
    },
    shadowStaticMatches(cascade, lvp) {
      const slot = shadowCache[cascade];
      if (!slot.valid || !lvpEqual(slot.lvp, lvp)) {
        shadowCacheHits[cascade] = false;
        return false;
      }
      const sig = computeStaticShadowSig(cascade);
      const hit = sig.count === slot.count && sig.hash === slot.hash;
      shadowCacheHits[cascade] = hit;
      return hit;
    },
    markShadowStaticBaked(cascade, lvp) {
      const slot = shadowCache[cascade];
      const sig = computeStaticShadowSig(cascade);
      slot.valid = true;
      slot.hash = sig.hash;
      slot.count = sig.count;
      slot.lvp.set(lvp);
    },
    hasDynamicShadow(cascade) {
      const cull = planes.shadow[cascade] ?? null;
      for (let i = 0; i < prepared.length; i += 1) {
        const p = prepared[i]!;
        if (p.item.castShadow && !p.item.viewmodel && p.variant !== 'static' && visible(p, cull)) {
          return true;
        }
      }
      return false;
    },
    invalidateShadowCache,
    setMirrored(on) {
      mirrored = on;
    },
    setSampleCount(n) {
      samples = n;
    },
    setEnvironment(env, interior, probes = []) {
      envView = env;
      interiorView = interior;
      probeBoxes = probes.slice(0, MAX_INTERIOR_PROBES);
      worldGroup = frameGroup(worldFrame);
      viewGroup = frameGroup(viewFrame);
      reflGroups = reflFrames.map(frameGroup);
      invalidateBundle();
    },
    encodeWorld(pass, only, slot = 0, betweenOpaqueAndBlended) {
      encode(
        pass,
        only ? reflGroups[slot]! : worldGroup,
        false,
        only,
        only ? (planes.refl[slot] ?? null) : planes.world,
        betweenOpaqueAndBlended,
      );
    },
    encodeViewmodel(pass) {
      encode(pass, viewGroup, true);
    },
    stats: () => ({
      draws,
      allDraws,
      commands,
      pipelineChanges,
      tris,
      items: prepared.length,
      lights: lightCount,
      geometryBytes: geometries.bytes(),
      skipped,
      custom: customCounts,
      bundleHit,
      bundleDraws,
      shadowCacheHits: [shadowCacheHits[0], shadowCacheHits[1]] as [boolean, boolean],
    }),
    dispose() {
      invalidateBundle();
      invalidateShadowCache();
      geometries.dispose();
      for (const s of skins.values()) s.buffer.destroy();
      skins.clear();
      for (const inst of instances.values()) {
        inst.matrix.destroy();
        inst.color.destroy();
      }
      instances.clear();
      for (const cr of customRes.values()) cr.buffer.destroy();
      customRes.clear();
      objectBuffer?.destroy();
      worldFrame.destroy();
      viewFrame.destroy();
      reflFrames.forEach((b) => b.destroy());
      shadowFrames.forEach((b) => b.destroy());
      blackCubeTex.destroy();
    },
  };
};

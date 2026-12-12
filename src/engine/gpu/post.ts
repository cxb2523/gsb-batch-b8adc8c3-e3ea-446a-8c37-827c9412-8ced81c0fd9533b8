/**
 * Post chain:
 * half-res depth → SSAO (+ bilateral blur) → volumetric light (+ blur) → composite →
 * motion blur → 6-level dual-filter bloom + streak → metering / sun occlusion →
 * grade (ACES/AgX, flare, vignette…) → FXAA + sharpen + grain → canvas.
 */

import { createFroxelVolumetrics } from './froxel';
import type { GpuTimer } from './gpu-timer';
import { mat4Invert, mat4Multiply } from './math';
import { postShader, POST_PASSES, type PostPassName, type PostTexKind } from './post-shaders';
import type { PointLightItem } from './render-list';
import { TONE } from './tone-control';

/** Grade / volume look constants. */
const LOOK = {
  volSunScale: 0.85,
  volAmbient: 0.28,
  volSigma: 0.0034,
  volMaxDist: 170,
  volFarHaze: 0.42,
  volInteriorDust: 6,
  aoRadius: 0.9,
  aoIntensity: 1.6,
  aoStrength: 0.8,
  bloom: 0.065,
  bloomMix: 0.62,
  dirt: 0.1,
  streak: 0.03,
  streakThreshold: 2.2,
  flare: 0.16,
  key: 0.13,
  minExposure: 0.82,
  maxExposure: 2,
  agxMix: 0.25,
  // Halved chromatic aberration: tight vertical stripes (corrugation, fences) no longer get obvious red/blue fringes
  chromaticAberration: 0.00065,
  vignette: 0.24,
  // Local exposure reference factors at TONE.spreadRef; the per-frame adaptive curve in grade.wgsl
  // (mirrored by tone-control.ts) interpolates around these from the meter's stop spread. Detail is always 1.
  localDetail: TONE.detail,
  grain: 0.02,
  sharpen: 0.3,
} as const;
const BLOOM_LEVELS = 6;
const MAX_INTERIOR_BOXES = 4;
const U_FLOATS = (35 + 1 + MAX_INTERIOR_BOXES * 2) * 4;
const DIRT_SIZE: readonly [number, number] = [512, 288];

export type PostBox = {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
};
export type PostCamera = {
  near: number;
  far: number;
  /** WebGL projection (column-major). */
  projection: ArrayLike<number>;
  /** Camera world and view matrices (column-major). */
  world: ArrayLike<number>;
  view: ArrayLike<number>;
};
export type PostState = {
  exposure: number;
  ads: number;
  damage: number;
  flash: number;
  fade: number;
  lowHealth: number;
  saturation: number;
};
export type PostInputs = {
  color: GPUTextureView;
  depth: GPUTextureView;
  viewmodelDepth: GPUTextureView;
  /** CSM shadows (2d-array); volumetrics use level 1 (far cascade). */
  shadow: GPUTextureView;
  shadowMatrix: Float32Array;
  camera: PostCamera;
  sunDir: readonly [number, number, number];
  sunColor: readonly [number, number, number];
  sunIntensity: number;
  horizon: readonly [number, number, number];
  horizonAway: readonly [number, number, number];
  fog: readonly [number, number, number];
  interiorBox: PostBox | null;
  interiorBoxes?: readonly PostBox[];
  lights?: readonly PointLightItem[];
  volSteps?: number;
  motionBlur?: boolean;
  bloom?: boolean;
  planarOn?: boolean;
  state: PostState;
  time: number;
  dt: number;
  thunder: number;
  target: GPUTextureView;
};

/** QA/observability snapshot of the adaptive tone control and post resource lifetime. */
export type PostToneInfo = {
  /** Adaptive curve constants actually wired to grade.wgsl / adapt.wgsl. */
  spreadFlat: number;
  spreadRef: number;
  spreadWide: number;
  kHiRef: number;
  kShRef: number;
  kHiFlat: number;
  kShFlat: number;
  meterRateBright: number;
  meterRateDark: number;
  visRate: number;
  /** Monotonic frame / resize counters; equal-size resize early-returns and does not count. */
  frames: number;
  resizes: number;
  /** Currently alive post-owned GPU textures / per-pass uniform buffers (must plateau after stress settles). */
  liveTextures: number;
  liveBuffers: number;
  /** Cumulative create/destroy totals: over a stress run the deltas must match (no accumulation). */
  texturesCreated: number;
  texturesDestroyed: number;
  buffersCreated: number;
  buffersDestroyed: number;
};

export type Post = {
  resize(width: number, height: number): void;
  setNoise(rgba: Uint8Array, size: number): void;
  encode(enc: GPUCommandEncoder, inputs: PostInputs): void;
  prewarm(): Promise<void>;
  /** Live adaptive-tone config + resource accounting (exposed via renderer stats / __G). */
  toneInfo(): PostToneInfo;
  dispose(): void;
};

type Target = { texture: GPUTexture; view: GPUTextureView; width: number; height: number };
type Bound = GPUTextureView | Target;

const sampleType = (kind: PostTexKind): GPUTextureSampleType =>
  kind === 'depth' || kind === 'depthArray'
    ? 'depth'
    : kind === 'unfilterable'
      ? 'unfilterable-float'
      : 'float';

export const createPost = (
  device: GPUDevice,
  swapFormat: GPUTextureFormat,
  timer: GpuTimer,
  /** Profiling: pass names or instance ids here are skipped (held by renderer.ts; ?skip= initial, setSkip at runtime). */
  skip: ReadonlySet<string>,
): Post => {
  const linS = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });
  const nearS = device.createSampler({ magFilter: 'nearest', minFilter: 'nearest' });
  const repeatS = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
  });
  const uBuf = device.createBuffer({
    size: U_FLOATS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const uData = new Float32Array(U_FLOATS);

  const froxelEnabled = !(
    typeof location !== 'undefined' && /[?&]froxel=0\b/.test(location.search)
  );
  const froxel = createFroxelVolumetrics(device, timer);
  let froxelFrame = 0;

  type Pipe = { pipeline: GPURenderPipeline; layout: GPUBindGroupLayout; name: PostPassName };
  const pipes = new Map<string, Pipe>();
  const buildPipeDesc = (
    name: PostPassName,
    format: GPUTextureFormat,
  ): { layout: GPUBindGroupLayout; desc: GPURenderPipelineDescriptor } => {
    const spec = POST_PASSES[name];
    const entries: GPUBindGroupLayoutEntry[] = [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
      { binding: 3, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      ...spec.textures.map(([, kind], i) => ({
        binding: 4 + i,
        visibility: GPUShaderStage.FRAGMENT,
        texture: {
          sampleType: sampleType(kind),
          viewDimension:
            kind === 'depthArray'
              ? ('2d-array' as const)
              : kind === 'float3d'
                ? ('3d' as const)
                : ('2d' as const),
        },
      })),
    ];
    if ('repeatSampler' in spec && spec.repeatSampler) {
      entries.push({
        binding: 4 + spec.textures.length,
        visibility: GPUShaderStage.FRAGMENT,
        sampler: { type: 'filtering' },
      });
    }
    const useF16 = device.features?.has('shader-f16') === true;
    const layout = device.createBindGroupLayout({ entries });
    const module = device.createShaderModule({
      label: `post-${name}`,
      code: postShader(spec, useF16),
    });
    return {
      layout,
      desc: {
        label: `post-${name}`,
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module, entryPoint: 'vs_main' },
        fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
        primitive: { topology: 'triangle-list' },
      },
    };
  };
  const pipeFor = (name: PostPassName, format: GPUTextureFormat): Pipe => {
    const key = `${name}|${format}`;
    let p = pipes.get(key);
    if (p) return p;
    const { layout, desc } = buildPipeDesc(name, format);
    p = { pipeline: device.createRenderPipeline(desc), layout, name };
    pipes.set(key, p);
    return p;
  };
  /** Compile all post-processing + froxel compute pipelines concurrently to avoid first-frame stalls. */
  const prewarm = async (): Promise<void> => {
    const pairs: ReadonlyArray<readonly [PostPassName, GPUTextureFormat]> = [
      ['depthHalf', 'r32float'],
      ['ao', 'rg8unorm'],
      ['blur', 'rg8unorm'],
      ['blur', 'rgba16float'],
      ['vol', 'rgba16float'],
      ['composite', 'rgba16float'],
      ['motion', 'rgba16float'],
      ['down', 'rgba16float'],
      ['up', 'rgba16float'],
      ['streak', 'rgba16float'],
      ['adapt', 'rgba16float'],
      ['localLumH', 'r16float'],
      ['localLum', 'r16float'],
      ['dirt', 'rgba8unorm'],
      ['grade', 'rgba8unorm'],
      ['final', swapFormat],
    ];
    const hasAsync = typeof device.createRenderPipelineAsync === 'function';
    await Promise.all([
      froxel.prewarm(),
      ...pairs.map(async ([name, format]) => {
        const key = `${name}|${format}`;
        if (pipes.has(key)) return;
        const { layout, desc } = buildPipeDesc(name, format);
        const pipeline = hasAsync
          ? await device.createRenderPipelineAsync(desc)
          : device.createRenderPipeline(desc);
        if (!pipes.has(key)) {
          pipes.set(key, { pipeline, layout, name });
        }
      }),
    ]);
  };

  // 每个 pass 实例一份小 uniform（pu）与 bind group 缓存（参数或输入视图不变就复用，跳过每帧 writeBuffer）
  type Instance = {
    buf: GPUBuffer;
    lastParams: Float32Array;
    hasParams: boolean;
    views: GPUTextureView[];
    group: GPUBindGroup | null;
  };
  const instances = new Map<string, Instance>();
  // Lifetime accounting for the no-VRAM-growth acceptance (A5): every post-owned
  // texture/buffer create is paired with a destroy, so live counts plateau across
  // resize / quality-switch stress instead of climbing monotonically.
  const accounting = {
    liveTextures: 0,
    texturesCreated: 0,
    texturesDestroyed: 0,
    liveBuffers: 0,
    buffersCreated: 0,
    buffersDestroyed: 0,
    frames: 0,
    resizes: 0,
  };
  const instance = (id: string): Instance => {
    let inst = instances.get(id);
    if (!inst) {
      inst = {
        buf: device.createBuffer({
          size: 32,
          usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
        }),
        lastParams: new Float32Array(8),
        hasParams: false,
        views: [],
        group: null,
      };
      instances.set(id, inst);
      accounting.liveBuffers += 1;
      accounting.buffersCreated += 1;
    }
    return inst;
  };

  const viewOf = (b: Bound): GPUTextureView => ('view' in b ? b.view : b);
  // Per-pass params (up to 8 floats) share one staging buffer; copied after writeBuffer
  const paramScratch = new Float32Array(8);
  const run = (
    enc: GPUCommandEncoder,
    id: string,
    name: PostPassName,
    target: Target | { view: GPUTextureView; format: GPUTextureFormat },
    inputs: Bound[],
    params: readonly number[] = [],
  ): void => {
    if (skip.has(id) || skip.has(name)) return;
    const format = 'texture' in target ? target.texture.format : target.format;
    const pipe = pipeFor(name, format);
    const inst = instance(id);
    if (params.length) {
      paramScratch.fill(0);
      let changed = !inst.hasParams;
      for (let i = 0; i < 8 && i < params.length; i += 1) {
        const v = params[i]!;
        paramScratch[i] = v;
        if (inst.lastParams[i] !== v) changed = true;
      }
      if (!changed) {
        for (let i = params.length; i < 8; i += 1) {
          if (inst.lastParams[i] !== 0) {
            changed = true;
            break;
          }
        }
      }
      if (changed) {
        inst.lastParams.set(paramScratch);
        inst.hasParams = true;
        device.queue.writeBuffer(
          inst.buf,
          0,
          paramScratch as unknown as GPUAllowSharedBufferSource,
        );
      }
    }
    let viewsChanged = !inst.group || inst.views.length !== inputs.length;
    if (!viewsChanged) {
      for (let i = 0; i < inputs.length; i += 1) {
        if (inst.views[i] !== viewOf(inputs[i]!)) {
          viewsChanged = true;
          break;
        }
      }
    }
    if (viewsChanged) {
      const views = inputs.map(viewOf);
      const spec = POST_PASSES[name];
      const entries: GPUBindGroupEntry[] = [
        { binding: 0, resource: { buffer: uBuf } },
        { binding: 1, resource: linS },
        { binding: 2, resource: nearS },
        { binding: 3, resource: { buffer: inst.buf } },
        ...views.map((v, i) => ({ binding: 4 + i, resource: v })),
      ];
      if ('repeatSampler' in spec && spec.repeatSampler) {
        entries.push({ binding: 4 + views.length, resource: repeatS });
      }
      inst.group = device.createBindGroup({ layout: pipe.layout, entries });
      inst.views = views;
    }
    const pass = enc.beginRenderPass({
      colorAttachments: [
        {
          view: target.view,
          loadOp: 'clear',
          storeOp: 'store',
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
        },
      ],
      ...timer.pass(name),
    });
    pass.setPipeline(pipe.pipeline);
    pass.setBindGroup(0, inst.group!);
    pass.draw(3);
    pass.end();
  };

  const makeTarget = (w: number, h: number, format: GPUTextureFormat): Target => {
    const texture = device.createTexture({
      size: [Math.max(1, w), Math.max(1, h)],
      format,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    accounting.liveTextures += 1;
    accounting.texturesCreated += 1;
    return { texture, view: texture.createView(), width: texture.width, height: texture.height };
  };
  const destroyTarget = (t: Target): void => {
    t.texture.destroy();
    accounting.liveTextures -= 1;
    accounting.texturesDestroyed += 1;
  };
  const destroyGpuTexture = (texture: GPUTexture): void => {
    texture.destroy();
    accounting.liveTextures -= 1;
    accounting.texturesDestroyed += 1;
  };

  let targets: Record<string, Target> | null = null;
  let down: Target[] = [];
  let up: Target[] = [];
  const adapt = [makeTarget(1, 1, 'rgba16float'), makeTarget(1, 1, 'rgba16float')] as const;
  let adaptIdx = 0;
  let dirt: Target | null = null;
  // Placeholder before dirt texture generation (new texture cleared to 0)
  const black = makeTarget(1, 1, 'rgba8unorm');
  let noise: GPUTexture | null = null;
  let full: [number, number] = [8, 8];
  let half: [number, number] = [4, 4];
  const projScratch = new Float32Array(16);
  const viewScratch = new Float32Array(16);
  const vpScratch = new Float32Array(16);
  const invVpScratch = new Float32Array(16);
  const prevVpBuf = new Float32Array(16);
  let hasPrevViewProj = false;

  const sameMat4 = (a: Float32Array, b: Float32Array): boolean => {
    for (let i = 0; i < 16; i += 1) {
      if (Math.abs(a[i]! - b[i]!) > 1e-6) return false;
    }
    return true;
  };

  const destroyTargets = (): void => {
    for (const t of [...Object.values(targets ?? {}), ...down, ...up]) destroyTarget(t);
    targets = null;
    down = [];
    up = [];
  };

  const resize = (width: number, height: number): void => {
    const w = Math.max(8, Math.floor(width));
    const h = Math.max(8, Math.floor(height));
    if (targets && full[0] === w && full[1] === h) return;
    accounting.resizes += 1;
    destroyTargets();
    full = [w, h];
    half = [Math.max(4, Math.ceil(w / 2)), Math.max(4, Math.ceil(h / 2))];
    targets = {
      depthHalf: makeTarget(half[0], half[1], 'r32float'),
      aoA: makeTarget(half[0], half[1], 'rg8unorm'),
      aoB: makeTarget(half[0], half[1], 'rg8unorm'),
      volA: makeTarget(half[0], half[1], 'rgba16float'),
      volB: makeTarget(half[0], half[1], 'rgba16float'),
      scene: makeTarget(w, h, 'rgba16float'),
      motion: makeTarget(w, h, 'rgba16float'),
      ldr: makeTarget(w, h, 'rgba8unorm'),
    };
    let [bw, bh] = half;
    for (let i = 0; i < BLOOM_LEVELS; i += 1) {
      down.push(makeTarget(bw, bh, 'rgba16float'));
      if (i < BLOOM_LEVELS - 1) up.push(makeTarget(bw, bh, 'rgba16float'));
      bw = Math.max(2, bw >> 1);
      bh = Math.max(2, bh >> 1);
    }
    targets['streakA'] = makeTarget(down[2]!.width, down[2]!.height, 'rgba16float');
    targets['localTmp'] = makeTarget(down[2]!.width, down[2]!.height, 'r16float');
    targets['local'] = makeTarget(down[2]!.width, down[2]!.height, 'r16float');
    targets['streakB'] = makeTarget(down[2]!.width, down[2]!.height, 'rgba16float');
    // 尺寸变了，上一帧的视图投影不再对应这些像素：停一帧运动模糊（旧版 targetsSized）
    hasPrevViewProj = false;
    froxel.resetHistory();
  };

  const set4 = (d: Float32Array, o: number, x: number, y: number, z: number, w: number): void => {
    d[o] = x;
    d[o + 1] = y;
    d[o + 2] = z;
    d[o + 3] = w;
  };

  const c01 = (v: number): number => Math.min(1, Math.max(0, v || 0));

  /** 太阳的屏幕位置与可见权重（使用已算好的 vpScratch，零临时分配）。 */
  const sunUvOut: [number, number] = [0.5, 0.5];
  const computeSunScreen = (inp: PostInputs, vp: Float32Array): number => {
    const w = inp.camera.world;
    const px = (w[12] as number) + inp.sunDir[0] * 500;
    const py = (w[13] as number) + inp.sunDir[1] * 500;
    const pz = (w[14] as number) + inp.sunDir[2] * 500;
    const cx = vp[0]! * px + vp[4]! * py + vp[8]! * pz + vp[12]!;
    const cy = vp[1]! * px + vp[5]! * py + vp[9]! * pz + vp[13]!;
    const cw = vp[3]! * px + vp[7]! * py + vp[11]! * pz + vp[15]!;
    const nx = cx / cw;
    const ny = cy / cw;
    const fx = -(w[8] as number);
    const fy = -(w[9] as number);
    const fz = -(w[10] as number);
    const len = Math.hypot(fx, fy, fz) || 1;
    const facing = (fx * inp.sunDir[0] + fy * inp.sunDir[1] + fz * inp.sunDir[2]) / len > 0.05;
    const edge = Math.max(Math.abs(nx), Math.abs(ny));
    sunUvOut[0] = nx * 0.5 + 0.5;
    sunUvOut[1] = ny * 0.5 + 0.5;
    return facing ? 1 - Math.min(1, Math.max(0, (edge - 1) / 0.3)) : 0;
  };

  const writeUniforms = (inp: PostInputs, shutter: number) => {
    const d = uData;
    const cam = inp.camera;
    const p = cam.projection;
    const v = cam.view;
    const w = cam.world;
    for (let i = 0; i < 16; i += 1) {
      projScratch[i] = p[i] as number;
      viewScratch[i] = v[i] as number;
    }
    mat4Multiply(vpScratch, projScratch, viewScratch);
    const cameraMoved = hasPrevViewProj && !sameMat4(prevVpBuf, vpScratch);
    const sunOn = computeSunScreen(inp, vpScratch);
    const tx = 1 / projScratch[0]!;
    const ty = 1 / projScratch[5]!;
    const s = inp.state;
    const boxes = inp.interiorBoxes ?? (inp.interiorBox ? [inp.interiorBox] : []);
    const box = boxes[0] ?? null;
    const sunK = inp.sunIntensity * LOOK.volSunScale;
    const ambK = LOOK.volAmbient * (1 + inp.thunder * 1.5);
    const bloomOn = inp.bloom !== false;
    set4(d, 0, s.exposure, LOOK.key, LOOK.minExposure, LOOK.maxExposure);
    set4(d, 4, 1, cam.near, cam.far, inp.time);
    set4(d, 8, tx, ty, tx / ty, cam.far);
    set4(d, 12, half[0], half[1], full[0], full[1]);
    for (let i = 0; i < 16; i += 1) d[16 + i] = w[i] as number;
    mat4Invert(invVpScratch, vpScratch);
    d.set(invVpScratch, 32);
    d.set(hasPrevViewProj ? prevVpBuf : vpScratch, 48);
    d.set(inp.shadowMatrix, 64);
    set4(d, 80, w[12] as number, w[13] as number, w[14] as number, 1);
    set4(
      d,
      84,
      inp.sunColor[0] * sunK,
      inp.sunColor[1] * sunK,
      inp.sunColor[2] * sunK,
      LOOK.volMaxDist,
    );
    set4(d, 88, inp.fog[0] * ambK, inp.fog[1] * ambK, inp.fog[2] * ambK, LOOK.volSigma);
    set4(d, 92, inp.sunDir[0], inp.sunDir[1], inp.sunDir[2], LOOK.volFarHaze);
    set4(d, 96, inp.horizon[0], inp.horizon[1], inp.horizon[2], box ? LOOK.volInteriorDust : 0);
    set4(d, 100, inp.horizonAway[0], inp.horizonAway[1], inp.horizonAway[2], LOOK.aoRadius);
    if (box) {
      set4(d, 104, box.min[0], box.min[1], box.min[2], LOOK.aoIntensity);
      set4(d, 108, box.max[0], box.max[1], box.max[2], LOOK.aoStrength);
    } else {
      set4(d, 104, 1e6, 1e6, 1e6, LOOK.aoIntensity);
      set4(d, 108, -1e6, -1e6, -1e6, LOOK.aoStrength);
    }
    set4(d, 112, inp.sunColor[0], inp.sunColor[1], inp.sunColor[2], 1);
    set4(d, 116, 1, sunUvOut[0], sunUvOut[1], sunOn);
    set4(
      d,
      120,
      bloomOn ? LOOK.bloom : 0,
      bloomOn ? LOOK.dirt : 0,
      bloomOn ? LOOK.streak : 0,
      LOOK.flare,
    );
    set4(d, 124, LOOK.chromaticAberration, LOOK.vignette, c01(s.damage), c01(s.lowHealth));
    set4(
      d,
      128,
      c01(s.ads),
      c01(s.flash),
      c01(s.fade),
      Number.isFinite(s.saturation) ? s.saturation : 1,
    );
    set4(d, 132, LOOK.agxMix, shutter, LOOK.bloomMix, inp.thunder);
    set4(d, 136, LOOK.grain, LOOK.sharpen, 1, 0);
    const boxCount = Math.min(boxes.length, MAX_INTERIOR_BOXES);
    const useFroxel = froxelEnabled && !skip.has('vol') && (inp.volSteps ?? 24) > 0;
    set4(d, 140, inp.volSteps ?? 24, inp.planarOn ? 1 : 0, boxCount, useFroxel ? 1 : 0);
    for (let i = 0; i < MAX_INTERIOR_BOXES; i += 1) {
      const b = boxes[i];
      const off = 144 + i * 8;
      if (b) {
        set4(d, off, b.min[0], b.min[1], b.min[2], 0);
        set4(d, off + 4, b.max[0], b.max[1], b.max[2], 0);
      } else {
        set4(d, off, 1e6, 1e6, 1e6, 0);
        set4(d, off + 4, -1e6, -1e6, -1e6, 0);
      }
    }
    device.queue.writeBuffer(uBuf, 0, d as unknown as GPUAllowSharedBufferSource);
    const hadPrev = hasPrevViewProj;
    const prevVpCopy = d.subarray(48, 64);
    prevVpBuf.set(vpScratch);
    hasPrevViewProj = true;
    return { cameraMoved, hadPrev, prevVpCopy, tx, ty, boxes, sunK, ambK, useFroxel };
  };

  return {
    resize,
    setNoise(rgba, size) {
      if (noise) destroyGpuTexture(noise);
      noise = device.createTexture({
        size: [size, size],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      accounting.liveTextures += 1;
      accounting.texturesCreated += 1;
      device.queue.writeTexture(
        { texture: noise },
        rgba as unknown as GPUAllowSharedBufferSource,
        { bytesPerRow: size * 4 },
        [size, size],
      );
      if (dirt) {
        destroyTarget(dirt);
        dirt = null;
      }
    },
    encode(enc, inp) {
      if (!targets) return;
      const t = targets;
      const shutter = Math.min(0.5, 1 / 190 / Math.max(inp.dt, 0.001));
      const { cameraMoved, hadPrev, prevVpCopy, tx, ty, boxes, sunK, ambK, useFroxel } =
        writeUniforms(inp, shutter);
      const motionOn = inp.motionBlur !== false && inp.dt > 0 && cameraMoved;
      const bloomOn = inp.bloom !== false;
      if (!dirt && noise) {
        dirt = makeTarget(DIRT_SIZE[0], DIRT_SIZE[1], 'rgba8unorm');
        run(enc, 'dirt', 'dirt', dirt, [noise.createView()]);
      }
      const [hw, hh] = half;
      run(enc, 'depthHalf', 'depthHalf', t['depthHalf']!, [inp.depth, inp.viewmodelDepth]);
      run(enc, 'ao', 'ao', t['aoA']!, [t['depthHalf']!]);
      run(enc, 'aoBlurH', 'blur', t['aoB']!, [t['aoA']!, t['depthHalf']!], [1 / hw, 0, 0.04]);
      run(enc, 'aoBlurV', 'blur', t['aoA']!, [t['aoB']!, t['depthHalf']!], [0, 1 / hh, 0.04]);
      if (useFroxel) {
        froxel.encode(enc, inp.shadow, {
          camWorld: inp.camera.world,
          prevViewProj: prevVpCopy,
          shadowMatrix: inp.shadowMatrix,
          tanHalfX: tx,
          tanHalfY: ty,
          sunDir: inp.sunDir,
          sunRad: [inp.sunColor[0] * sunK, inp.sunColor[1] * sunK, inp.sunColor[2] * sunK],
          amb: [inp.fog[0] * ambK, inp.fog[1] * ambK, inp.fog[2] * ambK],
          horizon: inp.horizon,
          horizonAway: inp.horizonAway,
          sigma: LOOK.volSigma,
          farHaze: LOOK.volFarHaze,
          interiorDust: LOOK.volInteriorDust,
          time: inp.time,
          frameIndex: froxelFrame++,
          hasHistory: hadPrev,
          boxes,
          lights: inp.lights ?? [],
        });
      } else {
        run(enc, 'vol', 'vol', t['volA']!, [t['depthHalf']!, inp.shadow]);
        run(enc, 'volBlurH', 'blur', t['volB']!, [t['volA']!, t['depthHalf']!], [1 / hw, 0, 0.3]);
        run(enc, 'volBlurV', 'blur', t['volA']!, [t['volB']!, t['depthHalf']!], [0, 1 / hh, 0.3]);
      }
      const adaptPrev = adapt[adaptIdx]!;
      run(enc, `composite${adaptIdx}`, 'composite', t['scene']!, [
        inp.color,
        inp.depth,
        inp.viewmodelDepth,
        t['depthHalf']!,
        t['aoA']!,
        t['volA']!,
        adaptPrev,
        froxel.scatterView,
      ]);
      let scene: Target = t['scene']!;
      if (motionOn) {
        run(enc, 'motion', 'motion', t['motion']!, [t['scene']!, inp.depth, inp.viewmodelDepth]);
        scene = t['motion']!;
      }
      let src: Target = scene;
      for (let i = 0; i < BLOOM_LEVELS; i += 1) {
        run(
          enc,
          `down${i}`,
          'down',
          down[i]!,
          [src],
          [1 / src.width, 1 / src.height, i === 0 ? 1 : 0],
        );
        src = down[i]!;
      }
      if (bloomOn) {
        let low: Target = down[BLOOM_LEVELS - 1]!;
        for (let i = BLOOM_LEVELS - 2; i >= 0; i -= 1) {
          run(enc, `up${i}`, 'up', up[i]!, [low, down[i]!], [1 / low.width, 1 / low.height]);
          low = up[i]!;
        }
        const sx = 1 / t['streakA']!.width;
        run(
          enc,
          `streakA${adaptIdx}`,
          'streak',
          t['streakA']!,
          [down[2]!, adaptPrev],
          [sx * 1.5, 0, LOOK.streakThreshold],
        );
        run(
          enc,
          `streakB${adaptIdx}`,
          'streak',
          t['streakB']!,
          [t['streakA']!, adaptPrev],
          [sx * 5, 0, 0],
        );
      }
      // Frame-rate-independent asymmetric meter smoothing (adapt.wgsl): pu.a =
      // (brightening rate, sun-vis rate, darkening rate, dt). The smoothed key feeds
      // slExposure() in composite/grade and the smoothed spread channel (ad.b) drives
      // the adaptive LE curve in grade — camera motion / rain spikes cannot cause a
      // single-frame brightness jump, and indoor/outdoor crossings converge smoothly.
      const adaptNext = adapt[1 - adaptIdx]!;
      run(
        enc,
        `adapt${adaptIdx}`,
        'adapt',
        adaptNext,
        [adaptPrev, down[BLOOM_LEVELS - 1]!, inp.depth, inp.viewmodelDepth],
        [TONE.meterRateBright, TONE.visRate, TONE.meterRateDark, inp.dt],
      );
      adaptIdx = 1 - adaptIdx;
      run(enc, 'localLumH', 'localLumH', t['localTmp']!, [down[2]!]);
      run(enc, 'localLum', 'localLum', t['local']!, [t['localTmp']!, down[BLOOM_LEVELS - 1]!]);
      run(
        enc,
        `grade${adaptIdx}`,
        'grade',
        t['ldr']!,
        [
          scene,
          bloomOn ? up[0]! : black,
          down[1]!,
          bloomOn ? t['streakB']! : black,
          dirt ?? black,
          adaptNext,
          t['local']!,
        ],
        [skip.has('localLum') ? 0 : 1, TONE.kHiRef, TONE.kShRef, LOOK.localDetail],
      );
      run(enc, 'final', 'final', { view: inp.target, format: swapFormat }, [t['ldr']!]);
      accounting.frames += 1;
    },
    toneInfo: (): PostToneInfo => ({
      spreadFlat: TONE.spreadFlat,
      spreadRef: TONE.spreadRef,
      spreadWide: TONE.spreadWide,
      kHiRef: TONE.kHiRef,
      kShRef: TONE.kShRef,
      kHiFlat: TONE.kHiFlat,
      kShFlat: TONE.kShFlat,
      meterRateBright: TONE.meterRateBright,
      meterRateDark: TONE.meterRateDark,
      visRate: TONE.visRate,
      frames: accounting.frames,
      resizes: accounting.resizes,
      liveTextures: accounting.liveTextures,
      liveBuffers: accounting.liveBuffers,
      texturesCreated: accounting.texturesCreated,
      texturesDestroyed: accounting.texturesDestroyed,
      buffersCreated: accounting.buffersCreated,
      buffersDestroyed: accounting.buffersDestroyed,
    }),
    prewarm,
    dispose() {
      froxel.dispose();
      destroyTargets();
      adapt.forEach((a) => destroyTarget(a));
      if (dirt) destroyTarget(dirt);
      destroyTarget(black);
      if (noise) destroyGpuTexture(noise);
      uBuf.destroy();
      instances.forEach((i) => {
        i.buf.destroy();
        accounting.liveBuffers -= 1;
        accounting.buffersDestroyed += 1;
      });
    },
  };
};

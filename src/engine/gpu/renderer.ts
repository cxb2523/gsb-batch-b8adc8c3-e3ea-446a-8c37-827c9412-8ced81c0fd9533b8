/**
 * WebGPU-only Cordon renderer: draws the scene graph from game modules (level / backdrop / ground / props / enemies / viewmodel).
 * Each frame: collect scene → 2-level CSM shadows → sky + world HDR → viewmodel (separate depth) → post chain (post.ts).
 */

import { toWebGpuProjection } from './camera-matrices';
import { requestWebGpuDevice, WebGpuUnavailableError, isWebGpuAvailable } from './device';
import { createGpuTimer, percentile } from './gpu-timer';
import { createRefreshEstimate, dynResStep } from './dyn-res';
import { mat4Identity, mat4LookAt, mat4Multiply, mat4Ortho, vec3, type Mat4 } from './math';
import {
  ENV_INTENSITY_INDOORS,
  type CameraData,
  type FrameInput,
  type RenderList,
  type ResourceId,
  type ResourceUpdates,
} from './render-list';
import { allShaderSources } from './shader-sources';
import {
  MAX_INTERIOR_PROBES,
  MAX_REFLECTIONS,
  createSceneDraw,
  type LightingSetup,
  type ViewSetup,
} from './scene-draw';
import { createPost, type PostToneInfo } from './post';
import { createTextureStore, type TextureStore } from './textures';
import { createBaker, type Baker } from './baker';
import { createSky, CUBE_FACES } from './sky';
import depthResolveWgsl from './wgsl/util/depth-resolve.wesl?static';

export type GpuRestoreStatus = {
  readonly backend: 'webgpu';
  readonly adapterInfo: string;
  readonly threeRuntime: false;
  readonly webglRuntime: false;
  readonly pendingModules: readonly string[];
};

export type GpuPostState = {
  damage: number;
  lowHealth: number;
  ads: number;
  flash: number;
  fade: number;
  saturation: number;
  exposure: number;
};

/** Sun, sky palette (core/prelude sunConfig / skyPalette), and ambient intensity — all linear. */
export type GpuLighting = {
  sunDir: readonly [number, number, number];
  sunColor: readonly [number, number, number];
  sunIntensity: number;
  zenith: readonly [number, number, number];
  horizon: readonly [number, number, number];
  horizonAway: readonly [number, number, number];
  /** Fog color (skyPalette.fog): environmental scatter for volumetrics. */
  fog: readonly [number, number, number];
  /** Lightning direction (sky uFlashDir). */
  flashDir: readonly [number, number, number];
  /** scene.environmentIntensity (legacy envIntensityOutdoors). */
  envIntensity: number;
  /** Viewmodel ambient multiplier (legacy api.viewFill). */
  viewFill: number;
  /** Sky weather and tint (gpu/sky.ts SkyParams); omit for defaults (sky unchanged). */
  skyWeather?: readonly [number, number, number];
  skyTint?: readonly [number, number, number];
};

export type GpuQualityOptions = {
  volSteps?: number;
  motionBlur?: boolean;
  bloom?: boolean;
  planarOn?: boolean;
};

export type GpuBox = {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
};

export type GpuRenderer = {
  readonly kind: 'webgpu';
  readonly device: GPUDevice;
  readonly canvas: HTMLCanvasElement;
  readonly status: GpuRestoreStatus;
  /** Set lighting; sky param changes re-capture env map (call after setSkyNoise). */
  setLighting: (lighting: GpuLighting) => void;
  /** Sky cloud noise texture (RGBA from core/prelude makeBlueNoiseTexture). */
  setSkyNoise: (rgba: Uint8Array, size: number) => void;
  /**
   * Interior probe (legacy captureInteriorProbe): capture prefiltered scene cubemap at box center for
   * userData.interior materials and viewmodel when camera is inside. Pass null to clear.
   */
  /** Resource updates (render/resources.ts take()): submit before frame / setInteriorBox. */
  updateResources: (updates: ResourceUpdates) => void;
  setInteriorBox: (box: GpuBox | null, list: RenderList | null) => void;
  /** 设置全部室内盒（第一个用于室内探针烘焙，全部用于相机室内判定、体积光室内灰尘与 SSR 排除）。 */
  setInteriorBoxes: (boxes: readonly GpuBox[], list: RenderList | null) => void;
  /**
   * Render world (sky + scene, no viewmodel) with the given camera into a mip rgba16float texture (legacy renderWorld, planar reflections).
   * Reuses the same texture when size unchanged; null before first frame (no lighting / shadow setup).
   * owners: visible objects for reflection (RenderDraw.owner); draw deferred to next frame().
   * slot: reflection index (0 .. MAX_REFLECTIONS − 1, one texture each); multiple per frame allowed.
   */
  renderWorld: (
    camera: CameraData,
    owners: ReadonlySet<ResourceId>,
    width: number,
    height: number,
    slot?: number,
  ) => GPUTexture | null;
  /** Lightning intensity (sky uFlash) and direction (uFlashDir; does not re-capture env map). */
  setSkyFlash: (intensity: number, dir?: readonly [number, number, number]) => void;
  /** Resource id → GPU texture (bake results, planar reflections registered by id). */
  textures: TextureStore;
  /** Procedural material baking (materials module via render.bakeSurface). */
  baker: Baker;
  postState: GpuPostState;
  resize: () => void;
  /** Main pass MSAA sample count (quality msaa; WebGPU supports 1 / 4 only — ≥ 4 enables 4×, else off). */
  setMsaa: (samples: number) => void;
  /** 更新与质量档联动的后处理选项（体积光步数、运动模糊、Bloom、平面反射状态）。 */
  setQualityOptions: (opts: GpuQualityOptions) => void;
  /**
   * Profiling: skip these passes (renderer shadow / reflection / sky / world / viewmodel; post pass names or instance ids).
   * Image will be wrong; empty array restores. URL ?skip= sets initial value. Paired A/B measurement: docs/performance-roadmap.md.
   */
  setSkip: (names: readonly string[]) => void;
  /** Called when dynamic res is at floor and frame time still exceeds 26 ms; true if quality tier was lowered. */
  onQualityFloor: (handler: ((avgMs: number) => boolean) | null) => void;
  /** Called once on unexpected GPU device loss (driver reset, disconnect); no further GPU work submitted. Not called from dispose(). */
  onDeviceLost: (handler: ((reason: string) => void) | null) => void;
  /** Internal render size for scene and post (pixel budget × dynamic resolution vs canvas). */
  renderSize: () => readonly [number, number];
  /** Adaptive tone-control config + post resource lifetime accounting (QA / stress probes). */
  postTone: () => PostToneInfo;
  frame: (dt: number, input: FrameInput) => void;
  stats: () => Record<string, unknown>;
  dispose: () => void;
  renderer: {
    domElement: HTMLCanvasElement;
    getDrawingBufferSize: <T extends { set: (w: number, h: number) => T }>(out: T) => T;
    /** Same semantics as three WebGLRenderer.setAnimationLoop: callback each frame, null stops; boot drives main loop. */
    setAnimationLoop: (callback: ((time: number) => void) | null) => void;
  };
};

/** rAF-driven animation loop; only one callback at a time; replacing clears the previous. */
const createAnimationLoop = (): ((callback: ((time: number) => void) | null) => void) => {
  let handle = 0;
  return (callback) => {
    if (handle) {
      cancelAnimationFrame(handle);
      handle = 0;
    }
    if (!callback) {
      return;
    }
    const tick = (time: number): void => {
      handle = requestAnimationFrame(tick);
      callback(time);
    };
    handle = requestAnimationFrame(tick);
  };
};

/** Copy MSAA depth sample 0 into single-sample depth (post reads this). */
export const DEPTH_RESOLVE_SHADER = depthResolveWgsl;

/** Former gaps in the image pipeline (render/WEBGPU.md); M0–M5 complete. */
const PENDING_RESTORE: readonly string[] = [];

const SHADOW_SIZE = 2048;
const CASCADE_COUNT = 2;
/** Near cascade half-width 20 m; split at 16 m; blend region (×0.85–×1.15) stays inside near frustum. */
const CASCADE_SPLIT = 16;
const CASCADE_NEAR_HALF = 20;
const CASCADE_FAR_HALF = 60;
const SHADOW_DISTANCE = 150;

/** Renderer reads only per-frame FrameInput, not the scene graph; extraction lives in render/. */
export const createGpuRenderer = async (canvas: HTMLCanvasElement): Promise<GpuRenderer> => {
  const { device, adapterInfo } = await requestWebGpuDevice();
  let disposed = false;
  let lost = false;
  let onLost: ((reason: string) => void) | null = null;
  void device.lost.then((info) => {
    if (disposed) return;
    lost = true;
    const reason = info.message || info.reason || 'unknown';
    console.error(`[gpu] device lost: ${reason}`);
    onLost?.(reason);
  });
  // Cap validation error spam — same error repeats every frame
  let uncaptured = 0;
  device.addEventListener('uncapturederror', (event) => {
    uncaptured += 1;
    if (uncaptured <= 5) console.error(`[gpu] ${(event as GPUUncapturedErrorEvent).error.message}`);
  });
  // ?shadercheck=1: compile all shaders (shader-sources.ts) at startup; errors in __stats().shaderCheck, e2e expects empty
  // On-demand custom materials included so we need not wait for them on screen.
  // Await BEFORE the frame loop starts: concurrent SwiftShader compile + render
  // stalls getCompilationInfo forever (CI hung 7/8 green with only this test red).
  const shaderCheck =
    typeof location !== 'undefined' && /[?&]shadercheck=1\b/.test(location.search)
      ? { done: false, modules: 0, errors: [] as string[] }
      : null;
  if (shaderCheck) {
    const useF16 = device.features?.has('shader-f16') === true;
    const COMPILE_MS = 8_000;
    const BUDGET_MS = 120_000;
    const started = performance.now();
    try {
      for (const { label, code } of allShaderSources(useF16)) {
        if (performance.now() - started > BUDGET_MS) {
          shaderCheck.errors.push(
            `aborted after ${BUDGET_MS}ms with ${shaderCheck.modules} modules compiled`,
          );
          break;
        }
        try {
          const module = device.createShaderModule({ label, code });
          const info = await Promise.race([
            module.getCompilationInfo(),
            new Promise<never>((_, reject) => {
              setTimeout(
                () => reject(new Error(`getCompilationInfo timed out after ${COMPILE_MS}ms`)),
                COMPILE_MS,
              );
            }),
          ]);
          for (const m of info.messages) {
            if (m.type === 'error') {
              shaderCheck.errors.push(`${label}:${m.lineNum}:${m.linePos} ${m.message}`);
            }
          }
        } catch (error: unknown) {
          const message = error instanceof Error ? error.message : String(error);
          shaderCheck.errors.push(`${label}: ${message}`);
        } finally {
          shaderCheck.modules += 1;
        }
      }
    } finally {
      shaderCheck.done = true;
    }
  }
  const setAnimationLoop = createAnimationLoop();
  const context = canvas.getContext('webgpu');
  if (!context) {
    throw new WebGpuUnavailableError('canvas.getContext("webgpu") returned null');
  }
  const swapFormat = navigator.gpu.getPreferredCanvasFormat();
  const hdrFormat: GPUTextureFormat = 'rgba16float';
  const configure = (w: number, h: number): void => {
    canvas.width = Math.max(1, w);
    canvas.height = Math.max(1, h);
    context.configure({
      device,
      format: swapFormat,
      alphaMode: 'opaque',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
    });
  };
  configure(
    Math.max(2, canvas.clientWidth || window.innerWidth || 1280),
    Math.max(2, canvas.clientHeight || window.innerHeight || 720),
  );

  const shadowMap = device.createTexture({
    size: { width: SHADOW_SIZE, height: SHADOW_SIZE, depthOrArrayLayers: CASCADE_COUNT },
    format: 'depth32float',
    usage:
      GPUTextureUsage.RENDER_ATTACHMENT |
      GPUTextureUsage.TEXTURE_BINDING |
      GPUTextureUsage.COPY_DST,
  });
  const shadowLayers = [0, 1].map((layer) =>
    shadowMap.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 }),
  );
  const staticShadowMap = device.createTexture({
    size: { width: SHADOW_SIZE, height: SHADOW_SIZE, depthOrArrayLayers: CASCADE_COUNT },
    format: 'depth32float',
    usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.COPY_SRC,
  });
  const staticShadowLayers = [0, 1].map((layer) =>
    staticShadowMap.createView({ dimension: '2d', baseArrayLayer: layer, arrayLayerCount: 1 }),
  );
  const textures = createTextureStore(device);
  const sky = createSky(device, hdrFormat, 'depth24plus');
  let envTexture: GPUTexture | null = null;
  const sceneDraw = createSceneDraw(device, {
    hdrFormat,
    textures,
    shadowView: shadowMap.createView({ dimension: '2d-array', arrayLayerCount: CASCADE_COUNT }),
  });

  const gpuTimer = createGpuTimer(device);
  // Per-pass GPU profiling (?skip=shadow,reflection,… — docs/performance-roadmap.md): skipped passes not run; image wrong
  const skipPasses = new Set(
    typeof location !== 'undefined'
      ? (new URLSearchParams(location.search).get('skip') ?? '').split(',').filter(Boolean)
      : [],
  );
  const post = createPost(device, swapFormat, gpuTimer, skipPasses);
  const shadowArrayView = shadowMap.createView({
    dimension: '2d-array',
    arrayLayerCount: CASCADE_COUNT,
  });

  const makeDepth = (w: number, h: number): GPUTexture =>
    device.createTexture({
      size: { width: w, height: h },
      format: 'depth24plus',
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  const makeColor = (w: number, h: number): GPUTexture =>
    device.createTexture({
      size: { width: w, height: h },
      format: hdrFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
  // Main 4× MSAA (legacy high msaa: 4): world and viewmodel render to MSAA targets; color resolved at end of viewmodel pass;
  // depth: fullscreen pass copies sample 0 to single-sample depth (post AO / volumetrics / motion blur)
  // Enabled when quality msaa ≥ 4 (WebGPU only 1 / 4; medium's 2 uses FXAA)
  let SAMPLES = 4;
  const makeMsaa = (w: number, h: number, format: GPUTextureFormat, sampled: boolean): GPUTexture =>
    device.createTexture({
      size: { width: w, height: h },
      format,
      sampleCount: SAMPLES,
      usage: sampled
        ? GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING
        : GPUTextureUsage.RENDER_ATTACHMENT,
    });
  const depthResolveModule = device.createShaderModule({
    label: 'depth-resolve',
    code: DEPTH_RESOLVE_SHADER,
  });
  const depthResolveDesc: GPURenderPipelineDescriptor = {
    label: 'depth-resolve',
    layout: 'auto',
    vertex: { module: depthResolveModule, entryPoint: 'vs' },
    fragment: { module: depthResolveModule, entryPoint: 'fs', targets: [] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'always' },
  };
  const depthResolvePromise =
    typeof device.createRenderPipelineAsync === 'function'
      ? device.createRenderPipelineAsync(depthResolveDesc)
      : Promise.resolve(device.createRenderPipeline(depthResolveDesc));
  let depthResolvePipeline!: GPURenderPipeline;
  const resolveDepth = (
    enc: GPUCommandEncoder,
    group: GPUBindGroup,
    target: GPUTextureView,
  ): void => {
    const pass = enc.beginRenderPass({
      colorAttachments: [],
      depthStencilAttachment: {
        view: target,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
      ...gpuTimer.pass('depthResolve'),
    });
    pass.setPipeline(depthResolvePipeline);
    pass.setBindGroup(0, group);
    pass.draw(3);
    pass.end();
  };
  // Internal size: canvas pixels × dynamic res, capped (legacy high ~2.3M px — render/index.ts resize);
  // scene and post render at this size; final pass (FXAA) upscales to canvas
  const PIXEL_BUDGET = 2.3e6;
  const dyn = {
    scale: 1,
    acc: 0,
    gpu: [] as number[],
    n: 0,
    settle: 3.5,
    upWait: 4,
    upDelay: 4,
    floorHits: 0,
  };
  const refresh = createRefreshEstimate();
  // When still slow at min resolution, upper layer drops quality tier (true when lowered)
  let onFloor: ((avgMs: number) => boolean) | null = null;
  const internalSize = (): [number, number] => {
    let s = dyn.scale;
    const pixels = canvas.width * canvas.height * s * s;
    if (pixels > PIXEL_BUDGET) s *= Math.sqrt(PIXEL_BUDGET / pixels);
    return [
      Math.max(16, Math.round(canvas.width * s)),
      Math.max(16, Math.round(canvas.height * s)),
    ];
  };
  let renderSize = internalSize();
  post.resize(renderSize[0], renderSize[1]);
  [depthResolvePipeline] = await Promise.all([depthResolvePromise, post.prewarm(), sky.prewarm()]);
  let depthTex = makeDepth(renderSize[0], renderSize[1]);
  let viewmodelDepth = makeDepth(renderSize[0], renderSize[1]);
  let colorTarget = makeColor(renderSize[0], renderSize[1]);
  const makeMsaaSet = (
    w: number,
    h: number,
  ): { color: GPUTexture; depth: GPUTexture; vmDepth: GPUTexture } | null =>
    SAMPLES > 1
      ? {
          color: makeMsaa(w, h, hdrFormat, false),
          depth: makeMsaa(w, h, 'depth24plus', true),
          vmDepth: makeMsaa(w, h, 'depth24plus', true),
        }
      : null;
  let msaa = makeMsaaSet(renderSize[0], renderSize[1]);
  let targetsDirty = false;
  // Post caches bind groups per view identity: views created with textures, not rebuilt each frame
  const makeViews = () => {
    const base = {
      color: colorTarget.createView(),
      depth: depthTex.createView(),
      viewmodelDepth: viewmodelDepth.createView(),
    };
    if (!msaa) return { ...base, ms: null };
    const msaaDepth = msaa.depth.createView();
    const msaaVmDepth = msaa.vmDepth.createView();
    const group = (v: GPUTextureView): GPUBindGroup =>
      device.createBindGroup({
        layout: depthResolvePipeline.getBindGroupLayout(0),
        entries: [{ binding: 0, resource: v }],
      });
    return {
      ...base,
      ms: {
        color: msaa.color.createView(),
        depth: msaaDepth,
        vmDepth: msaaVmDepth,
        resolveWorld: group(msaaDepth),
        resolveVm: group(msaaVmDepth),
      },
    };
  };
  let views = makeViews();

  let lighting: GpuLighting = {
    sunDir: [0.916, 0.225, 0.331],
    sunColor: [1, 0.72, 0.42],
    sunIntensity: 9,
    zenith: [0.055, 0.085, 0.13],
    horizon: [0.95, 0.55, 0.28],
    horizonAway: [0.16, 0.22, 0.3],
    fog: [0.42, 0.47, 0.52],
    flashDir: [-0.5, 0.5, -0.7],
    envIntensity: 2.4,
    viewFill: 1.35,
  };
  let interiorBox: GpuBox | null = null;
  let interiorBoxes: readonly GpuBox[] = [];
  let qualityOpts: Required<GpuQualityOptions> = {
    volSteps: 24,
    motionBlur: true,
    bloom: true,
    planarOn: true,
  };
  const shadowNeedsCopy: [boolean, boolean] = [true, true];
  const shadowHadDynamic: [boolean, boolean] = [false, false];
  /** One prefiltered cube per building interior, packed as a cube array (6 layers per probe), in probeBoxes order. */
  let interiorTexture: GPUTexture | null = null;
  let probeBoxes: readonly GpuBox[] = [];
  const envViews = (): void => {
    sceneDraw.setEnvironment(
      envTexture ? envTexture.createView({ dimension: 'cube' }) : null,
      interiorTexture ? interiorTexture.createView({ dimension: 'cube-array' }) : null,
      probeBoxes,
    );
  };
  const applySky = (): void => {
    sky.setParams({
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      zenith: lighting.zenith,
      horizon: lighting.horizon,
      horizonAway: lighting.horizonAway,
      flashDir: lighting.flashDir,
      ...(lighting.skyWeather ? { weather: lighting.skyWeather } : {}),
      ...(lighting.skyTint ? { tint: lighting.skyTint } : {}),
    });
    envTexture?.destroy();
    envTexture = sky.captureEnvironment();
    envViews();
  };
  const postState: GpuPostState = {
    damage: 0,
    lowHealth: 0,
    ads: 0,
    flash: 0,
    fade: 0,
    saturation: 1,
    exposure: 1.05,
  };

  const lightView = mat4Identity();
  const lightProj = mat4Identity();
  const lvp0 = mat4Identity();
  const lvp1 = mat4Identity();
  const fitCascade = (out: Mat4, center: readonly [number, number, number], half: number): void => {
    const [sx, sy, sz] = lighting.sunDir;
    const eye = vec3(
      center[0] + sx * SHADOW_DISTANCE,
      center[1] + sy * SHADOW_DISTANCE,
      center[2] + sz * SHADOW_DISTANCE,
    );
    mat4LookAt(lightView, eye, vec3(center[0], center[1], center[2]), vec3(0, 1, 0));
    mat4Ortho(lightProj, -half, half, -half, half, 1, SHADOW_DISTANCE * 2);
    mat4Multiply(out, lightProj, lightView);
    // Snap shadow map to texels: world origin on whole texels so shadow edges don't shimmer when camera moves (fixed sun)
    const texels = SHADOW_SIZE / 2;
    out[12] = Math.round((out[12] as number) * texels) / texels;
    out[13] = Math.round((out[13] as number) * texels) / texels;
  };
  // Far cascade (±60 m) redraws every other frame; matrix updates only on redraw frames, matching map contents; probe capture overwrites map → force redraw
  let shadowTick = 0;
  let farDirty = true;
  /**
   * Each cascade stays centred on an anchor until the camera drifts off it, so a walking camera keeps the exact same
   * light matrix and the static shadow cache (`shadowStaticMatches`, exact matrix compare) still hits. Drift is
   * measured in light space. Near: geometry within split × 1.15 (18.4 m) of the camera must stay inside the ±20 m map
   * minus its 2% fade (0.8 m); 0.7 m of drift plus the normal bias (0.035 m) and texel snap (≤0.01 m) keeps every
   * near-shadowed pixel on the near map (beyond that it would fall back to the far map, never unshadowed). Far: 1.5 m
   * moves the ±60 m map's faded outer edge by at most 2.5%. Along the light axis the depth range is ±149 m around the
   * anchor; re-anchor after 30 m.
   */
  const CASCADE_DRIFT = [0.7, 1.5] as const;
  const CASCADE_DEPTH_DRIFT = 30;
  /** Clip depth of the anchor itself: eye SHADOW_DISTANCE away, ortho near 1, far SHADOW_DISTANCE × 2. */
  const ANCHOR_DEPTH = (SHADOW_DISTANCE - 1) / (SHADOW_DISTANCE * 2 - 1);
  const anchored: [boolean, boolean] = [false, false];
  const anchorSun: [number, number, number] = [Number.NaN, 0, 0];
  /** Static shadow passes re-recorded per cascade since boot (bench: re-bakes per frame while walking). */
  const shadowBakes: [number, number] = [0, 0];
  const fitAnchored = (
    cascade: 0 | 1,
    out: Mat4,
    camPos: readonly [number, number, number],
  ): void => {
    const half = cascade === 0 ? CASCADE_NEAR_HALF : CASCADE_FAR_HALF;
    if (anchored[cascade]) {
      // Ortho light matrix: clip x/y of the camera × half = its light-space offset from the anchor in metres
      const [px, py, pz] = camPos;
      const cx =
        (out[0] as number) * px +
        (out[4] as number) * py +
        (out[8] as number) * pz +
        (out[12] as number);
      const cy =
        (out[1] as number) * px +
        (out[5] as number) * py +
        (out[9] as number) * pz +
        (out[13] as number);
      const cz =
        (out[2] as number) * px +
        (out[6] as number) * py +
        (out[10] as number) * pz +
        (out[14] as number);
      if (
        Math.max(Math.abs(cx), Math.abs(cy)) * half <= CASCADE_DRIFT[cascade] &&
        Math.abs(cz - ANCHOR_DEPTH) * (SHADOW_DISTANCE * 2 - 1) <= CASCADE_DEPTH_DRIFT
      )
        return;
    }
    anchored[cascade] = true;
    fitCascade(out, camPos, half);
  };

  const viewProj = { world: new Float32Array(16), viewmodel: new Float32Array(16) };
  let time = 0;
  let thunder = 0;

  const resize = (): void => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(2, Math.round((canvas.clientWidth || window.innerWidth) * dpr));
    const h = Math.max(2, Math.round((canvas.clientHeight || window.innerHeight) * dpr));
    if (w !== canvas.width || h !== canvas.height) configure(w, h);
    const [rw, rh] = internalSize();
    if (rw === renderSize[0] && rh === renderSize[1] && !targetsDirty) return;
    targetsDirty = false;
    renderSize = [rw, rh];
    depthTex.destroy();
    viewmodelDepth.destroy();
    colorTarget.destroy();
    Object.values(msaa ?? {}).forEach((t) => t.destroy());
    depthTex = makeDepth(rw, rh);
    viewmodelDepth = makeDepth(rw, rh);
    colorTarget = makeColor(rw, rh);
    msaa = makeMsaaSet(rw, rh);
    views = makeViews();
    post.resize(rw, rh);
  };
  /**
   * Dynamic resolution: ~every 45 frames average; see dyn-res.ts (GPU timing uses display refresh budget, else legacy
   * updateDynRes frame-interval thresholds). After a drop, upscale wait doubles (max 60 s); settle 1 s after changes. Floor 0.6.
   */
  const updateDynamicResolution = (dtSeconds: number): void => {
    const ms = dtSeconds * 1000;
    if (!(ms > 0) || ms > 1500) return;
    // Refresh rate estimated only from frames where GPU is not the bottleneck (dyn-res.ts createRefreshEstimate)
    const gpuNow = gpuTimer.latestMs();
    if (gpuNow === null || gpuNow < ms * 0.85) refresh.sample(ms);
    if (noDynRes) return;
    dyn.settle -= dtSeconds;
    dyn.upWait -= dtSeconds;
    if (dyn.settle > 0) {
      dyn.acc = 0;
      dyn.gpu.length = 0;
      dyn.n = 0;
      return;
    }
    dyn.acc += ms;
    if (gpuNow !== null) dyn.gpu.push(gpuNow);
    dyn.n += 1;
    if (dyn.n < 45 && dyn.acc < 900) return;
    const avg = dyn.acc / dyn.n;
    const gpuMid = dyn.gpu.length
      ? percentile(
          dyn.gpu.sort((a, b) => a - b),
          0.5,
        )
      : NaN;
    dyn.acc = 0;
    dyn.gpu.length = 0;
    dyn.n = 0;
    const budgetMs = Number.isFinite(gpuMid) ? refresh.ms() : undefined;
    const step = dynResStep({ scale: dyn.scale, frameMs: avg, gpuMs: gpuMid, budgetMs });
    let next = step.next;
    if (step.down) {
      dyn.upDelay = Math.min(60, dyn.upDelay * 2);
      dyn.upWait = dyn.upDelay;
    } else if (step.canUp && next < 1 && dyn.upWait <= 0) {
      next = Math.round(Math.min(1, next + 0.1) * 10) / 10;
      dyn.upWait = 2;
    } else if (step.canUp && next >= 1) {
      dyn.upDelay = 4;
    }
    // Legacy: at min res, two consecutive mean frame intervals > 26 ms → drop quality tier, reset scale to 0.8 (player frame time, not GPU)
    if (dyn.scale <= 0.6 && avg > 26) {
      dyn.floorHits += 1;
      if (dyn.floorHits >= 2 && onFloor?.(avg)) {
        dyn.floorHits = 0;
        dyn.scale = 0.8;
        dyn.settle = 2;
        dyn.upDelay = 4;
        resize();
        return;
      }
    } else {
      dyn.floorHits = 0;
    }
    if (next !== dyn.scale) {
      dyn.scale = next;
      dyn.settle = 1;
      resize();
    }
  };
  // Disable for screenshots / comparisons (?dynres=0, same as legacy)
  const noDynRes = typeof location !== 'undefined' && /[?&]dynres=0\b/.test(location.search);

  const PROBE_SIZE = 128;
  const PROBE_NEAR = 0.15;
  const PROBE_FAR = 300;
  /** Capture every building's probe (up to MAX_INTERIOR_PROBES) and pack them into one cube array. */
  const captureInterior = (list: RenderList | null): void => {
    interiorTexture?.destroy();
    interiorTexture = null;
    probeBoxes = [];
    // Unbind old probe first: capture bind groups must not reference destroyed textures
    envViews();
    const boxes = (interiorBoxes.length ? interiorBoxes : interiorBox ? [interiorBox] : []).slice(
      0,
      MAX_INTERIOR_PROBES,
    );
    if (!boxes.length || !list) return;
    const cubes = boxes.map((box) => captureProbe(box, list));
    const first = cubes[0]!;
    const packed = device.createTexture({
      label: 'interior-probes',
      size: [first.width, first.height, 6 * cubes.length],
      format: first.format,
      mipLevelCount: first.mipLevelCount,
      usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
    });
    const enc = device.createCommandEncoder();
    cubes.forEach((cube, i) => {
      for (let level = 0; level < cube.mipLevelCount; level += 1) {
        const size = Math.max(1, cube.width >> level);
        enc.copyTextureToTexture(
          { texture: cube, mipLevel: level, origin: { x: 0, y: 0, z: 0 } },
          { texture: packed, mipLevel: level, origin: { x: 0, y: 0, z: 6 * i } },
          { width: size, height: size, depthOrArrayLayers: 6 },
        );
      }
    });
    device.queue.submit([enc.finish()]);
    void device.queue.onSubmittedWorkDone().then(() => {
      for (const cube of cubes) cube.destroy();
    });
    interiorTexture = packed;
    probeBoxes = boxes;
    envViews();
  };
  const captureProbe = (box: GpuBox, list: RenderList): GPUTexture => {
    // Legacy: box center, height above floor min(2.4, height × 0.4)
    const eye: [number, number, number] = [
      (box.min[0] + box.max[0]) / 2,
      box.min[1] + Math.min(2.4, (box.max[1] - box.min[1]) * 0.4),
      (box.min[2] + box.max[2]) / 2,
    ];
    const collected = list;
    const n = PROBE_NEAR;
    const f = PROBE_FAR;
    const proj = new Float32Array([
      1,
      0,
      0,
      0,
      0,
      1,
      0,
      0,
      0,
      0,
      f / (n - f),
      -1,
      0,
      0,
      (n * f) / (n - f),
      0,
    ]);
    fitCascade(lvp0, eye, CASCADE_NEAR_HALF);
    fitCascade(lvp1, eye, CASCADE_FAR_HALF);
    farDirty = true;
    const setup: LightingSetup = {
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      sunIntensity: lighting.sunIntensity,
      envIntensity: lighting.envIntensity,
      viewmodelEnvIntensity: lighting.envIntensity,
      viewmodelInterior: false,
      capturingInterior: true,
      lvp0,
      lvp1,
      cascadeSplit: CASCADE_SPLIT,
      shadowExtent: [CASCADE_NEAR_HALF * 2, CASCADE_FAR_HALF * 2, SHADOW_DISTANCE * 2 - 1],
      time,
    };
    const raw = device.createTexture({
      size: [PROBE_SIZE, PROBE_SIZE, 6],
      format: hdrFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const depth = makeDepth(PROBE_SIZE, PROBE_SIZE);
    sceneDraw.setMirrored(true);
    try {
      CUBE_FACES.forEach(([r, u, fw], face) => {
        const dot = (a: number[], b: readonly number[]): number =>
          a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
        const view = new Float32Array([
          r[0]!,
          u[0]!,
          -fw[0]!,
          0,
          r[1]!,
          u[1]!,
          -fw[1]!,
          0,
          r[2]!,
          u[2]!,
          -fw[2]!,
          0,
          -dot(r, eye),
          -dot(u, eye),
          dot(fw, eye),
          1,
        ]);
        const vs = { view, proj, camPos: eye, height: PROBE_SIZE };
        sceneDraw.prepare(collected, vs, vs, setup);
        const enc = device.createCommandEncoder();
        if (face === 0) {
          for (const cascade of [0, 1] as const) {
            const sp = enc.beginRenderPass({
              colorAttachments: [],
              depthStencilAttachment: {
                view: shadowLayers[cascade]!,
                depthClearValue: 1,
                depthLoadOp: 'clear',
                depthStoreOp: 'store',
              },
            });
            sceneDraw.encodeShadow(sp, cascade);
            sp.end();
          }
          sceneDraw.invalidateShadowCache();
        }
        const pass = enc.beginRenderPass({
          colorAttachments: [
            {
              view: raw.createView({ dimension: '2d', baseArrayLayer: face, arrayLayerCount: 1 }),
              clearValue: { r: 0, g: 0, b: 0, a: 1 },
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
          depthStencilAttachment: {
            view: depth.createView(),
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
        });
        sky.encodeEnvFace(pass, face);
        sceneDraw.encodeWorld(pass);
        pass.end();
        device.queue.submit([enc.finish()]);
      });
    } finally {
      sceneDraw.setMirrored(false);
    }
    const prefiltered = sky.prefilter(raw);
    void device.queue.onSubmittedWorkDone().then(() => {
      raw.destroy();
      depth.destroy();
    });
    return prefiltered;
  };
  let lastSetup: LightingSetup | null = null;
  type WorldTarget = {
    color: GPUTexture;
    colorMip0: GPUTextureView;
    depth: GPUTexture;
    depthView: GPUTextureView;
  };
  type PendingReflection = {
    view: ViewSetup;
    world: Float32Array;
    projGL: Float32Array;
    objects: ReadonlySet<ResourceId>;
  };
  const worldTargets: (WorldTarget | null)[] = Array.from({ length: MAX_REFLECTIONS }, () => null);
  const pendingReflections: (PendingReflection | null)[] = Array.from(
    { length: MAX_REFLECTIONS },
    () => null,
  );
  const worldTargetOf = (slot: number, w: number, h: number): WorldTarget => {
    const old = worldTargets[slot];
    if (old && old.color.width === w && old.color.height === h) return old;
    old?.color.destroy();
    old?.depth.destroy();
    const color = device.createTexture({
      label: `render-world-${slot}`,
      size: [w, h],
      format: hdrFormat,
      mipLevelCount: Math.floor(Math.log2(Math.max(w, h))) + 1,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING,
    });
    const depth = makeDepth(w, h);
    const made: WorldTarget = {
      color,
      colorMip0: color.createView({ baseMipLevel: 0, mipLevelCount: 1 }),
      depth,
      depthView: depth.createView(),
    };
    worldTargets[slot] = made;
    return made;
  };
  const renderWorld = (
    cam: CameraData,
    objects: ReadonlySet<ResourceId>,
    width: number,
    height: number,
    slot = 0,
  ): GPUTexture | null => {
    if (!lastSetup || slot < 0 || slot >= MAX_REFLECTIONS) return null;
    const target = worldTargetOf(
      slot,
      Math.max(1, Math.round(width)),
      Math.max(1, Math.round(height)),
    );
    // Preprocess runs before frame(); caller already extracted visible objects (hides reflective surface itself).
    // Actual draw deferred until after main prepare in frame(), reusing same object data without full re-prepare
    pendingReflections[slot] = {
      view: {
        view: Float32Array.from(cam.view),
        proj: toWebGpuProjection(cam.projection),
        camPos: positionOf(cam),
        height: target.color.height,
      },
      world: Float32Array.from(cam.world),
      projGL: Float32Array.from(cam.projection),
      objects,
    };
    return target.color;
  };
  const cameraInside = (p: readonly [number, number, number]): boolean => {
    if (!interiorTexture) return false;
    const boxes = interiorBoxes.length ? interiorBoxes : interiorBox ? [interiorBox] : [];
    for (let i = 0; i < boxes.length; i += 1) {
      const b = boxes[i]!;
      if (
        p[0] > b.min[0] &&
        p[0] < b.max[0] &&
        p[2] > b.min[2] &&
        p[2] < b.max[2] &&
        p[1] < b.max[1]
      ) {
        return true;
      }
    }
    return false;
  };

  let lastFrameAt = 0;
  // Per-frame renderer CPU ms (EWMA): extract, prepare, encode and submit
  const cpu = { prepare: 0, encode: 0, acquire: 0, submit: 0 };
  // Canvas texture acquisition may wait on GPU (swapchain back-pressure); large value ⇒ GPU bound
  let acquireMs = 0;
  const canvasView = (): GPUTextureView => {
    const t = performance.now();
    const view = context.getCurrentTexture().createView();
    acquireMs = performance.now() - t;
    cpu.acquire = smooth(cpu.acquire, acquireMs);
    return view;
  };
  const smooth = (prev: number, v: number): number => (prev ? prev * 0.9 + v * 0.1 : v);
  let writes = 0;
  const queueWrite = device.queue.writeBuffer.bind(device.queue);
  // Count writeBuffer calls per frame only (performance roadmap phase 0); behavior unchanged
  device.queue.writeBuffer = ((...args: Parameters<GPUQueue['writeBuffer']>) => {
    writes += 1;
    return queueWrite(...args);
  }) as GPUQueue['writeBuffer'];
  let frameWrites = 0;
  let encodeStart = 0;
  const positionOf = (cam: CameraData): [number, number, number] => [
    cam.world[12] as number,
    cam.world[13] as number,
    cam.world[14] as number,
  ];
  const frame = (dt: number, input: FrameInput): void => {
    if (lost) return;
    time += dt;
    const now = performance.now();
    if (lastFrameAt) updateDynamicResolution((now - lastFrameAt) / 1000);
    lastFrameAt = now;
    resize();
    const { list: collected, main: mainCamera, viewmodel: viewCamera } = input;
    const t1 = performance.now();
    writes = 0;
    const camPos = positionOf(mainCamera);
    const view = Float32Array.from(mainCamera.view);
    toWebGpuProjection(mainCamera.projection, viewProj.world);
    toWebGpuProjection(viewCamera.projection, viewProj.viewmodel);
    const [sx, sy, sz] = lighting.sunDir;
    if (anchorSun[0] !== sx || anchorSun[1] !== sy || anchorSun[2] !== sz) {
      anchorSun[0] = sx;
      anchorSun[1] = sy;
      anchorSun[2] = sz;
      anchored[0] = false;
      anchored[1] = false;
    }
    fitAnchored(0, lvp0, camPos);
    shadowTick += 1;
    const drawFar = farDirty || shadowTick % 2 === 0;
    if (drawFar) {
      fitAnchored(1, lvp1, camPos);
      farDirty = false;
    }
    const setup: LightingSetup = {
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      sunIntensity: lighting.sunIntensity,
      envIntensity: lighting.envIntensity,
      // Legacy: indoors viewmodel uses interior probe, intensity × envIntensityIndoors / envIntensityOutdoors, then × viewFill
      viewmodelEnvIntensity:
        (cameraInside(camPos) ? ENV_INTENSITY_INDOORS : lighting.envIntensity) * lighting.viewFill,
      viewmodelInterior: cameraInside(camPos),
      lvp0,
      lvp1,
      cascadeSplit: CASCADE_SPLIT,
      shadowExtent: [CASCADE_NEAR_HALF * 2, CASCADE_FAR_HALF * 2, SHADOW_DISTANCE * 2 - 1],
      time,
    };
    lastSetup = setup;
    sceneDraw.prepare(
      collected,
      { view, proj: viewProj.world, camPos, height: renderSize[1] },
      { view, proj: viewProj.viewmodel, camPos, height: renderSize[1] },
      setup,
      pendingReflections.map((r) => r?.view ?? null),
    );
    encodeStart = performance.now();
    cpu.prepare = smooth(cpu.prepare, encodeStart - t1);

    const enc = device.createCommandEncoder();
    gpuTimer.begin();
    for (const cascade of [0, 1] as const) {
      if ((cascade === 1 && !drawFar) || skipPasses.has('shadow')) continue;
      const lvp = cascade === 0 ? lvp0 : lvp1;
      let staticRebaked = false;
      if (!sceneDraw.shadowStaticMatches(cascade, lvp)) {
        const staticPass = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: {
            view: staticShadowLayers[cascade]!,
            depthClearValue: 1,
            depthLoadOp: 'clear',
            depthStoreOp: 'store',
          },
          ...gpuTimer.pass('shadow'),
        });
        sceneDraw.encodeShadow(staticPass, cascade, 'static');
        staticPass.end();
        sceneDraw.markShadowStaticBaked(cascade, lvp);
        staticRebaked = true;
        shadowBakes[cascade] += 1;
      }
      const hasDyn = sceneDraw.hasDynamicShadow(cascade);
      // 静态未变、且本帧与上一帧都没有动态投影体时，shadowMap 与 staticShadowMap 已完全一致，跳过 16 MB 贴图拷贝
      if (staticRebaked || hasDyn || shadowHadDynamic[cascade] || shadowNeedsCopy[cascade]) {
        enc.copyTextureToTexture(
          { texture: staticShadowMap, origin: { x: 0, y: 0, z: cascade } },
          { texture: shadowMap, origin: { x: 0, y: 0, z: cascade } },
          { width: SHADOW_SIZE, height: SHADOW_SIZE, depthOrArrayLayers: 1 },
        );
        shadowNeedsCopy[cascade] = false;
      }
      if (hasDyn) {
        const dynPass = enc.beginRenderPass({
          colorAttachments: [],
          depthStencilAttachment: {
            view: shadowLayers[cascade]!,
            depthLoadOp: 'load',
            depthStoreOp: 'store',
          },
          ...gpuTimer.pass('shadow'),
        });
        sceneDraw.encodeShadow(dynPass, cascade, 'dynamic');
        dynPass.end();
      }
      shadowHadDynamic[cascade] = hasDyn;
    }
    sky.setTime(time);
    for (let slot = 0; slot < MAX_REFLECTIONS; slot += 1) {
      const refl = pendingReflections[slot];
      const target = worldTargets[slot];
      pendingReflections[slot] = null;
      if (!refl || !target || skipPasses.has('reflection')) continue;
      // 平面反射：每个槽位使用独立天空 uniform 槽（slot + 1）并在同一命令编码器里补齐 mip，整帧只提交一次
      const skySlot: 1 | 2 = slot === 0 ? 1 : 2;
      sky.update(refl.world, refl.projGL, skySlot);
      const rp = enc.beginRenderPass({
        colorAttachments: [
          {
            view: target.colorMip0,
            clearValue: { r: 0, g: 0, b: 0, a: 1 },
            loadOp: 'clear',
            storeOp: 'store',
          },
        ],
        depthStencilAttachment: {
          view: target.depthView,
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
        ...gpuTimer.pass('reflection'),
      });
      sceneDraw.setSampleCount(1);
      sceneDraw.encodeWorld(rp, refl.objects, slot, () => sky.encode(rp, skySlot, 1));
      rp.end();
      textures.generateMips(target.color, enc);
    }
    sky.update(mainCamera.world, mainCamera.projection, 0);
    const ms = views.ms;
    // No viewmodel draws (title / cutscene / results): world pass does MSAA resolve directly —
    // empty viewmodel pass on Apple Metal may skip resolveTarget and leave frame black (depth fog only).
    const hasViewmodel = !skipPasses.has('viewmodel') && collected.draws.some((d) => d.viewmodel);
    const world = enc.beginRenderPass({
      colorAttachments: [
        {
          view: ms ? ms.color : views.color,
          ...(ms && !hasViewmodel ? { resolveTarget: views.color } : {}),
          clearValue: { r: 0, g: 0, b: 0, a: 1 },
          loadOp: 'clear',
          storeOp: ms && !hasViewmodel ? 'discard' : 'store',
        },
      ],
      depthStencilAttachment: {
        view: ms ? ms.depth : views.depth,
        depthClearValue: 1,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
      ...gpuTimer.pass('world'),
    });
    sceneDraw.setSampleCount(SAMPLES);
    const drawSky = !skipPasses.has('sky');
    if (!skipPasses.has('world')) {
      // 天空在不透明几何之后、半透明之前画（depthCompare: less-equal），走 Early-Z 省掉被遮挡像素的云层采样
      sceneDraw.encodeWorld(
        world,
        undefined,
        0,
        drawSky ? () => sky.encode(world, 0, SAMPLES) : undefined,
      );
    } else if (drawSky) {
      sky.encode(world, 0, SAMPLES);
    }
    world.end();
    if (hasViewmodel) {
      const vm = enc.beginRenderPass({
        colorAttachments: [
          ms
            ? { view: ms.color, resolveTarget: views.color, loadOp: 'load', storeOp: 'discard' }
            : { view: views.color, loadOp: 'load', storeOp: 'store' },
        ],
        depthStencilAttachment: {
          view: ms ? ms.vmDepth : views.viewmodelDepth,
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
        ...gpuTimer.pass('viewmodel'),
      });
      sceneDraw.encodeViewmodel(vm);
      vm.end();
    } else {
      // Without viewmodel still clear single-sample viewmodelDepth to 1 to avoid stale gun depth on title/results.
      const vmClear = enc.beginRenderPass({
        colorAttachments: [],
        depthStencilAttachment: {
          view: views.viewmodelDepth,
          depthClearValue: 1,
          depthLoadOp: 'clear',
          depthStoreOp: 'store',
        },
      });
      vmClear.end();
    }
    if (ms) {
      resolveDepth(enc, ms.resolveWorld, views.depth);
      if (hasViewmodel) resolveDepth(enc, ms.resolveVm, views.viewmodelDepth);
    }
    sceneDraw.setSampleCount(1);

    post.encode(enc, {
      color: views.color,
      depth: views.depth,
      viewmodelDepth: views.viewmodelDepth,
      shadow: shadowArrayView,
      shadowMatrix: lvp1,
      camera: {
        near: mainCamera.near,
        far: mainCamera.far,
        projection: mainCamera.projection,
        world: mainCamera.world,
        view: mainCamera.view,
      },
      sunDir: lighting.sunDir,
      sunColor: lighting.sunColor,
      sunIntensity: lighting.sunIntensity,
      horizon: lighting.horizon,
      horizonAway: lighting.horizonAway,
      fog: lighting.fog,
      interiorBox,
      interiorBoxes,
      lights: input.list.lights,
      volSteps: qualityOpts.volSteps,
      motionBlur: qualityOpts.motionBlur,
      bloom: qualityOpts.bloom,
      planarOn: qualityOpts.planarOn,
      state: postState,
      time,
      dt,
      thunder,
      target: canvasView(),
    });
    gpuTimer.end(enc);
    const submitStart = performance.now();
    device.queue.submit([enc.finish()]);
    gpuTimer.afterSubmit();
    const end = performance.now();
    cpu.submit = smooth(cpu.submit, end - submitStart);
    cpu.encode = smooth(cpu.encode, submitStart - encodeStart - acquireMs);
    frameWrites = writes;
  };

  const status: GpuRestoreStatus = {
    backend: 'webgpu',
    adapterInfo,
    threeRuntime: false,
    webglRuntime: false,
    pendingModules: PENDING_RESTORE,
  };

  const baker = createBaker(device, textures);

  return {
    kind: 'webgpu',
    device,
    canvas,
    status,
    setLighting: (next) => {
      lighting = next;
      applySky();
    },
    setSkyNoise: (rgba, size) => {
      sky.setNoise(rgba, size);
      post.setNoise(rgba, size);
      applySky();
    },
    renderWorld,
    updateResources: (updates) => sceneDraw.applyUpdates(updates),
    setInteriorBox: (box, list) => {
      interiorBox = box;
      interiorBoxes = box ? [box] : [];
      shadowNeedsCopy[0] = true;
      shadowNeedsCopy[1] = true;
      captureInterior(list);
    },
    setInteriorBoxes: (boxes, list) => {
      interiorBoxes = boxes;
      interiorBox = boxes[0] ?? null;
      shadowNeedsCopy[0] = true;
      shadowNeedsCopy[1] = true;
      captureInterior(list);
    },
    setQualityOptions: (opts) => {
      qualityOpts = {
        volSteps: opts.volSteps ?? qualityOpts.volSteps,
        motionBlur: opts.motionBlur ?? qualityOpts.motionBlur,
        bloom: opts.bloom ?? qualityOpts.bloom,
        planarOn: opts.planarOn ?? qualityOpts.planarOn,
      };
    },
    setSkyFlash: (intensity, dir) => {
      thunder = intensity;
      sky.setFlash(intensity, dir);
    },
    textures,
    baker,
    postState,
    resize,
    renderSize: () => renderSize,
    postTone: () => post.toneInfo(),
    onQualityFloor: (handler) => {
      onFloor = handler;
    },
    onDeviceLost: (handler) => {
      onLost = handler;
    },
    setSkip: (names) => {
      skipPasses.clear();
      names.forEach((n) => skipPasses.add(n));
    },
    setMsaa: (n) => {
      const next = n >= 4 ? 4 : 1;
      if (next === SAMPLES) return;
      SAMPLES = next;
      targetsDirty = true;
      resize();
    },
    frame,
    stats: () => {
      const s = sceneDraw.stats();
      return {
        backend: 'webgpu',
        // Top-level so `render.stats()` spreads it and boot's bench panel can
        // read `stats().adapterInfo` without digging into `status` / `restore`.
        adapterInfo,
        calls: s.draws,
        allDraws: s.allDraws,
        commands: s.commands,
        pipelineChanges: s.pipelineChanges,
        bundleHit: s.bundleHit,
        bundleDraws: s.bundleDraws,
        shadowCacheHits: s.shadowCacheHits,
        shadowBakes: [shadowBakes[0], shadowBakes[1]],
        writeBuffers: frameWrites,
        cpuMs: {
          prepare: +cpu.prepare.toFixed(2),
          encode: +cpu.encode.toFixed(2),
          acquire: +cpu.acquire.toFixed(2),
          submit: +cpu.submit.toFixed(2),
        },
        tris: s.tris,
        meshes: s.items,
        pointLights: s.lights,
        geometryMB: +(s.geometryBytes / 1048576).toFixed(1),
        skipped: s.skipped,
        custom: s.custom,
        renderScale: +(renderSize[0] / canvas.width).toFixed(2),
        gpuMs: gpuTimer.stats(),
        frameBudgetMs: refresh.ms() ?? null,
        ...(shaderCheck ? { shaderCheck } : {}),
        renderSize,
        cascades: CASCADE_COUNT,
        environment: envTexture ? 'sky' : 'none',
        interiorProbe: interiorTexture !== null,
        tone: post.toneInfo(),
      };
    },
    dispose: (): void => {
      disposed = true;
      device.queue.writeBuffer = queueWrite;
      setAnimationLoop(null);
      sceneDraw.dispose();
      baker.dispose();
      sky.dispose();
      post.dispose();
      gpuTimer.dispose();
      envTexture?.destroy();
      interiorTexture?.destroy();
      worldTargets.forEach((t) => {
        t?.color.destroy();
        t?.depth.destroy();
      });
      depthTex.destroy();
      viewmodelDepth.destroy();
      colorTarget.destroy();
      Object.values(msaa ?? {}).forEach((t) => t.destroy());
      shadowMap.destroy();
      staticShadowMap.destroy();
      device.destroy();
    },
    renderer: {
      domElement: canvas,
      getDrawingBufferSize: <T extends { set: (w: number, h: number) => T }>(out: T) =>
        out.set(canvas.width, canvas.height),
      setAnimationLoop,
    },
  };
};

export { isWebGpuAvailable, WebGpuUnavailableError };

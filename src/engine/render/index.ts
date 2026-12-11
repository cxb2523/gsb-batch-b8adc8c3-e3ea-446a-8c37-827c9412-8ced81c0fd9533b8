/**
 * Cordon render entry — **WebGPU only**.
 *
 * No WebGL / Three.js runtime. The scene graph built by the game modules is drawn by `gpu/`.
 */

import type { GameContext } from '../context';
import {
  createGpuRenderer,
  isWebGpuAvailable,
  WebGpuUnavailableError,
  type GpuRenderer,
} from '../gpu';
import { probeGraphicsBackend } from './backend';
import { log } from '../core/log';
import { MAX_REFLECTIONS } from '../gpu/scene-draw';
import {
  makeBlueNoiseTexture,
  playerDims,
  qualityPresets,
  skyPalette,
  sunConfig,
} from '../core/prelude';
import { GameEvents } from '../core/events';
import { collectVisibleOwners, extractScene } from './extract';
import { createResourceTable } from './resources';
import { createLightPool } from './light-pool';
import type { CameraData, ResourceId } from '../gpu/render-list';
import { resolveLevelDef } from '../world/levels';
import { runVariations } from '../core/run-variations';
import type { LevelLightingDef, Vec3Tuple } from '../world/levels/types';
import {
  Color,
  PerspectiveCamera,
  PointLight,
  RepeatWrapping,
  SRGBColorSpace,
  Texture,
  Vector2,
  Vector3,
} from '../three/binds';

/** Legacy WebGL camera params (959ba11^ legacy-webgl-render.ts:188-193). */
const MAIN_NEAR = 0.08;
const MAIN_FAR = 900;
const VIEW_NEAR = 0.01;
const VIEW_FAR = 10;
/** Legacy sky IBL strength (render/post.ts envIntensityOutdoors) and viewmodel fill (api.viewFill default). */
const ENV_INTENSITY_OUTDOORS = 2.4;
const VIEW_FILL = 1.35;
/** At full overcast (=1): how much sun, skylight, and horizon glow are cut; sun color lerps toward neutral gray (tuned from captures). */
const OVERCAST_SUN_CUT = 0.9;
const OVERCAST_ENV_CUT = 0.35;
const OVERCAST_GLOW_CUT = 0.65;
const OVERCAST_SUN_GREY = 0.7;
const OVERCAST_SUN_COLOR = new Color(0.82, 0.86, 0.9);

type RenderApi = {
  kind: 'webgpu';
  gpu: GpuRenderer;
  renderer: GpuRenderer['renderer'];
  scene: SceneRoot;
  camera: PerspectiveCamera;
  viewCamera: PerspectiveCamera;
  sun: { position: Vector3; target: { position: Vector3 }; castShadow: boolean };
  sunDir: Vector3;
  post: {
    damage: number;
    lowHealth: number;
    ads: number;
    flash: number;
    fade: number;
    saturation: number;
  };
  exposure: number;
  resolution: Vector2;
  interiorEnv: null;
  /** Ephemeral point lights (light-pool.ts): weapon, fx, enemies use for muzzle and explosion flashes. */
  lightPool: ReturnType<typeof createLightPool>;
  /** Procedural surface bake: returns GPU-registered shim textures (materials/index.ts). */
  bakeSurface: (req: BakeSurfaceRequest) => { albedo: Texture; orm: Texture; normal: Texture };
  /** Frees textures bakeSurface returned (their GPU textures are destroyed); materials call it after a rebake. */
  releaseBake: (textures: readonly Texture[]) => void;
  onLevelReady: () => void;
  /** Called before the main frame (legacy addPrePass: planar reflections update reflection maps here). */
  addPrePass: (pass: PrePass) => void;
  /** Render world with cam into target (legacy renderWorld); GPU texture registered on target.texture. slot: reflection slot 0 or 1. */
  renderWorld: (
    cam: PerspectiveCamera,
    target: { width: number; height: number; texture: Texture },
    slot?: number,
  ) => void;
  resize: () => void;
  frame: (dt: number) => void;
  stats: () => Record<string, unknown>;
  setQuality: (quality?: { msaa?: number; name?: string }) => void;
  dispose: () => void;
};

/** Game modules add roots here; each frame extract builds RenderList for the renderer (render/extract.ts). */
type SceneRoot = {
  add: (...objs: unknown[]) => void;
  remove: (...objs: unknown[]) => void;
  children: unknown[];
  background: unknown;
  environment: unknown;
  environmentIntensity: number;
  traverse: (fn: (obj: unknown) => void) => void;
};

type PrePass = (
  renderer: GpuRenderer['renderer'],
  scene: SceneRoot,
  camera: PerspectiveCamera,
) => void;

/** Camera object → renderer camera data (call updateMatrixWorld first). */
const cameraData = (cam: PerspectiveCamera): CameraData => ({
  world: cam.matrixWorld.elements,
  view: cam.matrixWorldInverse.elements,
  projection: cam.projectionMatrix.elements,
  near: cam.near,
  far: cam.far,
});

export type BakeSurfaceRequest = {
  surface: string;
  p: readonly number[];
  seed: number;
  size: number;
  bump: number;
  tile: readonly [number, number];
};

/**
 * Write level lighting into sunConfig / skyPalette (in place). Particles, backdrop, viewmodel modules
 * are created later and read the same globals. One level per page load (map change reloads); no restore needed.
 */
const applyLevelLighting = (lighting: LevelLightingDef | undefined): void => {
  if (!lighting) {
    return;
  }
  const set = (color: typeof sunConfig.color, value: Vec3Tuple | undefined): void => {
    if (value) {
      color.setRGB(value[0], value[1], value[2]);
    }
  };
  if (lighting.sunDir) {
    sunConfig.dir.set(...lighting.sunDir).normalize();
  }
  set(sunConfig.color, lighting.sunColor);
  if (lighting.sunIntensity !== undefined) {
    sunConfig.intensity = lighting.sunIntensity;
  }
  set(skyPalette.zenith, lighting.zenith);
  set(skyPalette.horizon, lighting.horizon);
  set(skyPalette.horizonAway, lighting.horizonAway);
  set(skyPalette.fog, lighting.fog);
};

async function createRender(raw: GameContext): Promise<RenderApi> {
  const params = raw.params ?? {};
  const levelLighting = resolveLevelDef(params).lighting;
  applyLevelLighting(levelLighting);
  // Run weather: overcast blocks most direct sun and dims skylight (sky itself changes in gpu/sky.ts)
  const { cloudCover, overcast } = runVariations.mood;
  sunConfig.intensity *= 1 - OVERCAST_SUN_CUT * overcast;
  // Cloudy light loses sunset warmth: pull toward neutral gray
  sunConfig.color.lerp(OVERCAST_SUN_COLOR, OVERCAST_SUN_GREY * overcast);
  // Horizon glow feeds volumetric backlight (gpu/wgsl/post/vol.wgsl): dim together when overcast
  skyPalette.horizon.multiplyScalar(1 - OVERCAST_GLOW_CUT * overcast);
  const canvas = document.getElementById('view');
  if (!(canvas instanceof HTMLCanvasElement)) {
    throw new WebGpuUnavailableError('Missing #view canvas for WebGPU renderer');
  }
  if (!isWebGpuAvailable()) {
    throw new WebGpuUnavailableError(
      'WebGPU is required. Cordon has no WebGL2 / Three.js runtime graphics path.',
    );
  }

  const report = await probeGraphicsBackend({
    params: params as Record<string, string | undefined>,
  });
  log.info(
    `[render] backend=webgpu (only) adapter=${report.webgpu.adapter ? 'yes' : 'no'} migration=${report.migration}; open=${report.openBlockers}`,
  );

  const gpu = await createGpuRenderer(canvas);
  const children: unknown[] = [];
  const scene: SceneRoot = {
    children,
    background: null,
    environment: null,
    environmentIntensity: 1,
    add: (...objs) => {
      for (const o of objs) if (!children.includes(o)) children.push(o);
    },
    remove: (...objs) => {
      for (const o of objs) {
        const i = children.indexOf(o);
        if (i >= 0) children.splice(i, 1);
      }
    },
    traverse: (fn) => {
      const visit = (o: unknown): void => {
        fn(o);
        for (const c of (o as { children?: unknown[] }).children ?? []) visit(c);
      };
      children.forEach(visit);
    },
  };
  // Extract CPU ms (EMA → __stats().cpuMs.extract)
  let extractMs = 0;
  const aspect = canvas.width / Math.max(1, canvas.height);
  const camera = new PerspectiveCamera(playerDims.fov, aspect, MAIN_NEAR, MAIN_FAR);
  camera.rotation.order = 'YXZ';
  // Viewmodel (arms/gun): own fov and clip planes; view matrix follows main camera
  const viewCamera = new PerspectiveCamera(playerDims.viewFov, aspect, VIEW_NEAR, VIEW_FAR);
  const syncQualityToGpu = (
    q:
      | {
          msaa?: number;
          volSteps?: number;
          motionBlur?: boolean;
          bloom?: boolean;
          planar?: number;
        }
      | undefined,
  ): void => {
    gpu.setMsaa(q?.msaa ?? 4);
    gpu.setQualityOptions({
      volSteps: q?.volSteps ?? 24,
      motionBlur: q?.motionBlur ?? true,
      bloom: q?.bloom ?? true,
      planarOn: (q?.planar ?? 0) > 0,
    });
  };
  // 质量档的 MSAA 与后处理档位（high / ultra 4×，low 关）
  syncQualityToGpu(raw.quality);
  let qualityName = (raw.quality as { name?: string } | undefined)?.name;
  // Legacy auto downshift: ultra → high → medium → low, emit quality:auto
  const dropTo: Record<string, keyof typeof qualityPresets> = {
    ultra: 'high',
    high: 'medium',
    medium: 'low',
  };
  gpu.onQualityFloor((avgMs: number): boolean => {
    const name = qualityName ? dropTo[qualityName] : undefined;
    const preset = name ? qualityPresets[name] : undefined;
    if (!name || !preset) return false;
    console.info(
      `[render] frame time ${avgMs.toFixed(0)} ms at minimum scale: dropping quality to ${String(name)}`,
    );
    api.setQuality({ ...preset });
    raw.events?.emit?.(GameEvents.QualityAuto, { name });
    return true;
  });
  const rgb = (c: { r: number; g: number; b: number }): [number, number, number] => [c.r, c.g, c.b];
  const noise = makeBlueNoiseTexture().image as { data: Uint8Array; width: number };
  gpu.setSkyNoise(noise.data, noise.width);
  const flashDir = new Vector3(-0.5, 0.5, -0.7).normalize();
  gpu.setLighting({
    sunDir: [sunConfig.dir.x, sunConfig.dir.y, sunConfig.dir.z],
    sunColor: rgb(sunConfig.color),
    sunIntensity: sunConfig.intensity,
    zenith: rgb(skyPalette.zenith),
    horizon: rgb(skyPalette.horizon),
    horizonAway: rgb(skyPalette.horizonAway),
    fog: rgb(skyPalette.fog),
    flashDir: [flashDir.x, flashDir.y, flashDir.z],
    envIntensity:
      (levelLighting?.envIntensity ?? ENV_INTENSITY_OUTDOORS) * (1 - OVERCAST_ENV_CUT * overcast),
    viewFill: levelLighting?.viewFill ?? VIEW_FILL,
    skyWeather: [cloudCover, overcast, levelLighting?.skyWarmth ?? 1],
    skyTint: levelLighting?.skyTint ?? [1, 1, 1],
  });
  // Six pool point lights for muzzle/explosion flashes (pre-migration had them; WebGPU port missed). Added before level
  // so when >16 point lights exist, these stay first and are not displaced by level lights
  const poolLights: PointLight[] = [];
  for (let i = 0; i < 6; i += 1) {
    const light = new PointLight(0xffffff, 0, 12, 2);
    poolLights.push(light);
    scene.add(light);
  }
  const lightPool = createLightPool(poolLights);
  // Legacy thunder: sheet flashes in sky clouds (render/index.ts thunder, 345d959)
  const thunder = { t: 99, power: 0, value: 0 };
  raw.events?.on?.(GameEvents.Thunder, (payload: unknown): void => {
    const ev = payload as { intensity?: number } | undefined;
    thunder.t = 0;
    thunder.power = Math.min(1, ev?.intensity || 0.6);
    const angle = Math.PI * (0.55 + Math.random() * 0.9);
    const d = new Vector3(
      Math.cos(angle),
      0.35 + Math.random() * 0.3,
      Math.sin(angle) * (Math.random() < 0.5 ? -1 : 1),
    ).normalize();
    gpu.setSkyFlash(0, [d.x, d.y, d.z]);
  });
  const sun = {
    position: new Vector3(40, 60, 20),
    target: { position: new Vector3(0, 0, 0) },
    castShadow: false,
  };

  let lastCanvas: [number, number] = [0, 0];
  const prePasses: PrePass[] = [];
  let prePassFailed = false;
  const resources = createResourceTable();
  const registered = new WeakMap<object, GPUTexture>();
  const reflOwners = Array.from({ length: MAX_REFLECTIONS }, () => new Set<ResourceId>());
  /** GPU textures behind the shim textures bakeSurface hands out, so releaseBake can destroy them. */
  const bakedGpu = new WeakMap<Texture, GPUTexture>();
  const releaseQueue: Texture[] = [];
  const api: RenderApi = {
    kind: 'webgpu',
    lightPool,
    gpu,
    renderer: gpu.renderer,
    scene,
    camera,
    viewCamera,
    sun,
    sunDir: sunConfig.dir.clone(),
    post: gpu.postState,
    exposure: levelLighting?.exposure ?? gpu.postState.exposure,
    resolution: new Vector2(canvas.width, canvas.height),
    interiorEnv: null,
    bakeSurface: (req) => {
      const baked = gpu.baker.bake(req);
      const wrap = (gpuTex: GPUTexture, srgb: boolean): Texture => {
        const t = new Texture();
        t.wrapS = RepeatWrapping;
        t.wrapT = RepeatWrapping;
        t.anisotropy = 8;
        t.repeat.set(1 / req.tile[0], 1 / req.tile[1]);
        if (srgb) t.colorSpace = SRGBColorSpace;
        gpu.textures.register(resources.id(t), gpuTex);
        bakedGpu.set(t, gpuTex);
        return t;
      };
      return {
        albedo: wrap(baked.albedo, true),
        orm: wrap(baked.orm, false),
        normal: wrap(baked.normal, false),
      };
    },
    releaseBake: (textures) => {
      // Freed at the start of the next frame: a rebake can run inside a frame (the automatic quality drop) whose list
      // was already extracted with these textures
      releaseQueue.push(...textures);
    },
    onLevelReady: (): void => {
      const rawBoxes =
        (raw.level as { interiorBoxes?: { min: Vector3; max: Vector3 }[] } | undefined)
          ?.interiorBoxes ?? [];
      const boxes = rawBoxes.map((b) => ({
        min: [b.min.x, b.min.y, b.min.z] as readonly [number, number, number],
        max: [b.max.x, b.max.y, b.max.z] as readonly [number, number, number],
      }));
      try {
        const list = boxes.length > 0 ? extractScene(children, resources) : null;
        gpu.updateResources(resources.take());
        gpu.setInteriorBoxes(boxes, list);
      } catch (err: unknown) {
        log.error(
          `[render] interior probe failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
      const pending = gpu.status.pendingModules;
      log.info(
        `[render] WebGPU scene graph${pending.length ? `; pending: ${pending.join('; ')}` : ''}`,
      );
    },
    resize: (): void => {
      gpu.resize();
      // Internal render size (legacy set resolution to HDR target size; planar reflections size from this)
      const [rw, rh] = gpu.renderSize();
      api.resolution.set(rw, rh);
      lastCanvas = [canvas.width, canvas.height];
      camera.aspect = canvas.width / Math.max(1, canvas.height);
      camera.updateProjectionMatrix();
      viewCamera.aspect = camera.aspect;
      viewCamera.updateProjectionMatrix();
    },
    addPrePass: (pass): void => {
      prePasses.push(pass);
    },
    renderWorld: (cam, target, slot = 0): void => {
      if (slot < 0 || slot >= MAX_REFLECTIONS) {
        log.warn(`[render] reflection slot ${slot} out of range (0–${MAX_REFLECTIONS - 1})`);
        return;
      }
      // Owners visible for reflection this frame (pre-pass hid the mirror surface itself)
      cam.updateMatrixWorld();
      const owners = collectVisibleOwners(children, resources, reflOwners[slot]!);
      const tex = gpu.renderWorld(cameraData(cam), owners, target.width, target.height, slot);
      if (tex && registered.get(target.texture) !== tex) {
        gpu.textures.register(resources.id(target.texture), tex);
        registered.set(target.texture, tex);
      }
    },
    frame: (dt: number): void => {
      if (releaseQueue.length) {
        for (const t of releaseQueue.splice(0)) {
          const gpuTex = bakedGpu.get(t);
          if (!gpuTex) continue;
          gpu.textures.drop(resources.id(t));
          gpuTex.destroy();
          bakedGpu.delete(t);
        }
      }
      // Keep camera aspect in sync on window/fullscreen change (HUD resize listener does not call api.resize)
      gpu.resize();
      const [rw, rh] = gpu.renderSize();
      if (
        canvas.width !== lastCanvas[0] ||
        canvas.height !== lastCanvas[1] ||
        rw !== api.resolution.x ||
        rh !== api.resolution.y
      ) {
        api.resize();
      }
      camera.updateMatrixWorld();
      for (const pass of prePasses) {
        try {
          pass(gpu.renderer, scene, camera);
        } catch (err: unknown) {
          if (!prePassFailed)
            log.error(
              `[render] pre-pass threw: ${err instanceof Error ? err.message : String(err)}`,
            );
          prePassFailed = true;
        }
      }
      gpu.postState.exposure = api.exposure;
      gpu.postState.ads = api.post.ads;
      gpu.postState.damage = api.post.damage;
      gpu.postState.flash = api.post.flash;
      gpu.postState.fade = api.post.fade;
      gpu.postState.lowHealth = api.post.lowHealth;
      gpu.postState.saturation = api.post.saturation;
      thunder.t += dt;
      thunder.value =
        thunder.t < 0.9
          ? thunder.power *
            Math.exp(-thunder.t * 5) *
            (0.55 + 0.45 * Math.sin(thunder.t * 47) * Math.sin(thunder.t * 13 + 1)) *
            0.35
          : 0;
      gpu.setSkyFlash(Math.max(0, thunder.value));
      const t0 = performance.now();
      const list = extractScene([...children, camera], resources);
      const t = performance.now() - t0;
      extractMs = extractMs ? extractMs * 0.9 + t * 0.1 : t;
      gpu.updateResources(resources.take());
      gpu.frame(dt, { list, main: cameraData(camera), viewmodel: cameraData(viewCamera) });
      // Decay lights after the frame: fresh flashes render at least one frame at peak
      lightPool.update(dt);
    },
    stats: () => {
      const s = gpu.stats();
      return {
        ...s,
        cpuMs: { extract: +extractMs.toFixed(2), ...(s['cpuMs'] as Record<string, number>) },
        geos: 0,
        tex: 0,
        programs: 2,
        restore: gpu.status,
      };
    },
    setQuality: (quality?: {
      msaa?: number;
      name?: string;
      volSteps?: number;
      motionBlur?: boolean;
      bloom?: boolean;
      planar?: number;
    }): void => {
      // 同旧版 ctx.quality = quality：HUD 调了这里就不再自己写，雨、反射、贴图档都读 ctx.quality
      if (quality) (raw as { quality?: unknown }).quality = { ...quality };
      // Bakes follow the preset's texture size (only the sets whose size changes are rebaked)
      const tex = (quality as { tex?: number } | undefined)?.tex;
      if (tex)
        (raw as { mats?: { setTexSize?: (size: number) => number } }).mats?.setTexSize?.(tex);
      qualityName = quality?.name ?? qualityName;
      syncQualityToGpu(
        (quality ?? raw.quality) as
          | {
              msaa?: number;
              volSteps?: number;
              motionBlur?: boolean;
              bloom?: boolean;
              planar?: number;
            }
          | undefined,
      );
      api.resize();
    },
    dispose: (): void => {
      gpu.dispose();
    },
  };

  api.resize();
  return api;
}

const renderModule = {};
export { createRender, renderModule };

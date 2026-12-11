/**
 * Graphics backend probe + WebGPU migration inventory for Cordon.
 *
 * **Destination: WebGPU-only.** Production requires `navigator.gpu` — no WebGL2
 * fallback. The `three` package is removed; leftover imports resolve to
 * `src/engine/three/shim.ts`. Phases A–E closed core restore; phase F adds
 * detail atlases, 2-cascade CSM, and true enemy skin buffers
 * (`phase-6-webgpu-polish`).
 */

export type GraphicsBackendKind = 'webgpu' | 'webgl2' | 'webgl' | 'none';

export type WebGpuBlockerStatus = 'open' | 'tsl-reference' | 'partial' | 'done' | 'quarantined';

export type WebGpuBlockerPhase = 'P0' | 'P1' | 'P2';

export type WebGpuBlocker = {
  readonly id: string;
  readonly path: string;
  readonly apis: readonly string[];
  readonly phase: WebGpuBlockerPhase;
  readonly status: WebGpuBlockerStatus;
  readonly notes: string;
};

/**
 * Authoritative migration checklist.
 * `quarantined` = WebGL/Three path exists on disk but is not on the boot runtime.
 */
export const WEBGPU_BLOCKER_INVENTORY: readonly WebGpuBlocker[] = [
  {
    id: 'materials-proc',
    path: 'gpu/scene-shaders.ts fs_pbr, gpu/baker.ts',
    apis: [
      'MeshStandardMaterial GGX',
      'vertex colours',
      'texture maps',
      'procedural bake',
      'decal patch',
    ],
    phase: 'P0',
    status: 'done',
    notes:
      'Scene-graph PBR (M0); WGSL procedural bake, texture maps and the material patch (M1, render/WEBGPU.md).',
  },
  {
    id: 'post-stack',
    path: 'gpu/post.ts + gpu/post-shaders.ts',
    apis: [
      'SSAO',
      'volumetrics',
      'motion blur',
      'dual-filter bloom',
      'streak',
      'auto-exposure',
      'flare',
      'ACES/AgX grade',
      'FXAA',
    ],
    phase: 'P0',
    status: 'done',
    notes: 'render/post.ts chain ported pass by pass (M4).',
  },
  {
    id: 'prelude-helpers',
    path: 'core/prelude.ts',
    apis: ['ShaderMaterial', 'GLSL shadow chunks'],
    phase: 'P0',
    status: 'quarantined',
    notes:
      'GLSL sky / PCSS / env helpers; their WGSL ports are gpu/sky-shaders.ts and gpu/scene-shaders.ts (M2).',
  },
  {
    id: 'backdrop',
    path: 'world/backdrop.ts + gpu/scene-draw.ts',
    apis: ['full backdrop build drawn from the scene graph'],
    phase: 'P1',
    status: 'done',
    notes:
      'Crane / ship / skyline drawn (M0); sky dome (M2); sea, rain, seabirds, lamps (M3, gpu/custom-specs.ts).',
  },
  {
    id: 'ground',
    path: 'world/ground.ts + gpu/scene-draw.ts',
    apis: ['full ground build drawn from the scene graph', 'cascaded shadows'],
    phase: 'P1',
    status: 'done',
    notes: 'Wet apron shader + planar reflection pre-pass (M3, gpu/water-specs.ts).',
  },
  {
    id: 'level-kit',
    path: 'world/level.ts + render/extract.ts',
    apis: ['full createLevel build', 'instanced + merged meshes'],
    phase: 'P1',
    status: 'done',
    notes: 'The legacy level build is drawn as-is (M0).',
  },
  {
    id: 'viewmodel',
    path: 'gpu/renderer.ts encodeViewmodel',
    apis: ['layer-1 viewmodel pass, own projection + depth'],
    phase: 'P2',
    status: 'done',
    notes:
      'rifle viewmodel (M0); red-dot optic, muzzle flash and the rifleDetail surface patch (M5).',
  },
  {
    id: 'enemies-telegraph',
    path: 'gpu/scene-shaders.ts vs_skinned + fs_telegraph',
    apis: ['three-style bone palette skinning', 'WGSL additive telegraph cones'],
    phase: 'P2',
    status: 'done',
    notes: 'Legacy enemy rigs skinned on GPU; telegraph ported from telegraph-cone.ts.',
  },
  {
    id: 'shadow-map',
    path: 'gpu/renderer 2-cascade CSM',
    apis: ['depth32float array', 'near/far cascades', 'PCSS', 'alpha-cutout casters'],
    phase: 'P1',
    status: 'done',
    notes:
      'Two-cascade directional CSM with distance blend; PCSS ported from patchShadowMapShader (M2).',
  },
  {
    id: 'legacy-webgl',
    path: 'render/legacy-webgl-render.ts',
    apis: ['WebGLRenderer'],
    phase: 'P0',
    status: 'done',
    notes: 'Deleted in phase C — no WebGL product path.',
  },
] as const;

/** Flat strings kept for older callers / log lines. */
export const WEBGPU_MIGRATION_BLOCKERS: readonly string[] = WEBGPU_BLOCKER_INVENTORY.map(
  (b) => `${b.path} — ${b.apis.join(' + ')} [${b.status}]`,
);

export type GraphicsBackendReport = {
  readonly preferred: 'webgpu';
  readonly active: GraphicsBackendKind;
  /** Full game flip when inventory has no `open`/`partial` (quarantined/tsl-reference/done ok for core). */
  readonly readyForRendererFlip: boolean;
  readonly optInWebGpu: boolean;
  readonly webgpu: {
    readonly supported: boolean;
    readonly adapter: boolean;
    readonly reason: string;
  };
  readonly blockers: readonly string[];
  readonly inventory: readonly WebGpuBlocker[];
  readonly openBlockers: number;
  readonly portedReferences: readonly string[];
  readonly migration: 'phase-6-webgpu-polish';
};

const hasNavigatorGpu = (): boolean =>
  typeof navigator !== 'undefined' &&
  'gpu' in navigator &&
  typeof (navigator as Navigator & { gpu?: unknown }).gpu === 'object' &&
  (navigator as Navigator & { gpu?: { requestAdapter?: unknown } }).gpu !== null;

export const isWebGpuOptIn = (
  params: Record<string, string | undefined> | null | undefined,
): boolean => {
  // WebGPU is the only runtime; treat missing flag as on.
  const raw = params?.['webgpu'];
  if (raw === undefined || raw === '') {
    return true;
  }
  if (raw === '0' || raw === 'false' || raw === 'no') {
    return false;
  }
  return raw === '1' || raw === 'true' || raw === 'yes';
};

export const openWebGpuBlockers = (
  inventory: readonly WebGpuBlocker[] = WEBGPU_BLOCKER_INVENTORY,
): WebGpuBlocker[] => inventory.filter((b) => b.status === 'open' || b.status === 'partial');

export const portedWebGpuReferences = (
  inventory: readonly WebGpuBlocker[] = WEBGPU_BLOCKER_INVENTORY,
): string[] =>
  inventory
    .filter((b) => b.status === 'tsl-reference' || b.status === 'done' || b.status === 'partial')
    .map((b) => b.id);

/** Core canvas path is already WebGPU; this tracks full content restore. */
export const canFlipToWebGpuRenderer = (
  inventory: readonly WebGpuBlocker[] = WEBGPU_BLOCKER_INVENTORY,
): boolean => inventory.every((b) => b.status !== 'open');

type ProbeOpts = {
  params?:
    | Record<string, string | undefined>
    | { readonly [key: string]: string | undefined }
    | null;
};

export const probeGraphicsBackend = async (
  opts: ProbeOpts = {},
): Promise<GraphicsBackendReport> => {
  const inventory = WEBGPU_BLOCKER_INVENTORY;
  const blockers = [...WEBGPU_MIGRATION_BLOCKERS];
  const open = openWebGpuBlockers(inventory);
  const ported = portedWebGpuReferences(inventory);
  const optInWebGpu = isWebGpuOptIn(opts.params);
  const readyForRendererFlip = canFlipToWebGpuRenderer(inventory);
  const base = {
    preferred: 'webgpu' as const,
    readyForRendererFlip,
    optInWebGpu,
    blockers,
    inventory,
    openBlockers: open.length,
    portedReferences: ported,
    migration: 'phase-6-webgpu-polish' as const,
  };

  if (!hasNavigatorGpu()) {
    return {
      ...base,
      active: 'none',
      webgpu: {
        supported: false,
        adapter: false,
        reason: 'navigator.gpu missing — Cordon is WebGPU-only (no WebGL2 fallback)',
      },
    };
  }

  try {
    const gpu = (navigator as Navigator & { gpu: { requestAdapter(): Promise<unknown> } }).gpu;
    const adapter = await gpu.requestAdapter();
    if (!adapter) {
      return {
        ...base,
        active: 'none',
        webgpu: {
          supported: true,
          adapter: false,
          reason: 'requestAdapter() returned null — cannot boot without WebGPU',
        },
      };
    }
    return {
      ...base,
      active: 'webgpu',
      webgpu: {
        supported: true,
        adapter: true,
        reason: `WebGPU-only runtime active; ${open.length} content modules still restoring (see inventory)`,
      },
    };
  } catch (error: unknown) {
    return {
      ...base,
      active: 'none',
      webgpu: {
        supported: true,
        adapter: false,
        reason: `requestAdapter failed: ${error instanceof Error ? error.message : String(error)}`,
      },
    };
  }
};

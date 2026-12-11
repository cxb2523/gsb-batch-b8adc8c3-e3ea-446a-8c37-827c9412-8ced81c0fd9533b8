/**
 * Render data API: everything the game hands the renderer each frame, already computed.
 * The renderer only reads these types — not scene graphs, material objects, or shim classes; render/extract.ts
 * turns the scene graph into a RenderList. This boundary lets the renderer move to a Worker or another
 * implementation (e.g. Rust + wgpu) without changing game code.
 */

import type { CustomSpec } from './custom';

export type DrawVariant = 'static' | 'instanced' | 'skinned';
export type DrawShading = 'pbr' | 'unlit' | 'telegraph' | 'custom';
export type DrawBlend = 'opaque' | 'alpha' | 'additive';

/** Legacy indoor probe intensity (render/post.ts envIntensityIndoors): shared by interior materials and viewmodel indoors. */
export const ENV_INTENSITY_INDOORS = 1.25;

/** Surface.flags bits, matching FLAG_* in scene-shaders.ts one-to-one. */
export const SURFACE_FLAGS = {
  vertexColors: 1,
  unlit: 2,
  receiveShadow: 4,
  map: 8,
  normalMap: 16,
  roughMap: 32,
  metalMap: 64,
  aoMap: 128,
  doubleSided: 256,
  backSide: 512,
  interior: 1024,
  rifle: 2048,
} as const;

/** Shading parameters packed into each draw item's uniform slot per scene-shaders.ts Obj layout. */
export type Surface = {
  /** Linear RGB + opacity (telegraph cones already multiplied by uGain). */
  color: readonly [number, number, number, number];
  /** Emissive, already multiplied by emissiveIntensity. */
  emissive: readonly [number, number, number];
  roughness: number;
  metalness: number;
  flags: number;
  alphaTest: number;
  aoIntensity: number;
  /** Indoor probe intensity (userData.interior materials). */
  envIntensity: number;
  /** Rifle detail kind and rain amount (0 when absent). */
  rifleKind: number;
  rifleRain: number;
  /** First two rows of map UV transform (3 + 3) and normal scale. */
  uv: readonly [number, number, number, number, number, number];
  normalScale: readonly [number, number];
  /** Decal patch params (16 floats, materials/index.ts smoothstep uniform and defines). */
  decal: readonly number[];
};

/**
 * Resource ids: geometry, textures, and identity of "the same thing" (material, object) as numbers,
 * assigned on the extract side (render/resources.ts). Geometry and texture payloads arrive via ResourceUpdates;
 * released ids appear in released when objects are recycled.
 */
export type ResourceId = number;

/** Sampler params (three wrapS / wrapT constants and anisotropy). */
export type SamplerDesc = {
  wrapS?: number | undefined;
  wrapT?: number | undefined;
  anisotropy?: number | undefined;
};

/** Material textures; key is bind-group cache identity (one key per distinct material). */
export type SurfaceTextures = {
  key: ResourceId;
  map: ResourceId | null;
  normal: ResourceId | null;
  /** Single texture for roughness / metalness / AO. */
  orm: ResourceId | null;
  /** Sampler for the first bound texture (wrap, anisotropy); null when no textures. */
  sampler: SamplerDesc | null;
};

/** Custom-shader material: spec, per-frame uniform source, blend; key caches the uniform buffer. */
export type CustomDraw = {
  key: ResourceId;
  spec: CustomSpec;
  /** Uniforms packed per spec.uniforms layout (copied from material at extract time, no material reference). */
  uniformData: Float32Array;
  /** Textures in spec.textures order; null entries → renderer uses black. */
  textures: ReadonlyArray<ResourceId | null>;
  /** Per-texture sampler (reflection and mask use clamp); {} for slots with no texture. */
  samplers: ReadonlyArray<SamplerDesc>;
  blend: GPUBlendState | undefined;
};

export type SkinData = {
  key: ResourceId;
  bindMatrix: ArrayLike<number>;
  bindMatrixInverse: ArrayLike<number>;
  boneMatrices: Float32Array;
};

export type InstanceData = {
  key: ResourceId;
  matrices: Float32Array;
  colors: Float32Array | null;
  count: number;
};

export type RenderDraw = {
  /** Owner object id (planar reflections pick objects by this). */
  owner: ResourceId;
  geometry: ResourceId;
  /** InstancedBufferGeometry.instanceCount (custom materials cap instances by this); undefined for ordinary geometry. */
  geometryInstances: number | undefined;
  /** Element range (index indices when indexed, else vertex indices); count may be Infinity for through end. */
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
  /** Shadow pass discards fragments by map alpha and alphaTest. */
  shadowCutout: boolean;
  /** Draw on arms / weapon layer. */
  viewmodel: boolean;
  renderOrder: number;
  /** When false, skip frustum culling. */
  frustumCulled: boolean;
  /** World matrix, column-major 16 floats. */
  world: ArrayLike<number>;
  surface: Surface;
  textures: SurfaceTextures;
  custom: CustomDraw | null;
  skin: SkinData | null;
  instances: InstanceData | null;
  /** Discrete LOD: beyond distance (meters) switch to lod.geometry (null = omit detail far away). */
  lod?: { geometry: ResourceId | null; distance: number } | null;
};

export type PointLightItem = {
  x: number;
  y: number;
  z: number;
  range: number;
  r: number;
  g: number;
  b: number;
  decay: number;
};

export type RenderList = {
  draws: RenderDraw[];
  lights: PointLightItem[];
  /** Unrecognized / undrawn objects counted by type (debug). */
  skipped: Record<string, number>;
};

/** Geometry payload: interleaved vertices, skin attrs, indices, extra attrs per geometry-cache.ts layout. */
export type GeometryData = {
  id: ResourceId;
  /** VERTEX_FLOATS floats per vertex. */
  vertex: Float32Array;
  /** SKIN_FLOATS floats per vertex; null without skinning attrs. */
  skin: Float32Array | null;
  index: Uint16Array | Uint32Array | null;
  hasNormal: boolean;
  /** Local bounding sphere (cx, cy, cz, r). */
  sphere: readonly [number, number, number, number];
  extra: ReadonlyArray<{
    name: string;
    data: Float32Array;
    itemSize: number;
    instanced: boolean;
    count: number;
  }>;
};

/** Texture payload: image is copyable external (canvas, ImageBitmap, loaded image, ImageData) or RGBA8 data. */
export type TextureData = {
  id: ResourceId;
  image:
    | GPUCopyExternalImageSource
    | { data: Uint8Array | Uint8ClampedArray; width: number; height: number };
  external: boolean;
  width: number;
  height: number;
  srgb: boolean;
  flipY: boolean;
  mips: boolean;
};

/** Per-frame resource deltas: new/updated geometry and textures, plus released ids (renderer frees GPU resources). */
export type ResourceUpdates = {
  geometries: GeometryData[];
  textures: TextureData[];
  released: ResourceId[];
};

/** Camera: column-major matrices (world = camera to world, view = inverse), GL projection (z ∈ [−1, 1]), near/far. */
export type CameraData = {
  world: ArrayLike<number>;
  view: ArrayLike<number>;
  projection: ArrayLike<number>;
  near: number;
  far: number;
};

/** Per-frame input: draws plus two cameras (viewmodel reuses main view matrix, uses its own projection). */
export type FrameInput = { list: RenderList; main: CameraData; viewmodel: CameraData };

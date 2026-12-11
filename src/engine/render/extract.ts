/**
 * Scene graph → RenderList (gpu/render-list.ts). Game scene conventions (layers, material types/names, custom material ids,
 * userData interior / rifle / decal params) live only here; the renderer reads packed data only.
 * Visible nodes only (three rule: invisible parent skips subtree); duck-typed fields; tests may use plain objects.
 */

import { packUniforms, uniformLayout, type CustomSpec } from '../gpu/custom';
import { CUSTOM_SPECS } from '../gpu/custom-specs';
import { log } from '../core/log';
import {
  ENV_INTENSITY_INDOORS,
  SURFACE_FLAGS,
  type DrawBlend,
  type DrawShading,
  type RenderDraw,
  type RenderList,
  type ResourceId,
  type SamplerDesc,
  type Surface,
} from '../gpu/render-list';
import { writeUvTransformRows, type GeometryLike, type TextureLike } from './scene-shapes';
import type { ResourceTable } from './resources';
import { blendState, uniformSource, type BlendLike } from './three-material';

type ColorLike = { r: number; g: number; b: number };
type MatrixLike = { elements: ArrayLike<number> };

export type MaterialLike = BlendLike & {
  type?: string;
  name?: string;
  visible?: boolean;
  opacity?: number;
  alphaTest?: number;
  depthWrite?: boolean;
  polygonOffset?: boolean;
  polygonOffsetFactor?: number;
  polygonOffsetUnits?: number;
  side?: number;
  vertexColors?: boolean;
  color?: ColorLike;
  emissive?: ColorLike;
  emissiveIntensity?: number;
  roughness?: number;
  metalness?: number;
  shininess?: number;
  map?: unknown;
  normalMap?: unknown;
  roughnessMap?: unknown;
  metalnessMap?: unknown;
  aoMap?: unknown;
  aoMapIntensity?: number;
  normalScale?: { x: number; y: number };
  uniforms?: Record<string, { value: unknown }>;
  customProgramCacheKey?: () => string;
  userData?: Record<string, unknown>;
  envMapIntensity?: number;
  defines?: Record<string, unknown>;
};

export type SceneObject = {
  name?: string;
  renderOrder?: number;
  visible?: boolean;
  layers?: { mask: number };
  children?: SceneObject[];
  matrixWorld: MatrixLike;
  isMesh?: boolean;
  isInstancedMesh?: boolean;
  isSkinnedMesh?: boolean;
  isPointLight?: boolean;
  isPoints?: boolean;
  isLine?: boolean;
  isSprite?: boolean;
  geometry?: GeometryLike & {
    groups?: Array<{ start: number; count: number; materialIndex?: number }>;
    drawRange?: { start: number; count: number };
  };
  material?: MaterialLike | MaterialLike[];
  castShadow?: boolean;
  receiveShadow?: boolean;
  frustumCulled?: boolean;
  count?: number;
  color?: ColorLike;
  intensity?: number;
  distance?: number;
  decay?: number;
  updateMatrixWorld?: () => void;
  skeleton?: { update(): void; boneMatrices: Float32Array } | null;
  bindMatrix?: MatrixLike;
  bindMatrixInverse?: MatrixLike;
  instanceMatrix?: { array: Float32Array };
  instanceColor?: { array: Float32Array } | null;
  userData?: Record<string, unknown>;
};

/** Telegraph cone gpuSpec: built-in renderer shading (scene draw fs_telegraph), not in custom-specs. */
export const TELEGRAPH_SPEC = 'telegraph';
const ADDITIVE_BLENDING = 2;
const BACK_SIDE = 1;
const DOUBLE_SIDE = 2;
const WORLD_LAYER_BIT = 1;
const VIEWMODEL_LAYER_BIT = 2;
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] as const;
const SL_ON = 1;
const SL_TRIPLANAR = 2;
const SL_FX = 4;
const SL_ACUT = 8;

const SPECS = new Map(CUSTOM_SPECS.map((s) => [s.key, s]));
const unknownSpecs = new Set<string>();
/**
 * Custom WGSL selection: game sets `material.userData.gpuSpec = '<spec key>'` at creation
 * (specs in gpu/custom-specs.ts, water-specs.ts). No guessing by name or uniform—renames stay explicit.
 */
const customSpecFor = (m: MaterialLike): CustomSpec | undefined => {
  const key = m.userData?.['gpuSpec'];
  if (typeof key !== 'string' || key === TELEGRAPH_SPEC) return undefined;
  const spec = SPECS.get(key);
  if (!spec && !unknownSpecs.has(key)) {
    unknownSpecs.add(key);
    log.warn(`[render] unknown gpuSpec "${key}" on material "${m.name ?? ''}"`);
  }
  return spec;
};

const DEFAULT_WHITE: ColorLike = { r: 1, g: 1, b: 1 };
const DEFAULT_BLACK: ColorLike = { r: 0, g: 0, b: 0 };
const DEFAULT_TELEGRAPH: ColorLike = { r: 1, g: 0.55, b: 0.2 };
const DEFAULT_NS = { x: 1, y: 1 };
const DEFAULT_WP = { x: 0, y: 1, z: 0, w: 0 };
const DEFAULT_MC = { x: 0, y: 0, z: 1, w: 0 };
const EMPTY_DEFINES: Record<string, unknown> = {};
const EMPTY_SAMPLER: SamplerDesc = {};
const DEFAULT_DRAW_RANGE = { start: 0, count: Infinity };

type CachedCustom = {
  spec: CustomSpec;
  uniformData: Float32Array;
  textures: Array<ResourceId | null>;
  samplers: SamplerDesc[];
};
const customCache = new WeakMap<MaterialLike, CachedCustom>();

/** Pack custom-material uniforms to spec layout; textures in spec order (material objects never cross to gpu/). */
const customData = (
  spec: CustomSpec,
  material: MaterialLike,
  res: ResourceTable,
): { uniformData: Float32Array; textures: Array<ResourceId | null>; samplers: SamplerDesc[] } => {
  const src = uniformSource(material);
  let cached = customCache.get(material);
  if (!cached || cached.spec !== spec) {
    cached = {
      spec,
      uniformData: new Float32Array(uniformLayout(spec.uniforms).size / 4),
      textures: new Array<ResourceId | null>(spec.textures.length).fill(null),
      samplers: Array.from({ length: spec.textures.length }, () => ({})),
    };
    customCache.set(material, cached);
  }
  packUniforms(spec, src, cached.uniformData);
  for (let i = 0; i < spec.textures.length; i += 1) {
    const t = (src[spec.textures[i]!]?.value as TextureLike | null | undefined) ?? null;
    cached.textures[i] = t ? res.texture(t) : null;
    if (t) {
      let sd = cached.samplers[i]!;
      if (sd === EMPTY_SAMPLER) {
        sd = {};
        cached.samplers[i] = sd;
      }
      sd.wrapS = t.wrapS;
      sd.wrapT = t.wrapT;
      sd.anisotropy = t.anisotropy;
    } else {
      cached.samplers[i] = EMPTY_SAMPLER;
    }
  }
  return cached;
};

const shadingOf = (m: MaterialLike): DrawShading | null => {
  if (m.userData?.['gpuSpec'] === TELEGRAPH_SPEC) return 'telegraph';
  switch (m.type) {
    case 'MeshStandardMaterial':
    case 'MeshPhysicalMaterial':
    case 'MeshLambertMaterial':
    case 'MeshPhongMaterial':
      return 'pbr';
    case 'MeshBasicMaterial':
      return 'unlit';
    default:
      return null;
  }
};

const cullOf = (side: number, noCull: boolean): GPUCullMode =>
  side === DOUBLE_SIDE || noCull ? 'none' : side === BACK_SIDE ? 'front' : 'back';

/** Telegraph color = uColor × uGain (same as telegraph-cone.ts fragment); writes into out. */
const writeColor = (
  m: MaterialLike,
  shading: DrawShading,
  out: [number, number, number, number],
): void => {
  if (shading === 'telegraph') {
    const c = (m.uniforms?.['uColor']?.value as ColorLike | undefined) ?? DEFAULT_TELEGRAPH;
    const gain = (m.uniforms?.['uGain']?.value as number | undefined) ?? 0.55;
    out[0] = c.r * gain;
    out[1] = c.g * gain;
    out[2] = c.b * gain;
    out[3] = 1;
    return;
  }
  const c = m.color ?? DEFAULT_WHITE;
  out[0] = c.r;
  out[1] = c.g;
  out[2] = c.b;
  out[3] = m.opacity ?? 1;
};

type SlUniforms = {
  uSlWet?: { value: number };
  uSlWetP?: { value: { x: number; y: number; z: number; w: number } };
  uSlMacro?: { value: { x: number; y: number; z: number; w: number } };
  uSlUv?: { value: { x: number; y: number; z: number } };
  uSlX?: { value: { x: number; y: number } };
};
const NO_DECAL: readonly number[] = Array.from({ length: 16 }, () => 0);

/** Decal patch params from materials/index.ts: userData.smoothstep (uniforms) + defines (SL_TINT / SL_TRIPLANAR / SL_FX / SL_ACUT). */
const writeDecal = (m: MaterialLike, out: number[]): void => {
  const u = m.userData?.['smoothstep'] as SlUniforms;
  const d = m.defines ?? EMPTY_DEFINES;
  let bits = SL_ON;
  if ('SL_TRIPLANAR' in d) bits |= SL_TRIPLANAR;
  if ('SL_FX' in d) bits |= SL_FX;
  if ('SL_ACUT' in d) bits |= SL_ACUT;
  const wp = u.uSlWetP?.value ?? DEFAULT_WP;
  const mc = u.uSlMacro?.value ?? DEFAULT_MC;
  out[0] = wp.x;
  out[1] = wp.y;
  out[2] = wp.z;
  out[3] = wp.w;
  out[4] = mc.x;
  out[5] = mc.y;
  out[6] = mc.z;
  out[7] = mc.w;
  out[8] = u.uSlUv?.value.z ?? 1;
  out[9] = u.uSlX?.value.x ?? 1;
  out[10] = Number(d['SL_TINT'] ?? 0);
  out[11] = bits;
  out[12] = u.uSlWet?.value ?? 0;
  out[13] = 0;
  out[14] = 0;
  out[15] = 0;
};

type MutableSurface = {
  color: [number, number, number, number];
  emissive: [number, number, number];
  roughness: number;
  metalness: number;
  flags: number;
  alphaTest: number;
  aoIntensity: number;
  envIntensity: number;
  rifleKind: number;
  rifleRain: number;
  uv: [number, number, number, number, number, number];
  normalScale: [number, number];
  decal: readonly number[];
  decalBuf: number[] | null;
};
const surfaceCache = new WeakMap<MaterialLike, [MutableSurface | null, MutableSurface | null]>();

const surfaceOf = (m: MaterialLike, shading: DrawShading, receiveShadow: boolean): Surface => {
  let pair = surfaceCache.get(m);
  if (!pair) {
    pair = [null, null];
    surfaceCache.set(m, pair);
  }
  const slot = receiveShadow ? 1 : 0;
  let s = pair[slot];
  if (!s) {
    s = {
      color: [1, 1, 1, 1],
      emissive: [0, 0, 0],
      roughness: 1,
      metalness: 0,
      flags: 0,
      alphaTest: 0,
      aoIntensity: 1,
      envIntensity: ENV_INTENSITY_INDOORS,
      rifleKind: 0,
      rifleRain: 0,
      uv: [1, 0, 0, 0, 1, 0],
      normalScale: [1, 1],
      decal: NO_DECAL,
      decalBuf: null,
    };
    pair[slot] = s;
  }
  const F = SURFACE_FLAGS;
  let flags = 0;
  if (m.vertexColors) flags |= F.vertexColors;
  if (shading === 'unlit') flags |= F.unlit;
  if (receiveShadow) flags |= F.receiveShadow;
  if (m.map) flags |= F.map;
  if (m.side === DOUBLE_SIDE) flags |= F.doubleSided;
  if (m.side === BACK_SIDE) flags |= F.backSide;
  if (m.userData?.['interior'] === true) flags |= F.interior;
  const pac = m.userData?.['rifleDetail'] as { kind: number; rain: { value: number } } | undefined;
  if (pac) flags |= F.rifle;
  let roughness = 1;
  let metalness = 0;
  if (shading === 'pbr') {
    if (m.normalMap) flags |= F.normalMap;
    if (m.roughnessMap) flags |= F.roughMap;
    if (m.metalnessMap) flags |= F.metalMap;
    // Single ORM bind; skip AO unless aoMap is that same texture (avoid reading AO from roughness)
    if (m.aoMap && m.aoMap === (m.roughnessMap ?? m.metalnessMap ?? m.aoMap)) flags |= F.aoMap;
    if (m.type === 'MeshStandardMaterial' || m.type === 'MeshPhysicalMaterial') {
      roughness = m.roughness ?? 1;
      metalness = m.metalness ?? 0;
    } else if (m.type === 'MeshPhongMaterial') {
      roughness = Math.sqrt(2 / ((m.shininess ?? 30) + 2));
    }
  }
  const em = shading === 'pbr' ? (m.emissive ?? DEFAULT_BLACK) : DEFAULT_BLACK;
  const ei = m.emissiveIntensity ?? 1;
  const uvSource = (m.map ?? m.normalMap ?? m.roughnessMap) as TextureLike | undefined;
  const ns = m.normalScale ?? DEFAULT_NS;
  writeColor(m, shading, s.color);
  s.emissive[0] = em.r * ei;
  s.emissive[1] = em.g * ei;
  s.emissive[2] = em.b * ei;
  s.roughness = roughness;
  s.metalness = metalness;
  s.flags = flags;
  s.alphaTest = m.alphaTest ?? 0;
  s.aoIntensity = m.aoMapIntensity ?? 1;
  // three: interior materials with explicit envMap use material.envMapIntensity
  s.envIntensity = m.userData?.['keepEnvIntensity']
    ? (m.envMapIntensity ?? 1)
    : ENV_INTENSITY_INDOORS;
  s.rifleKind = pac?.kind ?? 0;
  s.rifleRain = pac?.rain.value ?? 0;
  writeUvTransformRows(uvSource, s.uv);
  s.normalScale[0] = ns.x;
  s.normalScale[1] = ns.y;
  if (m.userData?.['smoothstep']) {
    if (!s.decalBuf) s.decalBuf = new Array<number>(16).fill(0);
    writeDecal(m, s.decalBuf);
    s.decal = s.decalBuf;
  } else {
    s.decal = NO_DECAL;
  }
  return s;
};

type MutableTextures = {
  key: ResourceId;
  map: ResourceId | null;
  normal: ResourceId | null;
  orm: ResourceId | null;
  sampler: SamplerDesc | null;
  samplerBuf: SamplerDesc;
};
const texturesCache = new WeakMap<MaterialLike, MutableTextures>();

const texturesOf = (m: MaterialLike, res: ResourceTable): RenderDraw['textures'] => {
  let cached = texturesCache.get(m);
  if (!cached) {
    cached = {
      key: 0,
      map: null,
      normal: null,
      orm: null,
      sampler: null,
      samplerBuf: {},
    };
    texturesCache.set(m, cached);
  }
  const first = (m.map ?? m.normalMap ?? m.roughnessMap) as TextureLike | undefined;
  cached.key = res.id(m);
  cached.map = m.map ? res.texture(m.map as TextureLike) : null;
  cached.normal = m.normalMap ? res.texture(m.normalMap as TextureLike) : null;
  const ormTex = m.roughnessMap ?? m.metalnessMap ?? m.aoMap;
  cached.orm = ormTex ? res.texture(ormTex as TextureLike) : null;
  if (first) {
    cached.samplerBuf.wrapS = first.wrapS;
    cached.samplerBuf.wrapT = first.wrapT;
    cached.samplerBuf.anisotropy = first.anisotropy;
    cached.sampler = cached.samplerBuf;
  } else {
    cached.sampler = null;
  }
  return cached;
};

const skinOf = (o: SceneObject, res: ResourceTable): RenderDraw['skin'] =>
  o.isSkinnedMesh && o.skeleton
    ? {
        key: res.id(o),
        bindMatrix: o.bindMatrix?.elements ?? IDENTITY,
        bindMatrixInverse: o.bindMatrixInverse?.elements ?? IDENTITY,
        boneMatrices: o.skeleton.boneMatrices,
      }
    : null;

const instancesOf = (o: SceneObject, res: ResourceTable): RenderDraw['instances'] =>
  o.isInstancedMesh && o.instanceMatrix
    ? {
        key: res.id(o),
        matrices: o.instanceMatrix.array,
        colors: o.instanceColor?.array ?? null,
        count: o.count ?? 0,
      }
    : null;

const lodCache = new WeakMap<
  SceneObject,
  { geometry: ResourceId | null; distance: number } | null
>();
const lodOf = (
  object: SceneObject,
  res: ResourceTable,
): { geometry: ResourceId | null; distance: number } | null => {
  const ud = object.userData;
  if (!ud) return null;
  const lodGeo = ud['lodGeometry'] as GeometryLike | undefined;
  if (lodGeo) {
    const dist = (ud['lodDistance'] as number | undefined) ?? 55;
    const id = res.geometry(lodGeo);
    let cached = lodCache.get(object);
    if (!cached || cached.geometry !== id || cached.distance !== dist) {
      cached = { geometry: id, distance: dist };
      lodCache.set(object, cached);
    }
    return cached;
  }
  const cullDist = ud['lodCullDistance'] as number | undefined;
  if (typeof cullDist === 'number' && cullDist > 0) {
    let cached = lodCache.get(object);
    if (!cached || cached.geometry !== null || cached.distance !== cullDist) {
      cached = { geometry: null, distance: cullDist };
      lodCache.set(object, cached);
    }
    return cached;
  }
  return null;
};

const skip = (skipped: Record<string, number>, key: string): void => {
  skipped[key] = (skipped[key] ?? 0) + 1;
};

const drawOf = (
  object: SceneObject,
  material: MaterialLike,
  start: number,
  count: number,
  viewmodel: boolean,
  skipped: Record<string, number>,
  res: ResourceTable,
): RenderDraw | null => {
  if (material.visible === false) return null;
  const geo = object.geometry as GeometryLike;
  const side = material.side ?? 0;
  const receiveShadow = object.receiveShadow !== false;
  const spec = customSpecFor(material);
  if (spec) {
    const blended = material.transparent === true || (material.blending ?? 1) !== 1;
    const cd = customData(spec, material, res);
    return {
      owner: res.id(object),
      geometry: res.geometry(geo),
      geometryInstances: geo.instanceCount,
      start,
      count,
      variant: 'static',
      shading: 'custom',
      blend: blended ? 'alpha' : 'opaque',
      cull: cullOf(side, false),
      depthWrite: material.depthWrite !== false,
      depthBias: 0,
      depthBiasSlope: 0,
      castShadow: false,
      shadowCutout: false,
      viewmodel,
      renderOrder: object.renderOrder ?? 0,
      frustumCulled: object.frustumCulled !== false,
      world: object.matrixWorld.elements,
      surface: surfaceOf(material, 'custom', receiveShadow),
      textures: texturesOf(material, res),
      custom: {
        key: res.id(material),
        spec,
        uniformData: cd.uniformData,
        textures: cd.textures,
        samplers: cd.samplers,
        blend: blendState(material),
      },
      skin: null,
      instances: null,
    };
  }
  const shading = shadingOf(material);
  if (shading === null) {
    skip(
      skipped,
      material.name ? `${material.type}:${material.name}` : (material.type ?? 'unknown'),
    );
    return null;
  }
  const blend: DrawBlend =
    shading === 'telegraph' || material.blending === ADDITIVE_BLENDING
      ? 'additive'
      : material.transparent === true
        ? 'alpha'
        : 'opaque';
  const cutout = (material.alphaTest ?? 0) > 0 && Boolean(material.map);
  return {
    owner: res.id(object),
    geometry: res.geometry(geo),
    geometryInstances: geo.instanceCount,
    start,
    count,
    variant: object.isSkinnedMesh ? 'skinned' : object.isInstancedMesh ? 'instanced' : 'static',
    shading,
    blend,
    cull: cullOf(side, shading === 'telegraph'),
    depthWrite:
      blend === 'opaque'
        ? material.depthWrite !== false
        : material.depthWrite === true && blend !== 'additive',
    depthBias: material.polygonOffset === true ? Math.round(material.polygonOffsetUnits ?? 0) : 0,
    depthBiasSlope: material.polygonOffset === true ? (material.polygonOffsetFactor ?? 0) : 0,
    // alphaTest + map: shadow pass cuts out by texture alpha (three depth material copies map/alphaTest); skinned: no cutout, no shadow
    castShadow:
      object.castShadow === true && blend === 'opaque' && !(cutout && object.isSkinnedMesh),
    shadowCutout: cutout,
    viewmodel,
    renderOrder: object.renderOrder ?? 0,
    frustumCulled: object.frustumCulled !== false,
    world: object.matrixWorld.elements,
    surface: surfaceOf(material, shading, receiveShadow),
    textures: texturesOf(material, res),
    custom: null,
    skin: skinOf(object, res),
    instances: instancesOf(object, res),
    lod: lodOf(object, res),
  };
};

const collectMesh = (
  object: SceneObject,
  viewmodel: boolean,
  out: RenderList,
  res: ResourceTable,
): void => {
  const geo = object.geometry;
  const mat = object.material;
  if (!geo || !mat) return;
  if (object.isInstancedMesh && (object.count ?? 0) <= 0) return;
  const draw = geo.drawRange ?? DEFAULT_DRAW_RANGE;
  if (Array.isArray(mat)) {
    // three: multi-material mesh without groups draws nothing
    const groups = geo.groups;
    if (!groups) return;
    for (let i = 0; i < groups.length; i += 1) {
      const g = groups[i]!;
      const m = mat[g.materialIndex ?? 0];
      if (!m) continue;
      const d = drawOf(object, m, g.start, g.count, viewmodel, out.skipped, res);
      if (d) out.draws.push(d);
    }
    return;
  }
  const d = drawOf(object, mat, draw.start, draw.count, viewmodel, out.skipped, res);
  if (d) out.draws.push(d);
};

const seenScratch = new Set<SceneObject>();
const skeletonsScratch = new Set<{ update(): void }>();

/**
 * Update world matrices for roots and traverse to build this frame's RenderList; skinned bone matrices update here.
 * Geometry, textures, and identities go through res as ids; caller take() hands pending payloads to the renderer.
 */
export const extractScene = (roots: readonly unknown[], res: ResourceTable): RenderList => {
  const out: RenderList = { draws: [], lights: [], skipped: {} };
  seenScratch.clear();
  skeletonsScratch.clear();
  const visit = (o: SceneObject): void => {
    if (seenScratch.has(o) || o.visible === false) return;
    seenScratch.add(o);
    const mask = o.layers?.mask ?? WORLD_LAYER_BIT;
    const onWorld = (mask & WORLD_LAYER_BIT) !== 0;
    const onView = (mask & VIEWMODEL_LAYER_BIT) !== 0;
    if (o.isMesh && (onWorld || onView)) {
      const before = out.draws.length;
      collectMesh(o, !onWorld && onView, out, res);
      // Same as legacy: update skeleton only when a skinned draw was actually emitted
      if (o.skeleton) {
        for (let i = before; i < out.draws.length; i += 1) {
          if (out.draws[i]!.variant === 'skinned') {
            skeletonsScratch.add(o.skeleton);
            break;
          }
        }
      }
    } else if (o.isPoints || o.isLine || o.isSprite) {
      skip(out.skipped, o.isPoints ? 'Points' : o.isLine ? 'Line' : 'Sprite');
    } else if (o.isPointLight && (o.intensity ?? 0) > 0) {
      const e = o.matrixWorld.elements;
      const c = o.color ?? DEFAULT_WHITE;
      const k = o.intensity ?? 1;
      out.lights.push({
        x: e[12] as number,
        y: e[13] as number,
        z: e[14] as number,
        range: o.distance ?? 0,
        r: c.r * k,
        g: c.g * k,
        b: c.b * k,
        decay: o.decay ?? 2,
      });
    }
    const children = o.children;
    if (children) {
      for (let i = 0; i < children.length; i += 1) visit(children[i]!);
    }
  };
  for (let i = 0; i < roots.length; i += 1) (roots[i] as SceneObject).updateMatrixWorld?.();
  for (let i = 0; i < roots.length; i += 1) visit(roots[i] as SceneObject);
  for (const sk of skeletonsScratch) sk.update();
  seenScratch.clear();
  skeletonsScratch.clear();
  return out;
};

/**
 * 轻量收集当前可见世界网格的 owner id（供平面反射预处理用）：
 * 不更新矩阵、不组装材质/骨骼/灯光，也不分配 RenderDraw 对象。
 */
export const collectVisibleOwners = (
  roots: readonly unknown[],
  res: ResourceTable,
  out: Set<ResourceId> = new Set<ResourceId>(),
): Set<ResourceId> => {
  out.clear();
  seenScratch.clear();
  const visit = (o: SceneObject): void => {
    if (seenScratch.has(o) || o.visible === false) return;
    seenScratch.add(o);
    const mask = o.layers?.mask ?? WORLD_LAYER_BIT;
    if (
      o.isMesh &&
      (mask & WORLD_LAYER_BIT) !== 0 &&
      o.geometry &&
      o.material &&
      !(o.isInstancedMesh && (o.count ?? 0) <= 0)
    ) {
      out.add(res.id(o));
    }
    const children = o.children;
    if (children) {
      for (let i = 0; i < children.length; i += 1) visit(children[i]!);
    }
  };
  for (let i = 0; i < roots.length; i += 1) visit(roots[i] as SceneObject);
  seenScratch.clear();
  return out;
};

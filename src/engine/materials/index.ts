import {
  Vector2,
  Vector4,
  MeshBasicMaterial,
  Mesh,
  MeshStandardMaterial,
  DoubleSide,
  Color,
  Vector3,
  SphereGeometry,
  PlaneGeometry,
  Group,
} from '../three/binds';
import type { BufferGeometry, Material, Texture } from 'three';
import type { GameContext } from '../context';
import { readDefined, atKey } from '../core/prelude';
import { decalsStamp, decalsFA, decalsL1, createDecals } from './decals';

import { log } from '../core/log';

interface MatOpts {
  vertexColors?: boolean;
  triplanar?: boolean;
  scale?: number;
  doubleSide?: boolean;
  interior?: boolean;
  color?: number | string;
}
interface TexStamp {
  size: number;
  /** Ground and walls the player walks up to: baked at twice the size on high and ultra (resolveTexSize). */
  hero?: boolean;
}
interface MatsHost {
  render?: {
    /** GPU surface bake from render module (render/index.ts); materials fall back to flat color without it. */
    bakeSurface?: (req: {
      surface: string;
      p: readonly number[];
      seed: number;
      size: number;
      bump: number;
      tile: readonly [number, number];
    }) => { albedo: Texture; orm: Texture; normal: Texture };
    /** Frees textures bakeSurface returned (render/index.ts). */
    releaseBake?: (textures: readonly Texture[]) => void;
  };
  params?: { tex?: string; wet?: string };
  quality?: { tex?: number };
}
interface DecalMesh {
  aspect: number;
  material: Material;
}
interface MatsShowcase {
  mats: {
    names: string[];
    get(name: string, opts?: object): Material;
    decalNames: string[];
    decal(name: string): DecalMesh;
    label(text: string, opts?: object): DecalMesh;
    number(value: number): DecalMesh;
    uniforms: { wet: { value: number } };
    stats(): unknown;
  };
  scene: { add(obj: Group): void };
  params: { only?: string; wet?: string };
}

/** Thrown when render.bakeSurface is missing; callers fall back to flat-color materials. */
class BakeUnavailableError extends Error {
  constructor(key: string) {
    super(`[mats] texture set "${key}" needs render.bakeSurface`);
  }
}

const createMaterials = async function createMaterials(raw: GameContext) {
  const ctx = raw as unknown as MatsHost;
  // Bake on GPU via render.bakeSurface; otherwise flat-color fallback below
  const gpuBake = ctx.render?.bakeSurface;
  const params = ctx.params ?? {},
    // A `tex` URL param pins the size; otherwise it follows the quality preset (setTexSize)
    pinnedTexSize = +(params.tex || 0),
    // WebGPU renderer shell has no capabilities; effectively 1 here—see docs/design-notes.md for aniso 8 benchmarks
    anisotropy = 1,
    sharedUniforms = {
      wet: {
        value: params.wet !== undefined ? +params.wet : 1,
      },
    },
    bakeStats = { sets: 0, bytes: 0, ms: 0 };
  let requestedTexSize = pinnedTexSize || (ctx.quality && ctx.quality.tex) || 1_024,
    baseTexSize = Math.min(requestedTexSize, 1_024);
  const bakedSets = new Map();
  const resolveTexSize = function resolveTexSize(stamp: TexStamp): number {
    const texSize = Math.round(baseTexSize * stamp.size);
    // Hero surfaces (ground and walls the player walks up to) bake at twice the size on high and ultra (tex 2048)
    const sized = stamp.hero && requestedTexSize >= 2_048 ? Math.min(2_048, texSize * 2) : texSize;
    return Math.max(32, sized);
  };

  type BakedTextureSet = {
    key: string;
    size: number;
    tile: readonly number[];
    albedo: Texture;
    normal: Texture;
    orm: Texture;
  };

  const bakeTextureSet = function bakeTextureSet(key: string): BakedTextureSet {
    let baked = bakedSets.get(key);
    if (baked) {
      return baked;
    }
    const stamp = atKey(decalsStamp, key) as
      | {
          size: number;
          tile: number | readonly number[];
          hero?: boolean;
          bump?: number;
          p?: readonly number[];
          seed?: number;
          surface?: string;
        }
      | undefined;
    if (!stamp) {
      throw new Error(`[mats] unknown texture set "${key}"`);
    }
    if (!gpuBake) {
      throw new BakeUnavailableError(key);
    }
    const startMs = performance.now(),
      texSize = resolveTexSize(stamp),
      tile = (() => {
        if (Array.isArray(stamp.tile)) {
          return stamp.tile;
        }
        return [stamp.tile, stamp.tile];
      })();
    const set = gpuBake({
      surface: stamp.surface ?? '',
      p: stamp.p ?? [],
      seed: stamp.seed || 0,
      size: texSize,
      bump: stamp.bump ?? 1,
      tile: [tile[0] ?? 1, tile[1] ?? 1],
    });
    for (const bakedTexture of [set.albedo, set.orm, set.normal]) {
      bakedTexture.name = `sl_${key}`;
    }
    baked = { key, albedo: set.albedo, orm: set.orm, normal: set.normal, tile, size: texSize };
    bakedSets.set(key, baked);
    bakeStats.sets += 1;
    bakeStats.bytes += texSize * texSize * 4 * 1.34 * 3;
    bakeStats.ms += performance.now() - startMs;
    return baked;
  };
  const materialCache = new Map<string, MeshStandardMaterial | MeshBasicMaterial>(),
    warned = new Set();
  const getMaterial = function getMaterial(name: string, opts: MatOpts = {}) {
    const cacheKey =
      name +
      '|' +
      (opts.vertexColors ? 'v' : '') +
      ((): string => {
        if (opts.triplanar) {
          return `t${opts.scale || 1}`;
        }
        return '';
      })() +
      (opts.doubleSide ? 'd' : '') +
      (opts.interior ? 'ctx' : '') +
      ((): string => {
        if (opts.color !== undefined) {
          return `c${opts.color}`;
        }
        return '';
      })();
    let mat = materialCache.get(cacheKey);
    if (mat) {
      return mat;
    }
    let def = atKey(decalsL1, name);
    if (!def) {
      if (!warned.has(name)) {
        warned.add(name);
        log.warn(`[mats] unknown material "${name}" \u2014 using fallback`);
      }
      def = decalsFA;
    }
    let texSet;
    try {
      texSet = bakeTextureSet(def.set);
    } catch (bakeError: unknown) {
      const message = bakeError instanceof Error ? bakeError.message : String(bakeError);
      return (
        bakeError instanceof BakeUnavailableError ||
          warned.has(`gen:${def.set}`) ||
          (warned.add(`gen:${def.set}`),
          log.error(`[mats] texture set "${def.set}" failed: ${message}`)),
        (mat = new MeshStandardMaterial({
          color: opts.color !== undefined ? opts.color : def.tint ? def.color : 8_421_504,
          roughness: 0.6,
          metalness: 0,
          vertexColors: Boolean(opts.vertexColors),
        })),
        (mat.name = name),
        materialCache.set(cacheKey, mat),
        mat
      );
    }
    const triplanar = Boolean(opts.triplanar),
      opaque = !def.transparent && !def.alphaCut;
    mat = new MeshStandardMaterial({
      map: texSet.albedo,
      normalMap: texSet.normal,
      roughnessMap: texSet.orm,
      metalnessMap: texSet.orm,
      aoMap: texSet.orm,
      color: opts.color !== undefined ? opts.color : def.color,
      roughness: def.rough,
      metalness: def.metal,
      vertexColors: Boolean(opts.vertexColors),
    });
    mat.normalScale.set(def.nrm, def.nrm);
    mat.name = name;
    if (opts.doubleSide || def.side === 2) {
      mat.side = DoubleSide;
    }
    if (def.transparent) {
      mat.transparent = true;
      mat.depthWrite = false;
      mat.envMapIntensity = 1.4;
    }
    if (def.alphaCut) {
      mat.alphaTest = 0.5;
    }
    const defines: Record<string, string | number | boolean> = { SL_TINT: def.tint };
    if (triplanar) {
      defines['SL_TRIPLANAR'] = '';
    }
    if (opaque) {
      defines['SL_FX'] = '';
    }
    if (def.alphaCut && !triplanar) {
      defines['SL_ACUT'] = '';
    }
    (mat as MeshStandardMaterial & { defines: Record<string, string | number | boolean> }).defines =
      defines;
    const slUniforms = {
      uSlWet: sharedUniforms.wet,
      uSlWetP: { value: new Vector4(...def.wet) },
      uSlMacro: { value: new Vector4(...def.macro) },
      uSlUv: {
        value: new Vector3(
          1,
          1,
          triplanar ? (opts.scale || 1) / (texSet.tile[0] ?? 1) : texSet.size,
        ),
      },
      uSlX: {
        value: new Vector2(opts.interior ? 0.12 : 1, 0),
      },
    };
    mat.userData['smoothstep'] = slUniforms;
    mat.userData['set'] = texSet.key;
    mat.userData['tile'] = texSet.tile;
    if (opts.interior) {
      mat.userData['interior'] = true;
    }
    return (materialCache.set(cacheKey, mat), mat);
  };
  const getEmissive = function getEmissive(
    color: number | string = 16_777_215,
    intensity: number = 4,
  ) {
    const cacheKey = `em|${color}|${intensity}`;
    const cached = materialCache.get(cacheKey);
    if (cached) {
      return cached;
    }
    const mat = new MeshBasicMaterial({
      color: new Color(color).multiplyScalar(intensity),
      toneMapped: true,
    });
    return ((mat.name = 'emissive'), materialCache.set(cacheKey, mat), mat);
  };
  const decals = createDecals(ctx, anisotropy);
  return {
    get: getMaterial,
    emissive: getEmissive,
    decal: decals.decal,
    label: decals.label,
    number: decals.number,
    names: Object.keys(decalsL1),
    decalNames: decals.names,
    uniforms: sharedUniforms,
    update(_dt?: number): void {},
    /**
     * Stage material bakes across frames. Same texture sizes as sync `get` —
     * only spreads GPU work so boot/first-play hitch shrinks without cutting quality.tex.
     */
    prewarm(names?: readonly string[], opts?: { budgetMs?: number }): number {
      const queue = names ?? Object.keys(decalsL1);
      const budget = Math.max(1, opts?.budgetMs ?? 4);
      const started = performance.now();
      let baked = 0;
      for (const name of queue) {
        if (performance.now() - started > budget) {
          break;
        }
        getMaterial(name);
        baked += 1;
      }
      return baked;
    },
    /**
     * Follow a new quality preset's texture size: rebakes only the sets whose size changes, swaps the new textures onto
     * the materials that use them and frees the old ones. Returns how many sets were rebaked.
     */
    setTexSize(size: number): number {
      const next = pinnedTexSize || size || 1_024;
      if (next === requestedTexSize) return 0;
      requestedTexSize = next;
      baseTexSize = Math.min(next, 1_024);
      let rebaked = 0;
      for (const [key, old] of [...bakedSets.entries()] as [string, BakedTextureSet][]) {
        const stamp = atKey(decalsStamp, key) as TexStamp | undefined;
        if (!stamp || resolveTexSize(stamp) === old.size) continue;
        bakedSets.delete(key);
        bakeStats.sets -= 1;
        bakeStats.bytes -= old.size * old.size * 4 * 1.34 * 3;
        const fresh = bakeTextureSet(key);
        for (const mat of materialCache.values()) {
          if (mat.userData['set'] !== key || !(mat instanceof MeshStandardMaterial)) continue;
          mat.map = fresh.albedo;
          mat.normalMap = fresh.normal;
          mat.roughnessMap = fresh.orm;
          mat.metalnessMap = fresh.orm;
          mat.aoMap = fresh.orm;
        }
        ctx.render?.releaseBake?.([old.albedo, old.orm, old.normal]);
        rebaked += 1;
      }
      return rebaked;
    },
    stats() {
      return {
        sets: bakeStats.sets,
        textureMB: +(bakeStats.bytes / 1_048_576).toFixed(1),
        genMs: +bakeStats.ms.toFixed(0),
        decalMB: +(decals.bytes() / 1_048_576).toFixed(1),
      };
    },
    tileOf(name: string) {
      const def = atKey(decalsL1, name);
      const stamp = (() => {
        if (def) {
          return atKey(decalsStamp, def.set);
        }
        return undefined;
      })();
      return (() => {
        if (stamp) {
          return stamp.tile;
        }
        return 1;
      })();
    },
  };
};
const matsSharedNames = new Set([
  'gunmetal',
  'anodized_black',
  'polymer_black',
  'polymer_tan',
  'rubber',
  'carbon',
  'glove_fabric',
  'armor_white',
  'armor_orange',
]);
const chainlink = function chainlink(radius: number): SphereGeometry {
  const geo = new SphereGeometry(radius, 48, 32),
    uv = geo.attributes['uv'];
  for (let i = 0; i < readDefined(uv).count; i += 1) {
    readDefined(uv).setXY(
      i,
      readDefined(uv).getX(i) * 2 * Math.PI * radius,
      readDefined(uv).getY(i) * Math.PI * radius,
    );
  }
  return geo;
};
const chainlink2 = function chainlink2(width: number, height: number): PlaneGeometry {
  const geo = new PlaneGeometry(width, height),
    uv = geo.attributes['uv'];
  for (let i = 0; i < readDefined(uv).count; i += 1) {
    readDefined(uv).setXY(i, readDefined(uv).getX(i) * width, readDefined(uv).getY(i) * height);
  }
  return geo;
};
const showcaseMaterials = function showcaseMaterials(host: MatsShowcase) {
  const mats = host.mats,
    group = new Group();
  host.scene.add(group);
  const onlyList = (() => {
      if (host.params.only) {
        return host.params.only.split(',').filter(Boolean);
      }
      return null;
    })(),
    showDecals = !onlyList || onlyList.includes('decals'),
    matNames = (() => {
      if (onlyList) {
        return onlyList.filter((name: string): boolean => name !== 'decals');
      }
      return mats.names;
    })(),
    perRow = onlyList ? Math.max(1, matNames.length) : 10,
    spacingX = 1.9,
    spacingZ = 3.6,
    sphereGeo = chainlink(0.42),
    wallPlane = chainlink2(1.5, 1.5),
    floorPlane = chainlink2(1.5, 1.5).rotateX(-Math.PI / 2),
    place = (geo: BufferGeometry, mat: Material, x: number, y: number, z: number) => {
      const mesh = new Mesh(geo, mat);
      return (
        mesh.position.set(x, y, z),
        (mesh.castShadow = mesh.receiveShadow = true),
        group.add(mesh),
        mesh
      );
    };
  matNames.forEach((name: string, index: number): void => {
    const x = ((index % perRow) - (perRow - 1) / 2) * spacingX,
      z = -Math.floor(index / perRow) * spacingZ,
      mat = mats.get(
        name,
        (() => {
          if (name.startsWith('glass') || name === 'chainlink') {
            return { doubleSide: true };
          }
          return {};
        })(),
      );
    place(wallPlane, mat, x, 0.76, z);
    place(floorPlane, mat, x, 0.012, z + 1.1);
    place(
      sphereGeo,
      (() => {
        if (matsSharedNames.has(name)) {
          return mats.get(name, { triplanar: true });
        }
        return mat;
      })(),
      x,
      0.46,
      z + 1.25,
    );
  });
  let cam, target;
  const rowWidth = perRow * spacingX;
  (() => {
    if (onlyList && matNames.length) {
      return ((cam = [0.25 * rowWidth, 1.5, 2.6 + rowWidth * 0.42]), (target = [0, 0.62, 0.5]));
    }
    return ((cam = [0, 9.5, 12]), (target = [0, 0, -7]));
  })();
  if (showDecals) {
    const wallX = onlyList && !matNames.length ? 0 : rowWidth / 2 + 5.5,
      wallW = 8.4,
      wallH = 3.3;
    place(chainlink2(wallW, wallH), mats.get('paint_blue'), wallX, wallH / 2, -1);
    const sideWall = place(chainlink2(wallW, wallH), mats.get('concrete'), wallX, wallH / 2, -1.01);
    sideWall.position.x += wallW;
    const decalNames = mats.decalNames;
    let cursorX = -wallW / 2 + 0.25,
      cursorY = wallH - 0.75;
    const decalH = 0.62,
      placeDecal = (decal: DecalMesh, height: number, _unused: unknown = null): void => {
        const width = height * decal.aspect;
        if (cursorX + width > wallW * 1.5 - 0.2) {
          return;
        }
        if (cursorX < wallW / 2 && cursorX + width > wallW / 2 - 0.15) {
          cursorX = wallW / 2 + 0.25;
        }
        const mesh = new Mesh(new PlaneGeometry(width, height), decal.material);
        mesh.position.set(wallX + cursorX + width / 2, cursorY + height / 2, -0.996);
        mesh.renderOrder = 2;
        group.add(mesh);
        cursorX += width + 0.14;
      };
    [decalNames.slice(0, 9), decalNames.slice(9, 17), decalNames.slice(17)].forEach(
      (row: string[], rowIdx: number): void => {
        cursorX = -wallW / 2 + 0.25;
        cursorY = wallH - 0.75 - rowIdx * 0.78;
        row.forEach((name: string): void => {
          placeDecal(mats.decal(name), decalH);
        });
      },
    );
    cursorX = -wallW / 2 + 0.25;
    cursorY = wallH - 0.75 - 3 * 0.78 - 0.05;
    placeDecal(mats.label('NORTH BASIN  P9-0271', { color: 'white' }), 0.3);
    placeDecal(mats.label('MAX GROSS 30480 KG', { color: 'yellow', distress: 0.6 }), 0.22);
    placeDecal(mats.label('DANGER', { color: 'red', distress: 0.2 }), 0.3);
    placeDecal(mats.label('KEEP CLEAR', { color: 'black', font: 'sans' }), 0.25);
    placeDecal(mats.number(4), 0.3);
    placeDecal(mats.number(7), 0.3);
    if (onlyList && !matNames.length) {
      cam = [wallW / 2, 1.7, 7.2];
      target = [wallW / 2, 1.6, -1];
    }
  }
  return (
    host.params.wet !== undefined && (mats.uniforms.wet.value = +host.params.wet),
    log.info(`[mats] ${JSON.stringify(mats.stats())}`),
    { cam: cam, target: target, update(_unused: unknown = null): void {} }
  );
};
const materialsModule = {};
export {
  createMaterials,
  materialsModule,
  chainlink,
  matsSharedNames,
  chainlink2,
  showcaseMaterials,
};

/**
 * Ground assembly: pier ground, sea surface, rain, two plane reflections, water accumulation query, and water level advancement in each frame.
 * createGround / showcaseGround of world/ground.ts is called here.
 */
import { BoxGeometry, CylinderGeometry, DataTexture, Group, Mesh } from '../three/binds';
import type { Camera, Material, Object3D, PerspectiveCamera, WebGLRenderTarget } from 'three';
import type { CanvasRenderer, GameContext } from '../context';
import { cached } from '../core/bake-cache';
import { smoothstep } from '../core/prelude';
import { resolveLevelDef } from './levels';
import type { LevelTerrainDef } from './levels/types';
import { PUDDLE_DEPTH, createWater, fillMask, heightAt, type FieldOpts } from './apron-field';
import { makeDetailMaps } from './apron-maps';
import { buildApron, dataTexture, marksTexture, paintedArea } from './apron';
import { createMirror } from './mirror';
import { createRain } from './rain';
import { buildRainOcclusionTexture } from './rain-occlusion';
import { buildSea } from './sea';
import { QUAY } from './quay';

interface Box {
  min: { x: number; z: number };
  max: { x: number; z: number };
}
interface GroundHost {
  quality?: { tex?: number; planar?: number; rain?: number };
  scene: Object3D & { add(obj: Object3D): void; remove(obj: Object3D): void };
  mats: {
    get(name: string): Material;
    uniforms?: { wet?: { value: number } };
  };
  level?: { interiorBoxes?: Box[] };
  render?: {
    resolution?: { x: number; y: number };
    renderWorld: (camera: PerspectiveCamera, target: WebGLRenderTarget, slot?: number) => void;
    addPrePass?: (pass: (renderer: CanvasRenderer, sun: unknown, camera: Camera) => void) => void;
  };
  rng?: { fork?: () => () => number };
  camera?: Camera;
  events: { emit: (name: string, payload?: unknown) => void };
  ground?: unknown;
}

/** The address of this module: the production build with content hashing as a height map cache version (core/bake-cache.ts). */
const MODULE_URL = import.meta.url;
/** Fonts used for marking and spraying (loaded in index.html): first draw with the backup font, then redraw it after the official font is loaded. */
const FONT = '"Big Shoulders Display", "Barlow Condensed", Impact, "Arial Narrow", sans-serif';
/** How many meters per pixel in the height map: the puddle is one or two meters in size, the shader is interpolated three times, and no squares can be seen on the edge of a 20 cm grid (the quality of each image is the same, isPuddle matches the picture). */
const MASK_CELL = 0.2;
/** How wide is the ground plane outside the height map (m): Standing on the edge of the field and looking out, 30 m away is the distant land (world/harbour-skyline.ts) or the ground of the river bank. */
const APRON_MARGIN = 30;

type Rect = { x0: number; z0: number; w: number; h: number };
/** The range covered by the height map: 6 m from the level site and 2 m from the sea to the shoreline. */
const fieldRect = (t: LevelTerrainDef): Rect => {
  const x0 = t.min[0] - 6,
    z0 = t.min[1] - 6;
  return { x0, z0, w: t.quayX + 2 - x0, h: t.max[1] + 6 - z0 };
};
/** The range of the ground plane (and its plane reflection) is spread: the height map is spread towards the land, then APRON_MARGIN towards both ends, and towards the sea to the coastline. */
const apronRect = (field: Rect, quayX: number): Rect => {
  const x0 = field.x0 - APRON_MARGIN,
    z0 = field.z0 - APRON_MARGIN;
  return { x0, z0, w: quayX - x0, h: field.h + 2 * APRON_MARGIN };
};

/** Several textures on the ground: height mask (cached by level), details, reticle (redraw when the font is reached), and black map. */
const groundTextures = (ctx: GroundHost, opts: FieldOpts, base: string) => {
  const hiRes = (ctx.quality?.tex ?? 512) >= 1_024,
    detailRes = hiRes ? 512 : 256,
    mask = cached(`${MODULE_URL}|mask|${base}|${MASK_CELL}`, () =>
      fillMask(MASK_CELL, opts, QUAY.rails),
    ),
    maps = cached(`${MODULE_URL}|detail|${detailRes}`, () => makeDetailMaps(detailRes)),
    painted = paintedArea(opts.yard),
    marks = marksTexture(painted, { yard: opts.yard, font: FONT, hiRes }),
    black = new DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1);
  black.needsUpdate = true;
  void document.fonts
    ?.load(`900 40px ${FONT}`)
    .then(marks.redraw)
    .catch(() => {
      // If the font loading fails, just keep the version drawn with the backup font.
    });
  return {
    painted,
    textures: {
      mask: dataTexture(mask.data, mask.w, mask.h, { repeat: false, mips: false }),
      detail: dataTexture(maps.detail, detailRes, detailRes, { repeat: true, mips: true }),
      detailN: dataTexture(maps.normal, detailRes, detailRes, { repeat: true, mips: true }),
      marks: marks.tex,
      black,
    },
  };
};

/**
 * Water accumulation query: the depth of the water at (x, z) at this moment, whether it is a puddle, and how wet it is. Use the same water level and threshold as the ground shader (apron.wgsl) and rain splashes;
 * There should be no water at sea, indoors, or outside the height map; when the global humidity wet is 0 (?wet=0), the ground is dry.
 */
const waterQueries = (
  ctx: GroundHost,
  opts: FieldOpts,
  water: { level: number },
  rainLevel: () => number,
) => {
  const wetG = () => ctx.mats.uniforms?.wet?.value ?? 1,
    indoors = (x: number, z: number) =>
      (ctx.level?.interiorBoxes ?? []).some(
        (b) => x > b.min.x && x < b.max.x && z > b.min.z && z < b.max.z,
      ),
    depth = (x: number, z: number) => {
      const r = opts.rect;
      if (
        x > opts.quayX ||
        indoors(x, z) ||
        x < r.x0 ||
        x > r.x0 + r.w ||
        z < r.z0 ||
        z > r.z0 + r.h ||
        wetG() <= 0
      )
        return -1;
      return water.level - heightAt(x, z, opts);
    };
  return {
    /** Water depth (m, negative number is how much higher than the water surface). */
    puddleDepth: depth,
    /** Is it a puddle? */
    isPuddle: (x: number, z: number) => depth(x, z) > PUDDLE_DEPTH,
    /** How wet it is (0–1, calculated the same as wet in the ground shader): sea, puddle 1, indoor 0, the rest being wet from rain or puddle edges absorbing water, whichever is larger. */
    wetnessAt(x: number, z: number): number {
      if (x > opts.quayX) return 1;
      if (indoors(x, z)) return 0;
      const d = depth(x, z);
      if (d > PUDDLE_DEPTH) return 1;
      return wetG() * Math.max(0.8 * Math.min(1, rainLevel() * 2), smoothstep(-0.006, 0, d));
    },
  };
};

/** Build the ground. The returned object is ctx.ground: water accumulation query, sea surface height, rainfall, reflection switch, update of each frame. */
export const buildGround = async (raw: GameContext) => {
  const ctx = raw as unknown as GroundHost,
    level = resolveLevelDef(raw.params),
    { terrain } = level,
    harbour = level.base !== 'riverbank',
    opts: FieldOpts = {
      rect: fieldRect(terrain),
      quayX: terrain.quayX,
      yard: level.base === 'berth4',
    },
    plane = apronRect(opts.rect, terrain.quayX),
    { painted, textures } = groundTextures(ctx, opts, level.base),
    occ = buildRainOcclusionTexture(raw.physics?.boxes ?? [], opts.rect, terrain.groundY),
    apron = buildApron(
      { ...textures, occ },
      opts.rect,
      painted,
      plane,
      ctx.mats.uniforms?.wet ?? { value: 1 },
    ),
    sea = buildSea(raw, terrain, textures, { swell: harbour, ship: harbour }),
    rain = createRain(ctx, {
      mask: textures.mask,
      occ,
      maskRect: opts.rect,
      water: apron.uniforms.uWater,
      quayX: terrain.quayX,
      groundY: terrain.groundY,
      seaY: terrain.seaY,
    }),
    water = createWater(rain.rainLevel),
    root = new Group();
  root.name = 'ground';
  root.add(apron.mesh, sea.mesh, sea.skirt, rain.streaks, rain.drips, rain.splash);
  ctx.scene.add(root);
  const mirrors = groundMirrors(ctx, root, terrain, plane, {
    meshes: { apron: apron.mesh, sea: sea.mesh },
    rain: [rain.streaks, rain.drips, rain.splash],
    uniforms: { apron: apron.uniforms, sea: sea.uniforms },
  });
  apron.uniforms.uWater.value.x = water.level;
  let time = 0;
  return {
    root,
    apron: apron.mesh,
    sea: sea.mesh,
    rain: rain.streaks,
    planar: mirrors.apron,
    reflectionTarget: mirrors.apron.target,
    reflectionCamera: mirrors.apron.camera,
    maskTexture: textures.mask,
    uniforms: apron.uniforms,
    ...waterQueries(ctx, opts, water, () => rain.rainLevel),
    seaHeight: (x: number, z: number) => sea.heightAt(x, z),
    setRain(value: number): void {
      rain.setRain(value);
    },
    get rainLevel() {
      return rain.rainLevel;
    },
    setReflections(enabled: boolean): void {
      mirrors.apron.enabled = enabled;
      mirrors.sea.enabled = enabled;
    },
    update(dt: number): void {
      time += dt;
      rain.update(dt);
      water.update(dt, rain.rainLevel);
      apron.uniforms.uTime.value = time % 600;
      apron.uniforms.uRain.value = rain.rainLevel;
      apron.uniforms.uWater.value.x = water.level;
      sea.update(dt, rain.rainLevel);
    },
  };
};

/** There is a plane reflection (world/mirror.ts) on the dock ground (apron plane) and on the sea surface. */
const groundMirrors = (
  ctx: GroundHost,
  root: Group,
  terrain: LevelTerrainDef,
  plane: Rect,
  parts: {
    meshes: { apron: Mesh; sea: Mesh };
    rain: Object3D[];
    uniforms: {
      apron: Parameters<typeof createMirror>[1];
      sea: Parameters<typeof createMirror>[1];
    };
  },
) => {
  const { meshes, rain: rainMeshes, uniforms } = parts,
    apron = createMirror(ctx, uniforms.apron, {
      name: 'planarReflection',
      slot: 0,
      planeY: terrain.groundY,
      scale: 1,
      area: { x0: plane.x0, x1: plane.x0 + plane.w, z0: plane.z0, z1: plane.z0 + plane.h },
      hide: [meshes.apron, meshes.sea, ...rainMeshes],
    }),
    // Reflection on the sea surface: The waves shatter the reflection and no details can be seen. The resolution is 40%; when the camera orientation does not change significantly, it is drawn every three frames (moving things will be delayed by up to two frames in the reflection, about 33 ms)
    sea = createMirror(ctx, uniforms.sea, {
      name: 'seaReflection',
      slot: 1,
      planeY: terrain.seaY,
      scale: 0.4,
      every: 3,
      // Things on land that are 20 meters away from the shore are not reflected on the sea (if they turn under the water, they are still under the land)
      only: {
        scene: { traverseVisible: (fn) => (root.parent ?? root).traverseVisible(fn) },
        keep: (c, r) => c.x + r > terrain.quayX - 20,
      },
      area: { x0: terrain.quayX, x1: terrain.quayX + 880, z0: -880, z1: 880 },
      hide: [meshes.sea, meshes.apron, ...rainMeshes],
    });
  ctx.render?.addPrePass?.(apron.pass);
  ctx.render?.addPrePass?.(sea.pass);
  return { apron, sea };
};

/**
 * The display scene on the ground (?show=ground): ground, sea surface, rain, add a few reference objects (containers, oil barrels, street lamp poles), stand in front of the dock and look towards the yard.
 * First remove the floor used for display in the scene (a flat plate on which the showcase shell is placed).
 */
export const groundShowcase = async (raw: GameContext) => {
  const ctx = raw as unknown as GroundHost;
  const floor = ctx.scene.children.find((o) => (o as Mesh).isMesh && o.name === 'showcase-floor');
  if (floor) ctx.scene.remove(floor);
  ctx.ground = await buildGround(raw);
  const props = new Group(),
    add = (mesh: Mesh, x: number, y: number, z: number) => {
      mesh.position.set(x, y, z);
      mesh.castShadow = mesh.receiveShadow = true;
      props.add(mesh);
    };
  // One 40-foot box, one 20-foot box (ISO shape 12.19 / 6.06 × 2.44 × 2.59 m), two 200 L oil drums, and one street light pole
  add(new Mesh(new BoxGeometry(12.19, 2.59, 2.44), ctx.mats.get('paint_blue')), -2, 1.295, 6);
  add(new Mesh(new BoxGeometry(6.06, 2.59, 2.44), ctx.mats.get('paint_red')), 6, 1.295, -3);
  add(new Mesh(new CylinderGeometry(0.29, 0.29, 0.88, 20), ctx.mats.get('steel_rust')), 9, 0.44, 4);
  add(
    new Mesh(new CylinderGeometry(0.29, 0.29, 0.88, 20), ctx.mats.get('plastic_blue')),
    9.7,
    0.44,
    4.5,
  );
  add(new Mesh(new CylinderGeometry(0.08, 0.1, 8, 10), ctx.mats.get('steel_galv')), 14, 4, 0);
  ctx.scene.add(props);
  return { cam: [QUAY.x - 3, 1.65, -4], target: [-10, 0.3, 4] };
};

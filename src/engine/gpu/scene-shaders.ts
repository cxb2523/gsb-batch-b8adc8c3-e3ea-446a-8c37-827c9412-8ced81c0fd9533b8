/**
 * Scene WGSL: static / instanced / skinned vertex entry points share one three r180 MeshStandardMaterial lighting (GGX),
 * with maps (map / normalMap / ORM) and a port of WebGL materials/decals.ts applyDecalPatch (triplanar, tint, wet, macro variation).
 * Layout matches scene-draw.ts FRAME / OBJ writes one-to-one — change both sides together.
 */

import commonWgsl from './wgsl/scene/common.wgsl?raw';
import objSingleWgsl from './wgsl/scene/obj-single.wgsl?raw';
import objStorageWgsl from './wgsl/scene/obj-storage.wgsl?raw';
import lightingWgsl from './wgsl/scene/lighting.wgsl?raw';
import drawWgsl from './wgsl/scene/draw.wgsl?raw';
import shadowWgsl from './wgsl/scene/shadow.wgsl?raw';

const COMMON = `\n${commonWgsl}`;

/**
 * Shared lighting: frame bindings (group 0), per-object read-only storage (group 1, dynamic offset for custom materials),
 * three r180 physical BRDF, IBL sampling, PCSS sun shadows. Custom materials (sea, wet ground…) use this; no group-2 material bindings.
 */
export const SCENE_LIGHTING_WGSL: string = `\n${COMMON}\n${objSingleWgsl}\n${lightingWgsl}`;

/** Scene PBR shader: group 1 uses one large StorageBuffer (array<Obj>); static/skinned index via instance_index. */
export const SCENE_DRAW_SHADER: string = `\n${COMMON}\n${objStorageWgsl}\n${lightingWgsl}\n${drawWgsl}`;

/** Shadow shader: group 1 uses one large StorageBuffer (array<Obj>). */
export const SCENE_SHADOW_SHADER: string = `\n${COMMON}\n${objStorageWgsl}\n${shadowWgsl}`;

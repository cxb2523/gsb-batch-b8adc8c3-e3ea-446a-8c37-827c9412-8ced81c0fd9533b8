/**
 * Scene object shapes read on the extract side (duck types for shim BufferGeometry / BufferAttribute / Texture).
 * Renderer (gpu/) does not read these—only data from resources.ts and extract.ts.
 */

export type AttrLike = {
  count: number;
  itemSize: number;
  normalized?: boolean;
  array: ArrayLike<number>;
  getX(i: number): number;
  getY(i: number): number;
  getZ(i: number): number;
  getW?(i: number): number;
  needsUpdate?: boolean;
  isInstancedBufferAttribute?: boolean;
};
export type GeometryLike = {
  attributes: Record<string, AttrLike | undefined>;
  index: AttrLike | null;
  /** InstancedBufferGeometry: instance count (default Infinity = length of instanced attrs). */
  instanceCount?: number;
  /** Hand-set bounding sphere (skinned / displaced meshes); preferred when present. */
  boundingSphere?: { center: { x: number; y: number; z: number }; radius: number } | null;
};

export type TextureLike = {
  image?: unknown;
  needsUpdate?: boolean;
  flipY?: boolean;
  colorSpace?: string;
  wrapS?: number;
  wrapT?: number;
  generateMipmaps?: boolean;
  anisotropy?: number;
  offset?: { x: number; y: number };
  repeat?: { x: number; y: number };
  center?: { x: number; y: number };
  rotation?: number;
};

/** three Texture.updateMatrix (setUvTransform): uv' = M·(uv,1); writes 6 floats in place (no alloc). */
export const writeUvTransformRows = (
  tex: TextureLike | null | undefined,
  out: [number, number, number, number, number, number],
): [number, number, number, number, number, number] => {
  if (!tex) {
    out[0] = 1;
    out[1] = 0;
    out[2] = 0;
    out[3] = 0;
    out[4] = 1;
    out[5] = 0;
    return out;
  }
  const ox = tex.offset?.x ?? 0;
  const oy = tex.offset?.y ?? 0;
  const rx = tex.repeat?.x ?? 1;
  const ry = tex.repeat?.y ?? 1;
  const cx = tex.center?.x ?? 0;
  const cy = tex.center?.y ?? 0;
  const r = tex.rotation ?? 0;
  const c = r === 0 ? 1 : Math.cos(r);
  const s = r === 0 ? 0 : Math.sin(r);
  out[0] = rx * c;
  out[1] = rx * s;
  out[2] = -rx * (c * cx + s * cy) + cx + ox;
  out[3] = -ry * s;
  out[4] = ry * c;
  out[5] = -ry * (-s * cx + c * cy) + cy + oy;
  return out;
};

/** three Texture.updateMatrix (setUvTransform): uv' = M·(uv,1); returns 6 floats as two rows. */
export const uvTransformRows = (
  tex: TextureLike | null | undefined,
): [number, number, number, number, number, number] =>
  writeUvTransformRows(tex, [1, 0, 0, 0, 1, 0]);

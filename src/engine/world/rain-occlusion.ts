/**
 * Top-down rain occlusion height map baked once per level from static physics collider AABBs.
 *
 * Encodes the highest overhead solid surface (containers, roofs, canopies, crane decks) above
 * `groundY` in [0..RAIN_OCC_MAX_H] meters into the R channel (0 = open sky, 255 = >= 24 m).
 * Sampled by `rain-streaks.wgsl`, `rain-splash.wgsl`, and `apron.wgsl` at zero per-frame bake cost.
 */
import {
  ClampToEdgeWrapping,
  DataTexture,
  LinearFilter,
  RGBAFormat,
  UnsignedByteType,
} from '../three/binds';

export const RAIN_OCC_MAX_H = 24;
export const RAIN_OCC_RES = 256;

export interface OcclusionBox {
  min: { x: number; y: number; z: number };
  max: { x: number; y: number; z: number };
}

export interface OcclusionRect {
  x0: number;
  z0: number;
  w: number;
  h: number;
}

/** Rasterize overhead static boxes (> groundY + 0.5 m) into an RGBA8 top-down shelter height buffer. */
export function fillRainOcclusion(
  boxes: ReadonlyArray<OcclusionBox>,
  rect: OcclusionRect,
  groundY: number,
  res = RAIN_OCC_RES,
): Uint8Array {
  const data = new Uint8Array(res * res * 4);
  for (let i = 3; i < data.length; i += 4) {
    data[i] = 255;
  }
  if (rect.w <= 0 || rect.h <= 0 || boxes.length === 0) {
    return data;
  }
  const invW = res / rect.w;
  const invH = res / rect.h;
  for (const box of boxes) {
    const height = box.max.y - groundY;
    // Skip low curbs / floor slabs so pavement stays rain-exposed
    if (height <= 0.5) continue;
    const encoded = Math.min(255, Math.max(1, Math.round((height / RAIN_OCC_MAX_H) * 255)));
    const c0 = Math.max(0, Math.floor((box.min.x - rect.x0) * invW));
    const c1 = Math.min(res - 1, Math.floor((box.max.x - rect.x0) * invW));
    const r0 = Math.max(0, Math.floor((box.min.z - rect.z0) * invH));
    const r1 = Math.min(res - 1, Math.floor((box.max.z - rect.z0) * invH));
    if (c0 > c1 || r0 > r1) continue;
    for (let r = r0; r <= r1; r += 1) {
      const row = r * res;
      for (let c = c0; c <= c1; c += 1) {
        const idx = (row + c) * 4;
        if (encoded > data[idx]!) {
          data[idx] = encoded;
        }
      }
    }
  }
  return data;
}

/** Build a GPU-ready top-down rain occlusion DataTexture for the current level. */
export function buildRainOcclusionTexture(
  boxes: ReadonlyArray<OcclusionBox>,
  rect: OcclusionRect,
  groundY: number,
  res = RAIN_OCC_RES,
): DataTexture {
  const data = fillRainOcclusion(boxes, rect, groundY, res);
  const tex = new DataTexture(data, res, res, RGBAFormat, UnsignedByteType);
  tex.wrapS = tex.wrapT = ClampToEdgeWrapping;
  tex.magFilter = tex.minFilter = LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * 几何体合并工具（核心层，供 props/、world/、systems/ 共用）。
 * 保留索引缓冲，避免 `.toNonIndexed()` 带来的 3–6× 顶点膨胀与标量读写开销。
 */
import { BufferAttribute, BufferGeometry } from '../three/binds';

const vertexCount = (geo: BufferGeometry): number => geo.getAttribute('position')?.count ?? 0;

/** 把单个属性快速拷贝进目标 Float32Array；缺省时填充 fallback（color 填 1，uv 填 0）。 */
const copyAttr = (
  dst: Float32Array,
  vertOffset: number,
  n: number,
  itemSize: number,
  attr: BufferAttribute | undefined,
  fallback: number,
): void => {
  const base = vertOffset * itemSize;
  const len = n * itemSize;
  if (!attr) {
    if (fallback !== 0) dst.fill(fallback, base, base + len);
    return;
  }
  const arr = attr.array;
  if (arr instanceof Float32Array && arr.length >= len && attr.itemSize === itemSize) {
    dst.set(arr.length === len ? arr : arr.subarray(0, len), base);
    return;
  }
  if (itemSize === 3) {
    for (let i = 0; i < n; i += 1) {
      const o = base + i * 3;
      dst[o] = attr.getX(i);
      dst[o + 1] = attr.getY(i);
      dst[o + 2] = attr.getZ(i);
    }
  } else {
    for (let i = 0; i < n; i += 1) {
      const o = base + i * 2;
      dst[o] = attr.getX(i);
      dst[o + 1] = attr.getY(i);
    }
  }
};

/**
 * 合并多个几何体（补齐 position / normal / uv / color）。
 * 任一输入带 index 时输出统一索引几何（Uint16 / Uint32）；全部非索引时保持非索引。
 */
export const merge = (parts: BufferGeometry[]): BufferGeometry => {
  let vertTotal = 0;
  let idxTotal = 0;
  let anyIndexed = false;
  for (let p = 0; p < parts.length; p += 1) {
    const part = parts[p]!;
    const n = vertexCount(part);
    if (n === 0) continue;
    vertTotal += n;
    if (part.index) {
      anyIndexed = true;
      idxTotal += part.index.count;
    } else {
      idxTotal += n;
    }
  }

  const position = new Float32Array(vertTotal * 3);
  const normal = new Float32Array(vertTotal * 3);
  const uv = new Float32Array(vertTotal * 2);
  const color = new Float32Array(vertTotal * 3);
  const index = anyIndexed
    ? vertTotal > 65_535
      ? new Uint32Array(idxTotal)
      : new Uint16Array(idxTotal)
    : null;

  let vAt = 0;
  let iAt = 0;
  for (let p = 0; p < parts.length; p += 1) {
    const part = parts[p]!;
    const n = vertexCount(part);
    if (n === 0) continue;
    if (!part.getAttribute('normal')) {
      part.computeVertexNormals();
    }
    copyAttr(position, vAt, n, 3, part.getAttribute('position'), 0);
    copyAttr(normal, vAt, n, 3, part.getAttribute('normal'), 1);
    copyAttr(uv, vAt, n, 2, part.getAttribute('uv'), 0);
    copyAttr(color, vAt, n, 3, part.getAttribute('color'), 1);

    if (index) {
      const srcIdx = part.index;
      if (srcIdx) {
        const srcArr = srcIdx.array;
        const cnt = srcIdx.count;
        for (let k = 0; k < cnt; k += 1) {
          index[iAt + k] = (srcArr[k] as number) + vAt;
        }
        iAt += cnt;
      } else {
        for (let k = 0; k < n; k += 1) {
          index[iAt + k] = vAt + k;
        }
        iAt += n;
      }
    }
    vAt += n;
  }

  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(position, 3));
  geo.setAttribute('normal', new BufferAttribute(normal, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setAttribute('color', new BufferAttribute(color, 3));
  if (index) {
    geo.setIndex(new BufferAttribute(index, 1));
  }
  geo.computeBoundingSphere();
  return geo;
};

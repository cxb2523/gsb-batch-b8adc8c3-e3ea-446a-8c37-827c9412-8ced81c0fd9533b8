/**
 * Shared helpers for first-person models (rifle, hands): vertex colors and geometry merge.
 */
import { BufferAttribute, BufferGeometry } from '../../three/binds';

export type RGB = readonly [number, number, number];

/** Small deterministic noise 0..1 for vertex color variation so large flats do not look like plastic. */
const hash = (x: number, y: number, z: number): number => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43_758.545_3;
  return s - Math.floor(s);
};

/** 给几何体写顶点色：基色乘一点按位置变化的明暗。 */
export const paint = (geo: BufferGeometry, color: RGB, grain = 0.08): BufferGeometry => {
  const pos = geo.getAttribute('position');
  if (!pos) {
    return geo;
  }
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    const shade =
      1 -
      grain / 2 +
      grain *
        hash(
          Math.round(pos.getX(i) * 90),
          Math.round(pos.getY(i) * 90),
          Math.round(pos.getZ(i) * 90),
        );
    colors[i * 3] = color[0] * shade;
    colors[i * 3 + 1] = color[1] * shade;
    colors[i * 3 + 2] = color[2] * shade;
  }
  geo.setAttribute('color', new BufferAttribute(colors, 3));
  return geo;
};

export { merge } from '../../core/geometry-merge';

/** Bevel multiplier the weapon extrusions apply to their authored bevels: edges wide enough to catch a highlight. */
export const EDGE_SOFTEN = 1.6;
/** Rounded bevel profile segments for weapon extrusions (a quarter circle). */
export const EDGE_SEGMENTS = 3;

type Pt = readonly [number, number];

/**
 * Rounds the corners of a closed outline with small arcs (radius r, shrunk where the edges are short), so the edges
 * that run along an extrusion are soft too, not only the cap rims ExtrudeGeometry bevels. Nearly straight vertices
 * stay as they are.
 */
export const filletOutline = (outline: readonly Pt[], r: number, steps = 3): Pt[] => {
  const n = outline.length;
  if (r <= 0 || n < 3) return outline.slice();
  const out: Pt[] = [];
  for (let i = 0; i < n; i += 1) {
    const p = outline[i]!,
      a = outline[(i + n - 1) % n]!,
      b = outline[(i + 1) % n]!;
    const ax = a[0] - p[0],
      ay = a[1] - p[1],
      bx = b[0] - p[0],
      by = b[1] - p[1],
      la = Math.hypot(ax, ay),
      lb = Math.hypot(bx, by);
    if (la < 1e-7 || lb < 1e-7) {
      out.push(p);
      continue;
    }
    // Turning angle: skip near-straight vertices (an arc there adds vertices and nothing visible)
    const cos = (ax * bx + ay * by) / (la * lb);
    if (cos < -0.966) {
      out.push(p);
      continue;
    }
    const rr = Math.min(r, la * 0.4, lb * 0.4),
      s: Pt = [p[0] + (ax / la) * rr, p[1] + (ay / la) * rr],
      e: Pt = [p[0] + (bx / lb) * rr, p[1] + (by / lb) * rr];
    // Quadratic Bézier with the corner as control point: tangent to both edges
    for (let k = 0; k <= steps; k += 1) {
      const t = k / steps,
        u = 1 - t;
      out.push([
        u * u * s[0] + 2 * u * t * p[0] + t * t * e[0],
        u * u * s[1] + 2 * u * t * p[1] + t * t * e[1],
      ]);
    }
  }
  return out;
};

/**
 * Smooth normals across edges sharper than `creaseDeg` only (three's toCreasedNormals): rounded bevels and arcs shade
 * as curves while the flat faces stay flat. Works on non-indexed geometry (an indexed one is expanded first).
 */
export const creaseNormals = (geo: BufferGeometry, creaseDeg = 45): BufferGeometry => {
  const g = geo.index ? geo.toNonIndexed() : geo;
  const pos = g.getAttribute('position');
  if (!pos) return g;
  const count = pos.count,
    faces = Math.floor(count / 3),
    area = new Float32Array(faces * 3),
    unit = new Float32Array(faces * 3);
  for (let f = 0; f < faces; f += 1) {
    const i = f * 3,
      ax = pos.getX(i),
      ay = pos.getY(i),
      az = pos.getZ(i),
      ux = pos.getX(i + 1) - ax,
      uy = pos.getY(i + 1) - ay,
      uz = pos.getZ(i + 1) - az,
      vx = pos.getX(i + 2) - ax,
      vy = pos.getY(i + 2) - ay,
      vz = pos.getZ(i + 2) - az,
      nx = uy * vz - uz * vy,
      ny = uz * vx - ux * vz,
      nz = ux * vy - uy * vx,
      len = Math.hypot(nx, ny, nz) || 1;
    area.set([nx, ny, nz], f * 3);
    unit.set([nx / len, ny / len, nz / len], f * 3);
  }
  const groups = new Map<string, number[]>();
  for (let i = 0; i < count; i += 1) {
    const key = `${Math.round(pos.getX(i) * 1e5)},${Math.round(pos.getY(i) * 1e5)},${Math.round(pos.getZ(i) * 1e5)}`;
    const list = groups.get(key);
    if (list) list.push(i);
    else groups.set(key, [i]);
  }
  const limit = Math.cos((creaseDeg * Math.PI) / 180),
    normals = new Float32Array(count * 3);
  for (const list of groups.values()) {
    for (const i of list) {
      const f = Math.floor(i / 3);
      let sx = 0,
        sy = 0,
        sz = 0;
      for (const j of list) {
        const h = Math.floor(j / 3);
        if (
          unit[f * 3]! * unit[h * 3]! +
            unit[f * 3 + 1]! * unit[h * 3 + 1]! +
            unit[f * 3 + 2]! * unit[h * 3 + 2]! >=
          limit
        ) {
          sx += area[h * 3]!;
          sy += area[h * 3 + 1]!;
          sz += area[h * 3 + 2]!;
        }
      }
      const len = Math.hypot(sx, sy, sz) || 1;
      normals[i * 3] = sx / len;
      normals[i * 3 + 1] = sy / len;
      normals[i * 3 + 2] = sz / len;
    }
  }
  g.setAttribute('normal', new BufferAttribute(normals, 3));
  return g;
};

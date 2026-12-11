/**
 * Common modeling tools for props: geometric parts, vertex distressing, merging by material, decals, and caching.
 *
 * A prop is a Group: each material is combined into a mesh (the vertex color is multiplied by the material color to do shading and dirt), and the decals are individually meshed.
 * The local coordinates of the props: the origin is at the center of the ground, y points upward; userData.size is the outline size (x, y, z), and userData.colliders is the collision box.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  Group,
  LatheGeometry,
  Matrix4,
  Mesh,
  Object3D,
  PlaneGeometry,
  Quaternion,
  Euler,
  Shape,
  TorusGeometry,
  Vector2,
  Vector3,
} from '../three/binds';
import { merge } from '../core/geometry-merge';
import type { GameContext } from '../context';
import { matsOf } from './runtime';

export type V3 = readonly [number, number, number];
export type RGB = readonly [number, number, number];
export type P2 = readonly [number, number];

/** Placement: position, Euler angles (XYZ, radians), scaling. */
interface Pose {
  p?: V3;
  r?: V3;
  s?: number | V3;
}

export const pose = (geo: BufferGeometry, at: Pose): BufferGeometry => {
  const s = at.s ?? 1,
    scale = typeof s === 'number' ? new Vector3(s, s, s) : new Vector3(...s),
    q = new Quaternion().setFromEuler(new Euler(...(at.r ?? [0, 0, 0]))),
    m = new Matrix4().compose(new Vector3(...(at.p ?? [0, 0, 0])), q, scale);
  return geo.applyMatrix4(m);
};

/** Each edge is divided into approximately how long: the large surface must have enough vertices so that the gradient of ground shadows and dirt can be smooth. */
const segs = (len: number, step = 0.12): number =>
  Math.max(1, Math.min(24, Math.round(len / step)));

/** Square (center at the origin), the number of segments is determined by size. */
export const box = (w: number, h: number, d: number, step = 0.4): BufferGeometry =>
  boxGeometry(w, h, d, segs(w, step), segs(h, step), segs(d, step));

/**
 * 带分段的索引方块：每个面是一张 (nu+1)×(nv+1) 顶点网格，法线朝外。
 * 相比非索引 6 顶点/格，顶点数降低 ~60%–75%，与 indexed merge 配合零膨胀。
 */
const boxGeometry = (w: number, h: number, d: number, sx: number, sy: number, sz: number) => {
  const faces: [V3, V3, V3, number, number, number, number, number][] = [
    [[1, 0, 0], [0, 0, -1], [0, 1, 0], d, h, sz, sy, w],
    [[-1, 0, 0], [0, 0, 1], [0, 1, 0], d, h, sz, sy, w],
    [[0, 1, 0], [1, 0, 0], [0, 0, -1], w, d, sx, sz, h],
    [[0, -1, 0], [1, 0, 0], [0, 0, 1], w, d, sx, sz, h],
    [[0, 0, 1], [1, 0, 0], [0, 1, 0], w, h, sx, sy, d],
    [[0, 0, -1], [-1, 0, 0], [0, 1, 0], w, h, sx, sy, d],
  ];
  let totalVerts = 0;
  let totalIdx = 0;
  for (const f of faces) {
    totalVerts += (f[5] + 1) * (f[6] + 1);
    totalIdx += f[5] * f[6] * 6;
  }
  const pos = new Float32Array(totalVerts * 3);
  const nrm = new Float32Array(totalVerts * 3);
  const uv = new Float32Array(totalVerts * 2);
  const idx = totalVerts > 65_535 ? new Uint32Array(totalIdx) : new Uint16Array(totalIdx);
  let vAt = 0;
  let iAt = 0;
  for (const [n, u, v, lu, lv, nu, nv, depth] of faces) {
    const base = vAt;
    const halfD = depth * 0.5;
    const stride = nv + 1;
    for (let i = 0; i <= nu; i += 1) {
      const fu = i / nu;
      const a = (fu - 0.5) * lu;
      for (let j = 0; j <= nv; j += 1) {
        const fv = j / nv;
        const b = (fv - 0.5) * lv;
        const o3 = vAt * 3;
        const o2 = vAt * 2;
        pos[o3] = n[0] * halfD + u[0] * a + v[0] * b;
        pos[o3 + 1] = n[1] * halfD + u[1] * a + v[1] * b;
        pos[o3 + 2] = n[2] * halfD + u[2] * a + v[2] * b;
        nrm[o3] = n[0];
        nrm[o3 + 1] = n[1];
        nrm[o3 + 2] = n[2];
        uv[o2] = fu * lu;
        uv[o2 + 1] = fv * lv;
        vAt += 1;
      }
    }
    for (let i = 0; i < nu; i += 1) {
      for (let j = 0; j < nv; j += 1) {
        const v0 = base + i * stride + j;
        const v1 = base + (i + 1) * stride + j;
        const v2 = base + (i + 1) * stride + (j + 1);
        const v3 = base + i * stride + (j + 1);
        idx[iAt] = v0;
        idx[iAt + 1] = v1;
        idx[iAt + 2] = v2;
        idx[iAt + 3] = v0;
        idx[iAt + 4] = v2;
        idx[iAt + 5] = v3;
        iAt += 6;
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(pos, 3));
  geo.setAttribute('normal', new BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new BufferAttribute(uv, 2));
  geo.setIndex(new BufferAttribute(idx, 1));
  return geo;
};

/**
 * Chamfered square (center at the origin): six faces with one chamfer width inward, one bevel on each of the twelve edges, and one triangle on each of the eight corners, a total of 44 triangles.
 * The normal of each face is flat, the highlight falls on the beveled edge, and the edge looks rounded.
 */
export const bevelBox = (w: number, h: number, d: number, bevel = 0.008): BufferGeometry => {
  const b = Math.max(0, Math.min(bevel, w / 4, h / 4, d / 4)),
    half = [w / 2, h / 2, d / 2],
    // Corner point: close to the outer surface on one axis, and draw inward on the other two axes b
    pt = (sx: number, sy: number, sz: number, onAxis: number): number[] =>
      [sx, sy, sz].map((sgn, k) => sgn * (k === onAxis ? half[k]! : half[k]! - b)),
    pos: number[] = [],
    nrm: number[] = [],
    uv: number[] = [];
  /** A convex polygonal surface: determine the outward winding direction according to the direction of the center of mass, and triangulate the sector. */
  const face = (pts: number[][]) => {
    const c = [0, 1, 2].map((k) => pts.reduce((a, p) => a + p[k]!, 0) / pts.length),
      e1 = pts[1]!.map((v, k) => v - pts[0]![k]!),
      e2 = pts[2]!.map((v, k) => v - pts[0]![k]!),
      n = [
        e1[1]! * e2[2]! - e1[2]! * e2[1]!,
        e1[2]! * e2[0]! - e1[0]! * e2[2]!,
        e1[0]! * e2[1]! - e1[1]! * e2[0]!,
      ];
    const ordered = n[0]! * c[0]! + n[1]! * c[1]! + n[2]! * c[2]! < 0 ? [...pts].reverse() : pts,
      len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1,
      out = (n[0]! * c[0]! + n[1]! * c[1]! + n[2]! * c[2]! < 0 ? -1 : 1) / len,
      fn = n.map((v) => v * out),
      // uv is projected according to the two largest components in the surface (units are meters, consistent with box)
      axis = [0, 1, 2].sort((a, z) => Math.abs(fn[a]!) - Math.abs(fn[z]!));
    for (let k = 1; k < ordered.length - 1; k += 1) {
      for (const p of [ordered[0]!, ordered[k]!, ordered[k + 1]!]) {
        pos.push(...p);
        nrm.push(...fn);
        uv.push(p[axis[0]!]!, p[axis[1]!]!);
      }
    }
  };
  const S = [-1, 1];
  // six main sides
  for (let a = 0; a < 3; a += 1) {
    for (const s of S) {
      const quad: number[][] = [];
      for (const [u, v] of [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ]) {
        const sg = [0, 0, 0];
        sg[a] = s;
        sg[(a + 1) % 3] = u!;
        sg[(a + 2) % 3] = v!;
        quad.push(pt(sg[0]!, sg[1]!, sg[2]!, a));
      }
      face(quad);
    }
  }
  if (b > 0) {
    // Twelve edges: between the two faces a and c, along the third axis e
    for (let a = 0; a < 3; a += 1) {
      const c = (a + 1) % 3,
        e = (a + 2) % 3;
      for (const sa of S) {
        for (const sc of S) {
          const quad: number[][] = [];
          for (const [onAxis, se] of [
            [a, -1],
            [a, 1],
            [c, 1],
            [c, -1],
          ] as const) {
            const sg = [0, 0, 0];
            sg[a] = sa;
            sg[c] = sc;
            sg[e] = se;
            quad.push(pt(sg[0]!, sg[1]!, sg[2]!, onAxis));
          }
          face(quad);
        }
      }
    }
    // eight corners
    for (const sx of S) {
      for (const sy of S) {
        for (const sz of S) {
          face([pt(sx, sy, sz, 0), pt(sx, sy, sz, 1), pt(sx, sy, sz, 2)]);
        }
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('normal', new BufferAttribute(new Float32Array(nrm), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  return geo;
};

/** Vertical cylinder (center at origin). */
export const cyl = (
  rTop: number,
  rBottom: number,
  h: number,
  seg = 16,
  open = false,
  hSeg = segs(h, 0.3),
) => new CylinderGeometry(rTop, rBottom, h, seg, hSeg, open);

/** Body of revolution: Profile [radius, y], one revolution around the y-axis. */
export const lathe = (profile: readonly P2[], seg = 24): BufferGeometry =>
  new LatheGeometry(
    profile.map(([r, y]) => new Vector2(Math.max(r, 1e-4), y)),
    seg,
  );

/** Ring (in the xz plane, about the y axis). */
export const ring = (radius: number, tube: number, seg = 24, tubeSeg = 6): BufferGeometry =>
  new TorusGeometry(radius, tube, tubeSeg, seg).rotateX(Math.PI / 2);

/** A round rod between two points. */
export const rod = (a: V3, b: V3, r: number, seg = 6): BufferGeometry => {
  const from = new Vector3(...a),
    to = new Vector3(...b),
    dir = to.clone().sub(from),
    len = dir.length(),
    geo = new CylinderGeometry(r, r, len, seg, 1),
    q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
  return geo.applyMatrix4(
    new Matrix4().compose(from.add(to).multiplyScalar(0.5), q, new Vector3(1, 1, 1)),
  );
};

/** The planar profile (x, y) is extruded along z at depth (z at ±depth/2), with a slight chamfer. */
export const slab = (outline: readonly P2[], depth: number, bevel = 0.003): BufferGeometry => {
  const b = Math.min(bevel, depth / 3),
    geo = new ExtrudeGeometry(new Shape(outline.map(([x, y]) => new Vector2(x, y))), {
      depth: Math.max(1e-4, depth - 2 * b),
      bevelEnabled: b > 0,
      bevelThickness: b,
      bevelSize: b,
      bevelOffset: -b,
      bevelSegments: 1,
      curveSegments: 6,
    });
  return geo.translate(0, 0, -(depth - 2 * b) / 2);
};

/** Reproducible random numbers (mulberry32). */
const rng = (seed: number) => {
  let s = (seed * 2_654_435_761) | 0;
  return (): number => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
};

/**
 * Grid hashing (the output permutation of PCG, three coordinates are nested and fed in) and value noise (three-dimensional, fifth-order smooth interpolation) are for old use.
 */
const pcg = (v: number): number => {
  const state = (Math.imul(v, 747_796_405) + 2_891_336_453) | 0,
    word = Math.imul((state >>> ((state >>> 28) + 4)) ^ state, 277_803_737);
  return (word >>> 22) ^ word;
};
const hash3 = (x: number, y: number, z: number): number =>
  (pcg((x | 0) + pcg((y | 0) + pcg(z | 0))) >>> 0) / 4_294_967_296;
const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
const noise3 = (x: number, y: number, z: number): number => {
  const cx = Math.floor(x),
    cy = Math.floor(y),
    cz = Math.floor(z),
    u = fade(x - cx),
    v = fade(y - cy),
    w = fade(z - cz);
  let sum = 0;
  // The eight grid points are added up according to weight.
  for (let k = 0; k < 8; k += 1) {
    const dx = k & 1,
      dy = (k >> 1) & 1,
      dz = (k >> 2) & 1;
    sum +=
      hash3(cx + dx, cy + dy, cz + dz) * (dx ? u : 1 - u) * (dy ? v : 1 - v) * (dz ? w : 1 - w);
  }
  return sum;
};

/** Distressing parameters: all have strengths of 0..1. */
export interface Wear {
  /** The darkness close to the ground (ground occlusion), and how high it goes. */
  ground?: number;
  groundH?: number;
  /** Downward stain streaks. */
  streaks?: number;
  /** Large patches of mottling (fading, dampness, rust) and their color. */
  blotch?: number;
  blotchColor?: RGB;
  /** Fine light and dark particles. */
  grain?: number;
}

const DIRT: RGB = [0.42, 0.36, 0.3];

/**
 * Write vertex color: base color × distressed. Distressing is calculated based on the position of the vertex in the prop (set the position first and then call it), so the parts in a prop are connected naturally.
 * seed makes different variants of the same prop dirty differently.
 */
export const tone = (
  geo: BufferGeometry,
  color: RGB,
  wear: Wear = {},
  seed = 0,
): BufferGeometry => {
  const pos = geo.getAttribute('position');
  if (!pos) {
    return geo;
  }
  const {
      ground = 0.35,
      groundH = 0.22,
      streaks = 0,
      blotch = 0,
      blotchColor = DIRT,
      grain = 0.06,
    } = wear,
    out = new Float32Array(pos.count * 3),
    o = seed * 17.31;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i);
    // Darkening close to the ground: The closer to the ground, the darker the color becomes, with a smooth transition upwards.
    const t = Math.min(1, Math.max(0, y / groundH)),
      g = 1 - ground * (1 - t * t * (3 - 2 * t));
    // Vertical stripes: Take the noise according to the horizontal position, the further down, the more obvious it will be.
    const col = noise3(x * 9 + o, z * 9 - o, 0.5),
      streak =
        streaks * Math.max(0, col - 0.45) * 2 * Math.min(1, 0.4 + 0.6 * (1 - Math.min(1, y)));
    // Mottled: high places of low-frequency noise mixed into blotchColor
    const b = blotch * Math.max(0, noise3(x * 3.1 + o, y * 3.1, z * 3.1 - o) * 1.8 - 0.9);
    const n = 1 - grain / 2 + grain * hash3(x * 211 + o, y * 211, z * 211);
    for (let k = 0; k < 3; k += 1) {
      const base = color[k]! + (blotchColor[k]! - color[k]!) * Math.min(1, b);
      out[i * 3 + k] = base * g * n * (1 - streak * (1 - DIRT[k]!));
    }
  }
  geo.setAttribute('color', new BufferAttribute(out, 3));
  return geo;
};

/** Collision boxes (prop local coordinates) and surface types (footsteps, bullet holes). */
export interface Collider {
  min: [number, number, number];
  max: [number, number, number];
  surface: string;
}

export const collider = (min: V3, max: V3, surface: string): Collider => ({
  min: [min[0], min[1], min[2]],
  max: [max[0], max[1], max[2]],
  surface,
});

/** Bend the plane facing +z onto a vertical cylinder of radius r: the center of the plane does not move and the two sides wrap back. */
const wrap = (geo: BufferGeometry, r: number): BufferGeometry => {
  const pos = geo.getAttribute('position')!,
    nrm = geo.getAttribute('normal');
  for (let i = 0; i < pos.count; i += 1) {
    const a = pos.getX(i) / r;
    pos.setXYZ(i, Math.sin(a) * r, pos.getY(i), Math.cos(a) * r - r + pos.getZ(i));
    nrm?.setXYZ(i, Math.sin(a), 0, Math.cos(a));
  }
  return geo;
};

/**
 * Undulating surface: Give z according to the x of the decal; breaks give the vertices in [lo, hi] (when the polyline undulates, the vertex of the decal falls exactly on the folded corner).
 */
export interface Fold {
  z: (x: number) => number;
  breaks?: (lo: number, hi: number) => number[];
}
/** The bending method of the decal: the number is the radius of the vertical cylinder, and Fold is the fluctuation from x to z of the decal. */
type Bend = number | Fold;

/** Fold a plane facing +z according to the ups and downs (uv is the same as PlaneGeometry): use vertices if there are vertices, if not, use a column every 2 cm. */
const fold = (w: number, h: number, f: Fold): BufferGeometry => {
  const xs = f.breaks
      ? f.breaks(-w / 2, w / 2)
      : Array.from({ length: Math.ceil(w / 0.02) + 1 }, (_, i) =>
          Math.min(w / 2, -w / 2 + i * 0.02),
        ).filter((x, i, all) => i === 0 || x - all[i - 1]! > 1e-6),
    pos: number[] = [],
    uv: number[] = [];
  for (let i = 0; i < xs.length - 1; i += 1) {
    const x0 = xs[i]!,
      x1 = xs[i + 1]!,
      z0 = f.z(x0),
      z1 = f.z(x1),
      u0 = x0 / w + 0.5,
      u1 = x1 / w + 0.5;
    pos.push(
      x0,
      -h / 2,
      z0,
      x1,
      -h / 2,
      z1,
      x1,
      h / 2,
      z1,
      x0,
      -h / 2,
      z0,
      x1,
      h / 2,
      z1,
      x0,
      h / 2,
      z0,
    );
    uv.push(u0, 0, u1, 0, u1, 1, u0, 0, u1, 1, u0, 1);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.computeVertexNormals();
  return geo;
};

/**
 * Average the vertex normals at the same position: the seams of the rotary body and the edges of the non-indexed geometry will be disconnected after calculating the normals, so connect them here.
 * First computeVertexNormals to get the normals of each face, and then merge them by position.
 */
export const smooth = (geo: BufferGeometry): BufferGeometry => {
  geo.computeVertexNormals();
  const pos = geo.getAttribute('position')!,
    nrm = geo.getAttribute('normal')!,
    sum = new Map<string, [number, number, number]>(),
    key = (i: number) =>
      `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  for (let i = 0; i < pos.count; i += 1) {
    const k = key(i),
      acc = sum.get(k) ?? [0, 0, 0];
    acc[0] += nrm.getX(i);
    acc[1] += nrm.getY(i);
    acc[2] += nrm.getZ(i);
    sum.set(k, acc);
  }
  for (let i = 0; i < pos.count; i += 1) {
    const [x, y, z] = sum.get(key(i))!,
      len = Math.hypot(x, y, z) || 1;
    nrm.setXYZ(i, x / len, y / len, z / len);
  }
  return geo;
};

/** Assembly of a prop: collect parts according to material, collect decals separately, and finally combine into a Group. */
export class PropBuilder {
  private readonly parts = new Map<string, BufferGeometry[]>();
  private readonly glows: { geo: BufferGeometry; color: number; intensity: number }[] = [];
  private readonly decals: {
    kind: 'decal' | 'label';
    key: string;
    opts?: object;
    h: number;
    at: Pose;
    bend?: Bend | undefined;
  }[] = [];
  readonly rand: () => number;
  private readonly ctx: GameContext;
  readonly seed: number;
  private readonly interior: boolean;
  /** When interior is true, the interior material is used (not affected by skylight and rain) for indoor walls, floors, and furniture. */
  constructor(ctx: GameContext, seed: number, opts: { interior?: boolean } = {}) {
    this.ctx = ctx;
    this.seed = seed;
    this.rand = rng(seed + 1);
    this.interior = opts.interior === true;
  }

  /** Add a part: already positioned geometry, material name (from the material library), vertex color and distressing. */
  add(mat: string, geo: BufferGeometry, color: RGB = [1, 1, 1], wear: Wear = {}): this {
    tone(geo, color, wear, this.seed);
    const list = this.parts.get(mat) ?? [];
    list.push(geo);
    this.parts.set(mat, list);
    return this;
  }

  /** Luminous surface (light emitting surface, indicator light): self-illuminating material, color 0xRRGGBB, brightness is HDR multiple. */
  glow(geo: BufferGeometry, color: number, intensity: number): this {
    this.glows.push({ geo, color, intensity });
    return this;
  }

  /**
   * Decal (pattern in the material library): height h, plane facing +z, and then press at to swing.
   * When bend is a number, it is attached to a vertical cylindrical surface with a radius of bend (at gives the position and orientation of the decal center on the cylindrical surface);
   * When it is Fold, press the decal to undulate from x to z (paste it on a vertically undulating surface such as corrugated board).
   */
  decal(name: string, h: number, at: Pose, bend?: Bend): this {
    this.decals.push({ kind: 'decal', key: name, h, at, bend });
    return this;
  }

  /** Spray text: high h (character height), see the label of the material library for color and font; bend is the same as decal. */
  label(text: string, h: number, at: Pose, opts: object = {}, bend?: Bend): this {
    this.decals.push({ kind: 'label', key: text, opts, h, at, bend });
    return this;
  }

  /** Composition: One mesh per material (projection, shadow), decals as separate meshes (no projection). */
  build(size: V3, colliders: Collider[]): Group {
    const mats = matsOf(this.ctx),
      group = new Group();
    for (const [mat, geos] of this.parts) {
      const mesh = new Mesh(
        merge(geos),
        mats.get(
          mat,
          this.interior ? { vertexColors: true, interior: true } : { vertexColors: true },
        ),
      );
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      group.add(mesh);
    }
    // Luminous surfaces of the same color and brightness are combined into a grid
    const lit = new Map<string, { color: number; intensity: number; geos: BufferGeometry[] }>();
    for (const g of this.glows) {
      const key = `${g.color}|${g.intensity}`,
        entry = lit.get(key) ?? { color: g.color, intensity: g.intensity, geos: [] };
      entry.geos.push(g.geo);
      lit.set(key, entry);
    }
    for (const g of lit.values()) {
      const mesh = new Mesh(merge(g.geos), mats.emissive(g.color, g.intensity));
      mesh.castShadow = false;
      group.add(mesh);
    }
    for (const d of this.decals) {
      const made = d.kind === 'decal' ? mats.decal(d.key) : mats.label(d.key, d.opts);
      const width = d.h * made.aspect,
        plane =
          typeof d.bend === 'number'
            ? d.bend
              ? wrap(new PlaneGeometry(width, d.h, 12, 1), d.bend)
              : new PlaneGeometry(width, d.h)
            : d.bend
              ? fold(width, d.h, d.bend)
              : new PlaneGeometry(width, d.h),
        geo = pose(plane, d.at),
        mesh = new Mesh(geo, made.material);
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      group.add(mesh);
    }
    group.userData['size'] = [size[0], size[1], size[2]];
    group.userData['colliders'] = colliders;
    return group;
  }
}

const cache = new Map<string, Object3D>();

/** The same parameters are only created once and then cloned (geometry and materials are shared). */
export const cached = (key: string, make: () => Object3D): Object3D => {
  let made = cache.get(key);
  if (!made) {
    made = make();
    cache.set(key, made);
  }
  return made.clone(true);
};

const lod1BoxCache = new Map<string, BufferGeometry>();

/** Generates a 12-triangular discrete LOD1 bounding box with a lightly pressed dark vertex color at the base for use with long-range (>55 m) tile-merging descending surfaces. */
export const lod1Box = (
  w: number,
  h: number,
  d: number,
  yBase = 0,
  minShade = 0.84,
  maxShade = 0.98,
): BufferGeometry => {
  const key = `${w}|${h}|${d}|${yBase}|${minShade}|${maxShade}`;
  let g = lod1BoxCache.get(key);
  if (g) return g;
  g = pose(box(w, h, d, Infinity), { p: [0, yBase + h / 2, 0] });
  const pos = g.getAttribute('position');
  if (pos) {
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      const t = Math.min(1, Math.max(0, (pos.getY(i) - yBase) / Math.max(h, 1e-4)));
      const v = minShade + (maxShade - minShade) * t;
      col[i * 3] = v;
      col[i * 3 + 1] = v;
      col[i * 3 + 2] = v;
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
  }
  lod1BoxCache.set(key, g);
  return g;
};

/** Mount discrete LOD1 for static prop groups: the main material mesh is replaced with lodGeo, and the remaining minor decorative meshes are omitted beyond 55 m. */
export const attachLod1 = <T extends Object3D>(
  group: T,
  primaryMaterial: unknown,
  lodGeo: BufferGeometry,
): T => {
  group.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh) return;
    if (mesh.material === primaryMaterial) {
      mesh.userData['lod1Geometry'] = lodGeo;
    } else {
      mesh.userData['lod1Omit'] = true;
    }
  });
  return group;
};

/**
 * Geometry of muzzle flash: several cross-sections of squares, aType tells colorers what to draw for each piece (gpu/wgsl/custom/muzle.wgsl).
 * Designed as a retort of TR-4: The fire is mainly sprayed across the vents on both sides, with two small units of upper slopes.
 * We'll have one short plate in front.
 * - 0 Front cone: two cross-sections along the barrel;
 * - 1 / 1.2 Main flame (left / right) on both sides, two crosses per share;
 * - 2 / 2.2 Small flames above the slope (left / right);
 * - 3 Core: white-hot light at gunpoint, three vertically;
 * - 4 After-heat: When the barrel heats up, there will be an extra round of dark red rings outside the barrel of the gun when fired (the brightness is determined by uHeat).
 * The original was at gunpoint, -z forward. Uniform is set by creating.ts: uSeed (each noise), uInt (bright), uJet (long of fire), uHeat.
 */
import {
  AdditiveBlending,
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
} from '../../three/binds';

type V3 = readonly [number, number, number];

const scale = (v: V3, k: number): V3 => [v[0] * k, v[1] * k, v[2] * k];
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];
const unit = (v: V3): V3 => scale(v, 1 / Math.hypot(v[0], v[1], v[2]));

export function buildMuzzleFlash(): Mesh {
  const pos: number[] = [],
    uv: number[] = [],
    kind: number[] = [],
    idx: number[] = [];
  /** One piece of diamonds: centre c, two half sides a, b (uv x a, y b, 0.1). */
  const quad = (c: V3, a: V3, b: V3, type: number): void => {
    const base = pos.length / 3;
    for (const [sa, sb] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      pos.push(
        c[0] + a[0] * sa + b[0] * sb,
        c[1] + a[1] * sa + b[1] * sb,
        c[2] + a[2] * sa + b[2] * sb,
      );
      uv.push((sa + 1) / 2, (sb + 1) / 2);
      kind.push(type);
    }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  /** A fire: from the point along the dir, two crosses (one on the horizontal side, one on the horizontal side, 90°) and the root half wide w. */
  const jet = (from: V3, dir: V3, len: number, w: number, type: number): void => {
    const d = unit(dir),
      side = unit(Math.abs(d[1]) > 0.95 ? cross(d, [1, 0, 0]) : cross(d, [0, 1, 0])),
      up = cross(side, d),
      half = scale(d, len / 2),
      c: V3 = [from[0] + half[0], from[1] + half[1], from[2] + half[2]];
    quad(c, scale(side, w), half, type);
    quad(c, scale(up, w), half, type);
  };
  // Front cone
  jet([0, 0, 0], [0, 0, -1], 0.17, 0.042, 0);
  // The side Contemporary is about Sierra Leone's 1 cm behind the gun: the main blazing tongue goes out, slightly back; the slope is up 40° 6,000°
  const back = 0.22,
    tilt = 0.7;
  for (const [s, t] of [
    [-1, 0],
    [1, 0.2],
  ] as const) {
    jet([s * 0.01, 0, 0.01], [s * Math.cos(back), 0, Math.sin(back)], 0.18, 0.036, 1 + t);
    jet(
      [s * 0.007, 0.007, 0.012],
      [s * Math.cos(tilt) * Math.cos(back), Math.sin(tilt), Math.sin(back) * 0.6],
      0.095,
      0.026,
      2 + t,
    );
  }
  // Core: 3 pieces vertically
  const r = 0.04;
  quad([0, 0, -0.006], [r, 0, 0], [0, r, 0], 3);
  quad([0, 0, -0.006], [r, 0, 0], [0, 0, r], 3);
  quad([0, 0, -0.006], [0, r, 0], [0, 0, r], 3);
  // Heat
  quad([0, 0, 0.004], [0.022, 0, 0], [0, 0.022, 0], 4);
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  geo.setAttribute('aType', new Float32BufferAttribute(kind, 1));
  geo.setIndex(idx);
  const mat = new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    side: DoubleSide,
    uniforms: { uSeed: { value: 0 }, uInt: { value: 0 }, uHeat: { value: 0 }, uJet: { value: 1 } },
  });
  // Renderer selects the custom WGSL by this mark(render/extract.ts, gpu/custom-specs.ts)
  mat.userData['gpuSpec'] = 'muzzle';
  const mesh = new Mesh(geo, mat);
  mesh.renderOrder = 10;
  mesh.frustumCulled = false;
  return mesh;
}

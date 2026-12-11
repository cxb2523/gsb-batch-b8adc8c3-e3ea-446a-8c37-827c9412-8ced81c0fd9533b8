/**
 * Red-dot optic lens: glass in the sight window; shader draws reticle, coating glare, and rain beads
 * (gpu/wgsl/custom/reflex.wgsl).
 */
import {
  BufferGeometry,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  ShaderMaterial,
} from '../../three/binds';
import { skyPalette } from '../../core/prelude';
import { RIFLE } from './rifle-model';

/** Lens depth inside the housing (forward u): body spans 0.006–0.036; lens sits slightly forward of center so inner walls show. */
const LENS_U = 0.024;

/**
 * LED brightness (HDR linear). Post bloom kicks in at 1.0; the reticle is thin (few pixels) and needs
 * an order of magnitude above threshold to read on a bright sky with a halo — use 10.
 */
const GLOW = 10;

/**
 * Lens mesh: convex window polygon, fan-triangulated from center; uv normalized to window bounds (0..1, v up).
 * Outline scaled 1.005× to cover the housing edge without gaps.
 */
export function buildReflexLens(
  rain: { value: number },
  windowPts: readonly (readonly [number, number])[] = RIFLE.window,
  sightY: number = RIFLE.sightY,
  lensZ: number = -LENS_U,
): Mesh {
  const pts = windowPts.map(([x, y]) => [x * 1.005, sightY + (y - sightY) * 1.005]);
  const xs = pts.map(([x]) => x!),
    ys = pts.map(([, y]) => y!),
    minX = Math.min(...xs),
    maxX = Math.max(...xs),
    minY = Math.min(...ys),
    maxY = Math.max(...ys),
    cx = xs.reduce((a, b) => a + b, 0) / xs.length,
    cy = ys.reduce((a, b) => a + b, 0) / ys.length,
    z = lensZ;
  const pos: number[] = [],
    uv: number[] = [],
    nrm: number[] = [];
  const put = (x: number, y: number): void => {
    pos.push(x, y, z);
    uv.push((x - minX) / (maxX - minX), (y - minY) / (maxY - minY));
    nrm.push(0, 0, 1);
  };
  for (let i = 0; i < pts.length; i += 1) {
    const [ax, ay] = pts[i]!,
      [bx, by] = pts[(i + 1) % pts.length]!;
    put(cx, cy);
    put(ax!, ay!);
    put(bx!, by!);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new Float32BufferAttribute(uv, 2));
  const mat = new ShaderMaterial({
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: DoubleSide,
    uniforms: {
      uGlow: { value: GLOW },
      uRain: rain,
      uAspect: { value: (maxX - minX) / (maxY - minY) },
      uZen: { value: skyPalette.zenith.clone() },
      uHor: { value: skyPalette.horizonAway.clone() },
    },
  });
  // Renderer picks custom WGSL via this tag (render/extract.ts, gpu/custom-specs.ts)
  mat.userData['gpuSpec'] = 'reflex';
  const mesh = new Mesh(geo, mat);
  // After receiver and markings, before muzzle flash
  mesh.renderOrder = 6;
  mesh.frustumCulled = false;
  return mesh;
}

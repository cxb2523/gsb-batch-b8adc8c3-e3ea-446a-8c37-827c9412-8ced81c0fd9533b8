/**
 * Two tiled detail maps shared by the ground and sea surfaces.
 * They are all res × res, seamlessly tiled on all four sides (the grid points of the noise are modulo periodic, world/noise.ts):
 * - detail: R aggregate particles (128 particles in one texture: when the ground is paved 1.6 m, one particle is about 12 mm, the aggregate particle size of AC-13 asphalt mixture),
 * G mottled (about 6 pieces), B crack network (edge of Voronoi cell, 1 on the seam), A large block of light and dark (about 3 pieces);
 * - detailN: R and G are the normal slopes of the aggregate particles, B and A are the mottled normal slopes (0.5 is flat).
 * The ground shader (gpu/wgsl/water/apron.wgsl) and the sea shader (water/sea.wgsl: G, A for foam, B, A for detailN for ripples) are tiled according to their respective scales.
 */
import { byte, hash01, layered } from './noise';

const wrap = (i: number, n: number) => ((i % n) + n) % n;
/** Periodic noise: s and t are the texture coordinates of 0-1, and period is the number of grids in a texture in the first layer. */
const tiled = (s: number, t: number, period: number, seed: number, layers: number) =>
  layered(s * period, t * period, seed, layers, period);

/** Period Voronoi: The distance difference to the nearest two cell centers (F2 − F1, in grid units), the smaller it is, the closer it is to the edge of the cell. */
const tiledCells = (s: number, t: number, period: number, seed: number) => {
  const u = s * period,
    v = t * period,
    iu = Math.floor(u),
    iv = Math.floor(v);
  let f1 = 9,
    f2 = 9;
  for (let dv = -1; dv <= 1; dv += 1)
    for (let du = -1; du <= 1; du += 1) {
      const cu = iu + du,
        cv = iv + dv,
        px = cu + hash01(wrap(cu, period), wrap(cv, period), seed),
        pz = cv + hash01(wrap(cu, period), wrap(cv, period), seed + 7),
        d = Math.hypot(px - u, pz - v);
      if (d < f1) {
        f2 = f1;
        f1 = d;
      } else if (d < f2) f2 = d;
    }
  return f2 - f1;
};

/** Create two detail maps (RGBA8 data). */
export const makeDetailMaps = (res: number) => {
  const detail = new Uint8Array(res * res * 4),
    normal = new Uint8Array(res * res * 4),
    grain = new Float32Array(res * res),
    mottle = new Float32Array(res * res);
  for (let r = 0; r < res; r += 1)
    for (let c = 0; c < res; c += 1) {
      const s = c / res,
        t = r / res,
        i = r * res + c,
        // Aggregate: The absolute value of the fine noise is taken, and the edges of the particles are clear.
        g = 1 - Math.abs(tiled(s, t, 128, 3, 2)) * 2.2,
        m = 0.5 + tiled(s, t, 6, 11, 4),
        // Crack: The thin line on the edge of the cell is twisted with a layer of low-frequency noise. The crack is not straight.
        warp = tiled(s, t, 4, 17, 2) * 0.04,
        crack = 1 - Math.min(1, tiledCells(s + warp, t - warp, 5, 23) / 0.08),
        big = 0.5 + tiled(s, t, 3, 29, 3);
      grain[i] = g;
      mottle[i] = m;
      detail[i * 4] = byte(g);
      detail[i * 4 + 1] = byte(m);
      detail[i * 4 + 2] = byte(crack);
      detail[i * 4 + 3] = byte(big);
    }
  // Normal slope: center difference (tiled modulus); particles are undulating at one grid, and mottled is taken at two grids.
  const at = (a: Float32Array, r: number, c: number) => a[wrap(r, res) * res + wrap(c, res)]!;
  for (let r = 0; r < res; r += 1)
    for (let c = 0; c < res; c += 1) {
      const i = (r * res + c) * 4;
      normal[i] = byte(0.5 - (at(grain, r, c + 1) - at(grain, r, c - 1)) * 1.6);
      normal[i + 1] = byte(0.5 - (at(grain, r + 1, c) - at(grain, r - 1, c)) * 1.6);
      normal[i + 2] = byte(0.5 - (at(mottle, r, c + 2) - at(mottle, r, c - 2)) * 6);
      normal[i + 3] = byte(0.5 - (at(mottle, r + 2, c) - at(mottle, r - 2, c)) * 6);
    }
  return { detail, normal };
};

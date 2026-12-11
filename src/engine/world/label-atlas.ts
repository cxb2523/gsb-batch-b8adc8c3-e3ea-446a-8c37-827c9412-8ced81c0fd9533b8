/**
 * A composite image of the spray-painted text in the level.
 *
 * Each piece of spray text is originally a small canvas texture and a material (label in the material library, material name 'label'). When the static grid is merged by material, it will be drawn once.
 * After the levels are built, draw them into a large picture here, change the uv of the grid to their respective grids in the large picture, and use the same material:
 * - Try to increase the number of pixels for large images starting from 512 × 512. Each size is first placed at 3/4 of the resolution. If the size cannot be reduced to 1/2, then change to a larger size, up to 2048 × 2048.
 * - Use the skyline method for packing: find the lowest and farthest left location on the current outline for each piece, which saves space compared to sorting by row.
 * - Leave 4 px around each block, and spread out a circle of pixels on the edge. When taking a lower-level mipmap from a distance, other words will not penetrate into the edge.
 * - Those hanging under userData.noMerge (those that can move and change words) will not be collected; if there are less than 4 pictures, they will not be accepted (you will not save several drawings).
 * - Asynchronous loading of fonts: 10 seconds after the start, and every 3 seconds after the browser reports that the font is loaded, which source canvas has been redrawn will be redrawn accordingly.
 */
import type { BufferGeometry, Material, Object3D, Texture } from '../three/binds';
import { CanvasTexture, LinearMipmapLinearFilter, Mesh } from '../three/binds';

const LIMIT = 2048;
/** Available large image sizes are arranged in ascending order of pixels (width is not less than height: all spray-painted characters are horizontal bars). */
const SIZES: [number, number][] = [
  [512, 512],
  [1024, 512],
  [1024, 1024],
  [2048, 512],
  [2048, 1024],
  [2048, 2048],
];
const PAD = 4;
/** The highest reserved resolution of characters: no matter how tall the image is, it will occupy the video memory and cannot be seen from a close distance. */
const MAX_SCALE = 0.75;
const MIN_SOURCES = 4;
/** The text can be reduced to this resolution at most before changing to a larger image. */
const MIN_SCALE = 0.5;

type LabelMat = Material & { map: Texture };
type Source = { width: number; height: number } & CanvasImageSource;

interface Cell {
  mat: LabelMat;
  src: Source;
  meshes: Mesh[];
  w: number;
  h: number;
  x: number;
  y: number;
  drawn: number;
}

/** The result of combining the images: count is the number of combined textures (0 when not combined), update is called every frame. */
export interface LabelAtlas {
  count: number;
  material: Material | null;
  size?: [number, number];
  update(dt: number): void;
}

const skip: LabelAtlas = { count: 0, material: null, update() {} };

/** Skyline binning: The outline is a sequence of [x, width, top] segments. Return true if you can put it down, and write the x and y of each block. */
const skyline = (cells: Cell[], W: number, H: number): boolean => {
  let line: [number, number, number][] = [[0, W, 0]];
  for (const c of [...cells].sort((a, b) => b.h - a.h || b.w - a.w)) {
    const w = c.w + 2 * PAD,
      h = c.h + 2 * PAD;
    let best = -1,
      bestY = Infinity;
    for (let i = 0; i < line.length; i += 1) {
      // Starting from the i-th paragraph, lay w width to the right, and the highest paragraph below determines how low it can be
      let span = 0,
        y = 0;
      for (let j = i; j < line.length && span < w; j += 1) {
        y = Math.max(y, line[j]![2]);
        span += line[j]![1];
      }
      if (span >= w && y + h <= H && y < bestY) {
        best = i;
        bestY = y;
      }
    }
    if (best < 0) {
      return false;
    }
    const x0 = line[best]![0];
    c.x = x0 + PAD;
    c.y = bestY + PAD;
    // Replace the section covered by this piece with a new top section
    const next: [number, number, number][] = [];
    for (const [sx, sw, sy] of line) {
      const s1 = sx + sw;
      if (s1 <= x0 || sx >= x0 + w) {
        next.push([sx, sw, sy]);
      } else {
        if (sx < x0) next.push([sx, x0 - sx, sy]);
        if (s1 > x0 + w) next.push([x0 + w, s1 - x0 - w, sy]);
      }
    }
    next.push([x0, w, bestY + h]);
    line = next.sort((a, b) => a[0] - b[0]);
  }
  return true;
};

/** Collect compatible text grids and sort them according to material. */
const collect = (root: Object3D): Cell[] => {
  const byMat = new Map<LabelMat, Mesh[]>(),
    walk = (node: Object3D) => {
      if (node.userData['noMerge']) {
        return;
      }
      const mesh = node as Mesh,
        mat = mesh.material as LabelMat | undefined;
      if (mesh.isMesh && mat && !Array.isArray(mat) && mat.name === 'label') {
        const src = mat.map?.image as Source | undefined;
        if (src?.width && src.height) {
          byMat.set(mat, [...(byMat.get(mat) ?? []), mesh]);
        }
      }
      for (const child of node.children) {
        walk(child);
      }
    };
  walk(root);
  return [...byMat].map(([mat, meshes]) => {
    const src = mat.map.image as Source;
    return { mat, src, meshes, w: src.width, h: src.height, x: 0, y: 0, drawn: -1 };
  });
};

export const buildLabelAtlas = (root: Object3D): LabelAtlas => {
  if (typeof document === 'undefined') {
    return skip;
  }
  const cells = collect(root);
  if (cells.length < MIN_SOURCES) {
    return skip;
  }
  const full = cells.map((c) => [c.src.width, c.src.height] as const),
    fit = (scale: number, W: number, H: number) => {
      cells.forEach((c, i) => {
        c.w = Math.max(4, Math.round(full[i]![0] * scale));
        c.h = Math.max(4, Math.round(full[i]![1] * scale));
      });
      // If a piece is wider than the picture, change it to a larger picture (without squashing the words)
      return cells.every((c) => c.w + 2 * PAD <= W) && skyline(cells, W, H);
    };
  // Start with the small picture (size from small to large according to the number of pixels): try each size from 3/4 resolution down to 1/2, and only change to the next one if it cannot fit;
  // If you can’t fit in the largest picture, keep shrinking it.
  let W = 0,
    H = 0;
  search: {
    for (const [w, h] of SIZES) {
      for (let scale = MAX_SCALE; scale >= MIN_SCALE - 1e-6; scale *= 0.85) {
        if (fit(scale, w, h)) {
          [W, H] = [w, h];
          break search;
        }
      }
    }
    for (let scale = MIN_SCALE * 0.85; scale >= 0.2; scale *= 0.85) {
      if (fit(scale, LIMIT, LIMIT)) {
        [W, H] = [LIMIT, LIMIT];
        break search;
      }
    }
    return skip;
  }
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d');
  if (!g) {
    return skip;
  }
  g.imageSmoothingQuality = 'high';
  const paint = (c: Cell) => {
    const { src, x, y, w, h } = c,
      sw = src.width,
      sh = src.height;
    g.clearRect(x - PAD, y - PAD, w + 2 * PAD, h + 2 * PAD);
    g.drawImage(src, x, y, w, h);
    // Take 1 px width on each of the four sides and stretch it to the entire blank space; take 1 px on the four corners
    g.drawImage(src, 0, 0, 1, sh, x - PAD, y, PAD, h);
    g.drawImage(src, sw - 1, 0, 1, sh, x + w, y, PAD, h);
    g.drawImage(src, 0, 0, sw, 1, x, y - PAD, w, PAD);
    g.drawImage(src, 0, sh - 1, sw, 1, x, y + h, w, PAD);
    g.drawImage(src, 0, 0, 1, 1, x - PAD, y - PAD, PAD, PAD);
    g.drawImage(src, sw - 1, 0, 1, 1, x + w, y - PAD, PAD, PAD);
    g.drawImage(src, 0, sh - 1, 1, 1, x - PAD, y + h, PAD, PAD);
    g.drawImage(src, sw - 1, sh - 1, 1, 1, x + w, y + h, PAD, PAD);
    c.drawn = c.mat.map.version;
  };
  cells.forEach(paint);
  const texture = new CanvasTexture(canvas),
    proto = cells[0]!.mat;
  texture.generateMipmaps = true;
  texture.minFilter = LinearMipmapLinearFilter;
  // The color space and anisotropy are the same as the source map, and the rest of the material's settings (transparency, offset, light reception) copy the source material.
  texture.colorSpace = proto.map.colorSpace;
  texture.anisotropy = proto.map.anisotropy;
  const material = proto.clone() as LabelMat;
  material.name = 'label_atlas';
  material.map = texture;
  // A geometry may be shared by several grids: each geometry is modified only once in each grid
  const moved = new Map<BufferGeometry, Map<Cell, BufferGeometry>>();
  for (const c of cells) {
    const u0 = c.x / W,
      du = c.w / W,
      // The canvas y is facing down, and the v of uv is facing up.
      v0 = 1 - (c.y + c.h) / H,
      dv = c.h / H;
    for (const mesh of c.meshes) {
      const perCell = moved.get(mesh.geometry) ?? new Map<Cell, BufferGeometry>();
      moved.set(mesh.geometry, perCell);
      let geo = perCell.get(c);
      if (!geo) {
        geo = mesh.geometry.clone();
        const uv = geo.getAttribute('uv');
        if (uv) {
          for (let i = 0; i < uv.count; i += 1) {
            uv.setXY(i, u0 + uv.getX(i) * du, v0 + uv.getY(i) * dv);
          }
          uv.needsUpdate = true;
        }
        perCell.set(c, geo);
      }
      mesh.geometry = geo;
      mesh.material = material;
    }
  }
  // The source canvas is redrawn by the material library after the font is loaded (it will wait for a short while): it will look for 10 seconds at the beginning, and then look for 3 seconds every time the browser reports that the font is loaded.
  // Remove the monitoring after the first 10 seconds to avoid the old combined picture being pulled by document.fonts when changing levels
  let watch = 10,
    life = 10;
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts,
    onFonts = () => {
      watch = Math.max(watch, 3);
    };
  fonts?.addEventListener('loadingdone', onFonts);
  return {
    count: cells.length,
    material,
    size: [W, H],
    update(dt: number) {
      const step = Math.min(dt || 0, 0.5);
      if (life > 0) {
        life -= step;
        if (life <= 0) {
          fonts?.removeEventListener('loadingdone', onFonts);
        }
      }
      if (watch <= 0) {
        return;
      }
      watch -= step;
      const stale = cells.filter((c) => c.mat.map.version !== c.drawn);
      if (stale.length) {
        stale.forEach(paint);
        texture.needsUpdate = true;
      }
    },
  };
};

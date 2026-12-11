// Views of the metal sheet for inspecting how it is made: the sheet's own mesh drawn on it,
// and the rows it is made from as the ridge has them, before the sheet smooths them.
import { InstancedMesh, MeshBasicNodeMaterial } from 'three/webgpu';
import { abs, clamp, float, fract, fwidth, mix, select, varying, vec3, vec4 } from 'three/tsl';
import { baseHalf } from './line-kit.js';

// The views, in the order they are stepped through:
// - `metal`: the sheet as it is.
// - `grid`: the sheet's mesh drawn on the metal.
// - `mesh`: the sheet's mesh on a flat sheet, with none of the metal's reflections.
// - `rows`: the ridge's own rows drawn over the metal, through whatever stands in front.
// - `lines`: the ridge's rows as lines with their curtains, in place of the sheet.
export const SHEET_VIEWS = ['metal', 'grid', 'mesh', 'rows', 'lines'];

// The mesh shows every row, and one point in this many along them.
const EVERY = 8;
// How wide its lines are, in device pixels.
const ROW_LINE = 1.4;
const POINT_LINE = 0.8;
// The rows in front of the live row, the live row, and the rows behind it.
const APRON_COLOUR = [1, 0.55, 0.1];
const LIVE_COLOUR = [1, 1, 1];
const ROW_COLOUR = [0.25, 0.9, 1];
const POINT_COLOUR = [0.45, 0.5, 0.6];

// How strongly a pixel belongs to a line `width` pixels wide drawn wherever `x` is whole.
const lineAt = (x, width) => {
  const away = abs(fract(x.sub(0.5)).sub(0.5)).div(fwidth(x).max(1e-6));
  return clamp(float(width / 2 + 0.5).sub(away), 0, 1);
};

// Draws the sheet's mesh over `colour`. `strip` is the strip of the sheet a vertex belongs
// to (its top edge is that row of the sheet, its bottom edge the next) and `apron` how many
// of the sheet's rows lie in front of the live row.
export function meshOver(c, colour, { strip, apron }) {
  const which = varying(float(strip));
  const row = which.add(select(c.up.lessThan(0.5), 1, 0));
  const rowColour = select(row.lessThan(apron - 0.5), vec3(...APRON_COLOUR), select(row.lessThan(apron + 0.5), vec3(...LIVE_COLOUR), vec3(...ROW_COLOUR)));
  const points = mix(colour, vec3(...POINT_COLOUR), lineAt(c.pointIndex.div(EVERY), POINT_LINE).mul(0.7));
  return mix(points, rowColour, lineAt(c.up, ROW_LINE));
}

// The sheet with nothing of the metal: darker than the background, a little lighter the
// higher it stands, so the mesh drawn on it is all there is to read.
export const flatSheet = (c, height) => mix(c.background.mul(0.35), c.tint.mul(0.35), clamp(height, 0, 1));

// The ridge's rows as it has them, each a line through its points at their own levels:
// what the sheet is made from. Drawn over everything, so a row shows where the sheet has
// smoothed it away. Gives an entry for a line style's `extras`.
export function rowsOver(c) {
  const top = (i) => c.place(c.alongAt(i), c.row.heightAt(i).mul(c.row.rise));
  const material = new MeshBasicNodeMaterial();
  material.vertexNode = select(c.row.shown, c.stroke(top, baseHalf(c)), vec4(0, 0, 2, 1));
  const live = varying(float(select(c.row.live, 1, 0)));
  material.colorNode = mix(vec3(...ROW_COLOUR), vec3(...LIVE_COLOUR), live);
  // Nearer rows are drawn more strongly, so the front of the ridge reads through the rest.
  material.opacityNode = mix(mix(0.2, 0.9, c.near.pow(3)), 1, live);
  material.transparent = true;
  material.depthTest = false;
  material.depthWrite = false;
  const mesh = new InstancedMesh(c.geometry, material, c.count);
  mesh.frustumCulled = false;
  mesh.userData.copy = 0;
  mesh.renderOrder = 10;
  return {
    object: mesh,
    setRows: (rows) => { mesh.count = rows; },
    dispose: () => {
      mesh.dispose();
      material.dispose();
    },
  };
}

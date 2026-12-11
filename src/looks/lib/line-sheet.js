// The ridge as one sheet, for line styles: a skin joins every row to the next, smooth across
// the joins, and a finish says what the sheet is made of (liquid metal in line-metal.js,
// short matte fibres in line-flock.js).
import { DoubleSide, FloatType, Group, HalfFloatType, InstancedMesh, LinearFilter, MeshBasicNodeMaterial, NearestFilter, QuadMesh, RenderTarget } from 'three/webgpu';
import { Fn, Loop, clamp, cross, float, floor, instanceIndex, int, ivec2, length, max, min, mix, modelWorldMatrix, positionGeometry, round, select, texture, textureLoad, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { BLUR, smoothLevel } from './line-kit.js';
import { flatSheet, meshOver, rowsOver } from './metal-views.js';

// As the ridge colours its rows: the share of a row's rise that reaches the last stop.
const GRADIENT_TOP = 0.6;
// In an apron: how many rows forward a point of level 1 reaches before it has sunk into
// the calm, and how many the lowest does.
export const APRON_REACH = 6;
export const APRON_LEAST = 0.75;
// The apron's rows nearest its front edge that always lie calm, so the sheet is level where
// it ends and meets whatever it lies on without a crease.
export const APRON_CALM = 4;
// The smoothing the sheet gives its levels, for the ridge's surface worked out in ordinary
// code (scene/surface.js): the blur along a row that `smoothLevel` applies (over points
// `step` apart, 1 unless given), each row then averaged 1-2-1 with the rows either side,
// and the scene's apron and ebb honoured.
export const SHEET_SURFACE = { blur: BLUR, across: true, apron: true };
// A sheet's brows (see `sheetSkin`): the table has one for every this many points along a
// row, and what stands in the way is looked for this many points apart.
const BROW_EVERY = 3;
const BROW_STRIDE = 4;

// How much of its height a row keeps under an ebb of `ebb` rows at the far end: 1 clear of
// the ebb, easing to 0 at the far end, so the furthest row drawn is level. As `ebbAt` in
// scene/surface.js, which the two must agree with: `depth` is the row's as `rowAt` has it,
// `shown` how many rows are drawn, `away` whether rows flow away from the camera.
const ebbOf = (depth, shown, away, ebb) => {
  const beyond = select(away, shown.sub(2).sub(depth), depth);
  const t = clamp(beyond.div(ebb), 0, 1);
  return t.mul(t).mul(float(3).sub(t.mul(2)));
};

// What a line style gives back to be the sheet.
//
// In a scene, `c.scene` may change the sheet's form (each is optional):
// - `apron`: how many rows' depth of level sheet lies in front of the live row, the live
//   row's peaks rounded off into it, so the ridge rises out of the sheet rather than ending
//   in a cut face. Only where the rows flow away from the camera.
// - `ebb`: how many rows at the far end ease down to level, so the sheet sinks into the
//   ground there instead of fading away.
//
// `dress(sheet)` is the finish. It is handed the sheet at a pixel: its `normal` and `world`
// point (varyings, the normal not yet of length 1), its `height` (the point's level),
// `fade` (how strongly its row is drawn), the row's `tint`, and `ebb`, the scene's. It
// gives back the sheet's `colour`; `plain`, if the sheet reads a picture of its
// surroundings, `{ colour, opacity }` for the same sheet drawn while that picture is taken;
// and `curtain`, what the rows' curtains under the sheet are drawn with.
//
// `step` is how many points apart the levels a point is smoothed with are along its row: 1
// keeps the row's own peaks, more rounds them into broader ones. A line style that asks for
// more says so in its `surface` entry as well, for the ridge's surface to match.
//
// With `brow` (`{ side, reach }`) the finish is also handed the sheet's `brow` at the
// pixel: the steepest line of sight, as a rise over a run, from there over the sheet along
// its own row towards the side `side` (-1 for the row's first point, 1 for its last),
// looked for over the share `reach` of the row. A light that stands on that side, square
// to the rows and lower than the brow, does not reach the point: what stands in the way
// throws its shadow there. The brows are worked out once a frame into a table of their
// own, a few points apart along each row, which the sheet then reads.
//
// The sheet's levels are worked out once a frame as well, into a table with a texel for
// every point of every row of the sheet. Each vertex needs its own level and those of the
// four points round it, for its normal, and every picture the sheet is drawn in (the
// frame's own, and those its surroundings are mirrored from) needs them again: read from
// the table, each is one texel in place of the whole of the smoothing.
export function sheetSkin(c, dress, { step = 1, brow = null } = {}) {
  // The sheet may be put on in another view, for inspecting it (see metal-views.js).
  const view = c.inspect?.sheet ?? 'metal';
  if (view === 'lines') return {};
  const { apron = 0, ebb = 0, reader = null, keep = null } = c.scene ?? {};
  const last = c.points - 1;
  const A = apron;
  const away = c.u.flow.lessThan(0.5);
  // For a moment after a cut the ridge hides its newest history row: the sheet then runs
  // from the live row straight to the one after, and the hidden row's own strip folds away.
  const hidden = c.rowAt(int(1)).shown.not();
  const end = max(int(round(c.u.rows)).sub(1), 0);
  const nextOf = (k) => min(select(k.equal(0).and(hidden), int(2), k.add(1)), end);
  const prevOf = (k) => max(select(k.equal(2).and(hidden), int(0), k.sub(1)), 0);
  // The sheet's level at point `j` of row `k`: the row's own, smoothed along it and with
  // the rows either side, so neither the grain along a row nor the step from one row to
  // the next leaves a crease.
  // The sheet's own rows, counted from its front edge: the apron's first, `A` of them, each
  // the live row moved a row's depth further forward and sunk further, then the ridge's.
  // Flowing towards the camera the apron's strips fold away and the live row is the edge.
  const nextV = (v) => select(v.lessThan(A), v.add(1), nextOf(v.sub(A)).add(A));
  const before = (v) => (A ? select(away, max(v.sub(1), 0), int(A)) : max(v.sub(1), 0));
  const prevV = (v) => select(v.lessThanEqual(A), before(v), prevOf(max(v.sub(A), 0)).add(A));
  const rowOf = (v) => {
    const r = c.rowAt(max(v.sub(A), 0));
    return A ? { ...r, z: r.z.add(float(max(int(A).sub(v), 0)).mul(c.u.spacing)) } : r;
  };
  // In the apron each point of the live row has a rounded front of its own, reaching
  // further forward the higher it stands, so a peak is as steep in front as at its sides
  // and the rest of the apron lies calm.
  const along = (v, j) => {
    const level = smoothLevel(c, j, step, c.rowAt(max(v.sub(A), 0)));
    if (!A) return level;
    const ahead = float(max(int(A).sub(v), 0));
    const t = clamp(ahead.div(min(level.mul(APRON_REACH).add(APRON_LEAST), Math.max(A - APRON_CALM, 1))), 0, 1);
    const front = t.mul(t).oneMinus();
    return level.mul(front).mul(front);
  };
  // How much of its height the sheet keeps at its row `v`, under the ebb.
  const drawn = max(round(c.u.rows), 1);
  const kept = (v) => ebbOf(rowOf(v).depth, drawn, away, ebb);

  // The table of levels, a line for each row of the sheet and a column for each point. A
  // texel holds the sheet's level there, and beside it the row's own, smoothed along the
  // row but not with the rows either side, for the brows. Whole floats: the sheet's
  // normals are differences of neighbouring levels, which anything coarser shows as facets.
  const lines = c.count + A;
  const levels = new RenderTarget(c.points, lines, { type: FloatType, depthBuffer: false, magFilter: NearestFilter, minFilter: NearestFilter });
  const smoothed = Fn(() => {
    const v = min(int(floor(uv().y.mul(lines))), lines - 1).toVar();
    const j = min(int(floor(uv().x.mul(c.points))), last).toVar();
    // The row before, the row itself, counted twice, and the row after.
    const sum = float(0).toVar();
    const own = float(0).toVar();
    Loop({ start: int(0), end: int(3), type: 'int', condition: '<' }, ({ i: n }) => {
      const middle = n.equal(1);
      const level = along(select(middle, v, select(n.equal(0), prevV(v), nextV(v))).toVar(), j).toVar();
      own.assign(select(middle, level, own));
      sum.addAssign(level.mul(select(middle, 2, 1)));
    });
    const held = ebb > 0 ? kept(v) : float(1);
    return vec4(sum.div(4).mul(held), own.mul(held), 0, 1);
  });
  const levelling = new MeshBasicNodeMaterial();
  levelling.colorNode = smoothed();
  const tables = [{ table: levels, quad: new QuadMesh(levelling), material: levelling }];
  const sheetLevel = (v, j) => textureLoad(levels.texture, ivec2(j, v)).x;
  const rowLevel = (v, j) => textureLoad(levels.texture, ivec2(j, v)).y;
  const levelAt = (k, j) => sheetLevel(k.add(A), j);
  const point = (v, j) => {
    const r = rowOf(v);
    return c.place(c.alongAt(j), sheetLevel(v, j).mul(r.rise), r);
  };

  // Each instance joins row `k` (its top edge) to the next (its bottom edge). A vertex
  // takes its normal from its neighbours along its row and from the rows either side of
  // it, so the two strips that meet at a row agree there.
  const top = positionGeometry.y.greaterThan(0);
  const strip = int(instanceIndex);
  const gone = strip.equal(A + 1).and(hidden).or(strip.lessThan(A).and(away.not()));
  const k = select(top, strip, nextV(strip)).toVar();
  const i = c.index;
  const r = rowOf(k);
  const level = sheetLevel(k, i).toVar();
  const here = c.place(c.alongAt(i), level.mul(r.rise), r).toVar();
  const run = point(k, min(i.add(1), last)).sub(point(k, max(i.sub(1), 0)));
  const across = point(prevV(k), i).sub(point(nextV(k), i));
  const crossed = cross(across, run);
  // Where two rows stand in one place there is no slope to read: the shape's own up.
  const lifted = c.place(c.alongAt(i), level.mul(r.rise).add(0.05), r).sub(here);
  const normal = modelWorldMatrix.mul(vec4(select(crossed.length().lessThan(1e-7), lifted, crossed), 0)).xyz.normalize();
  const world = modelWorldMatrix.mul(vec4(here, 1)).xyz;

  const material = new MeshBasicNodeMaterial({ side: DoubleSide });
  material.positionNode = select(gone, vec3(0), here);

  const vNormal = varying(normal);
  const vWorld = varying(world);
  // The point's level, how strongly its row is drawn, and how near and how far it is. A row
  // in the ebb sinks rather than fades: it is drawn more strongly the further it has sunk.
  // Where the scene holds the sheet down the level told is the one it keeps, as drawn.
  const told = varying(vec4(keep ? level.mul(keep(c.alongAt(i), r)) : level, ebb > 0 ? mix(1, r.fade, kept(k)) : r.fade, r.near, r.far));
  const age = varying(r.age);
  const height = told.x;
  const fade = told.y;
  const tint = c.tintOf({ t: clamp(height.div(GRADIENT_TOP), 0, 1), height, fade, age, near: told.z, far: told.w });

  // The brows: a table with a column for every few points of a row and a line for every
  // row of the sheet, each worked out from the row's own levels, smoothed along the row as
  // the sheet's are, and read by each vertex between the two columns nearest it. It is
  // drawn after the table of levels, which it reads.
  let vBrow = null;
  if (brow) {
    const columns = Math.ceil(last / BROW_EVERY) + 1;
    const steps = Math.ceil((brow.reach * last) / BROW_STRIDE);
    const table = new RenderTarget(columns, lines, { type: HalfFloatType, depthBuffer: false, magFilter: LinearFilter, minFilter: LinearFilter });
    const steepest = Fn(() => {
      const v = int(floor(uv().y.mul(lines))).toVar();
      const at = min(int(floor(uv().x.mul(columns))).mul(BROW_EVERY), last).toVar();
      const row = rowOf(v);
      const levelOn = (j) => rowLevel(v, j);
      const from = c.place(c.alongAt(at), levelOn(at).mul(row.rise), row).toVar();
      const most = float(0).toVar();
      Loop({ start: int(1), end: int(steps + 1), type: 'int', condition: '<' }, ({ i: n }) => {
        const j = clamp(at.add(n.mul(BROW_STRIDE * brow.side)), 0, last);
        const to = c.place(c.alongAt(j), levelOn(j).mul(row.rise), row).sub(from);
        most.assign(max(most, to.y.div(max(length(to.xz), 1e-4))));
      });
      return most;
    });
    const working = new MeshBasicNodeMaterial();
    working.colorNode = vec4(steepest(), 0, 0, 1);
    tables.push({ table, quad: new QuadMesh(working), material: working });
    vBrow = varying(texture(table.texture, vec2(float(i).div(BROW_EVERY).add(0.5).div(columns), float(k).add(0.5).div(lines)), 0).x);
  }

  // Draws the tables, in the order they were made. Before anything of the frame that shows
  // the sheet, and once while a look is made ready ahead of time, which compiles them.
  const tabulate = ({ renderer }) => {
    if (!renderer) return;
    const target = renderer.getRenderTarget();
    const mrt = renderer.getMRT();
    renderer.setMRT(null);
    for (const { table, quad } of tables) {
      renderer.setRenderTarget(table);
      quad.render(renderer);
    }
    renderer.setRenderTarget(target);
    renderer.setMRT(mrt);
  };

  const dressed = dress({ normal: vNormal, world: vWorld, height, fade, tint, ebb, brow: vBrow });
  const viewed = (colour) => {
    if (view === 'grid') return meshOver(c, colour, { strip, apron: A });
    if (view === 'mesh') return meshOver(c, flatSheet(c, height), { strip, apron: A });
    return colour;
  };
  material.colorNode = viewed(dressed.colour);
  let plain = null;
  if (dressed.plain) {
    plain = new MeshBasicNodeMaterial({ side: DoubleSide });
    plain.positionNode = material.positionNode;
    plain.colorNode = dressed.plain.colour;
    if (dressed.plain.opacity) {
      plain.opacityNode = dressed.plain.opacity;
      plain.alphaTest = 0.5;
    }
  }

  // One sheet for each copy of the ridge the shape draws; the shape reads which it is placing.
  const sheets = new Group();
  for (let copy = 0; copy < c.copies; copy++) {
    const skin = new InstancedMesh(c.geometry, material, c.count + A);
    skin.frustumCulled = false;
    skin.userData.copy = copy;
    sheets.add(skin);
  }
  // Each sheet that reads a picture of its surroundings is made known, to be drawn plain
  // while the picture is taken.
  const unread = plain && reader ? sheets.children.map((skin) => reader(skin, plain)) : [];

  return {
    line: false,
    lift: (j) => levelAt(c.row.k, j).sub(c.row.heightAt(j)),
    curtain: dressed.curtain,
    extras: [...(view === 'rows' ? [rowsOver(c)] : []), {
      object: sheets,
      material,
      plain,
      setRows: (rows) => { for (const skin of sheets.children) skin.count = Math.max(rows - 1, 0) + A; },
      frame: tabulate,
      ready: tabulate,
      dispose: () => {
        for (const { table, material: working } of tables) {
          table.dispose();
          working.dispose();
        }
        for (const off of unread) off?.();
        for (const skin of sheets.children) skin.dispose();
        material.dispose();
        plain?.dispose();
      },
    }],
  };
}

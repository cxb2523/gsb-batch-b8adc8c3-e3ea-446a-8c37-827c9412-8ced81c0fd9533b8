// The ridge's surface worked out in ordinary code, so things can stand on it and be knocked
// about by it. Each frame it reads the same history data the ridge's shaders read and lays
// the rows out as `rowAt` in ridge-mesh.js does: where each row stands, how high a level of
// 1 rises on it, and what levels it shows. A line style that smooths its rows (the liquid
// metal does) says how in its `surface` entry, and the heights here are smoothed to match.
//
// Heights are worked out in the flat layout: a point `a` along a row (0 to 1) at depth `z`
// (as `row.z`). A shape that can be solid lists the flat patches (faces) it lays that
// layout over in the world; see `faces` in src/looks/shape/flat.js.
//
// A scene whose ground is round, as a drum's skin is, says so in its rules' `rim`: handed
// the ridge's `{ rows, spacing, away, lead, apron, width }` (how many rows are drawn and how
// far apart, whether they flow away from the camera, how far in front of the origin they
// start when they do not, how many rows of apron lie in front of the live row, and how
// wide a row is), it gives `{ x, z, radius }`, the middle of the ground in the world and
// its radius, beyond which there is nothing to touch. It may also give `lay(x, z)`, where
// in the world the flat layout's point `x`, `z` is laid, with `from(x, z)`, the other way;
// and `keep(a, z)`, the share of its height the surface keeps at `a` along a row at the
// flat layout's `z`. They are the ordinary code for what the scene's `lay` and `keep`
// hooks do to the ridge as drawn (see `makeLook` in ridge-mesh.js).

import { APRON_CALM, APRON_LEAST, APRON_REACH } from '../looks/lib/line-sheet.js';

const clamp01 = (x) => Math.min(Math.max(x, 0), 1);

// 0 at `from`, 1 at `to`, eased between (as the ridge's shaders ease).
const ease = (from, to, x) => {
  const t = clamp01((x - from) / (to - from));
  return t * t * (3 - 2 * t);
};

// How much of its height a row keeps under an ebb of `ebb` rows at the far end: 1 clear of
// the ebb, easing (smoothstep) to 0 at the far end, so the furthest row drawn is level.
// `depth` is the row's depth as `rowAt` has it (0 the live row), `shown` how many rows are
// drawn (the rows setting, rounded), `away` whether rows flow away from the camera. Flowing
// away the far end is the oldest row, which stands at a depth of `shown - 2` or more;
// flowing towards it is the live row, at a depth of 0.
export const ebbAt = (depth, shown, away, ebb) => {
  if (!(ebb > 0)) return 1;
  const beyond = away ? shown - 2 - depth : depth;
  const t = clamp01(beyond / ebb);
  return t * t * (3 - 2 * t);
};

// The world point of face `f` at `a` along, depth `z` in the flat layout, `h` up.
const placeOn = (f, a, z, h) => [0, 1, 2].map((i) => f.origin[i] + f.along[i] * a - f.back[i] * z + f.up[i] * h);

const dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
const cross = (p, q) => [p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]];
const unit = (p) => {
  const n = Math.hypot(p[0], p[1], p[2]) || 1;
  return [p[0] / n, p[1] / n, p[2] / n];
};

// Turns a world point into the face's own terms: `a` along, `z` in the flat layout and `s`
// up (in multiples of `up`), by inverting the frame its three directions make.
const framed = (f) => {
  const cols = [f.along, f.back.map((x) => -x), f.up];
  const [c0, c1, c2] = cols;
  const r0 = cross(c1, c2);
  const r1 = cross(c2, c0);
  const r2 = cross(c0, c1);
  const det = dot(c0, r0);
  const inverse = [r0, r1, r2].map((r) => r.map((x) => x / det));
  return (p) => {
    const d = [p[0] - f.origin[0], p[1] - f.origin[1], p[2] - f.origin[2]];
    return { a: dot(inverse[0], d), z: dot(inverse[1], d), s: dot(inverse[2], d) };
  };
};

// `ridge` is `shared.ridge` (scene/ridge-mesh.js): the history texture's data, the newest
// row, the phase between cuts and the ridge's uniforms, read each update.
export function createSurface(ridge) {
  const points = ridge.points;
  // For each row drawn, nearest the front edge of the sheet first (an apron's rows, then the
  // live row, then the history): where it stands, its rise, its depth, and for an apron's
  // rows how many rows ahead of the live row it is.
  let rows = [];
  // For each face, each row's world heights, `points` to a row.
  let heights = [];
  let faces = [];
  let frames = [];
  let drawn = 0;
  let zNear = 0;
  let zFar = 0;
  let ground = null;
  let dent = null;
  let round = null;
  // Where the first face's middle is, and the unit direction along it, for the dent's `x`.
  let middle = [0, 0, 0];
  let alongUnit = [1, 0, 0];

  const raw = new Float32Array(points);
  const walls = new Float32Array(points);
  // Each row's levels as the style smooths them along the row, before the rows are mixed.
  let levels = [];

  const room = (count) => {
    while (rows.length < count) rows.push({ z: 0, rise: 0, depth: 0, ahead: 0, from: 0, scale: 1 });
    while (levels.length < count) levels.push(new Float32Array(points));
  };

  // Brings the surface up to this frame. See the module's notes for the arguments.
  function update({ rising, faces: given, smoothing = null, apron = 0, ebb = 0, ground: level = null, dent: dented = null, rim = null }) {
    faces = given ?? [];
    frames = faces.map(framed);
    ground = level;
    dent = dented;
    if (faces.length) {
      const f = faces[0];
      middle = placeOn(f, 0.5, 0, 0);
      alongUnit = unit(f.along);
    }

    const data = ridge.texture.image.data;
    const { u, capacity } = ridge;
    const away = u.flow.value < 0.5;
    const slides = away && !!rising;
    const phase = ridge.phase.value;
    const spacing = u.spacing.value;
    const shown = Math.min(Math.max(Math.round(u.rows.value), 1), capacity + 1);
    const honoured = !!smoothing?.apron;
    const A = honoured && away ? Math.max(Math.round(apron), 0) : 0;
    const width = faces.length ? Math.hypot(...faces[0].along) : ridge.WIDTH;
    round = rim ? rim({ rows: shown, spacing, away, lead: ridge.LEAD, apron: A, width }) : null;
    const E = honoured ? ebb : 0;
    const trench = u.trench.value;
    for (let i = 0; i < points; i++) {
      const across = Math.abs(i / (points - 1) - 0.5) * 2;
      walls[i] = trench > 0 ? ease(trench * 0.3, trench, across) : 1;
    }

    // Where each row stands, as `rowAt` has it.
    room(shown + A);
    drawn = 0;
    for (let k = 0; k < shown; k++) {
      // The newest history row is hidden for a moment after a cut.
      if (k === 1 && !slides && phase < ridge.EMERGE) continue;
      const depth = k === 0 ? 0 : k - 1 + phase;
      const age = clamp01(depth / Math.max(u.rows.value - 1, 1));
      const far = away ? age : 1 - age;
      const z = away
        ? (k === 0 && slides ? spacing * (1 - phase) : 0 - depth * spacing)
        : ridge.LEAD - (u.rows.value - 1 - depth) * spacing;
      const row = k === 0 ? 0 : ((ridge.newest.value - (k - 1) + capacity) % capacity) + 1;
      const rise = u.peak.value * ridge.HEIGHT * ((u.depthScale.value - 1) * far + 1);
      // Flowing towards, every row shows the live levels, flat in the distance.
      const from = away ? row : 0;
      const scale = away ? 1 : ease(0, ridge.LIVE_FULL, 1 - far);
      if (k === 0) {
        // The apron: the live row again, a row further forward for each, front edge first.
        for (let v = 0; v < A; v++) Object.assign(rows[drawn++], { z: z + (A - v) * spacing, rise, depth: 0, ahead: A - v, from, scale });
      }
      Object.assign(rows[drawn++], { z, rise, depth, ahead: 0, from, scale });
    }
    zNear = drawn ? Math.max(rows[0].z, rows[drawn - 1].z) : 0;
    zFar = drawn ? Math.min(rows[0].z, rows[drawn - 1].z) : 0;

    const blur = smoothing?.blur ?? [1];
    const half = (blur.length - 1) / 2;
    const step = smoothing?.step ?? 1;
    const total = blur.reduce((sum, w) => sum + w, 0) || 1;
    const across = !!smoothing?.across;
    while (heights.length < faces.length) heights.push(null);
    faces.forEach((f, n) => {
      if (!heights[n] || heights[n].length < drawn * points) heights[n] = new Float32Array(Math.max(drawn, 1) * points * 2);
      // Each row's levels, read as the face folds the spectrum, smoothed along the row.
      const fold = f.fold ? Array.from({ length: points }, (_, i) => Math.round(clamp01(f.fold(i / (points - 1))) * (points - 1))) : null;
      for (let r = 0; r < drawn; r++) {
        const row = rows[r];
        const into = levels[r];
        // An apron's row is shaped from the live row, once that has been smoothed.
        if (row.ahead) continue;
        const base = row.from * points;
        for (let i = 0; i < points; i++) raw[i] = data[base + (fold ? fold[i] : i)] * walls[i];
        for (let i = 0; i < points; i++) {
          let sum = 0;
          for (let j = 0; j < blur.length; j++) sum += raw[Math.min(Math.max(i + (j - half) * step, 0), points - 1)] * blur[j];
          into[i] = (sum / total) * row.scale;
        }
      }
      // The apron's rows: each point of the live row has a rounded front of its own,
      // reaching further forward the higher it stands, and the rest of the apron lies calm.
      if (A) {
        const live = levels[A];
        for (let v = 0; v < A; v++) {
          const into = levels[v];
          for (let i = 0; i < points; i++) {
            const t = Math.min(rows[v].ahead / Math.min(live[i] * APRON_REACH + APRON_LEAST, Math.max(A - APRON_CALM, 1)), 1);
            into[i] = live[i] * (1 - t * t) ** 2;
          }
        }
      }
      // Each row mixed 1-2-1 with the rows either side, then raised, then eased to level
      // over the ebb.
      const out = heights[n];
      for (let r = 0; r < drawn; r++) {
        const here = levels[r];
        const before = levels[Math.max(r - 1, 0)];
        const after = levels[Math.min(r + 1, drawn - 1)];
        const { rise } = rows[r];
        const keep = ebbAt(rows[r].depth, shown, away, E);
        for (let i = 0; i < points; i++) {
          const level = across ? (before[i] + here[i] * 2 + after[i]) / 4 : here[i];
          out[r * points + i] = level * rise * keep;
        }
      }
    });
  }

  // The world point of face `f` at `a`, `z` and `h` up, where the scene lays it.
  const laidOn = (f, a, z, h) => {
    const p = placeOn(f, a, z, h);
    if (!round?.lay) return p;
    const [x, back] = round.lay(p[0], p[2]);
    return [x, p[1], back];
  };
  // The world's `x`, `z` in the flat layout: itself, unless the scene lays the layout out again.
  const flat = (x, z) => (round?.from ? round.from(x, z) : [x, z]);

  // The dent at a point `a`, `z` of face `f`.
  const dentAt = (f, a, z) => {
    if (!dent) return 0;
    if (round?.lay) {
      const p = laidOn(f, a, z, 0);
      return dent(p[0], p[2]);
    }
    const p = placeOn(f, a, z, 0);
    const x = (p[0] - middle[0]) * alongUnit[0] + (p[1] - middle[1]) * alongUnit[1] + (p[2] - middle[2]) * alongUnit[2];
    return dent(x, z);
  };

  // How much of its height the surface keeps at `a` along a row at `z`, where the scene
  // holds it down.
  const keptAt = (a, z) => (round?.keep ? clamp01(round.keep(a, z)) : 1);

  // The height on face `n` at `a`, `z`, along its `up`, or null off it.
  function heightOn(n, a, z) {
    const f = faces[n];
    if (!f || drawn < 2 || a < 0 || a > 1 || z > zNear || z < zFar) return null;
    // The pair of rows `z` lies between.
    let r = 0;
    while (r < drawn - 2 && (z - rows[r + 1].z) * (rows[r + 1].z - rows[r].z) > 0) r++;
    const span = rows[r + 1].z - rows[r].z;
    const t = Math.abs(span) < 1e-9 ? 0 : clamp01((z - rows[r].z) / span);
    const along = a * (points - 1);
    const i = Math.min(Math.floor(along), points - 2);
    const s = along - i;
    const h = heights[n];
    const near = h[r * points + i] * (1 - s) + h[r * points + i + 1] * s;
    const far = h[(r + 1) * points + i] * (1 - s) + h[(r + 1) * points + i + 1] * s;
    const height = (near * (1 - t) + far * t + dentAt(f, a, z)) * keptAt(a, z);
    return f.height ? f.height(height, a) : height;
  }

  // How far a sphere of `radius` at the world `point` is into the surface, the way out, the
  // surface's height under it, and whether that is level ground rather than the ridge; null
  // where it touches nothing.
  const STEP = 1e-4;
  function touch(point, radius) {
    if (round && Math.hypot(point[0] - round.x, point[2] - round.z) > round.radius) return null;
    let best = null;
    const [flatX, flatZ] = flat(point[0], point[2]);
    faces.forEach((f, n) => {
      const { a, z, s } = frames[n]([flatX, point[1], flatZ]);
      const height = heightOn(n, a, z);
      if (height === null) return;
      // The slope, from the heights a little to either side; one-sided at an edge.
      const slope = (da, dz) => {
        const ahead = heightOn(n, a + da, z + dz);
        const behind = heightOn(n, a - da, z - dz);
        if (ahead !== null && behind !== null) return (ahead - behind) / (2 * STEP);
        if (ahead !== null) return (ahead - height) / STEP;
        if (behind !== null) return (height - behind) / STEP;
        return 0;
      };
      const ha = slope(STEP, 0);
      const hz = slope(0, STEP);
      // The ways along the row and from row to row, as the layout runs in the world here.
      let wayA = f.along;
      let wayZ = f.back.map((x) => -x);
      if (round?.lay) {
        const run = (da, dz) => {
          const ahead = laidOn(f, a + da, z + dz, 0);
          const behind = laidOn(f, a - da, z - dz, 0);
          return [0, 1, 2].map((i) => (ahead[i] - behind[i]) / (2 * STEP));
        };
        wayA = run(STEP, 0);
        wayZ = run(0, STEP);
      }
      const ta = [0, 1, 2].map((i) => wayA[i] + f.up[i] * ha);
      const tz = [0, 1, 2].map((i) => wayZ[i] + f.up[i] * hz);
      let normal = unit(cross(ta, tz));
      if (dot(normal, f.up) < 0) normal = normal.map((x) => -x);
      const upLength = Math.hypot(...f.up);
      const depth = radius - (s - height) * upLength * dot(normal, f.up.map((x) => x / upLength));
      if (!best || depth > best.depth) best = { depth, normal, height, calm: false };
    });
    if (!best && ground !== null && faces.length) {
      const f = faces[0];
      const { s } = frames[0](point);
      const upLength = Math.hypot(...f.up);
      best = { depth: radius - (s - ground) * upLength, normal: unit(f.up), height: ground, calm: true };
    }
    return best && best.depth > 0 ? best : null;
  }

  // The flat layout's `z` of the nearest and furthest row drawn, apron included, and the
  // world `x` of the faces' two ends (both 0 with no faces), or of a round ground's.
  const reach = () => {
    if (round) return { near: zNear, far: zFar, left: round.x - round.radius, right: round.x + round.radius };
    const ends = faces.flatMap((f) => [f.origin[0], f.origin[0] + f.along[0]]);
    return { near: zNear, far: zFar, left: ends.length ? Math.min(...ends) : 0, right: ends.length ? Math.max(...ends) : 0 };
  };

  // A world point for every point of every row drawn, on every face.
  function dots() {
    const out = [];
    faces.forEach((f, n) => {
      for (let r = 0; r < drawn; r++) {
        for (let i = 0; i < points; i++) {
          const a = i / (points - 1);
          const z = rows[r].z;
          const height = (heights[n][r * points + i] + dentAt(f, a, z)) * keptAt(a, z);
          out.push(laidOn(f, a, z, f.height ? f.height(height, a) : height));
        }
      }
    });
    return out;
  }

  return { update, touch, heightOn, reach, dots, flat };
}

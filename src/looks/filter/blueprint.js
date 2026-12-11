// A cyanotype drawing: the picture as white lines on Prussian blue paper, inside a ruled
// frame over a drawn grid, with a title block in the corner and dimension lines that
// measure the ridge's tallest peak as it stands, its height and its width at half height,
// read live. The paper is unevenly coated and creased where it was folded. The lines swell
// with the level.
import { HalfFloatType, UnsignedByteType, Vector2, Vector3 } from 'three/webgpu';
import { abs, clamp, exp, float, fract, max, min, mix, mx_fractal_noise_float, mx_noise_float, rtt, smoothstep, step, uniform, uv as rttUV, vec2, vec3, vec4 } from 'three/tsl';
import { createSheet, SLOT, TITLE } from '../lib/filter-blueprint-sheet.js';
import { dimension, unit } from '../lib/filter-blueprint-marks.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { standoutOf, toLinear } from '../lib/filter-kit.js';

// The paper's Prussian blue at its darkest and lightest (display values), how unevenly it
// was coated, and the chalky white the drawing prints in.
const DEEP = [0.05, 0.16, 0.34];
const PALE = [0.13, 0.3, 0.55];
const MOTTLE = 0.35;
const CHALK = [0.9, 0.95, 1];
// The frame's inset from the screen's edges, the grid's pitch (fine and bold), all in CSS
// pixels, and how strongly each prints.
const MARGIN = 18;
const GRID = [20, 100];
const GRID_INK = [0.13, 0.26];
// The ridge's lines: how hard they print, and how far (CSS pixels) they swell when the
// music is at its loudest, read from a soft copy of the picture with texels SOFT_PX across.
const LINE = 1.05;
const SWELL_PX = 1.2;
const SOFT_PX = 2;
const SOFT_GAIN = 1.4;
// A backdrop prints at this share of how far it stands from the palette's background.
const BACKDROP = 0.45;
// The folds: where they cross the screen (shares of its width and height) and how wide
// their shading spreads, in CSS pixels.
const FOLDS = [0.52, 0.46];
const FOLD_SPREAD = 14;
// The dimension lines, in CSS pixels: how far they stand from what they measure, the
// gaps and overshoots of their extension lines, their arrowheads, and their rules' width.
const DIM = { off: 26, gap: 6, over: 6, long: 9, wide: 5, half: 0.6 };
// A peak is only measured once it stands this tall on the screen, in CSS pixels.
const DIM_LEAST = 90;
// Seconds the measured peak takes to follow the music, and with less motion asked for.
const FOLLOW = [0.25, 1.2];
// The frequencies the ridge's spectrum runs between, its bands spaced evenly in octaves.
const LOW_HZ = 50;
const HIGH_HZ = 16000;
// A measured point counts as in front of the camera once its distance (clip w) is this
// many times the camera's near plane.
const AHEAD = 2;

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const two = (n) => String(n).padStart(2, '0');
// 0 at `from`, 1 at `to`, eased between, as the ridge eases its heights.
const ease = (from, to, x) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};
const hertz = (f) => (f >= 1000 ? `${(f / 1000).toFixed(f >= 10000 ? 0 : 1)} KHZ` : `${Math.round(f)} HZ`);

export default {
  name: 'blueprint',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops, camera } = context;
    const ground = groundOf(context);
    const standout = standoutOf(background, stops);
    const sheet = createSheet(2);
    // As the second of two filters the picture may have been moved by the first (a lens, a
    // mirror, a split screen), while the dimensions measure the scene, so they are left off.
    const second = colour.isRTTNode === true;
    // The dimensions' world points: where the live row's tallest peak crosses half its
    // height on either side, and its foot and top; and how plainly the dimensions show.
    const halfFrom = uniform(new Vector3(-1, 0.5, 0));
    const halfTo = uniform(new Vector3(1, 0.5, 0));
    const peakFoot = uniform(new Vector3());
    const peakTop = uniform(new Vector3(0, 1, 0));
    const shown = uniform(0);
    const measured = uniform(1);
    const swell = uniform(0);
    // How wide each figure's lettering runs, in CSS pixels, so the paper can be cleared
    // under it.
    const widths = uniform(new Vector2(0, 0));

    const px = (css) => pixelRatio.mul(css);
    const cssOf = (at) => at.mul(resolution).div(pixelRatio);
    const sizeCss = resolution.div(pixelRatio);

    // A soft copy of the picture: how far each texel stands from what is behind it, as the
    // mean of four reads so no thin line falls between them.
    const texel = uniform(new Vector2(1, 1));
    const soft = rtt((() => {
      const at = rttUV();
      const quarter = texel.mul(0.25);
      let sum = float(0);
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = at.add(quarter.mul(vec2(x, y)));
        sum = sum.add(standout(colour.sample(p).rgb, ground(p)));
      }
      return vec4(sum.mul(0.25), 0, 0, 1);
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });
    const RING = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);

    // The paper at a screen point (display values): Prussian blue, unevenly coated, with
    // fibres in it, darker towards its edges and creased along two folds that catch the
    // light on one side and fall into shadow on the other, the coating worn along them.
    const paperAt = (at) => {
      const css = cssOf(at);
      const coat = mx_fractal_noise_float(css.mul(0.004), 3).mul(0.5).add(0.5);
      const fibres = mx_noise_float(css.mul(vec2(0.2, 0.04))).mul(0.04);
      let tone = clamp(coat.mul(MOTTLE).add(0.45).add(fibres), 0, 1);
      const edge = min(min(css.x, css.y), min(sizeCss.x.sub(css.x), sizeCss.y.sub(css.y)));
      tone = tone.mul(smoothstep(0, 90, edge).mul(0.3).add(0.7));
      let paper = mix(vec3(...DEEP), vec3(...PALE), tone);
      const folds = [
        css.x.sub(sizeCss.x.mul(FOLDS[0])).add(mx_noise_float(vec2(css.y.mul(0.01), 4.2)).mul(3)),
        css.y.sub(sizeCss.y.mul(FOLDS[1])).add(mx_noise_float(vec2(css.x.mul(0.01), 9.7)).mul(3)),
      ];
      for (const [i, d] of folds.entries()) {
        const along = i === 0 ? css.y : css.x;
        const side = d.div(FOLD_SPREAD);
        const shade = exp(side.mul(side).negate()).mul(side.greaterThan(0).select(float(0.09), float(-0.07)));
        const ridge = exp(d.mul(d).div(1.5).negate()).mul(0.1);
        const worn = exp(d.mul(d).div(9).negate()).mul(smoothstep(0.1, 0.6, mx_noise_float(vec2(along.mul(0.05), i * 7.3)))).mul(0.18);
        paper = paper.add(shade).add(ridge).add(worn.mul(vec3(0.6, 0.75, 0.9)));
      }
      return paper;
    };

    // The paper does not change while the screen keeps its size, so it is drawn once into a
    // texture of its own, a texel to a CSS pixel, and drawn again only when the size changes.
    const paper = rtt(vec4(paperAt(rttUV()), 1), 1, 1, { autoUpdate: false, type: UnsignedByteType, depthBuffer: false });

    // What the drawing office ruled on the sheet: the frame (a bold rule inside a fine
    // one), the grid within it, the title block and the dimension lines with their figures.
    // Returns their coverage (0 to 1), how far the drawing beneath them is to be cleared
    // (under the title block and the figures), and whether the point is inside the frame.
    const ruledAt = (at) => {
      const css = cssOf(at);
      const p = at.mul(resolution);
      const inner = vec4(MARGIN, MARGIN, sizeCss.x.sub(MARGIN), sizeCss.y.sub(MARGIN));
      // A rectangle's outline (left, top, right, bottom in CSS pixels), `half` either side.
      const box = (r, half) => {
        const aa = float(0.5).div(pixelRatio);
        const betweenY = step(r.y, css.y).mul(step(css.y, r.w));
        const betweenX = step(r.x, css.x).mul(step(css.x, r.z));
        const sides = min(abs(css.x.sub(r.x)), abs(css.x.sub(r.z)));
        const ends = min(abs(css.y.sub(r.y)), abs(css.y.sub(r.w)));
        const near = (d, on) => float(1).sub(smoothstep(half.sub(aa), half.add(aa), d)).mul(on);
        return max(near(sides, betweenY), near(ends, betweenX));
      };
      const frame = max(box(inner, float(0.8)), box(inner.add(vec4(-6, -6, 6, 6)), float(0.4)).mul(0.7));
      const within = step(inner.x, css.x).mul(step(css.x, inner.z)).mul(step(inner.y, css.y)).mul(step(css.y, inner.w));
      const gridLine = (pitch, half) => {
        const q = css.sub(inner.xy).div(pitch);
        const d = abs(fract(q.add(0.5)).sub(0.5)).mul(pitch);
        const aa = float(0.5).div(pixelRatio);
        return float(1).sub(smoothstep(half.sub(aa), half.add(aa), min(d.x, d.y)));
      };
      const grid = max(gridLine(GRID[0], float(0.35)).mul(GRID_INK[0]), gridLine(GRID[1], float(0.5)).mul(GRID_INK[1])).mul(within);

      // The title block sits in the frame's bottom right corner, on a cleared patch of grid.
      const titleAt = inner.zw.sub(vec2(...TITLE));
      const inTitle = step(titleAt.x, css.x).mul(step(titleAt.y, css.y));
      const title = sheet.at(css.sub(titleAt), -1);

      // The dimensions, drawn where the camera sees the world points they measure: in device
      // pixels, and how far in front of the eye (clip w). A point behind or beside the eye
      // would land mirrored or at infinity, so its distance is kept positive for the
      // division, its place kept within a few screens, and the dimensions it belongs to
      // are not drawn at all.
      const seen = (point) => {
        const clip = camera.viewProjection.mul(vec4(point, 1));
        const at = clip.xy.div(clip.w.max(1e-3)).mul(0.5).add(0.5);
        return { at: clamp(vec2(at.x, at.y.oneMinus()), -4, 5).mul(resolution), w: clip.w };
      };
      const sizes = Object.fromEntries(Object.entries(DIM).map(([k, v]) => [k, px(v)]));
      // The width is measured between the flanks, where they cross half the height; the
      // height beside the peak, from its foot to its top.
      const [leftSeen, rightSeen, footSeen, topSeen] = [halfFrom, halfTo, peakFoot, peakTop].map(seen);
      const ahead = step(camera.near.mul(AHEAD), min(min(leftSeen.w, rightSeen.w), min(footSeen.w, topSeen.w)));
      const a = leftSeen.at;
      const b = rightSeen.at;
      const across = unit(b.sub(a));
      const span = dimension(p, a, b, vec2(across.y.negate(), across.x), { ...sizes, off: float(0), gap: float(0), over: float(0) });
      const foot = footSeen.at;
      const top = topSeen.at;
      const up = unit(top.sub(foot));
      const rise = dimension(p, foot, top, vec2(up.y.negate(), up.x), sizes);
      // Each figure stands clear of its dimension line, on paper cleared of the drawing.
      const figureAt = (middle, out, slot) => {
        const wide = slot === 0 ? widths.x : widths.y;
        const centre = middle.div(pixelRatio).add(out.mul(slot === 0 ? -11 : wide.mul(0.5).add(8)));
        const from = css.sub(centre);
        const patch = step(abs(from.x), wide.mul(0.5).add(4)).mul(step(abs(from.y), SLOT[1] * 0.4));
        return { ink: sheet.at(from.add(vec2(SLOT[0] * 0.5, SLOT[1] * 0.5)), slot), patch };
      };
      // The width's figure stands over its line; the height's beside its line, towards the
      // top, clear of the width's.
      const width = figureAt(span.middle, vec2(across.y.negate(), across.x), 0);
      const height = figureAt(mix(rise.middle, top.add(vec2(up.y.negate(), up.x).mul(px(DIM.off))), 0.55), vec2(up.y.negate(), up.x), 1);
      // A peak too small on the screen to measure legibly is left unmeasured, and nothing
      // is drawn beyond the frame or over the title block.
      const tall = smoothstep(px(DIM_LEAST * 0.7), px(DIM_LEAST), top.sub(foot).length());
      const show = shown.mul(measured).mul(tall).mul(ahead).mul(within).mul(inTitle.oneMinus());
      const patches = max(width.patch, height.patch).mul(show);
      const figures = max(width.ink, height.ink).mul(show);
      const dims = max(max(span.cover, rise.cover).mul(0.9).mul(show).mul(patches.oneMinus()), figures);

      const cover = max(max(frame, grid.mul(inTitle.oneMinus())), max(title, dims));
      return { cover, clear: max(inTitle, patches), within };
    };

    // The ridge's lines print white, swelling with the level; a backdrop prints as far as it
    // stands from the palette's background, as a photograph would on the same paper.
    const behind = ground(uv);
    const sharp = standout(colour.rgb, behind);
    const r = px(SWELL_PX).mul(swell).div(resolution);
    const ring = RING.map(([x, y]) => soft.sample(uv.add(r.mul(vec2(x, y)))).r).reduce((m, v) => max(m, v), soft.sample(uv).r);
    const lines = clamp(max(sharp.mul(LINE), ring.mul(SOFT_GAIN).mul(swell)), 0, 1);
    // Nothing of the picture is printed outside the frame, nor under the title block and
    // the figures.
    const printAt = (at, marks, under) => {
      const ruled = ruledAt(at);
      const drawing = max(marks, standout(under, background).mul(BACKDROP)).mul(ruled.within).mul(ruled.clear.oneMinus());
      const white = max(drawing, ruled.cover);
      return vec4(toLinear(mix(paper.sample(at).rgb, vec3(...CHALK), clamp(white, 0, 1))), 1);
    };
    const output = handOn(printAt(uv, lines, behind), (at) => printAt(at, float(0), ground(at)).rgb);

    // The title block's entries: plain, invented, with today's date.
    let dated = '';
    const writeTitle = () => {
      const now = new Date();
      const date = `${two(now.getDate())} ${MONTHS[now.getMonth()]} ${now.getFullYear()}`;
      if (date === dated) return;
      dated = date;
      sheet.title({ title: 'RIDGE PROFILE, ELEVATION', scale: '1 : 50', sheet: '3 OF 12', date, drawn: 'R.P.', checked: 'A.M.', number: 'RP-0417 B' });
      sheet.update();
    };
    writeTitle();

    let seen = '';
    let peakAlong = 0.5;
    let peakHeight = 0;
    let leftAlong = 0.45;
    let rightAlong = 0.55;
    let rowZ = 0;
    let rowScale = 1;
    let measuring = 1;
    let levels = new Float32Array(0);
    let figureFor = 0;
    let written = '';
    let loud = 0;

    function frame({ dt, shared, values }) {
      const ridge = shared.ridge;
      const still = (shared.still?.value ?? 0) > 0.5;
      writeTitle();
      // The soft copy keeps its texels SOFT_PX CSS pixels across at any pixel ratio.
      const size = SOFT_PX * pixelRatio.value;
      const w = Math.max(1, Math.ceil(resolution.value.x / size));
      const h = Math.max(1, Math.ceil(resolution.value.y / size));
      if (`${w}x${h}` !== seen) {
        seen = `${w}x${h}`;
        soft.setSize(w, h);
        texel.value.set(1 / w, 1 / h);
        paper.setSize(Math.max(1, Math.round(resolution.value.x / pixelRatio.value)), Math.max(1, Math.round(resolution.value.y / pixelRatio.value)));
      }
      loud += ((shared.signals.level?.value ?? 0) - loud) * (1 - Math.exp(-dt / 0.2));
      swell.value = loud * loud;

      // The dimensions measure the live row where the ridge's rows lie straight across,
      // as the flat shape lays them; for any other shape, or in the second slot, they are
      // left off.
      const flat = (values?.shape ?? 'flat') === 'flat' && ridge && !second;
      shown.value += ((flat ? 1 : 0) - shown.value) * (1 - Math.exp(-dt / 0.3));
      if (!flat) return;
      const u = ridge.u;
      const points = ridge.points;
      // The live row's levels as the ridge draws them: a trench flattens the middle of
      // every row.
      const raw = ridge.texture.image.data;
      if (levels.length !== points) levels = new Float32Array(points);
      const trench = u.trench?.value ?? 0;
      for (let i = 0; i < points; i++) {
        const across = Math.abs(i / Math.max(points - 1, 1) - 0.5) * 2;
        levels[i] = raw[i] * (trench > 0 ? ease(trench * 0.3, trench, across) : 1);
      }
      let best = 0;
      let at = 0;
      for (let i = 0; i < points; i++) {
        if (levels[i] > best) {
          best = levels[i];
          at = i;
        }
      }
      // Where the flanks cross half the peak's height, between points.
      const half = best / 2;
      const crossing = (step) => {
        let i = at;
        while (i + step >= 0 && i + step < points && levels[i + step] > half) i += step;
        const next = Math.min(Math.max(i + step, 0), points - 1);
        const share = levels[i] - levels[next] > 1e-6 ? (levels[i] - half) / (levels[i] - levels[next]) : 0;
        return i + (next - i) * Math.min(Math.max(share, 0), 1);
      };
      const follow = 1 - Math.exp(-dt / FOLLOW[still ? 1 : 0]);
      const along = (i) => i / Math.max(points - 1, 1);
      peakAlong += (along(at) - peakAlong) * follow;
      peakHeight += (best - peakHeight) * follow;
      leftAlong += (along(crossing(-1)) - leftAlong) * follow;
      rightAlong += (along(crossing(1)) - rightAlong) * follow;
      const xOf = (a) => (a - 0.5) * ridge.WIDTH * ridge.wide.value;

      // Which row is measured, and how tall a level of 1 stands on it. Flowing away, it is
      // the live row at the front, which slides in from a row further forward when rising
      // is on. Flowing towards, every row shows the live levels, growing to full height
      // as they near the camera; the one measured is the nearest whose peak, foot and top,
      // stands well in front of the camera and inside the screen, and if none does the
      // dimensions are left off.
      const rise = u.peak.value * ridge.HEIGHT;
      let z = 0;
      let scale = rise;
      let measurable = true;
      if ((u.flow?.value ?? 0) > 0.5) {
        const m = shared.camera.viewProjection.value.elements;
        const least = AHEAD * 1.5 * shared.camera.near.value;
        const inView = (x, y, zz) => {
          const w = m[3] * x + m[7] * y + m[11] * zz + m[15];
          const u0 = ((m[0] * x + m[4] * y + m[8] * zz + m[12]) / w) * 0.5 + 0.5;
          const v0 = 0.5 - ((m[1] * x + m[5] * y + m[9] * zz + m[13]) / w) * 0.5;
          return w > least && u0 > 0.04 && u0 < 0.96 && v0 > 0.04 && v0 < 0.96;
        };
        const rows = Math.max(u.rows.value, 2);
        const x = xOf(peakAlong);
        measurable = false;
        for (let back = 0; back < rows && !measurable; back++) {
          z = ridge.LEAD - back * u.spacing.value;
          const near = 1 - back / (rows - 1);
          scale = ease(0, ridge.LIVE_FULL, near) * rise * ((u.depthScale.value - 1) * (1 - near) + 1);
          measurable = inView(x, 0, z) && inView(x, peakHeight * scale, z);
        }
      } else if (values?.rising) {
        z = u.spacing.value * (1 - ridge.phase.value);
      }
      measuring += ((measurable ? 1 : 0) - measuring) * (1 - Math.exp(-dt / 0.3));
      measured.value = measuring;
      rowZ += (z - rowZ) * follow;
      rowScale += (scale - rowScale) * follow;
      const height = Math.max(peakHeight * rowScale, 0.05);
      halfFrom.value.set(xOf(leftAlong), height / 2, rowZ);
      halfTo.value.set(xOf(Math.max(rightAlong, leftAlong + 0.002)), height / 2, rowZ);
      peakFoot.value.set(xOf(peakAlong), 0, rowZ);
      peakTop.value.set(xOf(peakAlong), height, rowZ);
      // The figures are rewritten a few times a second.
      figureFor += dt;
      if (figureFor < 0.2) return;
      figureFor = 0;
      // The spectrum fills the middle `span` of the row, along an axis bent by `axisCurve`.
      const span = Math.min(Math.max(values?.span ?? u.span.value, 0.05), 1);
      const curve = values?.axisCurve ?? u.axisCurve.value;
      const within = Math.min(Math.max((peakAlong - (1 - span) / 2) / span, 0), 1);
      const hz = LOW_HZ * (HIGH_HZ / LOW_HZ) ** (within ** (curve > 0 ? 1 / curve : 1));
      const texts = [`W ${((rightAlong - leftAlong) * ridge.WIDTH * ridge.wide.value).toFixed(2)}`, `H ${height.toFixed(2)} @ ${hertz(hz)}`];
      const key = texts.join('|');
      if (key === written) return;
      written = key;
      const [w0, w1] = texts.map((text, i) => sheet.figure(i, text));
      widths.value.set(w0, w1);
      sheet.update();
    }

    return {
      output,
      frame,
      dispose: () => {
        soft.dispose();
        paper.dispose();
        sheet.dispose();
      },
    };
  },
};

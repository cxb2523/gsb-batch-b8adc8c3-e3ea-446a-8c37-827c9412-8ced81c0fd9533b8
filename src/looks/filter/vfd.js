// A hi-fi's vacuum fluorescent display: the picture redrawn on a grid of glowing cyan-green
// dots behind smoked plastic, the unlit dots faintly there as a mesh, the tips of rising peaks
// and the palette's top colours lit in amber and red with a peak-hold dot falling above each
// column, and round the edge the panel's fixed legends, scales, lamps and level meters. The
// level drives the glow and the meters, each beat swells the glow, and silence means standby.
import { HalfFloatType, Vector2, Vector4 } from 'three/webgpu';
import { Fn, Loop, abs, clamp, dot, exp, float, floor, fract, int, ivec2, length, max, min, mix, rtt, select, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { fullHueOf, standoutOf } from '../lib/filter-kit.js';
import { hold } from '../lib/filter-vfd-hold.js';
import { ADVANCE, CAP, INDICATOR_ID, METER_IDS, createLegends, widthOf } from '../lib/filter-vfd-legends.js';

// The dot grid: one dot every PITCH CSS pixels, each a square DOT of the pitch across with
// its corners rounded over ROUND of its half width.
const PITCH = 5;
const DOT = 0.76;
const ROUND = 0.4;
// The lettering round the edge: one dot every LETTER_PITCH CSS pixels. Everything keeps
// OUTER of the screen's shorter side clear of its edges, as a display sits inside its window.
const LETTER_PITCH = 3;
const OUTER = 0.025;
// A screen narrower than ROOMY CSS pixels (or shorter than ROOMY / 1.6) has its dots at
// PITCH_SMALL and its lettering at LETTER_PITCH_SMALL instead.
const ROOMY = 900;
const PITCH_SMALL = 4;
const LETTER_PITCH_SMALL = 2;
// Taps read over each cell of the picture, across and down, so a thin line anywhere in a
// cell lights its dot.
const TAPS = 6;
// How much a tap counts for less the further it is from the cell's middle: at the corners
// it counts for exp(-CENTRE / 2).
const CENTRE = 3;
// A dot lights from this far its strongest line stands out from what is behind it, fully
// from the second, in LEVELS steps of brightness, as the display's drive gives.
const LIT = [0.15, 0.85];
const LEVELS = 3;
// A column's top is its highest dot whose line stands out this much, followed over
// TOP_SMOOTH seconds.
const TOP_LIT = 0.18;
const TOP_SMOOTH = 0.1;
// Each column's resting top follows its top over REST seconds. A top that has risen
// RISE[0] rows above its rest starts to run hot, fully RISE[1] rows further, and the heat
// reaches TIP rows down from the top.
const REST = 0.8;
const RISE = [0.6, 2.5];
const TIP = 6;
// A beat's swell warms the tip of a rising column too, by up to this much heat, as a kick
// flares the tops of an analyser's bars.
const TIP_BEAT = 0.6;
// The peak-hold dot waits HOLD seconds at a column's highest, then falls FALL rows a second;
// it shows once it hangs SHOW rows above the column's top, so a top that only trembles a
// row as the ridge moves does not wear one.
const HOLD = 0.4;
const FALL = 24;
const SHOW = 1.5;
// A peak-hold dot goes out once it has waited MARK_LIFE seconds since its column last
// reached it, or once it hangs more than MARK_REACH rows above the column's top, so a
// skyline that sweeps away fast leaves no trail of them behind.
const MARK_LIFE = 0.8;
const MARK_REACH = 10;
// On a palette with a gradient, lines run hot from this far up it (0 the first stop, 1 the
// last), fully from the second.
const CREST = [0.7, 1];
// Faint filament wires strung across the display, shadowing the dots they pass in front of.
const WIRES = 6;
const WIRE_SHADOW = 0.3;
// The display's brightness at rest, and what the level and a beat's swell add to it; the
// same for how strongly lit dots bloom into the plastic.
const GAIN = [0.78, 0.32, 0.18];
const BLOOM = [0.5, 0.45, 0.35];
// The meters: how many segments at most and at least, and from which share of full scale
// they run amber and red.
const SEGMENTS = 28;
const MIN_SEGMENTS = 12;
const METER_AMBER = 0.72;
const METER_RED = 0.86;

// The phosphors, as display values: the display's own blue-green, and the amber and red its
// peak segments glow in, from these heats on.
const GREEN = [0.36, 1, 0.84];
const AMBER = [1, 0.62, 0.12];
const RED = [1, 0.24, 0.12];
const AMBER_FROM = 0.3;
const RED_FROM = 0.72;
// The smoked plastic between the dots, a smoky near-black, and an unlit dot seen through it
// (linear values).
const SMOKE = [0.0026, 0.0034, 0.004];
const UNLIT = [0.009, 0.014, 0.014];

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const phosphor = (display) => vec3(...display.map(linear));
// The phosphor a dot of heat `h` glows in: each dot is one colour or another, as each
// segment of such a display has its own phosphor or filter, never a blend.
const glowOf = (h) => h.lessThan(AMBER_FROM).select(phosphor(GREEN), h.lessThan(RED_FROM).select(phosphor(AMBER), phosphor(RED)));

// 1 inside a rounded square `half` pixels from its middle to each side, its corners rounded
// over `corner` pixels, for a point `d` pixels from its middle on each axis; smoothed over
// about a pixel.
function rounded(d, half, corner) {
  const out = length(max(d.sub(half.sub(corner)), vec2(0))).sub(corner);
  return float(1).sub(smoothstep(-0.6, 0.6, out));
}

const two = (n) => String(n).padStart(2, '0');
const counterOf = (seconds) => `${Math.floor(seconds / 60) % 100}:${two(Math.floor(seconds) % 60)}`;

export default {
  name: 'vfd',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, background, stops } = context;
    const standout = standoutOf(background, stops);
    const fullHue = fullHueOf(background, stops);
    const ground = groundOf(context);
    const legends = createLegends();

    // The layout, set from `frame` whenever the screen changes: the dot pitch, the field's
    // top left corner and the grid of dots across it (device pixels and dots), and where
    // the picture lies under the field: the field's top left corner within the picture,
    // scaled to cover the field, and the scaled picture's size (device pixels).
    const pitch = uniform(5);
    const origin = uniform(new Vector2());
    const grid = uniform(new Vector2(1, 1));
    const picOrigin = uniform(new Vector2());
    const picSize = uniform(new Vector2(1, 1));
    const letterPitch = uniform(3);
    // Each frame: the seconds since the last, the display's brightness and bloom, the
    // meters' readings (x, y) and their peak marks (z, w), and the four indicators.
    const dt = uniform(0);
    const gain = uniform(GAIN[0]);
    const bloomBy = uniform(BLOOM[0]);
    const swelling = uniform(0);
    const meters = uniform(new Vector4());
    // How many segments each meter has, as the layout found room for.
    const segments = uniform(SEGMENTS);
    const lamps = uniform(new Vector4());

    // Where a point `cell` (in dots, fractions within) of the field falls on the picture.
    const pictureAt = (cell) => cell.mul(pitch).add(picOrigin).div(picSize);

    // How hot a line is: how far up the palette's gradient its colour is, brought back to full
    // strength first so a far row reads as the colour it was drawn in. A palette of one colour
    // has no gradient, and its lines run hot only at the tips of rising peaks.
    const span = stops[2].sub(stops[0]);
    const spread = dot(span, span);
    const heatOf = (rgb, at) => {
      const hue = fullHue(rgb, ground(at));
      const climbed = clamp(dot(hue.sub(stops[0]), span).div(spread.max(1e-4)), 0, 1).mul(step(0.01, spread));
      return smoothstep(CREST[0], CREST[1], climbed);
    };

    // Each dot's cell of the picture: how hot its strongest line is (r) and how far that line
    // stands out from what is behind it (a).
    const cells = rtt(Fn(() => {
      const cell = floor(uv().mul(grid));
      // Starts below any tap, so a cell with nothing in it still holds a colour.
      const best = vec4(0, 0, 0, -1).toVar();
      const bestAt = vec2(0).toVar();
      Loop({ start: int(0), end: int(TAPS), name: 'i' }, ({ i }) => {
        Loop({ start: int(0), end: int(TAPS), name: 'j' }, ({ j }) => {
          const within = vec2(float(i).add(0.5), float(j).add(0.5)).div(TAPS);
          const at = pictureAt(cell.add(within));
          const c = colour.sample(at).rgb;
          // A line through the middle of a cell lights its dot fully, one across its edge
          // dimly, so lines closer together than the dots still show as lines.
          const near = exp(within.sub(0.5).dot(within.sub(0.5)).mul(-CENTRE));
          const s = standout(c, ground(at)).mul(near);
          const better = s.greaterThan(best.a);
          best.assign(better.select(vec4(c, s), best));
          bestAt.assign(better.select(at, bestAt));
        });
      });
      return vec4(heatOf(best.rgb, bestAt), 0, 0, best.a);
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });

    // For each column of dots, in rows from the field's top: where its top rests (x), its
    // peak-hold dot (y), how long that has waited (z), and its top (w), smoothed over a few
    // hundredths of a second so the sawing of the back row as rows are cut is not a rise.
    const columns = hold(({ previous, texel, fresh }) => Fn(() => {
      const column = int(texel.x);
      const top = grid.y.toVar();
      Loop({ start: int(0), end: int(grid.y), name: 'j' }, ({ j }) => {
        const strength = cells.load(ivec2(column, j)).a;
        top.assign(min(top, select(strength.greaterThan(TOP_LIT), float(j), grid.y)));
      });
      const was = previous.load(ivec2(column, int(0)));
      const smooth = mix(was.w, top, float(1).sub(exp(dt.negate().div(TOP_SMOOTH))));
      const rest = mix(was.x, smooth, float(1).sub(exp(dt.negate().div(REST))));
      const risen = smooth.lessThanEqual(was.y.add(0.01));
      const waited = risen.select(float(0), was.z.add(dt));
      const falling = waited.greaterThan(HOLD).select(dt.mul(FALL), float(0));
      const peak = risen.select(smooth, min(was.y.add(falling), smooth));
      return fresh.greaterThan(0.5).select(vec4(top, top, 0, top), vec4(rest, peak, waited, smooth));
    })());
    const tops = columns.getTextureNode();

    // Each dot as the display lights it: its phosphor's colour times its brightness (rgb),
    // and the brightness (a).
    const dots = rtt(Fn(() => {
      const cell = floor(uv().mul(grid));
      const c = cells.load(ivec2(cell));
      const shade = clamp(floor(smoothstep(LIT[0], LIT[1], c.a).mul(LEVELS).add(0.85)).div(LEVELS), 0, 1);
      // A column whose top has just risen runs hot at its tip, and a beat warms the tip of any
      // column that is rising.
      const column = tops.load(ivec2(int(cell.x), int(0)));
      const risen = column.x.sub(column.w);
      const rise = max(clamp(risen.sub(RISE[0]).div(RISE[1]), 0, 1), swelling.mul(TIP_BEAT).mul(clamp(risen, 0, 1)));
      const below = cell.y.sub(column.w);
      const tip = step(0, below).mul(clamp(float(1).sub(below.div(TIP)), 0, 1));
      // The peak-hold dot, while it hangs above the column's top.
      const marker = step(abs(cell.y.sub(floor(column.y.add(0.5)))), 0.25).mul(step(SHOW, column.w.sub(column.y))).mul(step(column.w.sub(column.y), MARK_REACH)).mul(step(column.z, MARK_LIFE));
      const heat = max(max(c.r, rise.mul(tip)), marker);
      const on = max(shade, marker);
      return vec4(glowOf(heat).mul(on), on);
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });

    // The lit dots' glow in the plastic: each dot's light spread over its neighbours.
    const halo = rtt(Fn(() => {
      const cell = floor(uv().mul(grid));
      let sum = vec3(0);
      let total = 0;
      for (let dy = -2; dy <= 2; dy++) {
        for (let dx = -2; dx <= 2; dx++) {
          const w = Math.exp(-(dx * dx + dy * dy) / 2.6);
          const at = cell.add(vec2(dx, dy));
          const on = step(0, at.x).mul(step(at.x, grid.x.sub(1))).mul(step(0, at.y)).mul(step(at.y, grid.y.sub(1)));
          sum = sum.add(dots.load(ivec2(clamp(at, vec2(0), grid.sub(1)))).rgb.mul(on.mul(w)));
          total += w;
        }
      }
      return vec4(sum.div(total), 1);
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });

    const smoke = vec3(...SMOKE);
    const unlit = vec3(...UNLIT);
    // The panel at screen point `at`: the plastic, the dots, the wires and the lettering;
    // with `lit`, the picture's dots lit and glowing, without, the panel as it is behind the
    // picture.
    const panel = (at, lit) => {
      const px = at.mul(resolution);
      const local = px.sub(origin);
      const cell = floor(local.div(pitch));
      const inField = step(0, cell.x).mul(step(cell.x, grid.x.sub(1))).mul(step(0, cell.y)).mul(step(cell.y, grid.y.sub(1)));
      const within = abs(fract(local.div(pitch)).sub(0.5)).mul(pitch);
      const half = pitch.mul(DOT / 2);
      const mask = rounded(within, half, half.mul(ROUND)).mul(inField);

      // The lettering: the sheet read a dot at a time, each dot drawn as the field's are.
      const letter = floor(px.div(letterPitch));
      const ink = legends.map.sample(letter.add(0.5).div(legends.size));
      const lhalf = letterPitch.mul(DOT / 2);
      const lmask = rounded(abs(fract(px.div(letterPitch)).sub(0.5)).mul(letterPitch), lhalf, lhalf.mul(ROUND)).mul(ink.a);
      const id = floor(ink.b.mul(255).add(0.5));
      const second = step(METER_IDS[1] + 0.5, id);
      const isMeter = step(0.5, id).mul(step(id, METER_IDS[1] * 2 - 0.5));
      const segment = id.sub(second.mul(METER_IDS[1]));
      const reading = mix(meters.x, meters.y, second).mul(segments);
      const mark = mix(meters.z, meters.w, second).mul(segments);
      const segmentOn = max(step(segment.sub(0.5), reading), step(abs(segment.sub(floor(mark.add(0.5)))), 0.25).mul(step(1, mark)));
      const lamp = id.sub(INDICATOR_ID);
      const isLamp = step(-0.5, lamp);
      const lampOn = lamp.lessThan(0.5).select(lamps.x, lamp.lessThan(1.5).select(lamps.y, lamp.lessThan(2.5).select(lamps.z, lamps.w)));
      const letterOn = isMeter.greaterThan(0.5).select(segmentOn, isLamp.greaterThan(0.5).select(lampOn, ink.r));
      const lettering = glowOf(ink.g).mul(letterOn).mul(lmask);

      // The filaments: a few fine wires straight across, in front of the dots.
      const across = at.y.mul(WIRES);
      const fromWire = abs(fract(across).sub(0.5)).mul(resolution.y.div(WIRES));
      const wire = float(1).sub(smoothstep(pixelRatio.mul(0.4), pixelRatio.mul(0.4).add(0.9), fromWire));

      // The plastic catches a little of the room's light, most towards the top left, and
      // darkens towards its edges.
      const sheen = smoothstep(1.1, 0, at.x.mul(0.7).add(at.y.mul(1.5))).mul(0.012);
      const edge = float(1).sub(smoothstep(0.35, 0.75, at.sub(0.5).mul(vec2(1, 1.25)).length()).mul(0.35));
      let c = smoke.add(sheen).add(unlit.mul(max(mask, lmask))).add(wire.mul(0.0025));
      c = c.add(lettering.mul(gain).mul(float(1).sub(wire.mul(WIRE_SHADOW))));
      if (lit) {
        const shown = dots.load(ivec2(clamp(cell, vec2(0), grid.sub(1))));
        // The glow stays on the field, fading out over a dot beyond its edge.
        const beyond = max(max(origin.sub(px), px.sub(origin.add(grid.mul(pitch)))), vec2(0)).div(pitch);
        const glow = halo.sample(local.div(grid.mul(pitch))).rgb.mul(float(1).sub(smoothstep(0, 1.2, length(beyond))));
        c = c.add(shown.rgb.mul(mask).mul(gain).mul(float(1).sub(wire.mul(WIRE_SHADOW)))).add(glow.mul(bloomBy).mul(gain));
      }
      return c.mul(edge);
    };

    // Everything on the panel is the display's own, the backdrop included, so a filter after
    // this one sees the unlit panel behind the picture.
    const output = handOn(vec4(panel(screen, true), 1), (at) => panel(at, false));

    // Where the lettering goes, in lettering dots; set with the layout.
    let place = null;
    let seen = '';
    let painted = '';
    let level = 0;
    let swell = 0;
    let peak = 0;
    let peakMark = 0;
    let peakWait = 0;
    let average = 0;
    let averageMark = 0;
    let averageWait = 0;
    let stereo = 0;
    let over = 0;
    let playing = 0;

    function layout(W, H, ratio) {
      // A small screen has finer dots and lettering, so the picture keeps its lines and the
      // legends still fit round the field.
      const roomy = Math.min(W, H * 1.6) / ratio >= ROOMY;
      const p = Math.max(3, Math.round((roomy ? PITCH : PITCH_SMALL) * ratio));
      const lp = Math.max(2, Math.round((roomy ? LETTER_PITCH : LETTER_PITCH_SMALL) * ratio));
      // The field leaves room for a scale down its left, a row of lettering above, and
      // two below; all in lettering dots, then device pixels.
      const outer = Math.round(Math.min(W, H) * OUTER);
      const left = outer + (widthOf('-36') + 6) * lp;
      const right = outer + 7 * lp;
      const top = outer + (CAP + 9) * lp;
      const bottom = outer + (CAP * 3 + 12) * lp;
      const cols = Math.max(1, Math.floor((W - left - right) / p));
      const rows = Math.max(1, Math.floor((H - top - bottom) / p));
      const ox = left + Math.floor((W - left - right - cols * p) / 2);
      const oy = top + Math.floor((H - top - bottom - rows * p) / 2);
      pitch.value = p;
      letterPitch.value = lp;
      origin.value.set(ox, oy);
      grid.value.set(cols, rows);
      const fw = cols * p;
      const fh = rows * p;
      // The picture covers the field: as wide as it, or as tall, whichever is more, centred
      // across and standing on the field's bottom, so the nearest rows stay in view.
      const s = Math.max(fw / W, fh / H);
      picSize.value.set(s * W, s * H);
      picOrigin.value.set((s * W - fw) / 2, s * H - fh);
      cells.setSize(cols, rows);
      dots.setSize(cols, rows);
      halo.setSize(cols, rows);
      columns.setSize(cols, 1);
      legends.resize(Math.ceil(W / lp), Math.ceil(H / lp));
      // The field's edges in lettering dots.
      place = {
        left: Math.floor(ox / lp),
        right: Math.floor((ox + fw) / lp),
        top: Math.floor(oy / lp),
        bottom: Math.ceil((oy + fh) / lp),
      };
    }

    function paint(counter) {
      const { left, right, top, bottom } = place;
      const gap = ADVANCE * 3;
      legends.clear();
      // Above the field: the counter at the right, the title at the left, and between them
      // whatever else there is room for.
      const head = top - CAP - 4;
      legends.write(counter, right, head, { lit: 0.95, align: 'right' });
      const end = right - widthOf(counter) - gap;
      let from = left;
      for (const [text, look] of [['SPECTRUM ANALYSER', { lit: 0.8 }], ['PEAK HOLD', { lit: 0.8, hue: 0.5 }]]) {
        if (from + widthOf(text) > end) break;
        legends.write(text, from, head, look);
        from += widthOf(text) + gap;
      }
      if (from + widthOf('TRACK 01') <= end) legends.write('TRACK 01', end, head, { lit: 0.7, align: 'right' });
      // The level scale down the left, with a mark at each step.
      const steps = ['0', '-6', '-12', '-18', '-24', '-30', '-36'];
      steps.forEach((label, k) => {
        const y = Math.round(top + ((bottom - top - CAP) * k) / (steps.length - 1));
        legends.write(label, left - 4, y, { lit: 0.6, align: 'right' });
        legends.block(left - 3, y + 3, 2, 1, { lit: 0.6 });
      });
      // The bands under the field, every other one where they would crowd.
      const bands = ['32', '63', '125', '250', '500', '1K', '2K', '4K', '8K', '16K'];
      const foot = bottom + 3;
      const spacing = (right - left) / bands.length;
      let every = 1;
      while (spacing * every < widthOf('125') + ADVANCE * 2 && every < bands.length) every += 1;
      bands.forEach((label, k) => {
        if (k % every) return;
        legends.write(label, Math.round(left + spacing * (k + 0.5)), foot, { lit: 0.6, align: 'centre' });
      });
      // The meters: a peak reading and an average one, each a row of segments that run
      // amber, then red, towards full scale; and the indicators at the right, where there
      // is room for them.
      const rowA = foot + CAP + 4;
      const rowB = rowA + CAP + 2;
      const label = widthOf('PK') + ADVANCE;
      const tail = ADVANCE + widthOf('OVER');
      const indicators = Math.max(widthOf('MONO') + widthOf('STEREO'), widthOf('AUTO') + widthOf('STANDBY')) + ADVANCE * 2;
      let room = right - left - label - tail - gap - indicators;
      const lamps = room >= MIN_SEGMENTS * 3;
      if (!lamps) room = right - left - label - tail;
      const count = Math.max(MIN_SEGMENTS, Math.min(SEGMENTS, Math.floor(room / 3)));
      segments.value = count;
      const meterLeft = left + label;
      [rowA, rowB].forEach((y, m) => {
        legends.write(m ? 'AV' : 'PK', left, y, { lit: 0.75 });
        for (let k = 1; k <= count; k++) {
          const share = k / count;
          const hue = share > METER_RED ? 1 : share > METER_AMBER ? 0.5 : 0;
          legends.block(meterLeft + (k - 1) * 3, y + 1, 2, CAP - 2, { hue, id: METER_IDS[m] + k });
        }
      });
      const meterEnd = meterLeft + count * 3 + 2;
      legends.write('OVER', meterEnd, rowA, { hue: 1, id: INDICATOR_ID + 2 });
      legends.write('dB', meterEnd, rowB, { lit: 0.5 });
      if (lamps) {
        legends.write('STEREO', right, rowA, { id: INDICATOR_ID, align: 'right' });
        legends.write('MONO', right - widthOf('STEREO') - ADVANCE * 2, rowA, { id: INDICATOR_ID + 1, align: 'right' });
        legends.write('STANDBY', right, rowB, { hue: 1, id: INDICATOR_ID + 3, align: 'right' });
        legends.write('AUTO', right - widthOf('STANDBY') - ADVANCE * 2, rowB, { lit: 0.85, align: 'right' });
      }
      legends.update();
    }

    function frame({ dt: seconds, shared }) {
      const W = resolution.value.x;
      const H = resolution.value.y;
      const ratio = pixelRatio.value;
      const key = `${W}x${H}@${ratio}`;
      let repaint = false;
      if (key !== seen) {
        seen = key;
        layout(W, H, ratio);
        repaint = true;
      }
      dt.value = Math.min(Math.max(seconds, 0), 0.1);
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      const loud = s.level?.value ?? 0;
      const beat = s.beat?.value ?? 0;
      const hit = s.hit?.value ?? 0;
      const quiet = (s.silence?.value ?? 0) > 0.5;
      level += (loud - level) * (1 - Math.exp(-seconds / 0.4));
      // A beat swells the glow softly, rising over a few hundredths of a second and falling
      // over a quarter; with less motion asked for, the glow follows the level alone.
      const target = still ? 0 : beat;
      swell += (target - swell) * (1 - Math.exp(-seconds / (target > swell ? 0.04 : 0.25)));
      gain.value = GAIN[0] + GAIN[1] * level + GAIN[2] * swell;
      bloomBy.value = BLOOM[0] + BLOOM[1] * level + BLOOM[2] * swell;
      swelling.value = swell;

      // The peak meter jumps to each reading and falls back over a second or so; the
      // average one moves slowly. Each keeps a mark at its highest for a second.
      const reading = Math.min(1, 0.62 * loud + 0.3 * Math.max(hit, beat));
      peak = reading > peak ? reading : Math.max(reading, peak - seconds * 1.1);
      average += (0.8 * loud - average) * (1 - Math.exp(-seconds / 0.3));
      const marked = (now, mark, wait) => (now >= mark ? [now, 0] : wait + seconds > 1 ? [Math.max(now, mark - seconds * 0.6), wait + seconds] : [mark, wait + seconds]);
      [peakMark, peakWait] = marked(peak, peakMark, peakWait);
      [averageMark, averageWait] = marked(average, averageMark, averageWait);
      meters.value.set(peak, average, peakMark, averageMark);

      // The indicators: stereo or mono by the sound's width, OVER for a moment after the
      // peak meter reaches the red, STANDBY in silence.
      stereo += ((s.width?.value ?? 0) > 0.08 ? 1 - stereo : -stereo) * (1 - Math.exp(-seconds / 0.3));
      over = peak > METER_RED ? 0.3 : Math.max(0, over - seconds);
      lamps.value.set(stereo > 0.5 ? 1 : 0, stereo > 0.5 ? 0 : 1, over > 0 ? 1 : 0, quiet ? 1 : 0);

      // The counter runs while sound is heard.
      if (!quiet) playing += seconds;
      const counter = `${quiet ? '■' : '▶'} ${counterOf(playing)}`;
      if (repaint || counter !== painted) {
        painted = counter;
        paint(counter);
      }
    }

    return {
      output,
      frame,
      dispose: () => {
        cells.dispose();
        columns.dispose();
        dots.dispose();
        halo.dispose();
        legends.dispose();
      },
    };
  },
};

// Heat shimmer over a hot road. Hot air rises off the ridge's bright lines and off the
// ground low down: the lines seen through it waver in fine, fast cells that drift upwards,
// and a pale haze hangs low in the picture, the same cells boiling through it, while the
// cold air above stays clear. Under the ridge's foot a sliver of mirage shows the picture
// above it mirrored and shimmering, as a hot road seems to hold water. The bass turns the
// heat up.
import { HalfFloatType, Vector4 } from 'three/webgpu';
import { Break, Fn, If, Loop, clamp, float, floor, fract, int, ivec2, max, min, mix, mod, rand, rtt, smoothstep, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { heatOf, standoutOf } from '../lib/filter-kit.js';

// Where the heat comes from: the lines, as how far they stand out and more so the hotter
// their colour (read at half size and softened), and the ground, more of it lower down.
// Heat rises RISE screen heights above whatever makes it (the hottest of PLUME taps below,
// cooling as it rises), and is at its full just above a line whose softened heat reaches
// 1/GATHER; the lowest LOW share of the screen's height is hot road.
const RISE = 0.14;
const PLUME = 5;
const SOFT = 3;
const GATHER = 3.5;
const LOW = 0.3;
const ROAD = 0.55;
// How hot the air is at the top of the screen against the bottom, for the same lines.
const HIGH = 0.6;
// The heat at rest and with the bass full, as a share of the most.
const HEAT = [0.65, 1];
// The shimmer: cells this many CSS pixels across and down (wider than tall, as rising air
// bends the picture mostly up and down), rising this many CSS pixels a second. Two fine
// layers rising at different paces churn against each other; a coarser one adds a broader
// sway sideways. The most it moves the picture, in CSS pixels, sideways (which is what
// shows on a crest's steep sides) and up and down, a whole device pixel at a time so the
// ridge's thin lines stay thin; in the mirage it quivers QUIVER times as hard.
const FINE = [9, 5];
const COARSE = [26, 14];
const CLIMB = 70;
const PACES = [1, 0.62, 0.45];
const SHIFT = [2.6, 4.2];
const QUIVER = 1.2;
// The haze: pale air over the lowest HAZE_LOW share of the screen, lifting a dark ground by
// up to HAZE (in display values, near enough: the square root of linear light) and veiling a
// light one by up to HAZE_VEIL, at full heat; the shimmer's cells make up GRAIN of it, so it
// boils as they rise.
const HAZE_LOW = 0.45;
const HAZE = 0.13;
const HAZE_VEIL = 0.13;
const GRAIN = 0.65;
const HAZE_COLOUR = [1, 0.96, 0.9];
// The noise repeats every PERIOD cells, so the rising shimmer can wrap without a jump.
const PERIOD = 256;
// With less motion asked for, the shimmer is this much as strong and this much as fast.
const STILL_SHIFT = 0.35;
const STILL_PACE = 0.4;
// The mirage: the ridge's foot is the lowest line on the screen, found by scanning COLUMNS
// columns spread across it up from the bottom over the lower SCAN of the screen; a line
// counts where it stands out by LINE (at half size, where a thin line is spread over two
// rows). Under the foot, a sliver SLIVER screen heights deep (deeper with the heat) shows
// what is above it mirrored and squashed SQUASH times, at most MIRROR strong.
const COLUMNS = 96;
const SCAN = 0.6;
const LINE = 0.18;
// The mirage's lower edge wavers in waves EDGE[0] CSS pixels long, changing EDGE[1] times
// a second.
const EDGE = [40, 1.3];
const SLIVER = 0.045;
const SQUASH = 1.7;
const MIRROR = 0.8;

export default {
  name: 'mirage',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, background, stops, light } = context;
    const standout = standoutOf(background, stops);
    const hotness = heatOf(background, stops);
    const ground = groundOf(context);
    // The heat, set each frame from the bass (smoothed); how far each layer of the shimmer has
    // risen, and the mirage's edge has wavered, in cells (each wrapped at PERIOD).
    const warm = uniform(HEAT[0]);
    const risen = uniform(new Vector4());
    const calm = uniform(0);

    // The lines as heat sources, at half size, softened into the air round them: how far they
    // stand out (which the foot is found by), and how hot they burn, the crests of a ridge
    // coloured by height the hottest.
    const source = Fn(() => {
      const c = colour.sample(uv()).rgb;
      const mark = standout(c, ground(uv()));
      return vec4(mark, max(mark.mul(0.6), hotness(c)), 0, 1);
    })();
    const marks = rtt(source, null, null, { type: HalfFloatType, resolutionScale: 0.5, depthBuffer: false });
    const soft = gaussianBlur(marks, 1, SOFT, { resolutionScale: 0.5 });
    const haze = soft.getTextureNode();

    // How hot the air is at screen point `at`, 0 to about 1: what rises from below it, more
    // so low down, and the road's own heat at the bottom.
    const heatAt = (at) => {
      let rising = float(0);
      for (let k = 0; k < PLUME; k++) {
        rising = max(rising, haze.sample(at.add(vec2(0, (RISE * k) / (PLUME - 1)))).g.mul(1 - k / PLUME));
      }
      const lines = clamp(rising.mul(GATHER), 0, 1).mul(mix(HIGH, 1, smoothstep(0, 1, at.y)));
      const road = smoothstep(1 - LOW, 1, at.y).mul(ROAD);
      return clamp(lines.add(road), 0, 1).mul(warm);
    };

    // Smooth noise from -1 to 1 over a grid of cells, repeating every PERIOD cells.
    const noise = (p) => {
      const i = floor(p);
      const f = fract(p);
      const u = f.mul(f).mul(f.mul(-2).add(3));
      const corner = (dx, dy) => rand(mod(i.add(vec2(dx, dy)), PERIOD));
      return mix(mix(corner(0, 0), corner(1, 0), u.x), mix(corner(0, 1), corner(1, 1), u.x), u.y).mul(2).sub(1);
    };
    // The shimmer's cells at `at`: how they push the picture sideways and up or down, each
    // -1 to 1.
    const shimmerAt = (at) => {
      const px = at.mul(resolution).div(pixelRatio);
      // A layer of cells `w` by `h` CSS pixels that has risen `by` cells.
      const layer = ([w, h], by, seed) => noise(vec2(px.x.div(w).add(seed), px.y.div(h).add(by)));
      const a = layer(FINE, risen.x, 0);
      const b = layer(FINE, risen.y, 57.3);
      const up = a.mul(0.6).add(b.mul(0.4));
      const across = layer(COARSE, risen.z, 113.9).mul(0.5).add(b.mul(0.5));
      return vec2(across, up);
    };

    // The ridge's foot: for each column, the lowest line in it (screen uv y, or -1 if none),
    // read from the lines at half size. Each tap reads between two of its rows, so it sees
    // both, and a tap is taken every other row.
    const taps = uniform(1);
    const lowest = rtt(Fn(() => {
      const x = uv().x;
      const found = float(-1).toVar();
      const rows = resolution.y.mul(0.5);
      Loop({ start: int(0), end: int(taps), name: 'i' }, ({ i }) => {
        const y = float(1).sub(float(i).mul(2).add(1).div(rows));
        If(marks.sample(vec2(x, y)).r.greaterThan(LINE), () => {
          found.assign(y);
          Break();
        });
      });
      return vec4(found, 0, 0, 1);
    })(), COLUMNS, 1, { type: HalfFloatType, depthBuffer: false });
    // The foot of the whole ridge: the lowest point that three columns side by side reach,
    // so that a stray mark does not count.
    const foot = rtt(Fn(() => {
      const low = float(-1).toVar();
      Loop({ start: int(0), end: int(COLUMNS - 2), name: 'c' }, ({ c }) => {
        const a = lowest.load(ivec2(c, 0)).x;
        const b = lowest.load(ivec2(c.add(1), 0)).x;
        const d = lowest.load(ivec2(c.add(2), 0)).x;
        low.assign(max(low, min(min(a, b), d)));
      });
      return vec4(low, 0, 0, 1);
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });
    const footY = foot.load(ivec2(0, 0)).x;

    // The air over a picture read by `read(point)`, at screen point `at`. The shimmer is only
    // worked out where the air is hot, and the mirage only under the foot.
    const deepest = SLIVER * (HEAT[1] + 0.4) * 1.3;
    const through = (read) => Fn(([at]) => {
      const heat = heatAt(at);
      const cells = vec2(0).toVar();
      If(heat.greaterThan(0.003), () => {
        cells.assign(shimmerAt(at));
      });
      // The push, in whole device pixels.
      const push = cells.mul(vec2(...SHIFT)).mul(heat).mul(mix(1, STILL_SHIFT, calm)).mul(pixelRatio);
      const shimmer = floor(push.add(0.5)).div(resolution);
      const seen = read(at.add(shimmer)).toVar();
      // Under the foot, the mirage: the picture above it upside down, squashed, quivering
      // harder, fading out with depth, its lower edge wavering.
      const below = at.y.sub(footY);
      If(footY.greaterThan(0).and(below.greaterThan(0)).and(below.lessThan(deepest)), () => {
        const edge = noise(vec2(at.x.mul(resolution.x).div(pixelRatio.mul(EDGE[0])), risen.w)).mul(0.25).add(1);
        const sliver = float(SLIVER).mul(warm.add(0.4)).mul(edge);
        const shown = smoothstep(0, 0.004, below).mul(float(1).sub(smoothstep(sliver.mul(0.35), sliver, below))).mul(MIRROR);
        const mirrored = vec2(at.x, footY.sub(below.mul(SQUASH)));
        const quiver = cells.mul(vec2(...SHIFT)).mul(pixelRatio.mul(QUIVER)).div(resolution);
        seen.assign(mix(seen, read(mirrored.add(quiver)), shown));
      });
      // The haze: pale air low down, grained by the rising cells, as much as the heat.
      const low = smoothstep(1 - HAZE_LOW, 1, at.y);
      const grain = cells.y.mul(0.5).add(0.5).mul(GRAIN).add(1 - GRAIN);
      const hazy = low.mul(low.sqrt()).mul(grain).mul(warm);
      const display = seen.max(vec3(0)).sqrt();
      const pale = vec3(...HAZE_COLOUR);
      const lifted = display.add(pale.mul(hazy.mul(HAZE)));
      const veiled = mix(display, pale, hazy.mul(HAZE_VEIL));
      const toned = mix(lifted, veiled, light);
      return toned.mul(toned);
    });

    const output = handOn(vec4(through((p) => colour.sample(p).rgb)(screen), 1), (at) => through(ground)(at));

    let level = HEAT[0];
    function frame({ dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      calm.value = still ? 1 : 0;
      // The heat follows the bass, rising quicker than it falls.
      const want = HEAT[0] + (HEAT[1] - HEAT[0]) * (s.bass?.value ?? 0);
      level += (want - level) * (1 - Math.exp(-dt / (want > level ? 0.3 : 1.2)));
      warm.value = level;
      // Each layer rises by its own pace in its own cells, wrapped where the noise repeats.
      const pace = dt * (still ? STILL_PACE : 1);
      const r = risen.value;
      r.x = (r.x + (pace * CLIMB * PACES[0]) / FINE[1]) % PERIOD;
      r.y = (r.y + (pace * CLIMB * PACES[1]) / FINE[1]) % PERIOD;
      r.z = (r.z + (pace * CLIMB * PACES[2]) / COARSE[1]) % PERIOD;
      r.w = (r.w + pace * EDGE[1]) % PERIOD;
      // The scan takes a tap every other row of the lines at half size.
      taps.value = Math.max(1, Math.ceil((resolution.value.y * 0.5 * SCAN) / 2));
    }

    return {
      output,
      frame,
      dispose: () => {
        marks.dispose();
        soft.dispose();
        lowest.dispose();
        foot.dispose();
      },
    };
  },
};

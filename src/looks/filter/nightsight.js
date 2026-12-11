// Night-vision goggles: the picture in green phosphor through the round eyepieces of an image
// intensifier, two of them side by side on a wide screen, black outside and soft at the rim.
// The ridge's lines are the light: they glow with wide halos round the brightest, over a faint
// view of what is behind, all of it alive with sparkling grain and the tube's faint honeycomb.
// Each beat lands as a surge of gain that the tube clamps down again to protect itself.
import { HalfFloatType } from 'three/webgpu';
import { abs, clamp, exp, float, floor, max, min, mix, mod, rand, rtt, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf, signal, standoutOf } from '../lib/filter-kit.js';

// The phosphor, as display values: its colour in the dark, at half brightness and at full.
const DARK = [0.01, 0.035, 0.012];
const MID = [0.18, 0.72, 0.16];
const BRIGHT = [0.82, 1, 0.66];
// What is behind the ridge shows at this share of its own brightness (on a dark palette, on
// a light one), and the ridge's lines at this strength.
const AMBIENT = [0.32, 0.1];
const LINES = 0.95;
// How soft the tube's picture is: this share of each point is the picture blurred.
const SOFT = 0.3;
// Halos: bright lines bloom from this strength on, into a tight halo, a wide one, and a
// wide glow from every line, this strong.
const HALO_FROM = 0.4;
const HALO = [1.8, 3.5, 0.5];
// The faint light the tube shows even in the dark.
const FLOOR = 0.06;
// The eyepieces: each a circle whose radius is this share of the screen's height, its rim
// softened over RIM of that; two side by side where the screen is wide enough that one would
// leave much of it empty, overlapping by at least OVERLAP of an eyepiece's width.
const RADIUS = 0.47;
const RIM = 0.035;
const OVERLAP = 0.3;
// The picture darkens towards each eyepiece's rim by this much.
const FALLOFF = 0.45;
// Grain: a fine noise this strong, and sparkles of light this bright, as many as SPARKLE of
// the points in the dark (fewer in bright parts), each a grain of GRAIN CSS pixels.
const NOISE = 0.15;
const SPARKLE = 0.004;
const SPARK = 0.4;
const GRAIN = 1.5;
// The microchannel plate's honeycomb, a hexagon every HONEYCOMB CSS pixels, showing by this
// much in the bright parts.
const HONEYCOMB = 7;
const HONEYCOMB_DEPTH = 0.22;
// The gain: a beat surges it by SURGE over SURGE_RISE seconds, then the tube clamps it down
// to CLAMP of normal over SURGE_FALL seconds, and it recovers over RECOVER seconds. The level
// adds up to LEVEL_GAIN to it.
const SURGE = 0.28;
const SURGE_RISE = 0.08;
const SURGE_FALL = 0.14;
const CLAMP = 0.66;
const RECOVER = 0.7;
const LEVEL_GAIN = 0.12;

const linear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const phosphor = (display) => vec3(...display.map(linear));

export default {
  name: 'nightsight',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, background, stops, light, time, signals } = context;
    const standout = standoutOf(background, stops);
    const ground = groundOf(context);
    const treble = signal(signals, 'treble');
    // The tube's gain, set from `frame`.
    const gain = uniform(1);

    // The lines and what is behind them, as the tube sees them: how far the picture stands
    // out from what is behind it (r), the part of that bright enough to halo (g), and what is
    // behind (b). Half size, for the soft picture and the halos.
    const seen = (at) => {
      const behind = ground(at);
      const marks = standout(colour.sample(at).rgb, behind);
      return vec4(marks, max(marks.sub(HALO_FROM), 0).div(1 - HALO_FROM), luma(behind), 1);
    };
    const half = rtt(seen(uv()), null, null, { type: HalfFloatType, resolutionScale: 0.5, depthBuffer: false });
    // Two halos: a tight one hugging each bright line, and a wide one round the brightest
    // parts, at a quarter of the screen's size.
    const tight = gaussianBlur(half, 1, 3);
    const wide = gaussianBlur(half, 1, 7, { resolutionScale: 0.5 });

    // The eyepieces, in screen heights from the screen's top left: their middles and radius.
    const aspect = resolution.x.div(resolution.y);
    const radius = min(float(RADIUS), aspect.mul(RADIUS));
    // Apart so the pair fills the width, but never so far that they stop overlapping.
    const apart = clamp(aspect.mul(0.48).sub(radius), 0, radius.mul(1 - OVERLAP));
    const middle = vec2(aspect.mul(0.5), 0.5);
    // 1 inside the eyepieces, 0 outside, soft at the rim; and how far in from the rim a point
    // is, 0 at the rim and 1 at a middle.
    const tube = (at) => {
      const p = vec2(at.x.mul(aspect), at.y);
      const left = p.sub(middle.sub(vec2(apart, 0))).length();
      const right = p.sub(middle.add(vec2(apart, 0))).length();
      const nearest = min(left, right);
      const inside = float(1).sub(smoothstep(radius.mul(1 - RIM), radius, nearest));
      const depth = clamp(float(1).sub(nearest.div(radius)), 0, 1);
      return vec2(inside, depth);
    };

    const dark = phosphor(DARK);
    const mid = phosphor(MID);
    const bright = phosphor(BRIGHT);
    // A brightness 0 to 1 (and over) as the phosphor glows: through its middle green to its
    // pale brightest.
    const glow = (v) => mix(mix(dark, mid, clamp(v.mul(2), 0, 1)), bright, clamp(v.mul(2).sub(1), 0, 1)).mul(max(v, 1).min(1.6));

    // The view through the tube at screen point `at`; with `lines`, the ridge's lines lit,
    // without, only what is behind them.
    const view = (at, lines) => {
      const px = at.mul(resolution);
      const sharp = seen(at);
      const soft = half.sample(at);
      const near = tight.getTextureNode().sample(at);
      const far = wide.getTextureNode().sample(at);
      // The faint light the tube always shows, and what is behind the ridge.
      let v = mix(sharp.b, soft.b, SOFT).mul(mix(AMBIENT[0], AMBIENT[1], light)).add(FLOOR);
      if (lines) {
        const marks = mix(sharp.r, soft.r, SOFT).mul(LINES);
        v = v.add(marks).add(near.g.mul(HALO[0])).add(far.g.mul(HALO[1])).add(far.r.mul(HALO[2]));
      }
      // The intensifier lifts everything by its gain, easing towards its brightest.
      const lifted = float(1).sub(exp(v.mul(gain).mul(1.6).negate())).mul(1.15);
      const shape = tube(at);
      const edge = float(1).sub(float(1).sub(shape.y).pow(3).mul(FALLOFF));

      // The honeycomb of the plate the light passes through: hexagons on two offset
      // lattices, each point taking the nearer centre; faint, and seen once there is light.
      const hex = px.div(pixelRatio.mul(HONEYCOMB));
      const lattice = vec2(1, 1.7320508);
      const fromA = mod(hex, lattice).sub(lattice.mul(0.5));
      const fromB = mod(hex.sub(lattice.mul(0.5)), lattice).sub(lattice.mul(0.5));
      const fromCentre = fromA.dot(fromA).lessThan(fromB.dot(fromB)).select(fromA, fromB);
      const toEdge = max(abs(fromCentre.x), abs(fromCentre).dot(vec2(0.5, 0.8660254)));
      const wall = smoothstep(0.4, 0.5, toEdge);
      const honeycomb = float(1).sub(wall.mul(HONEYCOMB_DEPTH).mul(smoothstep(0.04, 0.35, lifted)));

      // Grain: fine noise everywhere and sparkles of light, most where it is dark and when the
      // tube's gain is clamped, a new lot every sixtieth of a second. The count of lots wraps
      // every 64 seconds, so the noise's seed stays small enough to tell neighbours apart.
      const grainAt = floor(px.div(pixelRatio.mul(GRAIN)));
      const frameNo = floor(time.div(64).fract().mul(3840));
      const noise = rand(grainAt.add(vec2(frameNo.mul(17.3), frameNo.mul(7.1)))).sub(0.5).mul(NOISE).mul(float(1).sub(lifted.mul(0.5))).mul(float(1.4).sub(gain.mul(0.4)));
      const sparks = float(SPARKLE).mul(float(1).sub(lifted.mul(0.8))).mul(treble.mul(0.8).add(0.6)).mul(float(2).sub(gain));
      const spark = step(float(1).sub(sparks), rand(grainAt.add(vec2(frameNo.mul(3.7), frameNo.mul(11.9)).add(41.7))));
      const shown = max(lifted.mul(honeycomb).add(noise), 0).add(spark.mul(SPARK)).mul(edge);
      return glow(shown).mul(shape.x);
    };

    // A filter after this one sees the tube's view of what is behind the ridge.
    const output = handOn(vec4(view(screen, true), 1), (at) => view(at, false));

    // The gain after a beat, `t` seconds on, having started from `from`: it eases up to the
    // surge, the tube clamps it down below normal, and it recovers slowly.
    const ease = (x) => x * x * (3 - 2 * x);
    const curve = (t, from) => {
      if (t < SURGE_RISE) return from + (1 + SURGE - from) * ease(t / SURGE_RISE);
      if (t < SURGE_RISE + SURGE_FALL) return 1 + SURGE + (CLAMP - 1 - SURGE) * ease((t - SURGE_RISE) / SURGE_FALL);
      return 1 - (1 - CLAMP) * Math.exp(-(t - SURGE_RISE - SURGE_FALL) / RECOVER);
    };
    const beaten = onsetOf('beat');
    let since = Infinity;
    let from = 1;
    let now = 1;
    let level = 0;
    function frame({ dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      level += ((s.level?.value ?? 0) - level) * (1 - Math.exp(-dt / 0.8));
      // With less motion asked for, the gain follows the level alone.
      if (beaten(s) && !still) {
        from = now;
        since = 0;
      }
      since += dt;
      now = still ? 1 : curve(since, from);
      gain.value = now * (1 + LEVEL_GAIN * level);
    }

    return {
      output,
      frame,
      dispose: () => {
        half.dispose();
        tight.dispose();
        wide.dispose();
      },
    };
  },
};

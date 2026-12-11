// A tilt-shift lens: one band across the picture in sharp focus and the blur growing steadily
// above and below it, with the colour and contrast lifted, so the ridge looks like a model
// on a table seen from close by. The band drifts and tilts as the music plays and holds
// still in silence; the bass makes the focus shallower, and a beat draws it in a moment.
import { clamp, cos, float, length, mix, sin, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, toDisplay, toLinear } from '../lib/filter-kit.js';
import { PYRAMID_SOFTNESS, createPyramid } from '../lib/filter-tiltshift-blur.js';

// The band: where its middle sits at rest (a share of the screen's height from the top),
// how far it drifts either way and how far it tilts (radians), and the pace of each in
// turns a second of the music's own clock, the drift's second, smaller wave turning SECOND
// times as fast as its first. The clock starts again from nothing every hour, so each pace
// makes a whole number of turns in an hour and the band does not jump when it does.
const FOCUS = 0.56;
// The lens as it is set where nothing says otherwise: the settings' own defaults.
const LENS = { focus: FOCUS, depth: 0.06, angle: 0, blur: 1, ramp: 0.3, sway: 1 };
const DRIFT = 0.075;
const TILT = 0.06;
const DRIFT_PACE = 0.035;
const SECOND = 3;
const TILT_PACE = 0.02;
// Half the depth of the band in focus (a share of the screen's height), and the share of
// it the bass takes away, followed over this many seconds.
const DEPTH = 0.06;
const SHALLOW = 0.4;
const SHALLOW_SECONDS = 0.5;
// How far beyond the band the blur grows to its widest, and how wide that is (shares of
// the screen's height), and how the growth curves (above 1, slow at first).
const RAMP = 0.3;
const WIDEST = 0.014;
const CURVE = 1.3;
// The colour of a model in bright light: how much further the ridge's marks stand from
// what is behind them, the saturation and contrast added (display values), and how much
// the corners darken, less on a light background.
const STANDOUT = 0.3;
const SATURATE = 0.4;
const CONTRAST = 0.2;
const VIGNETTE = 0.22;
// Where across the screen, and down it, a scene's backdrop is read for its overall colour.
const SPREAD = [0.15, 0.5, 0.85];
// A beat draws the focus in for a moment: the share of the band's depth it takes, and
// how fast that comes back (seconds).
const PULL = 0.25;
const PULL_SECONDS = 0.25;

export default {
  name: 'tiltshift',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, light } = context;
    // What the marks are made to stand out from. With no scene that is the backdrop behind
    // each point. In a scene the backdrop is not behind everything, and its picture would
    // be carried onto whatever stands in front of it; there it is one colour for the whole
    // screen, the backdrop's own taken at points spread over it.
    const behindEach = groundOf(context);
    const overall = () => {
      let sum = vec3(0);
      for (const y of SPREAD) for (const x of SPREAD) sum = sum.add(behindEach(vec2(x, y)));
      return sum.div(SPREAD.length ** 2);
    };
    const whole = context.scenic ? overall() : null;
    const ground = whole ? () => whole : behindEach;
    const pyramid = createPyramid((p) => colour.sample(p));
    // Set each frame: where the band is and how far it tilts, and its half-depth.
    const focus = uniform(FOCUS);
    const tilt = uniform(0);
    const depth = uniform(DEPTH);
    // How far beyond the band the blur grows to its widest, and how wide that is.
    const ramp = uniform(RAMP);
    const widest = uniform(WIDEST);

    const aspect = resolution.x.div(resolution.y);
    // How soft the picture is at screen point `at`, in CSS pixels.
    const softness = (at) => {
      const off = at.y.sub(focus).mul(cos(tilt)).sub(at.x.sub(0.5).mul(aspect).mul(sin(tilt))).abs();
      const grown = clamp(off.sub(depth).div(ramp), 0, 1).pow(CURVE);
      return grown.mul(widest).mul(resolution.y).div(pixelRatio);
    };

    // The lens's picture of `sharp` at `at`, with `levels` the same picture blurred.
    const focused = (sharp, levels, at) => {
      const soft = softness(at);
      let c = sharp;
      PYRAMID_SOFTNESS.forEach((width, k) => {
        const from = k === 0 ? 0 : PYRAMID_SOFTNESS[k - 1];
        c = mix(c, levels(k), clamp(soft.sub(from).div(width - from), 0, 1));
      });
      return c;
    };

    // Brighter colour and stronger contrast, as a model shot in sunlight: the marks stand
    // further from what is behind them (`behind`), lighter on a dark ground and darker on a
    // light one; a little shade in the corners.
    const graded = (rgb, behind, at) => {
      const b = toDisplay(behind);
      let d = b.add(toDisplay(rgb).sub(b).mul(1 + STANDOUT)).max(0);
      d = mix(vec3(luma(d)), d, 1 + SATURATE);
      const c = clamp(d, 0, 1);
      d = d.add(c.mul(c).mul(c.mul(-2).add(3)).sub(c).mul(CONTRAST));
      const corner = length(at.sub(0.5).mul(vec2(aspect, 1))).div(length(vec2(aspect, 1).mul(0.5)));
      return toLinear(d).mul(float(1).sub(smoothstep(0.55, 1, corner).mul(mix(VIGNETTE, VIGNETTE / 2, light))));
    };

    const picture = focused(colour.rgb, (k) => pyramid.levels[k].sample(uv).rgb, uv);
    // A filter after this one sees the backdrop through the same lens. A backdrop of one flat
    // colour comes through it only recoloured; a picture's blur takes a set of levels of its
    // own, made only when a filter does come after this one.
    const plain = ground(uv);
    const flat = plain.isUniformNode || plain.isConstNode;
    let behind = null;
    const seenThrough = (at) => {
      if (flat) return graded(plain, plain, at);
      behind ??= createPyramid((p) => vec4(ground(p), 1));
      return graded(focused(ground(at), (k) => behind.levels[k].sample(at).rgb, at), ground(at), at);
    };
    const output = handOn(vec4(graded(picture, ground(uv), uv), 1), seenThrough);

    let shallow = 0;
    let pulled = 0;
    function frame({ dt, shared }) {
      pyramid.frame(resolution.value, pixelRatio.value);
      behind?.frame(resolution.value, pixelRatio.value);
      const s = shared.signals;
      const clock = s.clock?.value ?? 0;
      const turn = 2 * Math.PI * clock;
      const lens = shared.lens ?? LENS;
      ramp.value = lens.ramp;
      widest.value = WIDEST * lens.blur;
      focus.value = lens.focus + lens.sway * DRIFT * (0.7 * Math.sin(turn * DRIFT_PACE) + 0.3 * Math.sin(turn * DRIFT_PACE * SECOND + 1.3));
      tilt.value = (lens.angle * Math.PI) / 180 + lens.sway * TILT * Math.sin(turn * TILT_PACE + 2.1);
      shallow += ((s.bass?.value ?? 0) - shallow) * (1 - Math.exp(-dt / SHALLOW_SECONDS));
      const still = (shared.still?.value ?? 0) > 0.5;
      pulled = Math.max(pulled * Math.exp(-dt / PULL_SECONDS), still ? 0 : s.beat?.value ?? 0);
      depth.value = lens.depth * (1 - SHALLOW * shallow) * (1 - PULL * pulled);
    }

    return {
      output,
      frame,
      dispose: () => {
        pyramid.dispose();
        behind?.dispose();
      },
    };
  },
};

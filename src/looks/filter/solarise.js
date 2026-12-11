// The darkroom's Sabattier effect: a print fogged with light half way through developing,
// so tones brighter than a threshold swing back towards their negative, with a bright edge
// line wherever the paper crosses it. The ridge's light spreads into the paper, so its dense
// heart, a sun or any lit part of a backdrop turns over under a bright rim (a pale page fogs
// dark round its shielded heart). The threshold breathes with the level and the beat.
import { HalfFloatType, Vector2 } from 'three/webgpu';
import { abs, clamp, float, fwidth, max, min, mix, rtt, smoothstep, uniform, uv as rttUV, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf, toDisplay, toLinear } from '../lib/filter-kit.js';

// The threshold, in display values, on a dark palette, a light one and in a scene (a
// picture bright all over, read as light on a dark ground, where only its highlights turn
// over): where it sits in silence and how far loud music moves it into the picture. It follows the level (eased
// over LEVEL_EASE seconds and squared, so the swells of the music show more than its
// steady loudness) and, for BEAT_SHARE of its reach, a swell on each beat that fades over
// BEAT_FADE seconds.
const THRESHOLD = [0.5, 0.76, 0.8];
const BREATH = [0.16, 0.08, 0.12];
const LEVEL_EASE = 0.5;
const BEAT_SHARE = 0.35;
const BEAT_FADE = 0.45;
// A tone past the threshold swings back so that white lands on this tone (display
// values), on a dark palette, a light one and in a scene: the fog the flash leaves on the
// paper.
const FOG = [0.04, 0.14, 0.14];
// The ridge's light spreading through the paper: how much of it the paper takes (on a
// dark palette and a light one, where it is the ink's darkness that spreads, and in a scene,
// where the whole picture is that light and the paper takes it as it is), the size of one texel
// of the soft copy in CSS pixels, and how wide it spreads, in those texels.
const FLARE = [2.2, 3.5, 1];
const SOFT_PX = 2;
const FLARE_SIGMA = 7;
// The edge lines: their half width in CSS pixels, and how bright they are.
const RIM_PX = 1.4;
const RIM = 0.8;
// How much brighter the edge lines glint just after a beat.
const GLINT = 0.35;
// A colour swings back only once it is past the threshold itself, eased over this far
// either side of it (display values).
const OWN = 0.05;

export default {
  name: 'solarise',
  // In a scene the whole picture is taken as light on a dark ground.
  scene: 'lit',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, light, scenic } = context;
    const ground = groundOf(context);
    // The threshold, and how steeply a tone past it swings back, set each frame.
    const threshold = uniform(THRESHOLD[0]);
    const swing = uniform(1);
    const glint = uniform(0);
    const flareGain = scenic ? float(FLARE[2]) : mix(FLARE[0], FLARE[1], light);

    // The marks (the picture less what is behind it) at one texel to SOFT_PX CSS pixels,
    // each texel the mean of four reads so no thin line falls between them, beside the
    // brightness of what is behind them. On a dark palette only light spreads into the
    // paper; on a light one, only the ink's darkness.
    const texel = uniform(new Vector2(1, 1));
    const marks = rtt((() => {
      const at = rttUV();
      const quarter = texel.mul(0.25);
      let mark = vec3(0);
      let under = float(0);
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = at.add(quarter.mul(vec2(x, y)));
        const behind = ground(p);
        mark = mark.add(colour.sample(p).rgb.sub(behind));
        under = under.add(luma(behind));
      }
      mark = mark.mul(0.25);
      return vec4(mix(max(mark, vec3(0)), min(mark, vec3(0)), light), under.mul(0.25));
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });
    const blur = gaussianBlur(marks, 1, FLARE_SIGMA);
    const soft = blur.getTextureNode();

    // Tones past the threshold swing back through it, as far as `reversed` (0 to 1) asks.
    // On a dark palette each colour channel swings on its own, so a reversed colour turns
    // to its complement as colour film's layers do; on a light palette, where most of the
    // paper is reversed, colours keep their hue and only their tone swings, so the picture
    // does not become a plain negative.
    const fold = (shown, reversed) => {
      const y = luma(shown);
      const each = threshold.sub(shown.sub(threshold).mul(swing));
      const whole = shown.mul(max(threshold.sub(y.sub(threshold).mul(swing)), 0).div(y.max(1e-3)));
      return max(mix(shown, mix(each, whole, light), reversed), vec3(0));
    };

    // The paper at a screen point: how far the picture there is reversed, the edge line
    // where it crosses the threshold, and the ridge's light spread onto it. Which parts are
    // reversed is read from the paper softened (what is behind the ridge with the spread
    // light on it), so grain in a backdrop does not fray the edge line.
    const paperAt = (at) => {
      const spread = soft.sample(at);
      const flare = spread.rgb.mul(flareGain);
      const smooth = toDisplay(vec3(spread.a.add(luma(flare)))).x;
      const reversed = smoothstep(threshold.sub(0.012), threshold.add(0.012), smooth);
      // Where the paper is perfectly flat there is no edge to line: without this, the whole
      // flat area would light up as the threshold passed its tone.
      const slope = fwidth(smooth);
      const across = abs(smooth.sub(threshold)).div(slope.max(1e-5));
      const rim = float(1).sub(smoothstep(0, pixelRatio.mul(RIM_PX), across)).mul(smoothstep(1e-5, 1e-4, slope)).mul(glint.mul(GLINT).add(1).mul(RIM));
      return { reversed, rim, flare };
    };
    // A colour (linear) printed on that paper: with the spread light on it, and swung back
    // where the paper is reversed and the colour itself is past the threshold, so on a
    // light palette the dark ink keeps its tone while the paper round it is fogged.
    const print = (rgb, paper) => {
      const exposed = toDisplay(rgb.add(paper.flare));
      const past = smoothstep(threshold.sub(OWN), threshold.add(OWN), luma(exposed));
      return toLinear(clamp(fold(exposed, paper.reversed.mul(past)).add(paper.rim), 0, 1));
    };

    const paper = paperAt(uv);
    const output = handOn(vec4(print(colour.rgb, paper), 1), (at) => print(ground(at), paperAt(at)));

    let level = 0;
    let swell = 0;
    let seen = '';
    const beaten = onsetOf('beat');
    function frame({ dt, shared }) {
      const signals = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      level += ((signals.level?.value ?? 0) - level) * (1 - Math.exp(-dt / LEVEL_EASE));
      // With less motion asked for the threshold follows the level alone, and the edge
      // lines do not glint.
      const beat = beaten(signals) && !still;
      swell = beat ? 1 : swell * Math.exp(-dt / BEAT_FADE);
      glint.value = swell;
      const drive = Math.min(level * level * (1 - BEAT_SHARE) + swell * BEAT_SHARE, 1);
      // Louder music moves the threshold into the paper's tones, so the reversed ground
      // round the ridge's heart spreads: down on a dark palette, up on a light one.
      const kind = scenic ? 2 : (light.value ?? 0) > 0.5 ? 1 : 0;
      const t = THRESHOLD[kind] + BREATH[kind] * drive * (kind === 1 ? 1 : -1);
      threshold.value = t;
      swing.value = (t - FOG[kind]) / (1 - t);
      // The soft copy keeps its texels SOFT_PX CSS pixels across at any pixel ratio.
      const size = SOFT_PX * pixelRatio.value;
      const w = Math.max(1, Math.ceil(resolution.value.x / size));
      const h = Math.max(1, Math.ceil(resolution.value.y / size));
      const key = `${w}x${h}`;
      if (key === seen) return;
      seen = key;
      marks.setSize(w, h);
      texel.value.set(1 / w, 1 / h);
    }

    return { output, frame, dispose: () => { blur.dispose(); marks.dispose(); } };
  },
};

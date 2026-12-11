// A 90s anime as it reached a television: drawn on cels, shot on film and played back from
// tape. The picture is held to the film's twenty-four frames a second and weaves a little
// in the gate; what was lit from behind the cels blooms in its own colour, with whites
// flaring red; the picture is soft, its colour bleeding a little to the right as tape
// carries it, over blacks that are not quite black. Grain changes with every frame, dust
// sits on some of them, a scratch runs down now and then, and the tape drops out in short
// white streaks. Each frame lets through a little more or less light, and a beat pumps it.
import { Vector2, Vector4 } from 'three/webgpu';
import { Fn, abs, float, floor, length, mat3, max, mix, rand, rtt, select, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { feedback } from '../lib/filter-feedback.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf, shoulder, toDisplay, toLinear } from '../lib/filter-kit.js';
import { dustAt, grainOf, scratchAt } from '../lib/filter-super8-wear.js';

// Frames a second the film runs at: the picture, its grain, weave, flicker and dust change
// once a frame and are held in between.
const FPS = 24;
// Colour to brightness and two colour-difference signals, as tape carries them, and back.
const TO_YIQ = mat3(0.299, 0.587, 0.114, 0.596, -0.274, -0.322, 0.211, -0.523, 0.312);
const TO_RGB = mat3(1, 0.956, 0.621, 1, -0.272, -0.647, 1, -1.106, 1.703);
// Softness: the picture is read this many CSS pixels round each point, and this much of it
// from the point itself. Colour is averaged over CHROMA_TAPS taps across CHROMA_SPAN CSS
// pixels and arrives CHROMA_LAG pixels late.
const SOFT_PX = 0.9;
const SHARP = 0.5;
const CHROMA_TAPS = 5;
const CHROMA_SPAN = 6;
const CHROMA_LAG = 1.5;
// The light through the cels: how bright (display luma) a part must be to bloom, how much
// of its own colour it spreads close in and far out, and how much red halation it throws.
// A light picture keeps this share of it all.
const BLOOM_FROM = 0.3;
const BLOOM = [0.9, 0.55];
const HALATION = 0.45;
const HALO = [1.0, 0.22, 0.06];
const LIGHT_BLOOM = 0.08;
// The grade, in display values: where black ends up, the share of colour kept (above 1 for
// the cels' strong colours), and where highlights start to ease in.
const BLACK = [0.03, 0.022, 0.032];
const SATURATION = 1.1;
const KNEE = 0.82;
// How much darker the corners are than the middle.
const CORNERS = 0.18;
// Grain: its strength at mid-grey, how much is left in deep shadow, the sizes of its clumps
// in CSS pixels, and how much of it each dye layer has to itself.
const GRAIN = 0.06;
const GRAIN_SHADOW = 0.15;
const GRAIN_PX = [1.3, 3];
const GRAIN_COLOUR = 0.3;
// Weave: how far a frame wanders, as shares of the picture's height across and up and down,
// and the share of that which is each frame's own jump.
const WEAVE = [0.0011, 0.0016];
const JITTER = 0.4;
// Flicker: how far each frame's light may be off; a beat lets through this much more.
const FLICKER = 0.025;
const PUMP = 0.07;
// Dust: cells to the picture's height, the share of cells with a speck in any one frame,
// and the share of specks that are fibres.
const DUST = { cells: 9, share: 0.022, fibres: 0.3 };
// Scratches: how long one runs and how long until the next, in seconds (least and most).
const SCRATCH_RUNS = [0.6, 2.5];
const SCRATCH_AWAY = [3, 12];
// Tape dropouts: how often one comes, per second, and how long it lasts, in frames; its
// length as a share of the picture's width (least and most).
const DROPOUTS = 0.35;
const DROPOUT_FRAMES = 2;
const DROPOUT_LONG = [0.04, 0.22];

const between = ([least, most]) => least + Math.random() * (most - least);
// A slow, smooth wander from -1 to 1, its own for each `phase`.
const wander = (t, phase) => 0.55 * Math.sin(0.9 * t + phase) + 0.3 * Math.sin(2.1 * t + 2.1 * phase) + 0.15 * Math.sin(4.7 * t + 3.7 * phase);

export default {
  name: 'cel',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, light } = context;
    const ground = groundOf(context);

    // Set once a film frame: whether the picture is taken afresh this frame (1) or held
    // (0), the frame's random offset for its grain and dust, where the weave has carried
    // it, how much light it lets through, the scratch (x, depth) and a dropout (its line's
    // height, where it starts, how long it is and how strong).
    const take = uniform(1);
    const seed = uniform(new Vector2());
    const weave = uniform(new Vector2());
    const exposure = uniform(1);
    const scratch = uniform(new Vector2());
    const dropout = uniform(new Vector4());

    const aspect = resolution.x.div(resolution.y);
    // One CSS pixel as a share of the picture's width and of its height.
    const cssX = pixelRatio.div(resolution.x);
    const px = pixelRatio.div(resolution.y);

    // What was lit from behind blooms: its bright parts at half the screen's size, spread
    // close in, then spread again far out at a quarter.
    const bright = rtt(Fn(() => {
      const c = colour.sample(uv()).rgb;
      return vec4(c.mul(smoothstep(BLOOM_FROM, 1, luma(toDisplay(c)))), 1);
    })(), null, null, { resolutionScale: 0.5, depthBuffer: false });
    const near = gaussianBlur(bright, 1, 3);
    const far = gaussianBlur(near.getTextureNode(), 1, 5, { resolutionScale: 0.5 });
    const bloomOf = mix(1, LIGHT_BLOOM, light);

    // The picture as the film and tape give it, read by `read(point)` at screen point `at`;
    // `worn` adds what belongs to the film itself (bloom, grain, dust, scratches, dropouts).
    const shoot = (read, at, worn) => Fn(() => {
      const p = at.sub(weave);
      // Soft brightness from round the point; colour averaged wide and a little late.
      const o = vec2(cssX, px).mul(SOFT_PX);
      const tap = (dx, dy) => read(p.add(o.mul(vec2(dx, dy))));
      const soft = tap(0, 0).mul(SHARP).add(tap(1, 1).add(tap(-1, -1)).add(tap(1, -1)).add(tap(-1, 1)).mul((1 - SHARP) / 4));
      let iq = vec2(0);
      for (let k = 0; k < CHROMA_TAPS; k++) {
        const dx = -CHROMA_LAG + ((k + 0.5) / CHROMA_TAPS - 0.5) * CHROMA_SPAN;
        iq = iq.add(TO_YIQ.mul(read(p.add(vec2(cssX.mul(dx), 0)))).yz);
      }
      let c = max(TO_RGB.mul(vec3(TO_YIQ.mul(soft).x, iq.div(CHROMA_TAPS))), vec3(0));
      if (worn) {
        const glow = near.getTextureNode().sample(p).rgb.mul(BLOOM[0]).add(far.getTextureNode().sample(p).rgb.mul(BLOOM[1]));
        c = c.add(glow.add(vec3(...HALO).mul(luma(glow)).mul(HALATION)).mul(bloomOf));
      }
      // The grade: highlights eased in, the cels' colours a little stronger, blacks lifted,
      // the corners darker, and each frame's own light.
      let d = shoulder(toDisplay(c), KNEE);
      d = mix(vec3(luma(d)), d, SATURATION).max(0);
      d = vec3(...BLACK).add(d.mul(vec3(1).sub(vec3(...BLACK))));
      const middle = vec2(at.x.sub(0.5).mul(aspect), at.y.sub(0.5));
      d = d.mul(float(1).sub(smoothstep(0.35, 1.1, length(middle)).mul(CORNERS))).mul(exposure);
      if (worn) {
        const css = at.mul(resolution).div(pixelRatio);
        const l = luma(d).clamp(0, 1);
        const midtone = mix(GRAIN_SHADOW, 1, smoothstep(0, 0.35, l)).mul(float(1).sub(smoothstep(0.7, 1, l).mul(0.6)));
        d = d.add(grainOf(css, seed, GRAIN_PX, GRAIN_COLOUR).mul(GRAIN).mul(mix(midtone, midtone.mul(0.4), light)));
        // Dust and scratches ride on the film: positions in picture heights from its middle.
        const g = vec2(p.x.sub(0.5).mul(aspect), p.y.sub(0.5));
        const dust = dustAt(g, seed.mul(0.37), px, DUST);
        const lines = scratchAt(g, scratch.x, scratch.y, seed.y, px);
        d = d.mul(float(1).sub(dust.x.mul(dust.y).mul(0.8))).add(vec3(0.55, 0.52, 0.48).mul(max(dust.x.mul(dust.y.oneMinus()), lines)));
        // A dropout: a thin white streak along one line of the tape, ragged at its ends.
        const row = abs(at.y.sub(dropout.x)).div(px);
        const span = at.x.sub(dropout.y).div(dropout.z);
        const ragged = rand(vec2(floor(at.x.div(cssX.mul(3))), dropout.x));
        const streak = float(1).sub(smoothstep(0.6, 1.6, row)).mul(step(0, span)).mul(step(span, 1)).mul(ragged.mul(0.5).add(0.5));
        d = mix(d, vec3(0.92), streak.mul(dropout.w));
      }
      return toLinear(d);
    })();

    // The film runs at its own rate: on a frame that takes a new picture it is shot afresh,
    // on the rest the last one is held.
    const held = feedback(({ previous, uv: at, fresh }) => select(take.add(fresh).greaterThan(0.5), vec4(shoot((q) => colour.sample(q).rgb, at, true), 1), previous.sample(at)));
    const output = handOn(vec4(held.getTextureNode().sample(screen).rgb, 1), (at) => shoot(ground, at, false));

    const beaten = onsetOf('beat');
    let shownFrame = -1;
    let pump = 0;
    // The scratch: where it runs, how deep it is (0 while there is none), and how long it
    // has left to run or, while there is none, until the next.
    const run = { x: 0, depth: 0, left: between(SCRATCH_AWAY) };
    let dropFrames = 0;

    function frame({ seconds, dt, shared }) {
      const s = shared.signals;
      if (beaten(s)) pump = 1;
      pump *= Math.exp(-dt / 0.12);
      run.left -= dt;
      if (run.left <= 0) {
        if (run.depth > 0) {
          run.depth = 0;
          run.left = between(SCRATCH_AWAY);
        } else {
          run.depth = 0.25 + Math.random() * 0.35;
          run.x = (Math.random() - 0.5) * 1.4;
          run.left = between(SCRATCH_RUNS);
        }
      }
      const frameNo = Math.floor(seconds * FPS);
      take.value = frameNo !== shownFrame ? 1 : 0;
      if (frameNo === shownFrame) return;
      shownFrame = frameNo;
      seed.value.set(Math.random() * 400, Math.random() * 400);
      const t = seconds;
      weave.value.set(
        WEAVE[0] * ((1 - JITTER) * wander(t, 0.3) + JITTER * (Math.random() * 2 - 1)) / Math.max(resolution.value.x / resolution.value.y, 0.1),
        WEAVE[1] * ((1 - JITTER) * wander(t, 1.7) + JITTER * (Math.random() * 2 - 1)),
      );
      exposure.value = 1 + FLICKER * (Math.random() * 2 - 1) + PUMP * pump;
      scratch.value.set(run.x + (Math.random() - 0.5) * 0.002, run.depth);
      if (dropFrames > 0) dropFrames -= 1;
      else if (Math.random() < DROPOUTS / FPS) {
        dropFrames = DROPOUT_FRAMES;
        const long = between(DROPOUT_LONG);
        dropout.value.set(Math.random(), Math.random() * (1 - long), long, 0.6 + Math.random() * 0.4);
      }
      if (dropFrames === 0) dropout.value.w = 0;
    }

    return { output, frame, dispose: () => held.dispose() };
  },
};

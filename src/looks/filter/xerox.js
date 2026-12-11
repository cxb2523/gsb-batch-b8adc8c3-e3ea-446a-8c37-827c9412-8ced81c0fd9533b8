// A photocopy of a photocopy: the picture in two hard tones, the palette's darker colour as
// toner on its lighter one as paper, with toner speckle, streaks off a dirty drum and the
// dark edge where the lid let light in. Every two bars is another generation of copying,
// coarser, blotchier and a little more askew, revealed by the copier's light bar passing
// over; after a few it starts again from a clean copy.
import { HalfFloatType, Vector2, Vector4 } from 'three/webgpu';
import { clamp, cos, exp, float, floor, fract, length, max, min, mix, mx_noise_float, rtt, sin, smoothstep, step, uniform, uv as rttUV, vec2, vec3, vec4 } from 'three/tsl';
import { hash21 } from '../lib/backdrop-kit.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { standoutOf, toDisplay, toLinear } from '../lib/filter-kit.js';

// Beats to a generation (two bars of four), and how many generations there are before a
// clean copy is made again (the first is that clean copy).
const BEATS_PER_GENERATION = 8;
const GENERATIONS = 6;
// What each generation adds: it turns up to SKEW degrees either way and slides up to DRIFT
// of the screen, its toner spreads SOFTEN CSS pixels further, and its toner noise grows.
// The first copy is sharp; the copies after it are read from a soft copy of the picture
// (texels SOFT_PX CSS pixels across), fully so once the toner has spread SHARP_UNTIL.
const SKEW = 0.5;
const DRIFT = 0.006;
const SOFTEN = 0.55;
const SOFT_PX = 2;
const SHARP_UNTIL = 1.2;
const BLOTCH = [0.1, 0.055];
// The copy's tones: how much of the picture's difference from the paper makes toner (the
// ridge's lines in full, the soft copy's fainter reads strengthened by SOFT_GAIN, a backdrop
// at BACKDROP of its strength), where toner starts, and how softly its edges fall (all as
// shares of the palette's reach).
const LINE = 1.4;
const SOFT_GAIN = 1.7;
const BACKDROP = 0.45;
const THRESHOLD = 0.42;
const EDGE_SOFT = 0.07;
// How far the paper is taken towards white and the toner towards black.
const PAPER_LIFT = 0.55;
const TONER_DEEPEN = 0.3;
// Specks: the share of 3 CSS pixel cells that hold a speck of toner, at first and per
// generation, and the share of toner that drops out; streaks: the share of 3 CSS pixel
// columns the drum marks.
const SPECKLE = [0.0025, 0.004];
const DROPOUT = [0.008, 0.012];
const STREAKS = 0.004;
// The dark edge round the copy, in CSS pixels, at first and per generation.
const EDGE_PX = [5, 4];
// The light bar: seconds it takes to cross, its width (a share of the screen's width), how
// much it brightens what it passes over (display values) and the lamp's pale green. With
// less motion asked for there is no bar, and a copy turns into the next over STILL_SECONDS.
const BAR_SECONDS = 1.2;
const STILL_SECONDS = 1.5;
const BAR_WIDTH = 0.05;
const BAR_GAIN = 0.3;
const LAMP = [0.86, 1, 0.9];
// Louder music makes a darker copy, by up to this much.
const LOUD_DARKER = 0.05;

// The copy's settings for generation `g`, one on from `before`. With less motion asked for
// (`still`), a copy lies straight and keeps the grain, dirt and tone of the one before, so
// from copy to copy only the slow growth of its faults shows.
function generationOf(g, before, still) {
  const turn = (Math.random() * 2 - 1) * SKEW * (Math.PI / 180);
  const slide = () => (Math.random() * 2 - 1) * DRIFT;
  const fresh = g === 0 || still;
  const kept = still && before;
  return {
    angle: fresh ? 0 : before.angle + turn,
    shift: fresh ? [0, 0] : [before.shift[0] + slide(), before.shift[1] + slide()],
    soften: g * SOFTEN,
    blotch: BLOTCH[0] + g * BLOTCH[1],
    speckle: SPECKLE[0] + g * SPECKLE[1],
    dropout: DROPOUT[0] + g * DROPOUT[1],
    // Copies of copies mostly come out darker, now and then lighter.
    darker: kept ? before.darker : g === 0 ? 0 : (Math.random() - 0.35) * 0.04 * g,
    seed: kept ? before.seed : Math.floor(Math.random() * 1000),
    // The dirt and the drum's streaks stay from copy to copy until the clean copy.
    dirt: kept || (g > 0 && before) ? before.dirt : Math.floor(Math.random() * 1000),
    streaks: Math.min(1, 0.35 + g * 0.2),
    edge: EDGE_PX[0] + g * EDGE_PX[1],
  };
}

export default {
  name: 'xerox',
  // It is made of the ridge's lines alone, and a scene has none to give it.
  scene: false,
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops, ink } = context;
    const ground = groundOf(context);
    const standout = standoutOf(background, stops);
    const paperColour = uniform(new Vector4(1, 1, 1, 1));
    const tonerColour = uniform(new Vector4(0, 0, 0, 1));
    // The generation before the light bar (`was`) and after it (`now`): how it is turned,
    // slid and softened; its toner noise, specks, darkness and dropouts; and its seed, the
    // width of its dark edge, the seed of the dirt it carries and how plain its streaks are.
    // `bar` is where the light bar is across the screen, `darker` how much the music darkens
    // the copy.
    const settings = () => ({ shape: uniform(new Vector4()), toner: uniform(new Vector4()), more: uniform(new Vector4()) });
    const was = settings();
    const now = settings();
    const bar = uniform(2);
    const blend = uniform(0);
    const darker = uniform(0);

    const aspect = resolution.x.div(resolution.y);
    const square = vec2(aspect, 1);
    const cssOf = (at) => at.mul(resolution).div(pixelRatio);

    // Where the light bar has passed, the new generation shows: 1 there, 0 where the old
    // one still does; or, with no bar, everywhere as far as `blend` has gone.
    const passedAt = (at) => max(float(1).sub(smoothstep(bar.sub(0.01), bar.add(0.01), at.x)), blend);
    // The toner's slow noises, which change only from one generation to the next: its
    // blotches, the ragged edge of the lid's shadow, and how the drum's streaks fade along
    // the page.
    const noisesAt = (at) => {
      const more = mix(was.more, now.more, passedAt(at));
      const css = cssOf(at);
      return vec3(
        mx_noise_float(css.mul(0.07).add(more.x.mul(1.7))),
        mx_noise_float(css.mul(0.15).add(more.x)),
        mx_noise_float(vec2(css.x.mul(0.37 / 3), css.y.mul(0.004).add(more.z))),
      );
    };
    // A soft copy of the picture: how far each texel stands from what is behind it, as the
    // mean of four reads so no thin line falls between them. Being smooth, the slow noises
    // are worked out here too, at a texel to SOFT_PX CSS pixels, rather than at every pixel.
    const texel = uniform(new Vector2(1, 1));
    const soft = rtt((() => {
      const at = rttUV();
      const quarter = texel.mul(0.25);
      let sum = float(0);
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        const p = at.add(quarter.mul(vec2(x, y)));
        sum = sum.add(standout(colour.sample(p).rgb, ground(p)));
      }
      return vec4(sum.mul(0.25), noisesAt(at));
    })(), 1, 1, { type: HalfFloatType, depthBuffer: false });
    // Six directions round a ring, for spreading the soft copy's toner.
    const RING = [0, 1, 2, 3, 4, 5].map((k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);

    // The copy at screen point `at`. `read(point)` gives the original's colour; with
    // `marks`, the ridge's lines are told from what is behind them and copied harder.
    const copyAt = (at, read, marks) => {
      const passed = passedAt(at);
      const slow = soft.sample(at).gba;
      const shape = mix(was.shape, now.shape, passed);
      const toner = mix(was.toner, now.toner, passed);
      const more = mix(was.more, now.more, passed);
      const seed = more.x;

      // The original lies a little turned and slid on the glass.
      const c = cos(shape.x);
      const s = sin(shape.x);
      const p = at.sub(0.5).mul(square);
      const from = vec2(p.x.mul(c).sub(p.y.mul(s)), p.x.mul(s).add(p.y.mul(c))).div(square).add(0.5).add(shape.yz);

      // How much toner the original asks for: how far it stands from the paper. A copy of
      // a copy reads the soft copy over a ring as wide as its toner has spread, the
      // strongest read weighing most, so its lines grow bolder and rounder.
      const behind = ground(from);
      let tone = standout(behind).mul(BACKDROP);
      if (marks) {
        const sharp = standout(read(from), behind);
        const r = shape.w.mul(pixelRatio).div(resolution);
        const taps = [soft.sample(from).r, ...RING.map(([x, y]) => soft.sample(from.add(r.mul(vec2(x, y)))).r)];
        const mean = taps.reduce((a, b) => a.add(b)).div(taps.length);
        const peak = taps.reduce((a, b) => max(a, b));
        const spread = mix(mean, peak, 0.5).mul(SOFT_GAIN);
        tone = tone.add(mix(sharp, spread, clamp(shape.w.div(SHARP_UNTIL), 0, 1)).mul(LINE));
      }

      // Beyond the original's edges the lid's shadow copies as toner, and it darkens the
      // paper just inside them.
      const css = cssOf(at);
      const ragged = slow.y.mul(2.5);
      const edgeIn = min(from, float(1).sub(from)).mul(resolution).div(pixelRatio);
      const inPx = min(edgeIn.x, edgeIn.y).add(ragged);
      const beyond = step(inPx, 0);
      tone = tone.add(exp(inPx.max(0).div(more.y).negate()).mul(0.75)).add(beyond);

      // A band down the page where the toner ran thin.
      const off = css.x.sub(hash21(vec2(seed, 3.1)).mul(resolution.x.div(pixelRatio))).div(30);
      const thin = exp(off.mul(off).negate());
      tone = tone.mul(float(1).sub(thin.mul(0.35)));

      // Toner falls unevenly where the original is neither paper nor solid: blotches a
      // dozen pixels across and grain a couple across, more of both with each generation,
      // so mid-tones mottle and edges fray while the open paper stays clean.
      const middling = clamp(tone, 0, 1);
      const unsettled = middling.mul(middling.oneMinus()).mul(4);
      const grain = hash21(floor(css.div(2)).add(seed)).sub(0.5);
      const blotch = slow.x;
      const noise = blotch.mul(unsettled.add(0.1)).add(grain.mul(unsettled.mul(0.6).add(0.2))).mul(toner.x);
      const threshold = float(THRESHOLD).sub(toner.z).sub(darker);
      let cover = smoothstep(threshold.sub(EDGE_SOFT), threshold.add(EDGE_SOFT), tone.add(noise));
      // Dirt on the glass: specks of toner that gather copy by copy until the clean copy,
      // each in a 3 CSS pixel cell; specks of paper where the toner dropped out; and grey
      // streaks the drum lays down the page, fading in and out along it.
      const dirt = more.z;
      const cell = floor(css.div(3));
      const pick = hash21(cell.add(dirt.mul(0.31)));
      const spot = vec2(hash21(cell.add(dirt.add(7.7))), hash21(cell.add(dirt.add(3.3)))).add(cell).mul(3);
      const size = fract(pick.mul(40)).mul(0.7);
      const speck = float(1).sub(smoothstep(0.4, 1.1, length(css.sub(spot)).sub(size))).mul(step(pick, toner.y));
      const lost = step(hash21(floor(css.div(2)).add(seed.mul(0.53).add(11))), toner.w);
      const column = floor(css.x.div(3));
      const marked = step(1 - STREAKS, hash21(vec2(column, dirt))).mul(more.w);
      const across = fract(css.x.div(3)).sub(0.5).abs().mul(2);
      const streak = marked.mul(float(1).sub(across)).mul(smoothstep(-0.3, 0.5, slow.z));
      cover = max(max(cover, speck).mul(float(1).sub(lost.mul(beyond.oneMinus()).mul(0.85))), streak.mul(0.45));
      return cover;
    };

    // Toner on paper, the paper faintly uneven where the toner is, with the light bar over
    // both.
    const print = (cover, at) => {
      const uneven = soft.sample(at).g.mul(0.02);
      const paper = toDisplay(paperColour.xyz).mul(float(1).sub(uneven));
      const shown = mix(paper, toDisplay(tonerColour.xyz), cover);
      const across = at.x.sub(bar).div(BAR_WIDTH);
      const lamp = exp(across.mul(across).negate()).mul(BAR_GAIN);
      const lit = mix(shown, vec3(...LAMP), lamp.mul(1.6)).add(lamp.mul(0.35));
      return toLinear(clamp(lit, 0, 1));
    };

    const read = (p) => colour.sample(p).rgb;
    const output = handOn(vec4(print(copyAt(uv, read, true), uv), 1), (at) => print(copyAt(at, read, false), at));

    // The palette's two tones: its lighter colour (of the background and the lettering)
    // is the paper, the darker the toner.
    const toneColours = () => {
      const bg = background.value;
      const lettering = ink.value;
      const lumaOf = (c) => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
      const [light, dark] = lumaOf(bg) >= lumaOf(lettering) ? [bg, lettering] : [lettering, bg];
      paperColour.value.set(light.r + (1 - light.r) * PAPER_LIFT, light.g + (1 - light.g) * PAPER_LIFT, light.b + (1 - light.b) * PAPER_LIFT, 1);
      tonerColour.value.set(dark.r * (1 - TONER_DEEPEN), dark.g * (1 - TONER_DEEPEN), dark.b * (1 - TONER_DEEPEN), 1);
    };
    const put = (target, g) => {
      target.shape.value.set(g.angle, g.shift[0], g.shift[1], g.soften);
      target.toner.value.set(g.blotch, g.speckle, g.darker, g.dropout);
      target.more.value.set(g.seed, g.edge, g.dirt, g.streaks);
    };

    let seen = '';
    let current = generationOf(0, null, false);
    put(was, current);
    put(now, current);
    let generation = 0;
    let start = null;
    let sweeping = -1;
    let fading = -1;
    let level = 0;

    function frame({ dt, shared }) {
      const signals = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      toneColours();
      // The soft copy keeps its texels SOFT_PX CSS pixels across at any pixel ratio.
      const size = SOFT_PX * pixelRatio.value;
      const w = Math.max(1, Math.ceil(resolution.value.x / size));
      const h = Math.max(1, Math.ceil(resolution.value.y / size));
      if (`${w}x${h}` !== seen) {
        seen = `${w}x${h}`;
        soft.setSize(w, h);
        texel.value.set(1 / w, 1 / h);
      }
      level += ((signals.level?.value ?? 0) - level) * (1 - Math.exp(-dt / 0.8));
      darker.value = level * LOUD_DARKER;
      // Generations are counted in whole steps of beats from the first beat seen.
      const beats = signals.beats?.value ?? 0;
      if (start === null || beats < start) start = beats;
      const due = Math.floor((beats - start) / BEATS_PER_GENERATION) % GENERATIONS;
      if (due !== generation) {
        generation = due;
        current = generationOf(generation, current, still);
        put(now, current);
        // With less motion asked for no bar crosses: the copy turns into the next where it
        // lies.
        sweeping = still ? -1 : 0;
        fading = still ? 0 : -1;
        blend.value = 0;
        if (still) bar.value = -1;
      }
      if (fading >= 0) {
        fading += dt / STILL_SECONDS;
        const t = Math.min(fading, 1);
        blend.value = t * t * (3 - 2 * t);
        if (fading >= 1) {
          fading = -1;
          blend.value = 0;
          bar.value = 2;
          put(was, current);
        }
      }
      if (sweeping >= 0) {
        sweeping += dt / BAR_SECONDS;
        bar.value = -BAR_WIDTH * 3 + sweeping * (1 + BAR_WIDTH * 6);
        if (sweeping >= 1) {
          sweeping = -1;
          bar.value = 2;
          put(was, current);
        }
      }
    }

    return { output, frame, dispose: () => soft.dispose() };
  },
};

// Watercolour: the ridge's lines are inked on paper that is wet in patches. Where it is wet,
// their colour soaks out into it as stains that spread, gather their pigment darker at the
// edge and slowly fade once the paper dries; where it is dry the ink stays a crisp line. The
// paper's grain shows through, with pigment settling in its hollows. A beat wets the paper,
// so the wet patches swell and the colour runs further; busier music keeps it wetter.
import { HalfFloatType, UnsignedByteType, Vector2 } from 'three/webgpu';
import { Fn, clamp, exp, float, length, max, min, mix, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_float, rtt, smoothstep, sqrt, uniform, uv as quadUV, vec2, vec3, vec4 } from 'three/tsl';
import { feedback } from '../lib/filter-feedback.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { fullHueOf, luma, standoutOf, toDisplay, toLinear } from '../lib/filter-kit.js';

// The pigment is kept at this share of the screen's size each way, and the map of where the
// paper is wet at this share: stains are soft, and spreading them reads both many times a
// pixel.
const SCALE = 0.5;
const WATER_SCALE = 0.25;
// Each frame the pigment moves towards TAPS points on a ring round it, turned afresh every
// frame so it spreads evenly every way, but only between points that are both wet. SPREAD is
// how much of the way it moves in a 60th of a second (as a rate a second), from paper that
// has dried back to paper that is soaked; the paper takes the water up unevenly, so stains
// grow lopsided. The ring is RING CSS pixels across for a 60th of a second and reaches
// further for a longer frame, by the square root of its length, so the colour spreads as
// far each second at any frame rate; a frame longer than LONG 60ths reaches only as far as
// LONG of them would.
const TAPS = 8;
const RING = 4;
const LONG = 4;
const SPREAD = [16, 56];
// The wet patches are about PATCH CSS pixels across, drawn out sideways by STRETCH as washes
// are laid in strokes across a landscape, and their edges pushed about by WARP of that. They
// change shape EVOLVE for each second of the music's clock (faster when the music is full)
// and EVOLVE_QUIET a second besides, so they never quite stop.
const PATCH = 110;
const STRETCH = [1.8, 0.7];
const WARP = 0.6;
const EVOLVE = 0.08;
const EVOLVE_QUIET = 0.008;
// How wet the paper is, 0 to 1, decides how much of it the patches cover: they take what
// the paper's field holds above COVER, less COVER_WET when it is soaked. WET_REST is how wet
// it is at rest, WET_BUSY how much wetter busy music keeps it (a build-up spreads the colour
// wider, a breakdown lets it dry back), and DRY how fast it dries back after a beat, in
// seconds.
const COVER = 0.6;
const COVER_WET = 0.15;
const WET_REST = 0.3;
const WET_BUSY = 0.2;
const DRY = 1.1;
// How fast a line puts pigment into wet paper under it, a second, and how long a stain takes
// to fade to a third, in seconds once its line has moved on or its paper dried.
const SOAK = 12;
const FADE = 1.2;
// A stain ends where its pigment thins below EDGE, less EDGE_WET on soaked paper, so wet
// colour runs further; the paper's fibres make the edge ragged by FIBRE of that.
const EDGE = 0.2;
const EDGE_WET = 0.06;
const FIBRE = 0.3;
// Pigment gathers in a band RIM_WIDTH CSS pixels wide inside the edge, RIM strong at the
// edge itself; the rest of the stain is a wash between these strengths, deeper where more
// pigment is, and BLOTCHY uneven with how the paper took up the water. GRAIN is how much
// more settles in the paper's hollows than on its tops, and VIVID how much more saturated
// the pigment is than the line it came from, so a thin wash still reads as colour.
const RIM_WIDTH = 2.5;
const RIM = 0.8;
const WASH = [0.08, 0.18];
const BLOTCHY = 0.45;
const GRAIN = 0.35;
const VIVID = 1.35;
// On dark paper the pigment is laid on as body colour: its wash is kept to DARK_WASH, its
// rim to DARK_RIM as strong and DARK_RIM_WIDTH as wide, and its grain is DARK_GRAIN, so the
// lines still lead and a stain does not glow.
const DARK_WASH = 0.75;
const DARK_RIM = 0.5;
const DARK_RIM_WIDTH = 0.6;
const DARK_GRAIN = 0.7;
// The paper: its tooth (bumps about TOOTH_PX CSS pixels across) shades the picture by TOOTH
// in display values, and how readily it takes up water varies over BLOTCH CSS pixels.
const TOOTH_PX = 7;
const TOOTH = 0.05;
const BLOTCH = 60;
// The lines are drawn over the stains as ink, INK times as far from the paper as the
// picture has them, so they still lead over a wash of their own colour.
const INK = 1.4;
// The music's clock wraps round after an hour.
const CLOCK_WRAP = 3600;

export default {
  name: 'bleed',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops, light } = context;
    const standout = standoutOf(background, stops);
    const fullHue = fullHueOf(background, stops);
    const ground = groundOf(context);
    // Set each frame: the frame's length in seconds, how wet the paper is, which way the
    // spreading ring is turned (its cosine and sine), and how far the wet patches have
    // changed shape (kept here, so it runs on smoothly however the music's clock wraps;
    // it starts somewhere new each time).
    const step = uniform(0);
    const wet = uniform(WET_REST);
    const twist = uniform(new Vector2(1, 0));
    const drift = uniform(Math.random() * 100);

    // The paper, drawn once for each size of the screen, a texel to a CSS pixel, as its grain
    // is sized in CSS pixels: its tooth (r, 0 to 1, bumps high), how readily it takes up
    // water (g, kept at half its value, which runs about 0.4 to 1.6), and its fibres (b, 0
    // to 1).
    const paper = rtt(Fn(() => {
      const px = quadUV().mul(resolution).div(pixelRatio);
      const bumps = float(1).sub(mx_worley_noise_float(px.div(TOOTH_PX)));
      const tooth = clamp(bumps.mul(0.6).add(mx_noise_float(px.div(2.5)).mul(0.25)).add(0.05), 0, 1);
      const takes = mx_fractal_noise_float(px.div(BLOTCH), 3).mul(0.6).add(1);
      const fibres = clamp(mx_fractal_noise_float(vec2(px.x.div(9), px.y.div(6)), 2).mul(0.5).add(0.5), 0, 1);
      return vec4(tooth, clamp(takes.mul(0.5), 0, 1), fibres, 1);
    })(), 1, 1, { type: UnsignedByteType, autoUpdate: false, depthBuffer: false });
    const takesAt = (sheet) => sheet.g.mul(2);

    // Where the paper is wet, 0 to 1, drawn every frame: patches that slowly change shape,
    // covering more of the paper the wetter it is, with a crisp edge. Their field is pushed
    // about by another, so the edges come out lobed and uneven, as water creeps through
    // paper, rather than as smooth round blobs.
    const water = rtt(Fn(() => {
      const p = quadUV().mul(resolution).div(pixelRatio).div(vec2(...STRETCH).mul(PATCH));
      const warp = vec2(mx_noise_float(vec3(p.mul(0.7), drift)), mx_noise_float(vec3(p.mul(0.7).add(31.4), drift)));
      const patches = mx_fractal_noise_float(vec3(p.add(warp.mul(WARP)), drift.mul(0.7)), 4).mul(0.5).add(0.5);
      const level = float(COVER).sub(wet.mul(COVER_WET));
      return vec4(smoothstep(level, level.add(0.03), patches), 0, 0, 1);
    })(), null, null, { type: HalfFloatType, resolutionScale: WATER_SCALE, depthBuffer: false });
    const wetAt = (at) => water.sample(at).r;

    // The pigment in the paper: its colour times how much there is (rgb), and how much (a).
    const reach = pixelRatio.mul(RING).div(resolution).mul(sqrt(clamp(step.mul(60), 0, LONG)));
    const memory = feedback(({ previous, uv: at, fresh }) => {
      const here = previous.sample(at);
      const damp = wetAt(at);
      let flow = vec4(0);
      for (let i = 0; i < TAPS; i++) {
        const a = (i / TAPS) * Math.PI * 2;
        const [c, s] = [Math.cos(a), Math.sin(a)];
        const towards = vec2(twist.x.mul(c).sub(twist.y.mul(s)), twist.y.mul(c).add(twist.x.mul(s)));
        const there = at.add(towards.mul(reach));
        // Pigment moves only through paper that is wet on both sides.
        flow = flow.add(previous.sample(there).sub(here).mul(min(damp, wetAt(there))));
      }
      const rate = mix(SPREAD[0], SPREAD[1], wet).mul(takesAt(paper.sample(at)));
      const spread = here.add(flow.div(TAPS).mul(float(1).sub(exp(rate.div(60).negate()))));
      // The live lines soak into wet paper in their own colour at full strength; a faint
      // line (a far row, or one over a busy backdrop) soaks in too, more slowly.
      const live = colour.sample(at).rgb;
      const behind = ground(at);
      const hue = fullHue(live, behind);
      const takes = smoothstep(0.02, 0.12, standout(live, behind)).mul(damp);
      const amount = min(spread.a.add(takes.mul(SOAK).mul(step)), 1);
      const pigment = spread.rgb.add(hue.mul(amount.sub(spread.a)));
      const next = vec4(pigment, amount).mul(exp(step.div(FADE).negate()));
      return fresh.greaterThan(0.5).select(vec4(hue.mul(takes), takes), next);
    }, { scale: SCALE });

    // Where a stain's edge is: how far inside it this point is, in CSS pixels, from how much
    // pigment is here, the edge's level, and how steeply the pigment thins.
    const stain = memory.getTextureNode();
    const texel = vec2(1).div(resolution.mul(SCALE));
    const held = stain.sample(uv);
    const amount = held.a;
    const pure = held.rgb.div(amount.max(1e-3));
    const hue = max(mix(vec3(luma(pure)), pure, VIVID), vec3(0));
    const across = stain.sample(uv.add(vec2(texel.x, 0))).a.sub(stain.sample(uv.sub(vec2(texel.x, 0))).a);
    const down = stain.sample(uv.add(vec2(0, texel.y))).a.sub(stain.sample(uv.sub(vec2(0, texel.y))).a);
    const texelCss = float(1 / SCALE).div(pixelRatio);
    const slope = length(vec2(across, down)).div(texelCss.mul(2)).max(0.01);
    const sheet = paper.sample(uv);
    const edge = float(EDGE).sub(wet.mul(EDGE_WET)).mul(sheet.b.sub(0.5).mul(FIBRE).add(1));
    const inward = amount.sub(edge).div(slope);
    const inside = smoothstep(-0.6, 0.6, inward);
    const rim = exp(max(inward, 0).div(mix(DARK_RIM_WIDTH, 1, light).mul(RIM_WIDTH)).negate());
    const blotch = mix(1 - BLOTCHY, 1 + BLOTCHY, clamp(takesAt(sheet).sub(0.4).div(1.2), 0, 1));
    const wash = mix(WASH[0], WASH[1], smoothstep(edge, 1, amount)).mul(blotch).mul(mix(DARK_WASH, 1, light));
    // Pigment settles in the hollows between the paper's bumps, so a wash shows the grain.
    const grain = mix(DARK_GRAIN, GRAIN, light);
    const settles = mix(grain.add(1), float(1).sub(grain), sheet.r);
    const opacity = clamp(inside.mul(wash.add(rim.mul(RIM).mul(mix(DARK_RIM, 1, light)))).mul(settles), 0, 0.95);

    // The paper under everything, its tooth catching the light.
    const onPaper = (rgb, tooth) => toLinear(toDisplay(rgb).add(tooth.sub(0.5).mul(TOOTH)));
    const behind = ground(uv);
    const base = onPaper(behind, sheet.r);
    // On light paper pigment is a stain that lets only its own colour through; on dark paper
    // it is laid on as body colour, mixed as the eye sees it, so a thin wash stays thin and a
    // backdrop under it is tinted rather than whitened.
    const onLight = base.mul(mix(vec3(1), clamp(hue.div(max(background, vec3(0.02))), 0, 1), opacity));
    const onDark = toLinear(mix(toDisplay(base), toDisplay(hue), opacity));
    const stained = mix(onDark, onLight, light);
    // The ink lines on top.
    const line = colour.rgb;
    const ink = max(behind.add(line.sub(behind).mul(INK)), vec3(0));
    // A filter after this one sees the bare paper behind the ridge.
    const output = handOn(vec4(mix(stained, ink, standout(line, behind)), 1), (at) => onPaper(ground(at), paper.sample(at).r));

    let paperSize = '';
    let turn = 0;
    let lastClock = null;
    function frame({ dt, shared }) {
      const signals = shared.signals;
      const calm = (shared.still?.value ?? 0) > 0.5;
      step.value = Math.min(Math.max(dt, 0), 0.1);
      // The paper dries back towards what the music keeps it at; a beat soaks it, gently
      // with less motion asked for.
      const rest = WET_REST + WET_BUSY * (signals.energy?.value ?? 0);
      const soaked = (signals.beat?.value ?? 0) * (calm ? 0.5 : 1);
      wet.value = Math.max(wet.value + (rest - wet.value) * (1 - Math.exp(-dt / DRY)), soaked);
      // The patches change with the music's clock.
      const clock = signals.clock?.value ?? 0;
      let moved = lastClock === null ? 0 : clock - lastClock;
      if (moved < -CLOCK_WRAP / 2) moved += CLOCK_WRAP;
      lastClock = clock;
      drift.value += Math.min(Math.max(moved, 0), 1) * EVOLVE + dt * EVOLVE_QUIET;
      // Turned by the golden angle each frame, the ring's taps never line up twice running.
      turn = (turn + 2.399963) % (Math.PI * 2);
      twist.value.set(Math.cos(turn), Math.sin(turn));
      // The paper is drawn again, a texel to a CSS pixel, whenever the screen's size in CSS
      // pixels changes.
      const wide = Math.max(1, Math.round(resolution.value.x / pixelRatio.value));
      const high = Math.max(1, Math.round(resolution.value.y / pixelRatio.value));
      if (`${wide}x${high}` !== paperSize) {
        paperSize = `${wide}x${high}`;
        paper.setSize(wide, high);
      }
    }

    return { output, frame, dispose: () => { memory.dispose(); paper.dispose(); water.dispose(); } };
  },
};

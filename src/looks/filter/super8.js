// Home cine film on a projector: the picture in a small round-cornered gate on a dark wall,
// warm, faded and a little soft, with red halation round its brightest lines, grain that
// changes with each of the film's eighteen frames a second, the frame weaving and
// flickering in the gate, dust, a hair caught at the edge and running scratches. The bass
// rattles the weave; a beat may wash a light leak in from one side; a drop may burn a small
// hole through the film from a point, which dies away like an ember before the picture
// comes back.
import { Vector2, Vector4 } from 'three/webgpu';
import { Fn, If, abs, clamp, exp, float, length, max, min, mix, mx_noise_float, rtt, smoothstep, step, uniform, uv, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf, shoulder, signal, toDisplay, toLinear } from '../lib/filter-kit.js';
import { AMBER, CHAR, COOKED, LAMP, MOLTEN, SCORCH, dustAt, fibreAt, grainOf, leakAt, scratchAt, turnOf } from '../lib/filter-super8-wear.js';

// Frames a second the film runs at; its grain, weave, flicker and dust change once a frame.
const FPS = 18;
// The gate: its shape (width over height, as a Super 8 frame is projected), the share of
// the screen it fills along its tighter side, and its corners' radius and edge's softness
// (shares of its height).
const GATE_ASPECT = 1.37;
const GATE_FILL = 0.93;
const CORNER = 0.07;
const EDGE_SOFT = 0.004;
// The wall round the gate, and the lamp's light spilling onto it (display values).
const WALL = [0.012, 0.01, 0.009];
const SPILL = [0.05, 0.038, 0.026];
// The lamp lights the edges of the gate this much as brightly as its middle, on a dark
// picture and on a light one.
const FALLOFF = [0.7, 0.88];
// Faded colour, in display values: where black and white end up in each channel (white on
// a dark picture and on a light one, whose paper stays a clean warm cream), and the share
// of the colour that survives on each.
const BLACK = [0.085, 0.06, 0.045];
const WHITE = [1.0, 0.91, 0.74];
const LIGHT_WHITE = [1.0, 0.975, 0.92];
const SATURATION = [0.75, 0.9];
// Where film starts to ease its highlights in (display values), on a dark picture and on
// a light one; and on a light one, how much its tone curve darkens the middle tones, so
// thin lines keep the contrast they had against the paper or gain a little.
const KNEE = [0.85, 0.92];
const LIGHT_CURVE = 1.3;
// How far out of focus the film is: the picture is read this many CSS pixels round each
// point, and this much of it from the point itself, on a dark picture and on a light one
// (whose thin dark lines would fade into the ground).
const SOFT_PX = 0.8;
const SHARP = [0.52, 0.9];
// Grain: its strength at mid-grey (display units), how much of that is left in deep
// shadow and in full light, the sizes of its fine and coarse clumps in CSS pixels, and
// how much of it each dye layer has to itself.
const GRAIN = 0.13;
const GRAIN_SHADOW = 0.6;
const GRAIN_LIGHT = 0.12;
const GRAIN_PX = [1.5, 3.4];
const GRAIN_COLOUR = 0.35;
// On a light picture the grain is finer (this share of its size), weaker and greyer (this
// share of its colour), and fades from this much in the middle tones to this much on the
// bright paper, as grain all but vanishes in the highlights of a projected print.
const LIGHT_GRAIN_SIZE = 0.65;
const LIGHT_GRAIN_COLOUR = 0.4;
const LIGHT_GRAIN = [0.6, 0.05];
// Weave: how far the frame wanders in the gate (shares of the gate's height, across and
// up and down), the share of that which is each frame's own jump, and how much more the
// bass rattles it.
const WEAVE = [0.0024, 0.0016];
const JITTER = 0.35;
const RATTLE = 0.8;
// Flicker: how far each frame's brightness may be off.
const FLICKER = 0.03;
// Halation: how bright (display luma) a part must be to spread, the halo's strength (and
// how much more as the music gets louder), the share of that a light palette keeps, the
// size of the texels it is spread over in CSS pixels, and its colour.
const HALATION_FROM = 0.45;
const HALATION = [1.0, 1.0];
const LIGHT_HALATION = 0.04;
const HALO_PX = 2;
const HALO = [1.0, 0.3, 0.08];
// Dust: a grid of cells to the gate's height, the share of cells with a speck in any one
// frame (fewer with less motion asked for), and the share of specks that are fibres.
const DUST = { cells: 7, share: 0.075, fibres: 0.25 };
const STILL_DUST = 0.03;
// A hair caught in the gate: its length in CSS pixels, and how long it stays and how long
// the gate is clean between hairs, in seconds (least and most).
const HAIR_PX = 70;
const HAIR_STAYS = [6, 18];
const HAIR_AWAY = [6, 20];
// Scratches: how long one runs and how long until the next, in seconds (least and most),
// and how fast it may drift across, in gate heights a second.
const SCRATCH_RUNS = [2, 7];
const SCRATCH_AWAY = [0.5, 4];
const SCRATCH_DRIFT = 0.012;
// Light leaks: the least time between two, in seconds, and the chance that a beat after
// that lets one in; their rise and fall in seconds, their strength at the edge they come
// in from, and how far in and along the edge they reach (gate heights).
const LEAK_GAP = 4;
const LEAK_CHANCE = 0.45;
const LEAK_RISE = 0.45;
const LEAK_FALL = 1.1;
const LEAK = 1.1;
const LEAK_DEPTH = 0.6;
const LEAK_SPREAD = 0.7;
// The burn: how long after the filter goes on a drop may first set one off, and the least
// time from one to the next, in seconds. A drop on the first beat after a silence is
// usually the filter's own first moments, which a burn should not take over.
const BURN_WAIT = 8;
const BURN_GAP = 20;
// Its size: the burn is measured in units this share of the gate's height; the hole opens
// to HOLE units, the film browns out to BROWN, and nothing is worked out beyond SPAN.
const BURN_UNIT = 0.04;
const HOLE = 1.1;
const BROWN = 2.2;
const SPAN = 3.4;
// Its time: when the hole has opened, when its glow starts to die, when the picture starts
// to come back, and when the burn is over, in seconds.
const BURN_OPEN = 0.85;
const BURN_COOL = 0.85;
const BURN_BACK = 1.35;
const BURN_SECONDS = 2;
// How far the melting emulsion stretches the picture round the hole (gate heights).
const MELT = 0.003;

const ease = (from, to, x) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};
const between = ([least, most]) => least + Math.random() * (most - least);
// A slow, smooth wander from -1 to 1, its own for each `phase`.
const wander = (t, phase) => 0.55 * Math.sin(1.1 * t + phase) + 0.3 * Math.sin(2.3 * t + 2.1 * phase) + 0.15 * Math.sin(5.3 * t + 3.7 * phase);

export default {
  name: 'super8',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio, signals, light } = context;
    const level = signal(signals, 'level');
    const ground = groundOf(context);

    // Set once a film frame: the frame's random offset for its grain and dust, where the
    // weave has carried it, how much light the lamp gives it, and the two scratches' places
    // and depths (x of each, then depth of each).
    const seed = uniform(new Vector2());
    const weave = uniform(new Vector2());
    const flicker = uniform(1);
    const scratches = uniform(new Vector4(0, 0, 0, 0));
    const dustShare = uniform(DUST.share);
    // The hair in the gate: where (x, y), its angle, and 1 while it is there.
    const hair = uniform(new Vector4(0, 0, 0, 0));
    // A light leak: how strong it is now, where on the gate's edge it comes in, and a seed
    // for the shape of its flare.
    const leak = uniform(0);
    const leakFrom = uniform(new Vector2(-GATE_ASPECT / 2, 0));
    const leakSeed = uniform(0);
    // A burn: seconds since it began (below 0 for none), where it began, and its seed.
    const burnFor = uniform(-1);
    const burnAt = uniform(new Vector2());
    const burnSeed = uniform(0);

    const aspect = resolution.x.div(resolution.y);
    // The gate's height as a share of the screen's, and one CSS pixel in gate units (the
    // gate is one unit tall, centred, y down).
    const tall = min(float(GATE_FILL), aspect.mul(GATE_FILL / GATE_ASPECT));
    const px = pixelRatio.div(resolution.y.mul(tall));
    const gateOf = (at) => vec2(at.x.sub(0.5).mul(aspect), at.y.sub(0.5)).div(tall);
    // Where a gate point falls in the picture being projected: the picture covers the gate,
    // cropped to its shape.
    const fit = min(float(1), aspect.div(GATE_ASPECT));
    const pictureOf = (g) => vec2(g.x.mul(fit).div(aspect), g.y.mul(fit)).add(0.5);
    const halfGate = vec2(GATE_ASPECT / 2, 0.5);
    // How far a gate point is outside the gate's round-cornered edge (below 0 inside).
    const outside = (g) => {
      const q = abs(g).sub(halfGate.sub(CORNER));
      return length(max(q, vec2(0))).add(min(max(q.x, q.y), 0)).sub(CORNER);
    };

    // The halation: the picture's brightest parts at half the screen's size, spread, as
    // light that went through the film and came back off its backing.
    const bright = rtt(Fn(() => {
      const l = luma(toDisplay(colour.sample(uv()).rgb));
      return vec4(smoothstep(HALATION_FROM, 1, l).mul(l), 0, 0, 1);
    })(), null, null, { resolutionScale: 0.5, depthBuffer: false });
    const halo = gaussianBlur(bright, 1, 1, { resolutionScale: 0.5 });
    // A light picture is mostly bright already: what little red spills from it into its
    // dark lines would wash them out at the strength that shows on a dark one.
    const halation = level.mul(HALATION[1]).add(HALATION[0]).mul(mix(1, LIGHT_HALATION, light));

    // While the film burns, the picture round the spreading hole stretches away from it as
    // the emulsion melts: how far, at gate point `g`.
    const meltOf = (g) => {
      const v = g.sub(burnAt);
      const reach = length(v).div(BURN_UNIT).sub(smoothstep(0.25, BURN_OPEN, burnFor).mul(HOLE));
      const melting = smoothstep(0, 0.3, burnFor).mul(float(1).sub(smoothstep(BURN_BACK, BURN_SECONDS, burnFor)));
      return v.div(length(v).max(1e-4)).mul(exp(reach.mul(reach).mul(-2)).mul(MELT).mul(melting));
    };

    // The projector showing a picture read by `read(point)` at screen point `at`; `worn`
    // adds what belongs to the film's own image (its halation, grain, dust and scratches)
    // and leaves just the gate, colour and light for the backdrop alone.
    const project = (read, at, worn) => Fn(() => {
      const g = gateOf(at);
      const film = g.sub(weave);
      const p = pictureOf(film.sub(meltOf(g)));
      const o = vec2(pixelRatio.mul(SOFT_PX)).div(resolution);
      const tap = (dx, dy) => read(p.add(o.mul(vec2(dx, dy))));
      const sharp = mix(...SHARP, light);
      const soft = tap(0, 0).mul(sharp).add(tap(1, 1).add(tap(-1, -1)).add(tap(1, -1)).add(tap(-1, 1)).mul(sharp.oneMinus().mul(0.25)));
      // Light scattered back through the film reddens what lies round its brightest parts:
      // as much as the spread light outshines the film there, so a bright part itself, or
      // a wide bright ground, stays as it was. Then film eases its highlights in rather than
      // clipping them, and fades: its blacks lift to a warm brown, its whites to cream, and
      // some of its colour goes.
      let d = toDisplay(soft);
      if (worn) {
        const l = luma(d);
        const spill = max(halo.getTextureNode().sample(p).r.sub(smoothstep(HALATION_FROM, 1, l).mul(l)), 0);
        d = d.add(vec3(...HALO).mul(spill).mul(halation));
      }
      d = shoulder(d, mix(...KNEE, light));
      d = mix(vec3(luma(d)), d, mix(...SATURATION, light));
      d = vec3(...BLACK).add(d.mul(mix(vec3(...WHITE), vec3(...LIGHT_WHITE), light).sub(vec3(...BLACK))));
      d = mix(d, d.clamp(0, 1).pow(LIGHT_CURVE), light);
      // The lamp is brightest in the middle of the gate, and each frame lets through a
      // little more or less of it.
      d = d.mul(mix(mix(...FALLOFF, light), 1, float(1).sub(smoothstep(0.25, 1.1, length(g.div(halfGate)))))).mul(flicker);
      if (worn) {
        // Grain, most of it in the middle tones; on a light picture fine and faint, and
        // all but gone on the paper.
        const css = at.mul(resolution).div(pixelRatio);
        const l = luma(d).clamp(0, 1);
        const midtone = mix(mix(GRAIN_SHADOW, GRAIN_LIGHT, step(0.5, l)), 1, l.mul(l.oneMinus()).mul(4));
        const paper = mix(LIGHT_GRAIN[0], LIGHT_GRAIN[1], smoothstep(0.45, 0.92, l));
        const sizes = GRAIN_PX.map((size) => mix(size, size * LIGHT_GRAIN_SIZE, light));
        const grain = grainOf(css, seed, sizes, mix(GRAIN_COLOUR, GRAIN_COLOUR * LIGHT_GRAIN_COLOUR, light));
        d = d.add(grain.mul(GRAIN).mul(mix(midtone, paper, light)));
        // Dust and scratches ride on the film; the hair is caught in the gate.
        const dust = dustAt(film, seed.mul(0.37), px, { ...DUST, share: dustShare });
        const strand = float(0).toVar();
        If(hair.w.greaterThan(0).and(length(g.sub(hair.xy)).lessThan(px.mul(HAIR_PX * 0.6))), () => {
          strand.assign(fibreAt(g.sub(hair.xy), turnOf(hair.z), px.mul(HAIR_PX), float(0.18), px.mul(0.6), px.mul(0.6)));
        });
        const dark = max(max(dust.x.mul(dust.y), strand), scratchAt(film, scratches.y, scratches.w, seed.y, px).mul(0.7));
        const lit = max(dust.x.mul(dust.y.oneMinus()), scratchAt(film, scratches.x, scratches.z, seed.x, px));
        d = d.mul(float(1).sub(dark.mul(0.85))).add(vec3(0.4, 0.4, 0.32).mul(lit));
      }
      const shown = d.toVar();

      // A light leak: lamp light that got in round the film, screened over the picture.
      If(leak.greaterThan(0.002), () => {
        const flare = mx_noise_float(vec3(g.mul(2.6), leakSeed));
        const glow = leakAt(g, leakFrom, LEAK_DEPTH, LEAK_SPREAD, flare, leak);
        shown.assign(vec3(1).sub(vec3(1).sub(shown).mul(vec3(1).sub(glow))));
      });

      // A burn: the film browns round a point and its emulsion bubbles, then a small hole
      // opens there unevenly, its edge molten and charred, the lamp's light coming warm
      // through shreds of melted film inside. Then the glow dies away like an ember, in
      // sparks along the edge, and the picture comes back. Lengths are in burn units.
      const v = g.sub(burnAt).div(BURN_UNIT);
      If(burnFor.greaterThanEqual(0).and(length(v).lessThan(SPAN)), () => {
        const t = burnFor;
        const near = length(v);
        // The noise is read on turned axes, so its grid never squares off the hole.
        const turnedV = vec2(v.x.mul(0.8).sub(v.y.mul(0.6)), v.x.mul(0.6).add(v.y.mul(0.8)));
        const uneven = mx_noise_float(vec3(v.mul(1.7), burnSeed)).mul(0.3).add(mx_noise_float(vec3(turnedV.mul(4.3), burnSeed.add(9))).mul(0.12));
        const front = near.add(uneven.mul(smoothstep(0, 0.6, near)));
        const back = float(1).sub(smoothstep(BURN_BACK, BURN_SECONDS, t));
        const cool = smoothstep(BURN_COOL, BURN_BACK, t.add(uneven.mul(0.45)));
        const opened = smoothstep(0.25, BURN_OPEN, t).mul(HOLE);
        const edge = front.sub(opened);
        // (Never quite nothing, so the browning's edges stay apart.)
        const browned = smoothstep(0, BURN_OPEN, t).mul(BROWN).add(smoothstep(0, 0.25, t).mul(0.5)).add(0.02);
        const scorch = float(1).sub(smoothstep(browned.mul(0.35), browned, front)).mul(back);
        // Blisters swell and burst in the browned film: light domes in dark rings.
        const boil = mx_noise_float(vec3(v.mul(3.6), t.mul(2.2).add(burnSeed.mul(0.37))));
        const bubbling = scorch.mul(smoothstep(0.1, 0.5, edge));
        const domes = smoothstep(0.2, 0.45, boil).mul(bubbling);
        const rings = smoothstep(0.02, 0.16, boil).sub(smoothstep(0.16, 0.32, boil)).mul(bubbling);
        const charred = smoothstep(-0.1, 0, edge).mul(float(1).sub(smoothstep(0.15, 0.55, edge))).mul(back).mul(smoothstep(0.05, 0.35, t));
        // The molten edge breaks into sparks as it cools, and they go out.
        const sparks = smoothstep(0.1, 0.6, mx_noise_float(vec3(v.mul(4.5), burnSeed.add(5))));
        const molten = smoothstep(-0.45, -0.1, edge).mul(float(1).sub(smoothstep(-0.1, 0.05, edge))).mul(back)
          .mul(mix(1, sparks, cool)).mul(float(1).sub(smoothstep(0.6, 1, cool)));
        // Inside, lamp-warm light through what is left of the melted film, hottest in the
        // middle and amber towards the edge, dying through orange to char.
        const hole = float(1).sub(smoothstep(-0.3, -0.12, edge)).mul(back);
        const shreds = mx_noise_float(vec3(turnedV.mul(2.6), burnSeed.add(7)));
        const inner = mix(LAMP, AMBER, clamp(shreds.mul(0.3).add(near.div(HOLE).mul(0.5)).add(0.15), 0, 1));
        const dying = mix(mix(inner, MOLTEN.mul(0.7), smoothstep(0, 0.5, cool)), CHAR, smoothstep(0.45, 1, cool));
        // Heat cooks the film's dyes to a brown the lamp shines through: darker than a light
        // frame, lighter than a dark one.
        shown.assign(mix(shown, mix(shown.mul(SCORCH).mul(1.8), COOKED, 0.6), scorch.mul(0.85)));
        shown.assign(mix(mix(shown, AMBER.mul(0.6), domes.mul(0.5)), CHAR, rings.mul(0.6)));
        shown.assign(mix(shown, CHAR, charred));
        shown.assign(mix(shown, mix(CHAR, dying, smoothstep(0.25, 0.6, t)), hole).add(MOLTEN.mul(molten)));
      });

      // The gate's edge, and the wall round it faintly lit by the lamp.
      const edge = outside(g);
      const inside = float(1).sub(smoothstep(-EDGE_SOFT, EDGE_SOFT, edge));
      const wall = vec3(...WALL).add(vec3(...SPILL).mul(exp(edge.max(0).mul(-40))).mul(flicker));
      return toLinear(mix(wall, shown, inside));
    })();

    // The backdrop is projected the same way, and a filter after this one is told so.
    const output = handOn(vec4(project((p) => colour.sample(p).rgb, screen, true), 1), (at) => project(ground, at, false));

    const beaten = onsetOf('beat');
    const dropped = onsetOf('drop');
    let shownFrame = -1;
    let sinceLeak = LEAK_GAP;
    let leakFor = -1;
    let leakPower = 0;
    let leakDrift = 0;
    let burning = -1;
    // Seconds since the filter went on, and since the last burn began.
    let age = 0;
    let sinceBurn = Infinity;
    // Each scratch: where it runs, how fast it drifts, how deep it is (0 while there is
    // none), and how long it has left to run or, while there is none, until the next.
    const runs = [0, 1].map(() => ({ x: 0, drift: 0, depth: 0, left: between(SCRATCH_AWAY) }));
    let hairLeft = between([1, 5]);
    let hairAngle = 0;

    function frame({ seconds, dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      const beat = beaten(s);
      const drop = dropped(s);
      // The halo is spread over texels of the same size in CSS pixels at any pixel ratio
      // (the bright parts are kept at half the screen's resolution).
      halo.resolutionScale = Math.min(1, Math.max(0.25, 2 / (HALO_PX * pixelRatio.value)));

      for (const run of runs) {
        run.left -= dt;
        if (run.depth > 0) run.x += run.drift * dt;
        if (run.left > 0) continue;
        if (run.depth > 0) {
          run.depth = 0;
          run.left = between(SCRATCH_AWAY);
        } else {
          run.x = (Math.random() - 0.5) * GATE_ASPECT * 0.85;
          run.drift = (Math.random() - 0.5) * 2 * SCRATCH_DRIFT;
          run.depth = 0.4 + Math.random() * 0.6;
          run.left = between(SCRATCH_RUNS);
        }
      }
      hairLeft -= dt;
      if (hairLeft <= 0 && hair.value.w > 0) {
        hair.value.w = 0;
        hairLeft = between(HAIR_AWAY);
      } else if (hairLeft <= 0) {
        // A hair lies in from the gate's edge, somewhere along one side.
        const side = Math.random() < 0.5 ? -1 : 1;
        hair.value.set(side * (GATE_ASPECT / 2 - 0.03), (Math.random() - 0.5) * 0.7, 0, 1);
        hairAngle = (side > 0 ? Math.PI : 0) + (Math.random() - 0.5) * 1.2;
        hairLeft = between(HAIR_STAYS);
      }

      const n = Math.floor(seconds * FPS);
      if (n !== shownFrame) {
        shownFrame = n;
        seed.value.set(Math.random() * 300, Math.random() * 300);
        const rattle = still ? 0 : 1 + RATTLE * (s.bass?.value ?? 0);
        const jump = () => (Math.random() * 2 - 1) * JITTER;
        weave.value.set(
          WEAVE[0] * rattle * (wander(seconds, 0.3) * (1 - JITTER) + jump()),
          WEAVE[1] * rattle * (wander(seconds * 1.3, 2.1) * (1 - JITTER) + jump()),
        );
        flicker.value = still ? 1 : 1 + FLICKER * (0.65 * (Math.random() * 2 - 1) + 0.35 * Math.sin(seconds * 1.7));
        // Each frame shows a scratch a little deeper or fainter, and a hair stirs.
        const [a, b] = runs;
        const flick = () => (still ? 0.8 : 0.5 + Math.random() * 0.5);
        scratches.value.set(a.x, b.x, a.depth * flick(), b.depth * flick());
        if (hair.value.w > 0) hair.value.z = hairAngle + (still ? 0 : (Math.random() - 0.5) * 0.04);
      }
      dustShare.value = still ? STILL_DUST : DUST.share;

      // A drop burns the film through, but not in the filter's first moments, nor soon
      // after the last burn; with less motion asked for, it never does.
      age += dt;
      sinceBurn += dt;
      if (drop && !still && burning < 0 && age >= BURN_WAIT && sinceBurn >= BURN_GAP) {
        burning = 0;
        sinceBurn = 0;
        burnAt.value.set((Math.random() - 0.5) * 0.7, (Math.random() - 0.5) * 0.45);
        burnSeed.value = Math.random() * 100;
      }
      if (burning >= 0) {
        burning += dt;
        if (burning >= BURN_SECONDS || still) burning = -1;
      }
      burnFor.value = burning;

      // Now and then a beat lets light in round the film, never while it burns.
      sinceLeak += dt;
      if (beat && !still && burning < 0 && sinceLeak >= LEAK_GAP && Math.random() < LEAK_CHANCE) {
        sinceLeak = 0;
        leakFor = 0;
        leakPower = LEAK * Math.min(1, s.beat?.value ?? 1);
        const side = Math.random() < 0.5 ? -1 : 1;
        leakFrom.value.set(side * GATE_ASPECT / 2, (Math.random() - 0.5) * 0.6);
        leakDrift = (Math.random() - 0.5) * 0.12;
        leakSeed.value = Math.random() * 100;
      }
      if (leakFor >= 0) {
        leakFor += dt;
        const fall = leakFor > LEAK_RISE ? Math.exp(-(leakFor - LEAK_RISE) / LEAK_FALL) : 1;
        leak.value = still ? 0 : leakPower * ease(0, LEAK_RISE, leakFor) * fall;
        leakFrom.value.y += leakDrift * dt;
        leakSeed.value += 0.3 * dt;
        if (leakFor > LEAK_RISE + 6 * LEAK_FALL) {
          leakFor = -1;
          leak.value = 0;
        }
      }
    }

    return {
      output,
      frame,
      dispose: () => {
        halo.dispose();
        bright.dispose();
      },
    };
  },
};

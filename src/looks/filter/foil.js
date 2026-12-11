// Holographic foil, as on a trading card: the ridge's lines are printed in foil, rainbow
// bands sliding through them as the camera turns and as the music plays (a beat pushes
// them on), a sheen sweeping across where the light catches the card, and a faint prism
// embossed in the ground. The treble sets glints twinkling on the lines; the picture keeps
// its own brightness, so it stays legible, and sways a pixel as the card turns.
import { abs, cos, dot, exp, float, floor, fract, max, min, mix, pow, rand, sign, sin, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { fullHueOf, luma, onsetOf, signal, standoutOf } from '../lib/filter-kit.js';

// The embossed prism: diamond cells this many CSS pixels across, each a low pyramid of four
// facets. How much a facet's slope lifts or shades the ground (on a dark palette as light it
// reflects, in linear light, where a little goes a long way near black; on a light one as
// shade), and how far round the rainbow a facet's colour is from its neighbour's, in the
// ground and on the lines.
const CELL = 14;
const RELIEF = [0.004, 0.03];
const FACET_HUE = [0.12, 0.07];
// Outside the sheen the prism barely shows: this much of it is left.
const PRISM_OFF = 0.25;
// The rainbow: how many times it repeats down the screen's height, the slant of its bands
// (radians from level), and how much it is the foil's colour rather than silver, away from
// the sheen and in it.
const BANDS = 2.4;
const SLANT = 0.6;
const SATURATION = [0.35, 0.85];
// In the ground, the foil shows as a faint glow of its own on a dark palette (linear light
// again; away from the sheen and in it), and as a tint over the paper on a light one.
const GROUND_GLOW = [0.0012, 0.009];
const GROUND_TINT = 0.12;
// How far the bands slide as the camera turns: bands per unit of the camera's facing,
// across and up.
const TURN = [8, 6];
// The sheen: a broad band where the card catches the light, the colours most vivid there,
// with a narrow silver-white core where it mirrors the light. Its slant, the widths of the
// band and of its core (in screen heights), how bright the foil on the lines is outside it
// and inside it, and how far towards white the core takes it. It swings to and fro across
// the screen, by up to SHEEN_SWING screen heights either side of the middle, as the camera
// turns (SHEEN_TURN swings per unit of facing) and as the bands drift.
const SHEEN_SLANT = -0.9;
const SHEEN_WIDTH = [0.32, 0.08];
const SHEEN = [0.8, 1.3];
const CORE = 0.5;
const SHEEN_SWING = 0.75;
const SHEEN_TURN = 1.2;
// The bands drift on their own, in bands a second: a little always, more with fuller
// music; a beat gives them a push of this many bands.
const DRIFT = [0.012, 0.05];
const PUSH = 0.15;
// How much of the line's own colour is kept under the foil, and the most a line's foil may
// be brightened to keep the line as bright as it was.
const OWN = 0.3;
const LIFT = 1.6;
// The card's sway: up to this many CSS pixels, in waves this many screen heights long. It
// moves the picture a whole device pixel at a time, so the ridge's thin lines stay sharp.
const SWAY = 1;
const SWAY_WAVE = 0.7;
// Glints on the lines: one may sit in each cell of GLINT_CELL CSS pixels; at full treble
// this share of cells glint, mostly where the sheen catches the light. A glint lights the
// line within SPARK CSS pixels of it, and one that sits right on a line shows as a small
// four-pointed star with arms about ARM CSS pixels long; it twinkles about this many times
// a second.
const GLINT_CELL = 10;
const GLINTS = 0.3;
const SPARK = 3;
const ARM = 3.5;
const GLINT = 1.6;
const TWINKLE = 0.8;

// A rainbow colour for `t` (one full turn of the rainbow per unit).
const spectrum = (t) => cos(vec3(t, t.sub(1 / 3), t.sub(2 / 3)).mul(Math.PI * 2)).mul(0.5).add(0.5);
const hash = (a, b) => rand(vec2(a, b));

export default {
  name: 'foil',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops, light, camera, time, signals } = context;
    const standout = standoutOf(background, stops);
    const fullHue = fullHueOf(background, stops);
    const treble = signal(signals, 'treble');
    const bass = signal(signals, 'bass');
    const ground = groundOf(context);
    const aspect = resolution.x.div(resolution.y);
    // Where the rainbow has drifted to with the music, in bands.
    const phase = uniform(0);
    const calm = uniform(0);

    // Which way the camera faces: the card is seen at another angle as it turns.
    const facing = camera.world.mul(vec4(0, 0, -1, 0)).xyz;
    const turned = facing.x.mul(TURN[0]).add(facing.y.mul(TURN[1]));

    // The foil at screen point `at`: the slope of the prism's facet there (the way it runs
    // down, on the screen), a number for the facet's colour, the rainbow's place and the sheen.
    const foilAt = (at) => {
      const px = at.mul(resolution).div(pixelRatio.mul(CELL));
      // Diamond cells: the screen's pixels turned an eighth of a turn.
      const d = vec2(px.x.add(px.y), px.x.sub(px.y)).mul(Math.SQRT1_2);
      const cell = floor(d);
      const f = fract(d).sub(0.5);
      // The pyramid's face is the one whose edge the point is nearest.
      const across = abs(f.x).greaterThan(abs(f.y));
      const tip = vec2(across.select(sign(f.x), float(0)), across.select(float(0), sign(f.y)));
      const slope = vec2(tip.x.add(tip.y), tip.x.sub(tip.y)).mul(Math.SQRT1_2);
      const facet = dot(tip, vec2(0.5, 1)).add(hash(cell.x, cell.y).sub(0.5).mul(2));
      // The rainbow's bands run at a slant down the screen and slide as the card turns.
      const p = vec2(at.x.mul(aspect), at.y);
      const band = p.x.mul(Math.sin(SLANT)).add(p.y.mul(Math.cos(SLANT))).mul(BANDS).add(phase).add(turned);
      // Across the sheen's slant, measured from the screen's middle.
      const middle = aspect.mul(0.5 * Math.sin(SHEEN_SLANT)).add(0.5 * Math.cos(SHEEN_SLANT));
      const across2 = p.x.mul(Math.sin(SHEEN_SLANT)).add(p.y.mul(Math.cos(SHEEN_SLANT))).sub(middle);
      const swing = sin(facing.x.mul(SHEEN_TURN).add(phase.mul(0.2)).mul(Math.PI * 2)).mul(SHEEN_SWING);
      const sweep = across2.sub(swing);
      const wide = sweep.div(SHEEN_WIDTH[0]);
      const tight = sweep.div(SHEEN_WIDTH[1]);
      const sheen = exp(wide.mul(wide).negate()).mul(bass.mul(0.3).add(1));
      const core = exp(tight.mul(tight).negate());
      return { slope, facet, band, sheen, core, p };
    };

    // The card's sway at `p` (screen heights): a slow, broad tilt that turns with the camera,
    // as whole device pixels.
    const swayAt = (p) => {
      const k = (Math.PI * 2) / SWAY_WAVE;
      // The drift's phase wraps at a whole number of the sway's own turns, so it never jumps.
      const lean = vec2(sin(p.y.mul(k).add(turned.mul(0.7)).add(phase.mul(Math.PI * 0.4))), sin(p.x.mul(k * 0.8).sub(turned.mul(0.5)).add(1.3)));
      return floor(lean.mul(pixelRatio.mul(SWAY)).add(0.5)).div(resolution);
    };

    // The card over a picture read by `read(point)`, at screen point `at`; `marked` says
    // whether to tell the ridge's lines from the ground (the ground alone is all ground).
    const card = (read, at, marked) => {
      const { slope, facet, band, sheen, core, p } = foilAt(at);
      const swayed = at.add(swayAt(p));
      const seen = read(swayed);
      const behind = ground(swayed);
      const foilOf = (hue) => {
        const rainbow = spectrum(hue);
        return mix(mix(vec3(luma(rainbow)), rainbow, mix(SATURATION[0], SATURATION[1], sheen.min(1))), vec3(0.85), core.mul(CORE));
      };
      // Light from the top left: facets sloping down towards it are lit, the others shaded;
      // the prism shows most where the card catches the light.
      const prism = mix(PRISM_OFF, 1, sheen);
      const lit = dot(slope, vec2(-0.6, -0.8)).mul(prism);
      // In the ground: a faint glow of foil, stronger in the sheen, and the relief.
      const groundFoil = foilOf(band.add(facet.mul(FACET_HUE[0]).mul(prism)));
      const glow = groundFoil.mul(mix(GROUND_GLOW[0], GROUND_GLOW[1], sheen)).add(lit.mul(RELIEF[0])).mul(light.oneMinus());
      const tinted = mix(seen, seen.mul(groundFoil.mul(1.25)), sheen.add(0.35).mul(GROUND_TINT).mul(light));
      const plain = tinted.mul(lit.mul(RELIEF[1]).mul(light).add(1)).add(max(glow, vec3(0)));
      if (!marked) return { shown: plain, mark: float(0) };
      // On the lines: the line's own brightness, in foil, the sheen lifting it.
      const mark = standout(seen, behind);
      const own = fullHue(seen, behind);
      const lineFoil = foilOf(band.add(facet.mul(FACET_HUE[1]).mul(prism))).mul(lit.mul(0.5).add(1));
      const keep = min(luma(own).div(max(luma(lineFoil), 0.05)), LIFT);
      const printed = mix(lineFoil.mul(keep), own, OWN).mul(mix(SHEEN[0], SHEEN[1], sheen).add(core.mul(0.2)));
      // On a light palette a line is ink on foil: as dark as it was, in the rainbow's colour.
      const deep = spectrum(band.add(facet.mul(FACET_HUE[1]).mul(prism)));
      const inked = mix(own, deep.mul(luma(own).div(max(luma(deep), 0.05)).min(LIFT)), 0.7);
      const line = mix(printed, inked, light);
      return { shown: mix(plain, mix(behind, line, mark), smoothstep(0.02, 0.3, mark)), mark };
    };

    // Glints: a few cells hold a point of light that twinkles, more of them with the treble
    // and where the sheen catches the light; it lights the line it is on. `mark` is how far
    // the picture at `at` stands out from the ground.
    const glintAt = (at, read, mark) => {
      const g = at.mul(resolution).div(pixelRatio.mul(GLINT_CELL));
      const cell = floor(g);
      const centre = vec2(hash(cell.x, cell.y.add(0.5)), hash(cell.y, cell.x.add(0.7))).mul(0.6).add(0.2);
      const where = cell.add(centre).mul(pixelRatio.mul(GLINT_CELL)).div(resolution);
      const to = g.sub(cell).sub(centre).mul(GLINT_CELL);
      const { sheen } = foilAt(where);
      const chosen = step(hash(cell.x.add(0.3), cell.y), treble.mul(GLINTS).mul(sheen.add(0.25)).mul(calm.oneMinus()));
      const wave = sin(time.mul(TWINKLE * Math.PI * 2).mul(hash(cell.x.add(0.9), cell.y).add(0.5)).add(hash(cell.y.add(0.1), cell.x).mul(Math.PI * 2)));
      const twinkle = pow(max(wave, 0), 8);
      const lit = exp(dot(to, to).div(-SPARK * SPARK)).mul(smoothstep(0.1, 0.6, mark));
      const spot = exp(dot(to, to).mul(-1.5));
      const thin = (a, b) => exp(abs(a).mul(-2.2 / ARM)).mul(exp(b.mul(b).mul(-4)));
      const star = spot.add(thin(to.x, to.y).add(thin(to.y, to.x)).mul(0.55)).mul(smoothstep(0.15, 0.5, standout(read(where), ground(where))));
      return chosen.mul(twinkle).mul(max(lit, star)).mul(GLINT).mul(light.mul(-0.6).add(1));
    };

    const picture = (point) => colour.sample(point).rgb;
    const { shown, mark } = card(picture, uv, true);
    const output = handOn(vec4(shown.add(vec3(glintAt(uv, picture, mark))), 1), (at) => card(ground, at, false).shown);

    const beaten = onsetOf('beat');
    let push = 0;
    function frame({ dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      calm.value = still ? 1 : 0;
      const energy = s.energy?.value ?? 0;
      if (beaten(s) && !still) push = PUSH;
      // A beat's push is spent over a fraction of a second, so the bands glide on.
      const spend = push * (1 - Math.exp(-dt / 0.25));
      push -= spend;
      phase.value = (phase.value + dt * (DRIFT[0] + (DRIFT[1] - DRIFT[0]) * energy) + spend) % 1000;
    }

    return { output, frame };
  },
};

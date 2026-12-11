// The picture as a racing drone's analogue video feed: a wide lens bent at the edges, punchy
// colour, banking gently as the drone carves through the music, under its flight display
// (signal strength, battery volts sagging as the throttle opens with the loudness, the
// flight timer, a horizon line that tilts with the bank, a centre mark). The radio link
// weakens on hard hits: snow sparkles in, the colour flickers and drops out, lines tear,
// and on a drop the picture rolls away in static before it locks back.
import { Vector2, Vector4 } from 'three/webgpu';
import { abs, clamp, float, floor, fract, mat3, max, min, mix, mod, rand, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { barrelUV } from 'three/addons/tsl/display/CRT.js';
import { createLettering } from '../lib/filter-lettering.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { luma, onsetOf } from '../lib/filter-kit.js';

// Colour to the brightness and two colour-difference signals of analogue video, and back.
// Given plain numbers, `mat3` reads them a row at a time, as matrices are written.
const TO_YIQ = mat3(0.299, 0.587, 0.114, 0.596, -0.274, -0.322, 0.211, -0.523, 0.312);
const TO_RGB = mat3(1, 0.956, 0.621, 1, -0.272, -0.647, 1, -1.106, 1.703);

// The camera: its lens bulges this much, the picture is seen this much closer so its bank
// shows little past the edges, and its colour is pushed by SATURATION and CONTRAST (display
// values) as small cameras push theirs. An analogue signal's narrow bandwidth softens each
// line, its brightness over SOFT CSS pixels and its colour over COLOUR_SOFT; and each line
// arrives up to JITTER CSS pixels early or late.
const BARREL = 0.13;
const ZOOM = 1.08;
const SATURATION = 1.3;
const CONTRAST = 1.12;
const SOFT = 1.6;
const COLOUR_SOFT = 4;
const JITTER = 0.5;
// The corners darken by this much.
const VIGNETTE = 0.45;
// The bank, at most this many radians each way, following the music's sway as it plays and
// levelling out in silence, easing after it over SWAY_SECONDS; the throttle follows the
// loudness over THROTTLE_SECONDS and tips the nose down, so the horizon rises by up to CLIMB
// of the screen's height.
const BANK = 0.12;
const SWAY_SECONDS = 0.6;
const THROTTLE_SECONDS = 0.25;
const CLIMB = 0.07;
// The link, 1 strong and 0 lost. A hit may knock it down (with a chance of BREAKUP_CHANCE,
// at most once every KNOCK_GAP seconds), by up to KNOCK, the harder the hit the more, but
// never under KNOCK_FLOOR; it recovers over RECOVER seconds. A drop loses it altogether for
// LOSS_SECONDS, fading out over LOSS_FADE seconds so the static swells in rather than
// flashing. With less motion asked for, a drop only weakens it to STILL_FLOOR, over
// STILL_FADE seconds. While it is strong it wanders between WANDER and 1, as a drone's does
// in flight. No drop counts in the filter's first SETTLE seconds: one on the first beat
// after a silence is usually those.
const BREAKUP_CHANCE = 0.45;
const KNOCK = 0.75;
const KNOCK_FLOOR = 0.22;
const KNOCK_GAP = 0.5;
const RECOVER = 0.28;
const LOSS_SECONDS = 0.55;
const LOSS_FADE = 0.12;
const SETTLE = 6;
const STILL_FLOOR = 0.42;
const STILL_FADE = 0.4;
const WANDER = 0.86;
// The faults by link strength: snow from SNOW_FROM down, full at SNOW_FULL; the colour
// flickers below COLOUR_FROM and is gone at COLOUR_GONE; lines tear below TEAR_FROM; under
// HOLD the frame's hold is lost and it rolls, at up to ROLL_SPEED heights a second, until the
// link climbs back past LOCK and the frame snaps back into place. While the colour flickers
// it is thrown afresh FLICKER_RATE times a second, keeping all of it or only FLICKER_LEFT,
// and eases there over FLICKER_EASE seconds, so the screen's colour never flips faster; a
// weak link slips the colour's phase by up to SLIP radians, so the hues swing, thrown and
// eased the same way. With less motion asked for, none of the link's faults show: only the
// display's readouts tell of it.
const SNOW_FROM = 0.82;
const SNOW_FULL = 0.08;
const COLOUR_FROM = 0.64;
const COLOUR_GONE = 0.36;
const TEAR_FROM = 0.48;
// A torn line is pulled sideways by up to this share of the screen's width.
const TEAR_REACH = 0.05;
const HOLD = 0.26;
const LOCK = 0.38;
const ROLL_SPEED = 1.6;
const FLICKER_LEFT = 0.15;
const FLICKER_RATE = 10;
const FLICKER_EASE = 0.04;
const SLIP = 0.8;
// The feed's lines are LINE CSS pixels apart; it sends this many fields a second, and the
// noise changes with each. The blanking bar between frames, seen as the picture rolls, is
// this share of the height.
const LINE = 2;
const FIELDS = 60;
const BLANKING = 0.07;
// Even on a strong link: a faint grain of NOISE_FLOOR, a speckle of colour noise
// COLOUR_NOISE strong, and now and then a sparkle (this share of the snow's specks). As the
// link fails, up to SPECKS of the snow's specks are lit, and up to STREAKS of the lines are
// streaked with static. Only a link all but lost (snow past STATIC_FROM) turns to full
// static, dim on the whole (most of it dark, bright specks STATIC_PEAK at most) with the
// picture's ghost still showing through, STATIC_GHOST of it.
const NOISE_FLOOR = 0.03;
const COLOUR_NOISE = 0.05;
const SPARKLE = 0.0012;
const SPECKS = 0.28;
const STREAKS = 0.08;
const STATIC_FROM = 0.9;
const STATIC_PEAK = 0.7;
const STATIC_GHOST = 0.3;
// Each speck of snow runs this many CSS pixels along its line.
const SPECK_LENGTH = 6;

// The flight display, in CSS pixels: the horizon line's half length, its dashes and gaps,
// and its thickness; the sidebars' distance either side of the middle, their ticks' spacing
// and length; the centre mark's arms; and the dark edge round everything. On a narrow
// screen the sidebars come in to SIDEBAR_SHARE of its width either side, and the horizon
// to HORIZON_SHARE of the sidebars' distance.
const HORIZON = 170;
const DASH = 18;
const GAP = 8;
const HORIZON_GAP = 32;
const THICK = 4;
const SIDEBAR = 205;
const SIDEBAR_SHARE = 0.38;
const HORIZON_SHARE = 0.83;
const TICK_SPACING = 22;
const TICK = 10;
const ARM = 15;
const ARM_GAP = 5;
const OUTLINE = 1.5;
// The battery: four cells, full at 4.2 volts each and empty at 3.5, holding this many
// milliamp hours; it sags under load by this many volts an amp. The current is IDLE amps at
// rest and up to FULL_THROTTLE amps flat out. A fresh pack is fitted when it is empty.
const CELLS = 4;
const CAPACITY = 1500;
const SAG = 0.012;
const IDLE = 1.6;
const FULL_THROTTLE = 46;
// The display's readouts change this many times a second, and its warnings blink this
// many times a second (they hold steady with less motion asked for).
const READOUT_RATE = 8;
const BLINK = 2;

// Small icons in the display's own dots: an aerial, a battery and a stopwatch.
const ICONS = {
  '↑': ['#.#.#', '#.#.#', '.###.', '..#..', '..#..', '..#..', '..#..'],
  '▮': ['.###.', '#####', '#...#', '#...#', '#####', '#####', '#####'],
  '◷': ['..###..', '.#...#.', '#..#..#', '#..##.#', '#.....#', '.#...#.', '..###..'],
};

const two = (n) => String(n).padStart(2, '0');
const smooth = (from, to, x) => {
  const t = Math.min(Math.max((x - from) / (to - from), 0), 1);
  return t * t * (3 - 2 * t);
};

export default {
  name: 'fpv',
  build: (context) => {
    const { colour, uv: screen, resolution, pixelRatio } = context;
    const ground = groundOf(context);
    const osd = createLettering(context, {
      rssi: { columns: 4, rows: 1, at: [0.06, 0.07], align: [0, 0] },
      mode: { columns: 4, rows: 1, at: [0.5, 0.07], align: [0.5, 0], justify: 'centre' },
      volts: { columns: 6, rows: 1, at: [0.94, 0.07], align: [1, 0], justify: 'right' },
      warn: { columns: 11, rows: 1, at: [0.5, 0.67], align: [0.5, 0.5], justify: 'centre' },
      mah: { columns: 7, rows: 2, at: [0.06, 0.93], align: [0, 1] },
      name: { columns: 5, rows: 1, at: [0.5, 0.93], align: [0.5, 1], justify: 'centre' },
      timer: { columns: 7, rows: 1, at: [0.94, 0.93], align: [1, 1], justify: 'right' },
    }, { cap: 0.027, marks: ICONS, across: 22 });

    // Set each frame: the bank (as its cosine and sine) and how far the horizon has risen;
    // the faults: snow and the sparkles on a good link, how much colour is left, the colour's
    // phase slip (as its cosine and sine), tearing, how far each line may jitter (a share of
    // JITTER), and how far the picture has rolled.
    const bank = uniform(new Vector2(1, 0));
    const rise = uniform(0);
    const snow = uniform(0);
    const sparkle = uniform(SPARKLE);
    const chroma = uniform(1);
    const slip = uniform(new Vector2(1, 0));
    const tear = uniform(0);
    const jitter = uniform(1);
    const rolled = uniform(0);
    // The dice, thrown afresh each field, as small numbers (under 64) so the noise they seed
    // keeps its grain however long the page runs: the tear's pattern, and the noise's.
    const dice = uniform(new Vector4());

    const aspect = resolution.x.div(resolution.y);
    const square = vec2(aspect, 1);
    const css = pixelRatio.div(resolution);

    // Linear light to display values and back by a square root and a square: near enough the
    // screen's own curve for a small camera's rough colour, and cheaper.
    const shown = (rgb) => clamp(rgb, 0, 1).sqrt();
    const unshown = (rgb) => rgb.mul(rgb);

    // The camera, from a point of the feed's frame to the point of the picture it shows:
    // through the lens, turned with the bank, and folded back at the picture's edges, so a
    // corner the bank swings past the picture shows its edge again rather than nothing.
    const turn = (v) => vec2(v.x.mul(bank.x).sub(v.y.mul(bank.y)), v.x.mul(bank.y).add(v.y.mul(bank.x)));
    const look = (at) => turn(barrelUV(float(BARREL), at).sub(0.5).mul(square)).div(square).div(ZOOM).add(0.5);
    const fold = (p) => abs(fract(p.mul(0.5)).mul(2).sub(1)).oneMinus();
    // Smooth noise along the lines, from a seed: cheap, and ragged enough for a tear.
    const wavy = (x, seed) => mix(rand(vec2(floor(x), seed)), rand(vec2(floor(x).add(1), seed)), smoothstep(0, 1, fract(x))).sub(0.5).mul(2);
    // The feed of a picture read by `read(point)` at screen point `at`, in linear colour.
    // With `noisy`, the link's snow too.
    const feed = (read, at, noisy) => {
      const px = at.mul(resolution);
      const line = floor(px.y.div(pixelRatio.mul(LINE)));
      // Rolling: the receiver has lost the frame's start, so it shows the frame from a point
      // further on, wrapping round past a dark blanking bar.
      const cycle = mod(at.y.add(rolled.mul(1 + BLANKING)), 1 + BLANKING);
      const blank = step(1, cycle);
      const y = min(cycle, 1);
      // Tearing: lines pulled sideways, in ragged runs, worst at the top of the frame where
      // each line's timing is first lost.
      const ragged = wavy(line.mul(0.035), dice.x).mul(0.6).add(rand(vec2(line, dice.y)).sub(0.5).mul(0.3));
      const flag = float(1).sub(y).pow(4).mul(0.6);
      const wobble = rand(vec2(line, dice.z)).sub(0.5).mul(jitter.mul(2 * JITTER)).mul(css.x);
      const shift = tear.mul(ragged.add(flag)).mul(TEAR_REACH).add(wobble);
      const s = vec2(at.x.add(shift), y);
      // The camera, its brightness softened along the line and its colour more so. The taps
      // are so close that the lens bends them all alike, so they step from one point of it.
      const seen = look(s);
      const along = turn(vec2(css.x, 0).mul(square)).div(square).div(ZOOM);
      const tap = (dx) => read(fold(seen.add(along.mul(dx))));
      const [far0, near0, middle, near1, far1] = [-COLOUR_SOFT, -SOFT, 0, SOFT, COLOUR_SOFT].map(tap);
      const v = TO_YIQ.mul(shown(middle.mul(0.5).add(near0.add(near1).mul(0.25))));
      const wide = TO_YIQ.mul(shown(far0.add(near0).add(middle).add(near1).add(far1).mul(0.2)));
      // Punchy colour, then the link's toll on it: the chroma's phase slips (the hues swing)
      // and it fades to grey as the colour is lost. Fine colour noise speckles it all.
      const px2 = floor(px.div(pixelRatio.mul(2)));
      const fleck = rand(px2.add(vec2(dice.w, 3.1)));
      const speckle = vec2(fleck, fract(fleck.mul(17.31))).sub(0.5).mul(COLOUR_NOISE * 2);
      const bright = v.x.sub(0.5).mul(CONTRAST).add(0.5);
      const iq = vec2(wide.y, wide.z).mul(SATURATION).add(noisy ? speckle : vec2(0));
      const turned = vec2(iq.x.mul(slip.x).sub(iq.y.mul(slip.y)), iq.x.mul(slip.y).add(iq.y.mul(slip.x))).mul(chroma);
      let c = clamp(TO_RGB.mul(vec3(bright, turned)), 0, 1);
      // The corners darken through the small lens.
      const out = at.sub(0.5).mul(square).length().div(vec2(aspect.mul(0.5), 0.5).length());
      c = c.mul(float(1).sub(smoothstep(0.45, 1.05, out).mul(VIGNETTE)));
      if (noisy) {
        // Snow: short streaks of white and black along the lines, thickening to static as
        // the link fails, over a faint noise that never quite goes.
        const cell = vec2(floor(px.x.div(pixelRatio.mul(SPECK_LENGTH))), line);
        const spark = rand(cell.add(dice.zw));
        const tone = fract(spark.mul(31.7));
        const fine = rand(floor(px.div(pixelRatio.mul(1.5))).add(dice.wz)).sub(0.5);
        const density = max(snow.mul(SPECKS), sparkle);
        const speck = step(float(1).sub(density), spark);
        c = mix(c, vec3(step(0.45, tone).mul(0.95).add(0.03)), speck);
        // Whole lines streaked with static, ragged at their ends.
        const lot = rand(vec2(line, dice.z.add(17.3)));
        const streaked = step(float(1).sub(snow.mul(STREAKS)), lot);
        const reach = smoothstep(0.1, 0.3, fract(at.x.add(lot.mul(7.3))));
        c = mix(c, vec3(fine.add(0.5)), streaked.mul(reach).mul(0.8));
        const full = smoothstep(STATIC_FROM, 1, snow);
        const grain = fine.add(0.5);
        c = mix(c, vec3(grain.mul(grain).mul(STATIC_PEAK)), full.mul(1 - STATIC_GHOST));
        c = c.add(fine.mul(snow.mul(0.1).add(NOISE_FLOOR)));
      }
      c = mix(c, vec3(0.015), blank);
      return unshown(clamp(c, 0, 1));
    };

    // The flight display at screen point `at`: how much of it covers the point, and its
    // colour there (white with a dark edge), drawn straight on top of the feed.
    const display = (at) => {
      const px = at.mul(resolution);
      const unit = pixelRatio;
      const middle = resolution.mul(0.5);
      const edge = unit.mul(OUTLINE);
      // A bar's cover: 1 inside it, eased over a pixel at its edges, and its dark edge.
      const bar = (along, across, length, half) => {
        const d = max(abs(along).sub(length), abs(across).sub(half));
        return [float(1).sub(smoothstep(-0.5, 0.5, d)), float(1).sub(smoothstep(-0.5, 0.5, d.sub(edge)))];
      };
      let ink = float(0);
      let dark = float(0);
      const add = ([cover, outline]) => {
        ink = max(ink, cover);
        dark = max(dark, outline);
      };
      // The horizon: dashes along a line through the middle, tilted with the bank (turned
      // just as the camera's picture is, so it stays level with what the camera sees) and
      // risen with the throttle, with a gap round the centre mark.
      const centre = middle.sub(vec2(0, resolution.y.mul(rise)));
      const level = turn(px.sub(centre));
      const along = level.x;
      const across = level.y;
      const sidebar = min(unit.mul(SIDEBAR), resolution.x.mul(SIDEBAR_SHARE));
      const period = unit.mul(DASH + GAP);
      const dash = fract(along.div(period).add(0.5)).sub(0.5).mul(period);
      const onLine = step(unit.mul(HORIZON_GAP), abs(along)).mul(step(abs(along), min(unit.mul(HORIZON), sidebar.mul(HORIZON_SHARE))));
      const [lineInk, lineDark] = bar(dash, across, unit.mul(DASH / 2), unit.mul(THICK / 2));
      add([lineInk.mul(onLine), lineDark.mul(onLine)]);
      // The sidebars: a short column of five ticks either side, fixed, the middle one longer
      // and reaching inwards. Each point looks only at the tick nearest it.
      const fromMiddle = px.y.sub(middle.y).div(unit.mul(TICK_SPACING));
      const k = clamp(floor(fromMiddle.add(0.5)), -2, 2);
      const y = fromMiddle.sub(k).mul(unit.mul(TICK_SPACING));
      const isMiddle = step(abs(k), 0.5);
      for (const sideways of [-1, 1]) {
        const x = px.x.sub(middle.x.add(sidebar.mul(sideways))).add(isMiddle.mul(unit.mul((TICK / 2) * sideways)));
        add(bar(x, y, unit.mul(mix(TICK / 2, TICK, isMiddle)), unit.mul(THICK / 2)));
      }
      // The centre mark: two arms and a stub upwards, round a small gap.
      const c = px.sub(middle);
      add(bar(abs(c.x).sub(unit.mul(ARM_GAP + ARM / 2)), c.y, unit.mul(ARM / 2), unit.mul(THICK / 2)));
      add(bar(c.x, c.y.add(unit.mul(ARM_GAP + ARM / 4)), unit.mul(THICK / 2), unit.mul(ARM / 4)));
      // The lettering, over the lines and marks.
      const letters = osd.at(at);
      return { cover: max(dark, letters.a), shade: mix(ink.mul(0.93), luma(letters.rgb), letters.a) };
    };

    const { cover, shade } = display(screen);
    const picture = mix(feed((p) => colour.sample(p).rgb, screen, true), unshown(vec3(shade)), cover);
    const output = handOn(vec4(picture, 1), (at) => feed(ground, at, false));

    // The link and the flight.
    const hit = onsetOf('hit');
    const dropped = onsetOf('drop');
    let link = 1;
    let lostFor = 0;
    let age = 0;
    let sinceKnock = Infinity;
    let holding = true;
    let roll = 0;
    let throttle = 0;
    let sway = 0;
    let used = 0;
    let flown = 0;
    let since = Infinity;
    let weakest = 1;
    let fieldNo = -1;
    let flickerFor = 0;
    let keep = 1;
    let slipGoal = 0;
    let slipNow = 0;
    let written = '';

    function frame({ dt, seconds, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      const loud = s.level?.value ?? 0;
      throttle += (loud - throttle) * (1 - Math.exp(-dt / THROTTLE_SECONDS));

      // The bank follows a slow sway that runs with the music's clock, as wide as the music
      // is loud, and levels out in silence.
      const clock = s.clock?.value ?? 0;
      const goal = still ? 0 : (Math.sin(clock * 0.37) * 0.7 + Math.sin(clock * 0.91 + 1.3) * 0.3) * BANK * Math.min(1, throttle * 1.4);
      sway += (goal - sway) * (1 - Math.exp(-dt / SWAY_SECONDS));
      bank.value.set(Math.cos(sway), Math.sin(sway));
      rise.value = still ? CLIMB * 0.5 : CLIMB * (0.3 + 0.7 * throttle);

      // The link: knocked by hard hits, lost on a drop, recovering, wandering a little.
      sinceKnock += dt;
      if (hit(s) && sinceKnock >= KNOCK_GAP && Math.random() < BREAKUP_CHANCE) {
        sinceKnock = 0;
        // A firing lifts the signal to between 0.6 and 1, by how hard it hit.
        const hard = Math.min(Math.max(((s.hit?.value ?? 0.6) - 0.6) / 0.4, 0), 1);
        const knocked = link - KNOCK * (0.35 + 0.65 * hard) * (still ? 0.5 : 1);
        link = Math.min(link, Math.max(knocked, still ? STILL_FLOOR : KNOCK_FLOOR));
      }
      age += dt;
      if (dropped(s) && age >= SETTLE) lostFor = LOSS_SECONDS;
      if (lostFor > 0) {
        lostFor -= dt;
        const bottom = still ? STILL_FLOOR : 0;
        link = Math.min(link, bottom + (link - bottom) * Math.exp(-dt / (still ? STILL_FADE : LOSS_FADE)));
      } else {
        const wander = WANDER + (1 - WANDER) * (0.5 + 0.5 * Math.sin(seconds * 0.41) * Math.sin(seconds * 0.17 + 2));
        link += (wander - link) * (1 - Math.exp(-dt / RECOVER));
      }
      link = Math.min(Math.max(link, 0), 1);

      // The link's faults, none of them with less motion asked for.
      snow.value = still ? 0 : smooth(SNOW_FROM, SNOW_FULL, link);
      sparkle.value = still ? 0 : SPARKLE;
      jitter.value = still ? 0 : 1;
      tear.value = still ? 0 : smooth(TEAR_FROM, 0.12, link);
      // The colour: all of it on a good link, none on a bad one, and between, a flicker
      // thrown a few times a second and eased, as is the slip of its phase.
      const left = smooth(COLOUR_GONE, COLOUR_FROM, link);
      flickerFor -= dt;
      if (flickerFor <= 0) {
        flickerFor = 1 / FLICKER_RATE;
        keep = Math.random() < left ? 1 : FLICKER_LEFT;
        slipGoal = (Math.random() * 2 - 1) * SLIP * smooth(COLOUR_FROM + 0.15, COLOUR_GONE, link);
      }
      const colourGoal = still || left >= 1 ? 1 : left <= 0 ? 0 : keep;
      const ease = 1 - Math.exp(-dt / FLICKER_EASE);
      chroma.value += (colourGoal - chroma.value) * ease;
      slipNow += ((still ? 0 : slipGoal) - slipNow) * ease;
      slip.value.set(Math.cos(slipNow), Math.sin(slipNow));
      // Fresh dice each field.
      const nowField = Math.floor(seconds * FIELDS);
      if (nowField !== fieldNo) {
        fieldNo = nowField;
        dice.value.set(Math.random() * 64, Math.random() * 64, Math.random() * 64, Math.random() * 64);
      }
      // The frame's hold: lost under HOLD, the picture rolling; caught again past LOCK.
      if (link < HOLD) holding = false;
      else if (link > LOCK) holding = true;
      if (still || holding) roll = 0;
      else roll = (roll + dt * ROLL_SPEED * (1 - link / HOLD + 0.35)) % 1;
      rolled.value = roll;

      // The flight's numbers: current with the throttle, the pack draining and sagging.
      const amps = IDLE + (FULL_THROTTLE - IDLE) * throttle ** 1.6;
      used += (amps * dt * 1000) / 3600;
      flown += dt;
      if (used >= CAPACITY) {
        used = 0;
        flown = 0;
      }
      const cell = 4.2 - 0.7 * (used / CAPACITY);
      const volts = CELLS * cell - amps * SAG * CELLS;
      // The readout shows the weakest the link has been since it last changed.
      weakest = Math.min(weakest, link);
      since += dt;
      if (since < 1 / READOUT_RATE) return;
      since = 0;
      const rssi = Math.round(Math.min(99, weakest * 99 + (Math.random() - 0.5) * 3 * (1 - weakest)));
      const warning = weakest < 0.45 ? 'RSSI LOW' : used > CAPACITY * 0.8 ? 'LOW BATTERY' : '';
      weakest = link;
      const blinkOn = still || Math.floor(seconds * BLINK * 2) % 2 === 0;
      const lines = [
        ['↑', `${two(Math.max(rssi, 0))}`],
        `${volts.toFixed(1)}V`,
        `${Math.round(used)}MAH`,
        `${amps.toFixed(1)}A`,
        `◷${two(Math.floor(flown / 60))}:${two(Math.floor(flown) % 60)}`,
        warning && blinkOn ? warning : '',
      ];
      const key = JSON.stringify(lines);
      if (key === written) return;
      written = key;
      osd.clear();
      osd.write('rssi', 0, lines[0].join(''));
      osd.write('mode', 0, 'ACRO');
      osd.write('volts', 0, `▮${lines[1]}`);
      osd.write('mah', 0, lines[3]);
      osd.write('mah', 1, lines[2]);
      osd.write('name', 0, 'PULSR');
      osd.write('timer', 0, lines[4]);
      if (lines[5]) osd.write('warn', 0, lines[5]);
      osd.update();
    }

    return { output, frame, dispose: osd.dispose };
  },
};

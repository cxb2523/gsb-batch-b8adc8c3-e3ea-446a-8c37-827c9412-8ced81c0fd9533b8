// A home video playing back on an old recorder: soft colour bleeding sideways past sharper
// brightness, washed colours over lifted blacks, faint scanlines and the head-switching
// flicker along the bottom, under the recorder's own lettering (PLAY, the tape counter, the
// tape speed) and the camcorder's date stamp. A drop winds the tape on or back for a moment,
// bars of noise streaking through the picture; a beat knocks the tracking.
//
// The tape's state (see lib/vhs-tape.js) is the one thing the picture and the lettering
// both read: the bars travel while the lettering says FF or REW, the counter counts the way
// the lettering points, and a paused picture holds the tape, its counter and its noise
// together. (The tape's noise only moves while it runs: `frameNo` comes from the tape's own
// clock, not the page's, so a held picture's noise holds still with it.) The tape's rows and
// the band of bad tracking are measured afresh when the screen's size or density changes;
// the corners' lettering lays itself out again by itself (see lib/filter-osd.js).
import { abs, clamp, cos, float, floor, fract, mat3, max, mix, mx_noise_float, rand, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { createCorners } from '../lib/filter-osd.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { onsetOf, toDisplay, toLinear } from '../lib/filter-kit.js';
import { bandCentre, createTape, tapeLines } from '../lib/vhs-tape.js';

// Colour to the brightness and two colour-difference signals of analogue video, and back.
// Given plain numbers, `mat3` reads them a row at a time, as matrices are written.
const TO_YIQ = mat3(0.299, 0.587, 0.114, 0.596, -0.274, -0.322, 0.211, -0.523, 0.312);
const TO_RGB = mat3(1, 0.956, 0.621, 1, -0.272, -0.647, 1, -1.106, 1.703);

// The share of the screen's height at the bottom where the heads switch, how many bars of
// noise run through the picture on a wind, and how tall the band of bad tracking is as a
// share of the picture.
const HEAD = 0.02;
const BARS = 3;
const BAND = 0.022;

// Colour is carried at a fraction of the brightness's sharpness: it is averaged over
// CHROMA_TAPS taps spread across CHROMA_SPAN CSS pixels, and arrives CHROMA_LAG pixels late,
// so it trails to the right of what it colours. How much colour survives the tape, and how
// far blacks are lifted (display values).
const CHROMA_TAPS = 8;
const CHROMA_SPAN = 16;
const CHROMA_LAG = 3;
const CHROMA_GAIN = 1.7;
const LIFT = 0.055;

export default {
  name: 'vhs',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio } = context;
    const osd = createCorners(context, { columns: 12, rows: 2 });

    // The tape's state, as uniforms the picture reads, and as plain numbers the frame's
    // code follows: where the counter stands, how strongly a wind shows, which way.
    const nudge = uniform(0);
    const bandAt = uniform(0.6);
    const seek = uniform(0);
    const way = uniform(1);
    const seekClock = uniform(0);
    // The tape's faults change once a video frame, 30 times a second, and only while the
    // tape runs: the frame's number holds while the picture is held, so a paused tape's
    // noise is paused too.
    const frameNo = uniform(0);
    // The picture's tape rows in all, worked out afresh when the screen's size or density
    // changes (see `fit`); screen point `at.y` times this is the tape line it falls on.
    const rows = uniform(360);

    const css = pixelRatio.div(resolution.x);
    // The camcorder wrote its stamp into the picture, so it plays back from the tape too.
    const stampInk = vec3(1, 0.74, 0.3);
    const recorded = (read) => (p) => {
      const stamp = osd.at(p);
      const lettered = step(0.5, p.y).mul(stamp.a);
      return mix(toDisplay(read(p)), mix(vec3(0.02), stampInk, stamp.r), lettered);
    };

    // The tape playing a picture read by `read(point)` (display values), at screen point
    // `at`; with `lettering`, the recorder's own lettering on top.
    const play = (read, at, lettering) => {
      const line = floor(at.y.mul(rows));
      // The time base wanders a little, line to line, and the tape's faults only change
      // while the tape runs (see `frameNo`).
      const wobble = mx_noise_float(vec2(line.mul(0.045), frameNo)).mul(0.45);
      // A beat tears a few lines around the band sideways for a moment.
      const band = float(1).sub(smoothstep(0.004, BAND, abs(at.y.sub(bandAt)))).mul(nudge);
      const tear = band.mul(rand(vec2(line, frameNo)).sub(0.3)).mul(14);
      // Where the heads switch, the bottom few lines are bent sideways, and the point
      // where they start jitters from frame to frame.
      const headTop = float(1 - HEAD).sub(rand(vec2(frameNo, 3.7)).mul(0.005));
      const foot = step(headTop, at.y);
      const bend = foot.mul(clamp(at.y.sub(headTop).div(HEAD), 0, 1).mul(16).add(6).add(rand(vec2(line, frameNo.add(11))).mul(5)));
      // Seeking, bars of noise travel through the picture, slanted a little, their edges
      // ragged; the lines in them are torn far sideways.
      const travel = seekClock.mul(way).mul(1.6);
      const phase = fract(at.y.mul(BARS).add(at.x.sub(0.5).mul(0.12)).sub(travel));
      const ragged = rand(vec2(line, frameNo.add(5))).mul(0.05);
      const bar = float(1).sub(smoothstep(0.05, 0.1, abs(phase.sub(0.5)).add(ragged))).mul(seek);
      const rip = bar.mul(rand(vec2(line, frameNo.add(17))).sub(0.5)).mul(70).add(seek.mul(mx_noise_float(vec2(line.mul(0.02), seekClock.mul(9))).mul(5)));
      const s = vec2(at.x.add(wobble.add(tear).sub(bend).add(rip).mul(css)), at.y);

      // Brightness: softened a little, then sharpened round its edges as a recorder's
      // picture control does, which leaves a faint ring beside every line.
      const lumaAt = (dx) => TO_YIQ.mul(read(s.add(vec2(css.mul(dx), 0)))).x;
      const soft = lumaAt(0).mul(0.5).add(lumaAt(-1).add(lumaAt(1)).mul(0.25));
      const wide = lumaAt(-3).add(lumaAt(3)).mul(0.5);
      let y = soft.add(soft.sub(wide).mul(0.35));
      // Colour: averaged wide and late.
      let iq = vec2(0);
      for (let k = 0; k < CHROMA_TAPS; k++) {
        const dx = -CHROMA_LAG + ((k + 0.5) / CHROMA_TAPS - 0.5) * CHROMA_SPAN;
        iq = iq.add(TO_YIQ.mul(read(s.add(vec2(css.mul(dx), 0)))).yz);
      }
      iq = iq.mul(CHROMA_GAIN / CHROMA_TAPS);

      // Tape noise: a fine grain in the brightness and slow blotches of colour along the
      // lines, both most visible in the dark.
      const grain = rand(vec2(floor(at.x.mul(resolution.x).div(pixelRatio.mul(1.5))), line.add(frameNo.mul(613)))).sub(0.5).mul(0.035);
      const blotch = vec2(mx_noise_float(vec3(at.x.mul(resolution.x).div(pixelRatio.mul(22)), line.mul(0.35), frameNo.mul(0.71))), mx_noise_float(vec3(at.x.mul(resolution.x).div(pixelRatio.mul(22)), line.mul(0.35), frameNo.mul(0.71).add(40)))).mul(0.03);
      y = y.add(grain);
      iq = iq.add(blotch);

      // The head-switching lines and the seek's bars are snow: streaks of white along each
      // line, with no colour left in them.
      const streak = rand(vec2(floor(at.x.mul(resolution.x).div(pixelRatio.mul(4))), line.add(frameNo.mul(97))));
      const snow = step(0.55, streak).mul(0.75).add(streak.mul(0.2));
      const noisy = max(bar.mul(0.8), foot.mul(0.16)).add(band.mul(0.18));
      y = mix(y, snow, noisy);
      iq = iq.mul(float(1).sub(max(bar, foot.mul(0.6))));

      // Washed out, with the blacks lifted, as a tape plays back.
      y = y.mul(1 - LIFT).add(LIFT);
      let c = clamp(TO_RGB.mul(vec3(y, iq)), 0, 1);
      if (lettering) {
        const ink = osd.at(at);
        // The recorder's own lettering is white, in the top corners; the camcorder's stamp
        // in the bottom corner is written in its ink by `recorded` as the picture is read.
        c = mix(c, ink.rgb, ink.a.mul(step(at.y, 0.5)));
      }
      // Faint scanlines: each tape line darkest at its edges.
      const across = fract(at.y.mul(rows));
      c = c.mul(float(0.955).add(cos(across.mul(Math.PI * 2)).mul(0.045)));
      return toLinear(c);
    };

    const ground = groundOf(context);
    const output = handOn(vec4(play(recorded((p) => colour.sample(p).rgb), uv, true), 1), (at) => play(recorded(ground), at, false));

    const tape = createTape();
    // Where on the picture the band of bad tracking sits, as a share of the tape's rows
    // (kept as a spot, not a height, so a resize puts it back on a tape line).
    let bandSpot = 0.6;
    let laidSize = '';
    let shown = '';
    const beaten = onsetOf('beat');
    const dropped = onsetOf('drop');

    // Works the tape's rows and the band's place out again when the screen's size or
    // density has changed. Returns whether it changed. (The corners' own layout follows the
    // screen's size by itself, see lib/filter-osd.js.)
    function fit() {
      const ratio = Math.max(1, pixelRatio.value);
      const w = Math.max(1, resolution.value.x);
      const h = Math.max(1, resolution.value.y);
      const size = `${Math.round(w)}x${Math.round(h)}@${ratio}`;
      const moved = size !== laidSize;
      laidSize = size;
      if (moved) {
        const count = tapeLines({ height: h, ratio });
        rows.value = count;
        bandAt.value = bandCentre(bandSpot, count);
      }
      return moved;
    }

    function frame({ seconds, dt, shared, held = false }) {
      const signals = shared.signals;
      // The picture is held when it is paused (on silence, if asked to) or when less motion
      // is asked for; the tape is held with it, so its counter, its noise and its bars all
      // stand still together rather than only some of them.
      const still = held || (shared.still?.value ?? 0) > 0.5;
      fit();
      // A beat knocks the tracking to somewhere new on the tape.
      if (beaten(signals) && !still) {
        nudge.value = 1;
        bandSpot = 0.12 + Math.random() * 0.72;
        bandAt.value = bandCentre(bandSpot, rows.value);
      }
      nudge.value *= Math.exp(-dt / 0.2);

      // A drop winds the tape on or back; the tape itself keeps its direction, its counter
      // and its clock together, so the lettering and the bars cannot fall out of step.
      if (dropped(signals)) tape.drop(still);
      const state = tape.tick({ seconds, dt, still });
      seek.value = state.seek;
      way.value = state.way;
      seekClock.value = state.seekClock;
      // The tape's faults move on a video frame's beat, and hold while the tape is held.
      frameNo.value = Math.floor(state.clock * 30);

      const lines = tape.lines();
      const key = tape.signature();
      if (key === shown) return;
      shown = key;
      osd.clear();
      osd.write('tl', 0, lines[0]);
      osd.write('tr', 0, lines[1]);
      osd.write('tr', 1, 'SP');
      osd.write('br', 0, lines[2]);
      osd.write('br', 1, lines[3]);
      osd.update();
    }

    return { output, frame, dispose: osd.dispose };
  },
};

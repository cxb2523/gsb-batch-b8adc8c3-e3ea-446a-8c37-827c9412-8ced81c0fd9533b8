// A round radar tube in green phosphor, filling the screen's height in a slim dark bezel.
// A sweep arm turns with the music's clock as a wave of brightness round a picture that is
// always whole: brightest and whitest just behind the arm, fading to a dim floor by the time
// it comes round again. Rings, cross hairs and ticks are etched on the glass; the arm surges
// on each beat, and a beat brightens the trace.
import { abs, atan, clamp, exp, float, floor, fract, max, min, mix, mod, rand, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { gaussianBlur } from 'three/addons/tsl/display/GaussianBlurNode.js';
import { feedback } from '../lib/filter-feedback.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { signal, standoutOf } from '../lib/filter-kit.js';

// The tube's radius as a share of the screen's height, as large as leaves room for the
// bezel; and the share of the picture's width that fits across it. The picture is shrunk
// about the middle to fit that much, but never enlarged, nor shrunk below LEAST.
const TUBE = 0.465;
const ACROSS = 0.8;
const LEAST = 0.55;
// The sweep: clock seconds for one turn of the arm; the share of a turn a second it never
// turns slower than, as in silence; and the seconds over which each beat's nudge to the
// clock is taken up, so the arm surges rather than jumps.
const TURN = 2;
const IDLE = 0.08;
const SURGE = 0.15;
// With less motion asked for, the arm turns at this share of its pace, and evenly.
const STILL_PACE = 0.5;
// The phosphor: the seconds the light the arm leaves takes to fall to about a third (at
// least PERSIST, and LINGER of the time a turn is taking, so a slow sweep still lights most
// of a turn, up to LONGEST), and the share of full brightness the picture keeps however long
// ago the arm passed.
const PERSIST = 0.8;
const LINGER = 0.4;
const LONGEST = 5;
const FLOOR = 0.25;
// How much brighter a beat makes the trace just behind the arm, and how hard the trace is
// driven: higher saturates fainter marks towards full brightness.
const BEAT_TRACE = 0.8;
const TRACE_GAIN = 2;
// Phosphor colours (linear): the fresh glow just behind the arm, the trace, and its fading
// afterglow.
const FRESH = [0.35, 1, 0.45];
const GREEN = [0.12, 0.95, 0.3];
const AFTER = [0.05, 0.42, 0.12];
// The arm itself: its width (CSS pixels) and strength, and the fan of light behind it, as
// a share of a turn and its strength.
const ARM_WIDTH = 1.5;
const ARM = 0.9;
const FAN = 0.05;
const FAN_GLOW = 0.03;
// The trace's glow round bright returns, and the grain of the tube's noise floor.
const GLOW = 0.5;
const GRAIN = 0.015;
// The glass: unlit phosphor (linear), the graticule's colour and line width (CSS pixels),
// its range rings as shares of the radius, its ticks (every TICK of the radius along the
// cross hairs, every BEARING degrees round the rim) and their lengths (CSS pixels).
const GLASS = [0.004, 0.012, 0.007];
const GRATICULE = [0.05, 0.16, 0.08];
const LINE = 1;
const RINGS = [0.25, 0.5, 0.75];
const TICK = 0.05;
const TICK_LENGTH = [3, 6];
const BEARING = 5;
const BEARING_LENGTH = [4, 9];
// The surround: the bezel ring round the tube (a share of the screen's height) and the
// panel (linear colours); and a soft glare on the glass, its strength, and its place and
// size in screen heights from the middle.
const BEZEL = 0.022;
// The narrowest screen (width over height) the tube and its bezel fit across, with a little
// panel either side; on a narrower one they are drawn smaller.
const NARROWEST = 2 * (TUBE + BEZEL) + 0.03;
const RING_COLOUR = [0.012, 0.013, 0.012];
const PANEL = [0.006, 0.0065, 0.006];
const GLARE = 0.02;
const GLARE_AT = [-0.16, -0.2];
const GLARE_SIZE = [0.2, 0.12];
// The clock signal wraps round after this many seconds.
const CLOCK_WRAP = 3600;

export default {
  name: 'scope',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops, time, signals } = context;
    const standout = standoutOf(background, stops);
    const ground = groundOf(context);
    // The beat, held at nothing while less motion is asked for.
    const calm = uniform(0);
    const beat = signal(signals, 'beat').mul(calm.oneMinus());

    // Set each frame: the arm's angle (radians, clockwise from three o'clock) and how far it
    // swept since the last frame; how much of the noise floor's light is left after this
    // frame, and how fast the arm's light falls off behind it (per radian); and the picture's
    // size in the tube.
    const angle = uniform(0);
    const swept = uniform(0);
    const fade = uniform(0.98);
    const decay = uniform(0.4);
    const fit = uniform(0.75);

    const aspect = resolution.x.div(resolution.y);
    // The tube is sized in screen heights; on a screen too narrow for the tube and its bezel,
    // everything is drawn smaller by `shrink` so the whole of them fits across it.
    const shrink = min(1, aspect.div(NARROWEST));
    // A screen point in tube units from the middle (screen heights on a wide screen, y down),
    // and its distance and bearing from the middle; `behind` is how far (radians) the arm
    // has gone past it.
    const polar = (at) => {
      const p = at.sub(0.5).mul(vec2(aspect, 1)).div(shrink);
      const r = p.length();
      const bearing = atan(p.y, p.x);
      const behind = mod(angle.sub(bearing), Math.PI * 2);
      return { p, r, bearing, behind };
    };
    // A CSS pixel in tube units.
    const css = pixelRatio.div(resolution.y).div(shrink);

    // How strongly the picture's marks stand out at screen point `at`, the picture shrunk
    // to fit the tube. A shrunk picture's lines are finer than a pixel, so one read a pixel
    // would break them into crawling dashes: the strongest of four reads, `reach` either way
    // in the picture, is kept. What is behind the ridge changes slowly, so one read of it
    // serves all four.
    const markAt = (at, reach) => {
      const from = at.sub(0.5).div(fit).add(0.5);
      const onPicture = step(0, from.x).mul(step(from.x, 1)).mul(step(0, from.y)).mul(step(from.y, 1));
      const behind = ground(from);
      let most = float(0);
      for (const [x, y] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) most = max(most, standout(colour.sample(from.add(reach.mul(vec2(x, y)))).rgb, behind));
      return most.mul(onPicture);
    };
    // Half a screen pixel, and half a pixel of the half-size memory, in the picture.
    const halfPixel = vec2(0.5).div(fit.mul(resolution));
    const halfTexel = vec2(1).div(fit.mul(resolution));

    // The phosphor's memory, at half size since it is soft: in red, the live marks, for the
    // glow round bright returns; in green, the tube's noise floor, laid afresh where the arm
    // passes and fading with the rest of its light.
    const memory = feedback(({ previous, uv: at, fresh }) => {
      const { r, behind } = polar(at);
      const inTube = step(r, TUBE);
      const noise = rand(floor(at.mul(resolution).div(pixelRatio.mul(2))).add(fract(time.mul(7.13)).mul(311))).mul(GRAIN).mul(inTube);
      const passed = step(behind, swept.add(1e-4));
      const kept = previous.sample(at).g.mul(fade).mul(fresh.oneMinus());
      return vec4(markAt(at, halfTexel).mul(inTube), mix(kept, noise, passed), 0, 1);
    }, { scale: 0.5 });
    const glow = gaussianBlur(memory.getTextureNode(), vec2(1, 1), 3, { resolutionScale: 0.5 });

    // An antialiased line `d` CSS pixels from its middle, `w` wide.
    const lineOf = (d, w) => float(1).sub(smoothstep(w * 0.5 - 0.5, w * 0.5 + 0.5, d));

    // The tube with nothing on it, and its surround: the glass, the graticule etched on it,
    // the bezel round it and the panel.
    const unlit = (at, where = polar(at)) => {
      const { p, r, bearing } = where;
      const inTube = float(1).sub(smoothstep(float(TUBE).sub(css.mul(0.5)), float(TUBE).add(css.mul(0.5)), r));
      const toCss = (heights) => heights.div(css);
      // Range rings, the rim, and the cross hairs.
      let etched = float(0);
      for (const ring of RINGS) etched = max(etched, lineOf(toCss(abs(r.sub(TUBE * ring))), LINE));
      etched = max(etched, lineOf(toCss(abs(r.sub(TUBE - 0.002))), LINE * 1.5));
      etched = max(etched, max(lineOf(toCss(abs(p.x)), LINE), lineOf(toCss(abs(p.y)), LINE)));
      // Range ticks across the cross hairs, longer every fifth.
      const tickAt = (along, across) => {
        const step1 = TUBE * TICK;
        const k = floor(abs(along).div(step1).add(0.5));
        const fromTick = toCss(abs(abs(along).sub(k.mul(step1))));
        const long = step(mod(k, 5), 0.5);
        const reach = mix(TICK_LENGTH[0], TICK_LENGTH[1], long);
        return lineOf(fromTick, LINE).mul(step(toCss(abs(across)), reach));
      };
      etched = max(etched, max(tickAt(p.x, p.y), tickAt(p.y, p.x)));
      // Bearing ticks round the rim, longer every thirty degrees.
      const degrees = mod(bearing.mul(180 / Math.PI).add(360), 360);
      const n = floor(degrees.div(BEARING).add(0.5));
      const offRim = toCss(abs(degrees.sub(n.mul(BEARING))).mul(Math.PI / 180).mul(r));
      const longBearing = step(mod(n, 30 / BEARING), 0.5);
      const bearingReach = mix(BEARING_LENGTH[0], BEARING_LENGTH[1], longBearing);
      const inRim = step(toCss(float(TUBE).sub(r)), bearingReach).mul(step(r, TUBE));
      etched = max(etched, lineOf(offRim, LINE).mul(inRim));
      const glareAt = p.sub(vec2(...GLARE_AT)).div(vec2(...GLARE_SIZE));
      const glare = exp(glareAt.dot(glareAt).negate()).mul(GLARE);
      const dim = float(1).sub(smoothstep(TUBE * 0.6, TUBE, r).mul(0.35));
      const glass = vec3(...GLASS).mul(dim).add(vec3(...GRATICULE).mul(etched)).add(glare).mul(smoothstep(0, 0.012, float(TUBE).sub(r)).mul(0.5).add(0.5));
      // The bezel: a dark ring round the tube, its inner edge lit from above and in shadow
      // below, as a lamp over the panel would leave it.
      const out = r.sub(TUBE);
      const onBezel = step(0, out).mul(float(1).sub(smoothstep(float(BEZEL).sub(css.mul(0.5)), float(BEZEL).add(css.mul(0.5)), out)));
      const lamp = smoothstep(0.5, -0.6, p.y.div(r.max(1e-4)));
      const lip = exp(max(out, 0).div(-0.005)).mul(lamp.mul(1.6).sub(0.3));
      const outer = exp(max(float(BEZEL).sub(out), 0).div(-0.003)).mul(lamp.mul(0.8).add(0.2));
      // Rounded across its width: brightest along its crown.
      const crown = clamp(out.div(BEZEL), 0, 1).mul(Math.PI).sin().mul(lamp.mul(0.6).add(0.3));
      const bezel = vec3(...RING_COLOUR).mul(float(1).add(lip.mul(1.5)).add(outer).add(crown));
      const grain = rand(floor(at.mul(resolution).div(pixelRatio))).sub(0.5).mul(0.003);
      const panel = vec3(...PANEL).mul(float(1).sub(p.y.mul(0.4))).add(grain);
      return mix(mix(panel, bezel, onBezel), glass, inTube);
    };

    // The live picture in the phosphor's colours, lit by the wave the arm drives round:
    // brightest and whitest just behind it, then green, falling to a dim floor ahead of it;
    // with a soft glow round bright returns, the tube's noise, the arm and its fan of light.
    const here = polar(uv);
    const { r, behind } = here;
    const inTube = float(1).sub(smoothstep(float(TUBE).sub(css.mul(0.5)), float(TUBE).add(css.mul(0.5)), r));
    const since = exp(behind.mul(decay).negate());
    const wave = mix(FLOOR, 1, since);
    // A line only partly caught still shows near its full strength.
    const live = float(1).sub(exp(markAt(uv, halfPixel).mul(-TRACE_GAIN)));
    const haze = glow.getTextureNode().sample(uv).r;
    const noise = memory.getTextureNode().sample(uv).g;
    const trace = live.mul(beat.mul(BEAT_TRACE).mul(since).add(1)).add(haze.mul(GLOW)).mul(wave).add(noise);
    const age = clamp(behind.div(Math.PI * 2), 0, 1);
    const tint = mix(mix(vec3(...FRESH), vec3(...GREEN), smoothstep(0, 0.08, age)), vec3(...AFTER), smoothstep(0.1, 0.9, age));
    const armLine = lineOf(min(behind, float(Math.PI * 2).sub(behind)).mul(r).div(css), ARM_WIDTH).mul(step(r, TUBE));
    const fan = exp(behind.div(-FAN * Math.PI * 2)).mul(FAN_GLOW);
    const lit = tint.mul(trace).add(vec3(...FRESH).mul(armLine.mul(ARM).add(fan)).mul(beat.mul(0.4).add(1)));
    const output = handOn(vec4(unlit(uv, here).add(lit.mul(inTube)), 1), (at) => unlit(at));

    let lastClock = null;
    let owed = 0;
    let turning = IDLE;
    function frame({ dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      calm.value = still ? 1 : 0;
      // The clock's time since the last frame, allowing for its wrapping round.
      const clock = s.clock?.value ?? 0;
      let gained = lastClock === null ? 0 : clock - lastClock;
      if (gained < 0) gained += CLOCK_WRAP;
      lastClock = clock;
      // At most a turn is owed, so a stalled page does not send the arm spinning.
      owed = Math.min(owed + gained, TURN);
      // A beat's nudge is taken up over a moment; with less motion asked for, more slowly.
      const taken = owed * (1 - Math.exp(-dt / (still ? SURGE * 4 : SURGE)));
      owed -= taken;
      // The arm never turns slower than its idle pace, so in silence the picture still
      // comes round.
      const turn = Math.max(taken / TURN, dt * IDLE) * (still ? STILL_PACE : 1);
      swept.value = Math.min(turn * Math.PI * 2, Math.PI * 2);
      angle.value = (angle.value + swept.value) % (Math.PI * 2);
      // How long a turn is taking, eased over a few seconds, sets how long the trace lasts.
      const pace = dt > 0 ? turn / dt : 0;
      turning += (pace - turning) * (1 - Math.exp(-dt / 2));
      const lasts = Math.min(Math.max(LINGER / Math.max(turning, 1e-3), PERSIST), LONGEST);
      fade.value = Math.exp(-dt / lasts);
      // Behind the arm, a bearing it passed `behind` radians ago was passed that over its
      // pace seconds ago.
      decay.value = 1 / (Math.PI * 2 * Math.max(turning, 1e-3) * lasts);
      const aspectNow = resolution.value.x / Math.max(1, resolution.value.y);
      const shrinkNow = Math.min(1, aspectNow / NARROWEST);
      fit.value = Math.min(1, Math.max(LEAST, (2 * TUBE * shrinkNow) / (ACROSS * aspectNow)));
    }

    return {
      output,
      frame,
      dispose: () => {
        memory.dispose();
        glow.dispose();
      },
    };
  },
};

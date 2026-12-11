// The picture as a slit-scan camera sees it: a bright upright bar sweeps across the screen,
// and only where it passes is the picture taken afresh; everywhere else holds what the bar
// last left there, so time runs across the screen and the receding rows lean and break into
// steps. The bar crosses the screen several times a second, faster as the music fills out,
// and surges on each beat, lighting the lines it crosses; a drop turns it back the other
// way. With less motion asked for it creeps.
import { clamp, exp, float, fract, max, min, mix, uniform, vec3, vec4 } from 'three/tsl';
import { feedback } from '../lib/filter-feedback.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { onsetOf, standoutOf } from '../lib/filter-kit.js';

// Times the bar crosses the screen in a second: SWEEPS, so it never stops in silence, and
// PACE more for each second the music's clock moves (the clock runs at a fifth of real
// time in calm music, in step with it when the music is full, and stops in silence).
const SWEEPS = 3;
const PACE = 1;
// The clock's nudge on a beat is paid out over about this many seconds, so the bar surges
// instead of jumping. With less motion asked for, the bar (a hard edge between the new
// picture and the held one) creeps: STILL_SWEEPS a second and STILL_PACE more for each
// second of the clock, a beat paid out over STILL_SURGE seconds, and no turning round on a
// drop.
const SURGE = 0.3;
const STILL_SWEEPS = 0.05;
const STILL_PACE = 0.075;
const STILL_SURGE = 1.5;
// The bar, as widths in CSS pixels: its bright core, the halo round it, the glow it leaves
// on what it has just taken, and the fainter light it throws ahead.
const CORE = 1.5;
const HALO = 5;
const AFTERGLOW = 24;
const LEAD = 6;
// How bright each of those is, and how much the lines under the bar light up.
const CORE_GAIN = 1.5;
const HALO_GAIN = 0.4;
const AFTERGLOW_GAIN = 0.1;
const LEAD_GAIN = 0.08;
const LIT_GAIN = 0.9;
// A bar that crosses more than STEADY CSS pixels in a frame is drawn as the eye sees a
// fast one, so it does not flash from place to place: its core thins out, to no less than
// FAST_CORE of itself, and what it crossed in the frame is lit as a streak behind it,
// brightest at the bar and STREAK_GAIN strong at its fullest.
const STEADY = 6;
const FAST_CORE = 0.35;
const STREAK_GAIN = 0.3;
// How much brighter the bar burns just after a beat, and how fast that fades, in seconds.
const SWELL = 0.6;
const SWELL_FADE = 0.25;
// The music's clock wraps round after an hour.
const CLOCK_WRAP = 3600;

export default {
  name: 'slitscan',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, background, stops, light } = context;
    const standout = standoutOf(background, stops);
    const ground = groundOf(context);
    // Set each frame: where the bar was when the frame began, how far it has come since (in
    // screen widths), which way it runs (1 to the right, -1 to the left), where it is now,
    // how hard it burns, and how much of its core is left at the pace it is going.
    const tail = uniform(0);
    const span = uniform(0);
    const way = uniform(1);
    const head = uniform(0);
    const swell = uniform(0);
    const keen = uniform(1);

    // Whatever the bar has passed over this frame is taken afresh, and all of it on the
    // first frame after the size changed. Taking everything between where the bar was and
    // where it is leaves no gap however long the frame took.
    const scanned = (read, scale) => feedback(({ previous, uv: at, fresh }) => {
      const passed = fract(at.x.sub(tail).mul(way)).lessThan(span).or(fresh.greaterThan(0.5));
      return passed.select(vec4(read(at), 1), previous.sample(at));
    }, { scale });
    const memory = scanned((at) => colour.sample(at).rgb, 1);
    const held = memory.getTextureNode().sample(uv).rgb;

    // How far a point is behind the bar (over what it has just taken) and ahead of it, in
    // device pixels, wrapping round the screen's edges.
    const behind = fract(head.sub(uv.x).mul(way)).mul(resolution.x);
    const ahead = resolution.x.sub(behind);
    const nearest = min(behind, ahead);
    const across = nearest.div(pixelRatio.mul(CORE));
    const core = exp(across.mul(across).negate());
    const halo = exp(nearest.div(pixelRatio.mul(HALO)).negate());
    const afterglow = exp(behind.div(pixelRatio.mul(AFTERGLOW)).negate());
    const lead = exp(ahead.div(pixelRatio.mul(LEAD)).negate());
    // What the bar crossed this frame, fading back from the bar to where the frame began.
    const streak = clamp(float(1).sub(behind.div(max(span.mul(resolution.x), 1))), 0, 1).mul(float(1).sub(keen));
    // The bar's light: near white in its core, the palette's top colour round it, brighter
    // just after a beat. The lines under it catch the light hardest.
    const burn = swell.mul(SWELL).add(1);
    const lamp = mix(stops[2], vec3(1), 0.55);
    const lit = standout(held, ground(uv));
    const shine = core.mul(keen).mul(CORE_GAIN).add(lit.mul(halo.mul(keen).add(afterglow.mul(0.5)).add(streak)).mul(LIT_GAIN));
    const glow = halo.mul(keen).mul(HALO_GAIN).add(afterglow.mul(AFTERGLOW_GAIN)).add(lead.mul(LEAD_GAIN)).add(streak.mul(STREAK_GAIN));
    const onDark = held.add(lamp.mul(shine).add(stops[2].mul(glow)).mul(burn));
    // On a light palette the bar is a band of the top colour's ink laid over the picture.
    const ink = clamp(stops[2].div(max(background, vec3(0.02))), 0, 1);
    const onLight = held.mul(mix(vec3(1), ink, clamp(core.mul(keen).mul(0.9).add(glow.mul(1.4)).mul(burn), 0, 1)));
    const output = vec4(mix(onDark, onLight, light), 1);

    // A filter after this one is told what became of the backdrop: the scan holds it too.
    // Over a flat background there is nothing to hold, and nothing to tell. The backdrop's
    // own scan is made only if a filter after this one asks for it, and at half size, as
    // backdrops are soft.
    const made = [memory];
    if (!ground(uv).isUniformNode) {
      let groundHeld = null;
      handOn(output, (at) => {
        if (!groundHeld) {
          groundHeld = scanned(ground, 0.5);
          made.push(groundHeld);
        }
        return groundHeld.getTextureNode().sample(at).rgb;
      });
    }

    const dropped = onsetOf('drop');
    let lastClock = null;
    let owed = 0;
    let position = 0;
    function frame({ dt, shared }) {
      const signals = shared.signals;
      const calm = (shared.still?.value ?? 0) > 0.5;
      // How far the music's clock has moved since the last frame, paid out smoothly.
      const clock = signals.clock?.value ?? 0;
      let moved = lastClock === null ? 0 : clock - lastClock;
      if (moved < -CLOCK_WRAP / 2) moved += CLOCK_WRAP;
      lastClock = clock;
      owed += Math.min(Math.max(moved, 0), 1);
      const paid = owed * (1 - Math.exp(-dt / (calm ? STILL_SURGE : SURGE)));
      owed -= paid;
      // Asked every frame, so it keeps its count of the drop signal even while it is ignored.
      const turned = dropped(signals);
      if (turned && !calm) way.value = -way.value;
      const advance = Math.min((calm ? STILL_SWEEPS : SWEEPS) * dt + (calm ? STILL_PACE : PACE) * paid, 0.5);
      tail.value = position;
      span.value = advance;
      position = (((position + way.value * advance) % 1) + 1) % 1;
      head.value = position;
      const crossed = (advance * resolution.value.x) / Math.max(pixelRatio.value, 1e-3);
      keen.value = Math.min(1, Math.max(FAST_CORE, STEADY / Math.max(crossed, 1e-3)));
      swell.value = calm ? 0 : Math.max(swell.value * Math.exp(-dt / SWELL_FADE), signals.beat?.value ?? 0);
    }

    return { output, frame, dispose: () => { for (const node of made) node.dispose(); } };
  },
};

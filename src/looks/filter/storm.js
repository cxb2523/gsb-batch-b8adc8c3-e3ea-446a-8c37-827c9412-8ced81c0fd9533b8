// A thunderstorm over the picture: rain slanting through it near and far, and lightning on
// the music's big hits, a flash that lifts the whole picture for a moment and now and then
// a bolt down the sky. The rain stays where it is in the world as the camera turns and
// passes in front of the ridge and behind it, and the bolt shows only where nothing stands
// in front of it. The rain thickens as the music fills out and leans with the bass.
import { Vector3 } from 'three/webgpu';
import { abs, exp, float, fwidth, mix, mx_noise_float, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { follow, hash21, hash22 } from '../lib/backdrop-kit.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { standoutOf } from '../lib/filter-kit.js';
import { weatherOf } from '../lib/filter-weather.js';

// The layers: how far from the eye (world units), and the share of cells that hold a drop.
const LAYERS = [
  [3, 0.35],
  [5, 0.45],
  [8, 0.55],
  [13, 0.6],
  [21, 0.65],
  [34, 0.7],
];
// A cell of rain, wide and high (world units), and a streak's length, shortest and longest,
// and width (world units).
const CELL = [0.55, 1.8];
const STREAK = [0.4, 0.9];
const WIDTH = 0.012;
// How fast the rain falls (world units a second), at rest and how much more as the music
// fills out; how far it leans from upright (across for each unit down), at rest and how
// much more on the bass.
const FALL = [5, 5];
const LEAN = [0.08, 0.28];
// How quickly the light of far rain fades (per world unit along the line of sight).
const FADE = 0.04;
// Seconds at least between strikes, and at most without a hit to set one off.
const STRIKE_GAP = 2.6;
const STRIKE_IDLE = 16;
// The colour of lightning's light (linear).
const BOLT = [0.78, 0.84, 1];

export default {
  name: 'storm',
  build: (context) => {
    const { colour, uv, stops, light, background } = context;
    const fall = uniform(0);
    const drift = uniform(0);
    const lean = uniform(LEAN[0]);
    const flash = uniform(0);
    const bolt = uniform(0);
    // Where the strike is: its heading round the eye, and the elevations it runs between
    // (radians), and a number that shapes its jags.
    const strike = uniform(new Vector3(0, 0.3, 0));
    const strikeSeed = uniform(0);
    const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
    let since = 0;
    let idle = 8;
    let flicker = -1;
    let gust = 0;

    const weather = weatherOf(context);
    const ground = groundOf(context);
    // Where nothing stands in front of the sky: the scene's own depth says so as the first
    // filter, and after another the picture matching what is behind the ridge.
    const standout = standoutOf(background, stops);
    const open = weather.first ? step(0.999999, context.depth.sample(uv).r) : float(1).sub(smoothstep(0.02, 0.1, standout(colour.rgb, ground(uv))));

    // Rain: thin streaks, each falling the way it leans.
    let rain = float(0);
    LAYERS.forEach(([radius, share], i) => {
      const l = weather.layer(radius, CELL, vec2(drift, fall));
      const n = hash22(l.id.add(i * 13.1));
      const k = hash21(l.id.add(i * 7.7 + 1.3));
      const held = step(hash21(l.id.add(i * 2.9 + 5.5)), share);
      const long = mix(STREAK[0], STREAK[1], k);
      // Kept inside its cell however far it leans.
      const centre = vec2(n.x.sub(0.5).mul(0.15), n.y.sub(0.5).mul(0.3)).add(0.5);
      const rel = l.inCell.sub(centre).mul(l.size);
      const across = rel.x.add(rel.y.mul(lean));
      const soft = float(WIDTH).max(l.pixel.mul(0.6));
      const thin = exp(across.div(soft).pow(2).negate()).mul(float(WIDTH).div(soft));
      // Brightest at its head, fading up its tail.
      const along = rel.y.div(long).add(0.5);
      const tail = smoothstep(0, 0.12, along).mul(float(1).sub(smoothstep(0.3, 1, along)));
      const streak = thin.mul(tail).mul(held).mul(weather.shows(l.t)).mul(exp(l.t.mul(-FADE))).mul(smoothstep(-0.3, 0, l.height));
      rain = rain.add(streak);
    });

    // A bolt: a jagged thread down the sky from the cloud, under the strike's heading.
    const wrap = (a) => a.add(Math.PI).mod(2 * Math.PI).sub(Math.PI);
    const rise = weather.rise;
    const jag = mx_noise_float(vec2(rise.mul(14), strikeSeed)).mul(0.05).add(mx_noise_float(vec2(rise.mul(60), strikeSeed.add(5))).mul(0.012));
    const aside = wrap(weather.turn.sub(strike.x).sub(jag));
    const off = abs(aside).div(fwidth(weather.turn).max(1e-5));
    const reach = step(strike.z, rise).mul(step(rise, strike.y));
    const thread = exp(off.div(1.4).pow(2).negate()).mul(2.2).add(exp(off.div(14).negate()).mul(0.35)).mul(reach).mul(bolt).mul(open);
    // The cloud lit from inside round the top of the strike.
    const round = vec2(aside, rise.sub(strike.y)).mul(vec2(2.2, 3.5)).length();
    const glow = exp(round.pow(2).negate()).mul(flash).mul(open).mul(0.35);

    const sky = vec3(...BOLT);
    // The flash lifts everything a moment, the sky most.
    const lift = (rgb, opened) => rgb.mul(flash.mul(mix(0.6, 0.12, light)).mul(opened.mul(0.6).add(0.4)).add(1)).add(sky.mul(flash.mul(mix(0.05, 0.03, light))));
    const base = lift(colour.rgb, open);
    const darkRain = mix(stops[0], sky, 0.6).mul(rain.mul(flash.mul(2).add(0.35)));
    const dark = base.add(darkRain).add(sky.mul(thread.add(glow)));
    const pale = base.mul(float(1).sub(rain.mul(0.5).min(0.6))).mul(float(1).sub(thread.mul(0.08).min(0.3)));
    const paleBolt = mix(pale, vec3(1), smoothstep(0.3, 1.5, thread));
    const output = vec4(mix(dark, paleBolt, light), 1);

    const ahead = new Vector3();
    function frame({ dt, camera, shared }) {
      const s = shared.signals;
      fall.value += dt * (FALL[0] + FALL[1] * (s.energy?.value ?? 0.5));
      gust = follow(gust, s.bass?.value ?? 0, dt, 1.5);
      lean.value = LEAN[0] + LEAN[1] * gust;
      drift.value += dt * (FALL[0] + FALL[1] * (s.energy?.value ?? 0.5)) * lean.value;
      since += dt;
      flash.value *= Math.exp(-dt / 0.3);
      bolt.value *= Math.exp(-dt / 0.12);
      // One flicker after the first flash, then quiet until the next strike.
      if (flicker >= 0 && since > flicker) {
        flash.value = Math.max(flash.value, 0.55);
        flicker = -1;
      }
      const hit = (s.hit?.value ?? 0) > 0.85 || (s.drop?.value ?? 0) > 0.9;
      if (!calm && since > STRIKE_GAP && (hit || since > idle)) {
        since = 0;
        idle = STRIKE_IDLE * (0.5 + Math.random() * 0.5);
        flash.value = 1;
        flicker = 0.1 + Math.random() * 0.1;
        strikeSeed.value = Math.random() * 100;
        bolt.value = Math.random() < 0.4 ? 1 : 0;
        // Somewhere across the middle of the view, from near its top edge down to the
        // horizon.
        if (camera) {
          const look = camera.getWorldDirection(ahead);
          const heading = Math.atan2(look.x, -look.z);
          const up = Math.asin(Math.min(Math.max(look.y, -1), 1));
          const high = (camera.fov * Math.PI) / 360;
          const wide = Math.atan(Math.tan(high) * camera.aspect);
          const top = Math.max(up + high * (0.7 + Math.random() * 0.25), 0.05);
          strike.value.set(heading + (Math.random() - 0.5) * 1.4 * wide, top, -0.02);
        }
      }
    }

    // A filter after this one sees the backdrop lifted by the flash with everything else.
    return { output: handOn(output, (at) => lift(ground(at), float(1))), frame };
  },
};

// The picture seen through still water. The water has a faint sheen of its own, the sky
// reflected in it, uneven and drifting. Each beat drops a ring that spreads out in a few
// crests over several seconds: it bends what lies under it, tilts the sheen brighter and
// darker, glints along its crests and shows a dark line in its troughs. Between beats the
// water lies calm, a slow faint swell, stirred by the bass, moving only the light on it.
import { HalfFloatType, Vector4 } from 'three/webgpu';
import { Fn, If, abs, clamp, cos, dot, exp, float, floor, fract, length, max, mix, mod, pow, rand, rtt, sin, smoothstep, sqrt, uniform, uv as targetUV, vec2, vec3, vec4 } from 'three/tsl';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { onsetOf, signal } from '../lib/filter-kit.js';

// Rings on the water at once; a new one takes the place of the oldest, which has gone by then.
const DROPS = 6;
// How fast a ring's front spreads, in screen heights a second.
const SPEED = 0.13;
// The spacing of a fresh ring's crests, as a share of the screen's height, and how much it
// widens a second as the ring spreads (longer waves outrun shorter ones).
const WAVE = 0.03;
const WIDEN = 0.35;
// How many crest spacings deep the train of crests is.
const TRAIN = 1.6;
// Seconds for a ring to die down to about a third of its height, and to rise at the start.
// It fades out for good by GONE seconds, after which it is no longer worked out; nor is it
// further than REACH train depths from its crests, where it is as good as flat.
const LIFE = 2.2;
const RISE = 0.3;
const GONE = 4.5;
const REACH = 3;
// A ring thins as it spreads: its height over the square root of one plus its front's
// distance in these many screen heights.
const THIN = 0.6;
// How far, in CSS pixels, the steepest slope of a fresh ring shifts what is under it. The
// calm swell shifts nothing: any shift resamples the ridge's thin lines and softens them,
// which inside a ring reads as water, but over calm water would blur the whole picture.
const PUSH = 11;
// How brightly a crest focuses the light onto what is under it, and how much the side of a
// crest facing the lamp is lifted and the other side shaded; the swell's slopes shade by
// CALM_SHADE of that.
const FOCUS = 0.22;
const SHADE = 0.5;
const CALM_SHADE = 0.5;
// The sheen: the sky reflected in the water, in display values (near enough: the square
// root of linear light), a lift of up to this much on a dark ground and a shade of up to
// this much on a light one. Its clouds are blotches CLOUDS screen heights across drifting
// DRIFT screen heights a second, drawn once a frame at SKY_SIZE of the screen's size; it is
// brighter towards the top of the screen, where the water is seen at a lower angle. A ring's
// slope tilts the sheen it shows, by SHEEN_TILT for a fresh ring's steepest.
const SHEEN_LIFT = 0.075;
const SHEEN_SHADE = 0.06;
const CLOUDS = [0.5, 0.17];
const DRIFT = 0.008;
const FAR_SKY = [1.25, 0.7];
const SHEEN_TILT = 2.6;
const SKY_SIZE = 1 / 8;
// The lamp's colour, a little warm, and the sky's, a little cool.
const LAMP = [1, 0.97, 0.92];
const SKY = [0.84, 0.92, 1];
// Each crest glints along its top where it mirrors the lamp, brightest where the ring runs
// towards or away from the lamp (and AROUND of that elsewhere) and where the sky it mirrors
// is bright; each trough shows a dark line, deepest on a light ground. A crest or trough
// shows in full once its height (against a fresh ring's) reaches LINE_FULL.
const SHARP = 30;
const AROUND = 0.12;
const LINE_FROM = 0.025;
const LINE_FULL = 0.25;
const GLINT = 1.1;
const TROUGH = [0.16, 0.3];
// The calm swell: the steepest slope of each of its waves against a fresh ring's, at rest
// and with the bass.
const SWELL = [0.03, 0.06];
// Three long, slow waves make up the swell: direction, length in screen heights, and speed
// in radians a second.
const SWELLS = [[[1, 0.3], 0.41, 0.55], [[-0.45, 1], 0.27, 0.7], [[0.8, -0.6], 0.16, 0.9]];
// With less motion asked for, rings are this much as tall and the swell this much as strong.
const STILL_RING = 0.4;
const STILL_SWELL = 0.5;
// Where new drops land, as shares of the screen's width and height either side of its middle.
const LANDING = [0.38, 0.32];
// A drop lands at most once in this many seconds, so at an ordinary tempo every other beat
// drops one and two or three rings spread at once.
const GAP = 1;
// How hard the drop that a drop in the music lands falls, against the hardest beat's.
const HARD = 1.4;
// The way to the lamp across the screen (x right, y down): from the top left.
const TO_LAMP = [-0.63, -0.78];
// The clouds' noise repeats every PERIOD cells, so their drift can wrap without a jump.
const PERIOD = 256;

export default {
  name: 'ripple',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, time, light, signals } = context;
    const bass = signal(signals, 'bass');
    const ground = groundOf(context);
    const aspect = resolution.x.div(resolution.y);
    // Each drop: where it landed (screen uv), its age in seconds and how hard it fell.
    const drops = Array.from({ length: DROPS }, () => uniform(new Vector4(0.5, 0.5, 99, 0)));
    const calm = uniform(0);
    // How far the clouds have drifted, in their own cells (wrapped where they repeat).
    const drifted = uniform(new Vector4());
    const swell = mix(SWELL[0], SWELL[1], bass).mul(mix(1, STILL_SWELL, calm));

    const toLamp = vec2(...TO_LAMP.map((c) => c / Math.hypot(...TO_LAMP)));
    const lamp = vec3(...LAMP);
    const sky = vec3(...SKY);

    // Smooth noise from 0 to 1 over a grid of cells, repeating every PERIOD cells.
    const noise = (p) => {
      const i = floor(p);
      const f = fract(p);
      const u = f.mul(f).mul(f.mul(-2).add(3));
      const corner = (dx, dy) => rand(mod(i.add(vec2(dx, dy)), PERIOD));
      return mix(mix(corner(0, 0), corner(1, 0), u.x), mix(corner(0, 1), corner(1, 1), u.x), u.y);
    };
    // The sky as the water mirrors it: 0 to about 1.3, cloudy and brighter towards the top of
    // the screen. It is smooth, so it is drawn small and read back softened.
    const skyMap = rtt(Fn(() => {
      const p = vec2(targetUV().x.mul(aspect), targetUV().y);
      const wide = noise(p.div(CLOUDS[0]).add(vec2(drifted.x, 0)));
      const fine = noise(p.div(CLOUDS[1]).add(vec2(drifted.y, 17.3)));
      return vec4(wide.mul(0.65).add(fine.mul(0.35)).mul(mix(FAR_SKY[0], FAR_SKY[1], p.y)), 0, 0, 1);
    })(), null, null, { type: HalfFloatType, resolutionScale: SKY_SIZE, depthBuffer: false });

    // The water over a picture read by `read(point)`, at screen point `at`.
    const water = (read) => Fn(([at]) => {
      const p = vec2(at.x.mul(aspect), at.y);
      // The rings' slope (a vector in screen heights pointing uphill, scaled so a fresh
      // ring's steepest is about 1), how much their crests gather the light, and how
      // strongly a crest top or a trough runs through this point. Each ring is only worked
      // out near its crests, and only while it lasts.
      const rings = vec2(0).toVar();
      const gather = float(0).toVar();
      const crests = float(0).toVar();
      const troughs = float(0).toVar();
      for (const drop of drops) {
        const to = p.sub(vec2(drop.x.mul(aspect), drop.y));
        const d = length(to).max(1e-5);
        const age = drop.z;
        const front = age.mul(SPEED);
        const wave = age.mul(WIDEN).add(1).mul(WAVE);
        const train = wave.mul(TRAIN);
        // Distance from the ring's leading edge (negative inside it), and how much of the
        // train is here: the crests trail just inside the front.
        const x = d.sub(front);
        const lag = x.add(train.mul(0.7)).div(train);
        If(age.lessThan(GONE).and(abs(lag).lessThan(REACH)), () => {
          const out = to.div(d);
          const envelope = exp(lag.mul(lag).negate());
          const fade = float(1).sub(smoothstep(GONE * 0.6, GONE, age));
          const height = drop.w.mul(exp(age.div(LIFE).negate())).div(sqrt(front.div(THIN).add(1))).mul(smoothstep(0, RISE, age)).mul(fade);
          const phase = x.div(wave).mul(Math.PI * 2);
          // The point where the drop fell settles at once, so it shows no spot of its own.
          const strength = height.mul(envelope).mul(smoothstep(0, wave, d));
          rings.addAssign(out.mul(strength.mul(sin(phase)).negate()));
          gather.addAssign(strength.mul(cos(phase)));
          const toward = abs(dot(out, toLamp));
          crests.addAssign(strength.mul(pow(max(cos(phase), 0), SHARP)).mul(mix(AROUND, 1, toward.mul(toward))));
          troughs.addAssign(strength.mul(pow(max(cos(phase).negate(), 0), SHARP)));
        });
      }
      let calmSlope = vec2(0);
      for (const [[dx, dy], span, speed] of SWELLS) {
        const n = Math.hypot(dx, dy);
        const k = (Math.PI * 2) / span;
        const along = p.x.mul((dx / n) * k).add(p.y.mul((dy / n) * k)).sub(time.mul(speed));
        calmSlope = calmSlope.add(vec2(dx / n, dy / n).mul(cos(along).mul(swell)));
      }

      // Seen through a tilted surface, what lies under it shifts downhill.
      const shift = rings.mul(pixelRatio.mul(PUSH)).div(resolution);
      const under = read(at.sub(shift));
      // How squarely the surface faces the lamp: a slope faces it when it runs down towards it.
      const facing = dot(rings, toLamp).negate();
      const calmFacing = dot(calmSlope, toLamp).negate();
      const tilt = facing.add(calmFacing.mul(CALM_SHADE));
      const lit = under.mul(clamp(float(1).add(gather.mul(FOCUS)).add(tilt.mul(SHADE)), 0.5, 1.6));
      // The sheen, tilted with the surface: brighter where it faces the lamp, darker where it
      // turns away, so a ring shows even where nothing lies under it.
      const sheen = skyMap.sample(at.sub(rings.mul(0.02).div(vec2(aspect, 1)))).r.mul(clamp(float(1).add(tilt.mul(SHEEN_TILT)), 0, 2.2));
      const shown = sqrt(max(lit, vec3(0)));
      const lifted = shown.add(sky.mul(sheen.mul(SHEEN_LIFT)));
      const shaded = shown.mul(float(1).sub(float(1.3).sub(sheen).max(0).mul(SHEEN_SHADE)));
      const trough = smoothstep(LINE_FROM, LINE_FULL, troughs).mul(mix(TROUGH[0], TROUGH[1], light));
      const toned = mix(lifted, shaded, light).mul(float(1).sub(trough));
      const surface = toned.mul(toned);
      const glint = smoothstep(LINE_FROM, LINE_FULL, crests).mul(sheen.mul(0.6).add(0.4)).mul(GLINT).mul(mix(1, 0.5, light));
      return max(surface.add(lamp.mul(glint)), vec3(0));
    });

    const output = handOn(vec4(water((point) => colour.sample(point).rgb)(uv), 1), (at) => water(ground)(at));

    const beaten = onsetOf('beat');
    const dropped = onsetOf('drop');
    let next = 0;
    let since = Infinity;
    // Where the last drop landed, so the next lands somewhere else.
    let last = [0.5, 0.5];
    function land(x, y, hard) {
      const drop = drops[next];
      next = (next + 1) % DROPS;
      drop.value.set(x, y, 0, hard);
      last = [x, y];
      since = 0;
    }
    function frame({ dt, shared }) {
      const s = shared.signals;
      const still = (shared.still?.value ?? 0) > 0.5;
      calm.value = still ? 1 : 0;
      for (const drop of drops) drop.value.z = Math.min(drop.value.z + dt, 99);
      since += dt;
      // The clouds drift in their own cells, each layer wrapped where its noise repeats.
      const c = drifted.value;
      c.x = (c.x + (dt * DRIFT) / CLOUDS[0]) % PERIOD;
      c.y = (c.y + (dt * DRIFT * 1.6) / CLOUDS[1]) % PERIOD;
      const gain = still ? STILL_RING : 1;
      // Both are asked every frame, so each knows when its signal last rose.
      const beat = beaten(s);
      const drop = dropped(s);
      // A drop in the music lands a hard drop near the middle of the water.
      if (drop) {
        land(0.5 + (Math.random() - 0.5) * 0.1, 0.5 + (Math.random() - 0.5) * 0.1, HARD * gain);
      } else if (beat && since >= GAP) {
        // The farthest from the last of a few places picked at random.
        const wide = resolution.value.x / Math.max(resolution.value.y, 1);
        let best = null;
        let far = -1;
        for (let i = 0; i < 3; i++) {
          const x = 0.5 + (Math.random() * 2 - 1) * LANDING[0];
          const y = 0.5 + (Math.random() * 2 - 1) * LANDING[1];
          const d = Math.hypot((x - last[0]) * wide, y - last[1]);
          if (d > far) {
            far = d;
            best = [x, y];
          }
        }
        land(best[0], best[1], (s.beat?.value ?? 0.8) * gain);
      }
    }

    return { output, frame, dispose: () => skyMap.dispose() };
  },
};

// Sparks rising off the ridge's peaks like cinders from a fire: each is born where the
// sound was loud, at the moment it was (read back from the ridge's own history), and drifts
// up and back over the hills, cooling as it goes. On a light background, flecks of soot.
// They have no weight, touch nothing and need no scene to be in.
import { cos, float, fract, int, mix, pow, select, sin, smoothstep, varying, vec3 } from 'three/tsl';
import { createMotes, glowOrInk, softDot } from '../lib/motes.js';

// How many sparks each step of the count adds, and how many steps there are.
const EACH = 600;
const MOST = 6;
// How quickly their number follows the count, as a share of the way a second.
const GROWS = 1.5;

export default {
  name: 'sparks',
  most: MOST,
  weightless: true,
  chance: 0.06,
  build: ({ stops, shared, ridge, time }) => {
    const u = ridge.u;
    // Sparks leave from the row nearest the camera, which shows the newest sound.
    const nearRow = ridge.rowAt(select(u.flow.lessThan(0.5), int(1), int(u.rows).sub(1)));
    const motes = createMotes({
      count: EACH * MOST,
      make: ([a, b, c, d]) => {
        // Each lives its own span over and over; the history reaches back about 100 rows.
        const life = mix(1.3, 2.8, b).min(float(100).div(u.speed.max(1)));
        const age = fract(time.div(life).add(c)).mul(life);
        const t = age.div(life);
        const along = mix(float(0.5).sub(u.span.mul(0.5)), float(0.5).add(u.span.mul(0.5)), a);
        // How loud the ridge was here when this spark was born.
        const born = ridge.levelAt(along, int(age.mul(u.speed)).min(ridge.capacity - 1));
        const base = vec3(along.sub(0.5).mul(ridge.WIDTH).mul(ridge.wide), born.mul(nearRow.rise), nearRow.z);
        const climb = age.mul(mix(0.7, 1.5, d)).sub(age.mul(age).mul(0.08));
        const curl = vec3(sin(age.mul(2.3).add(a.mul(40))), 0, cos(age.mul(1.9).add(b.mul(40)))).mul(age.mul(0.22));
        const position = base.add(vec3(0, climb, age.mul(-0.7))).add(curl);
        // Only sparks born where it was loud glow, flickering, cooling as they rise.
        const heat = varying(smoothstep(0.08, 0.45, born).mul(pow(t.oneMinus(), 1.4)).mul(sin(time.mul(23).add(a.mul(100))).mul(0.3).add(0.7)));
        const cooling = varying(t);
        // A hot core in a soft glow.
        const m = softDot(0.02).pow(4).mul(1.4).add(softDot(0.02).mul(0.25));
        const ember = mix(mix(stops[2], vec3(1, 0.85, 0.55), 0.45).mul(2.6), stops[1].mul(0.7), cooling);
        return {
          position,
          size: mix(0.045, 0.095, d).mul(t.mul(0.5).oneMinus()),
          colour: glowOrInk(ember.mul(heat.mul(m)), vec3(0.1, 0.09, 0.09), heat.mul(m).mul(0.7), shared.light),
        };
      },
    });
    // Left as it is made, every spark drawn, until its first frame: a look made ahead of
    // time is compiled as it will be shown.
    const sprite = motes.object;
    let want = 0;
    let shown = 0;
    return {
      object: sprite,
      setCount(n) {
        want = Math.min(Math.max(Math.round(n), 0), MOST) * EACH;
      },
      // Whether any are still in the air after the count has gone to none.
      leaving: () => shown > 0,
      frame({ dt }) {
        shown += (want - shown) * Math.min(Math.max(dt, 0) * GROWS, 1);
        if (Math.abs(want - shown) < 1) shown = want;
        // Never fewer than two while any are shown, which keeps it the same thing to draw.
        sprite.count = Math.max(Math.round(shown), 2);
        sprite.visible = shown >= 1;
      },
      dispose: motes.dispose,
    };
  },
};

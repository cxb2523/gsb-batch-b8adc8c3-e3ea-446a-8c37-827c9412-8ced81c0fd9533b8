// A pair of drumsticks over the snare's head, held as a drummer sitting to one side of it
// holds them: on each beat one comes down, strikes the skin where the ridge stands, sends a ring
// through it and springs back up, the two taking turns. They have no weight and touch
// nothing but the skin.
import { LatheGeometry, Quaternion, Vector2, Vector3 } from 'three/webgpu';
import { mix, mx_noise_float, positionGeometry, vec3 } from 'three/tsl';
import { copies, heightAt, shiny } from '../lib/object-kit.js';
import { headOf } from '../scene/snare.js';

// A stick 1 long, lying along z from its butt to its tip: its radius at each place along
// it, a straight shaft tapering to a neck under an oval bead.
const STICK = [[0, 0], [0.015, 0], [0.018, 0.015], [0.018, 0.6], [0.0085, 0.925], [0.0135, 0.95], [0.014, 0.972], [0.008, 0.995], [0, 1]];
// How long a stick is, in head radii, and where along it the hand holds it.
const LONG = 1.9;
const HELD_AT = 0.28;
// Each stick: where the hand holds it, in head radii from the middle of the head (across,
// up, and towards the near side), and the place on the head its tip comes down over.
const HANDS = [
  { hold: [-1.2, 0.5, 0.42], over: [0.02, 0.17] },
  { hold: [-1.16, 0.52, -0.4], over: [-0.06, -0.15] },
];
// How far the tip is held up at rest, in radians above level (below it, the hand being
// higher than the head), the seconds a stroke takes to come down and to spring back, and
// how far it springs past rest on its way.
const RAISED = -0.1;
const DOWN = 0.06;
const BACK = 0.34;
const SPRING = 0.16;
// The ring a stroke sends through the skin: how strong, in head radii, at the softest
// beat and at the hardest.
const RING = [0.03, 0.065];
// The wood: its two colours, and how many streaks of grain lie across a stick's width.
const WOOD = [[0.9, 0.74, 0.5], [0.72, 0.54, 0.32]];
const GRAIN = 5;
// How quickly a stick grows into the scene and shrinks out of it, as a share of the way a
// second.
const GROWS = 2.5;

export default {
  name: 'sticks',
  most: HANDS.length,
  weightless: true,
  build: (o) => {
    const geometry = new LatheGeometry(STICK.map(([radius, along]) => new Vector2(radius, along)), 20).rotateX(Math.PI / 2);
    geometry.deleteAttribute('uv');
    const at = positionGeometry;
    const grain = mx_noise_float(vec3(at.x.mul(GRAIN / 0.018), at.y.mul(GRAIN / 0.018), at.z.mul(9))).mul(0.5).add(0.5);
    const drawn = copies(o, geometry, shiny(o, { colour: mix(vec3(...WOOD[0]), vec3(...WOOD[1]), grain), gloss: 0 }), HANDS.length);

    const ahead = new Vector3(0, 0, 1);
    const way = new Vector3();
    const turn = new Quaternion();
    const butt = { x: 0, y: 0, z: 0 };
    // Each stick: how much of it is shown, the seconds since its last stroke began (or
    // null at rest), how hard that stroke is, and whether it has struck yet.
    const sticks = HANDS.map(() => ({ shown: 0, since: null, hard: 0, struck: false }));
    let count = 0;
    let beats = null;
    let next = 0;

    return {
      object: drawn.mesh,
      setCount(n) {
        count = Math.min(Math.max(Math.round(n), 0), HANDS.length);
      },
      leaving: () => sticks.some((stick) => stick.shown > 0),
      frame({ dt }) {
        const step = Math.max(dt, 0);
        const { u, LEAD } = o.ridge;
        const head = headOf({ rows: Math.max(Math.round(u.rows.value), 1), spacing: u.spacing.value, away: u.flow.value < 0.5, lead: LEAD });
        const ground = o.rules?.ground ?? 0;
        // A new beat starts the next stick's stroke, if it is at rest.
        const heard = o.signals.beats?.value ?? 0;
        if (beats !== null && heard !== beats && count > 0) {
          const stick = sticks[next % count];
          if (stick.since === null) {
            Object.assign(stick, { since: 0, hard: Math.min(Math.max(o.signals.beat?.value ?? 0.8, 0), 1), struck: false });
            next += 1;
          }
        }
        beats = heard;

        let last = 0;
        HANDS.forEach((hand, i) => {
          const stick = sticks[i];
          const want = i < count ? 1 : 0;
          stick.shown += (want - stick.shown) * Math.min(step * GROWS, 1);
          if (Math.abs(want - stick.shown) < 1e-3) stick.shown = want;
          if (stick.shown <= 0) {
            stick.since = null;
            return;
          }
          last = i + 1;
          const long = LONG * head.radius;
          const reach = long * (1 - HELD_AT);
          const hold = [hand.hold[0] * head.radius, ground + hand.hold[1] * head.radius, head.z + hand.hold[2] * head.radius];
          // The stick swings in the upright plane through the hand and the place it comes
          // down over; its tip meets the skin where the skin stands now.
          const flat = [hand.over[0] * head.radius - hold[0], head.z + hand.over[1] * head.radius - hold[2]];
          const far = Math.hypot(...flat) || 1;
          const tipAt = (pitch) => [hold[0] + (flat[0] / far) * Math.cos(pitch) * reach, hold[2] + (flat[1] / far) * Math.cos(pitch) * reach];
          let down = Math.asin(Math.min((hold[1] - ground) / reach, 1));
          for (let pass = 0; pass < 2; pass++) {
            const [x, z] = tipAt(-down);
            down = Math.asin(Math.min(Math.max((hold[1] - heightAt(o, x, z) - 0.014 * long) / reach, -1), 1));
          }

          // Its pitch: at rest held up; in a stroke, down to the skin, then back past rest
          // and settling.
          let pitch = RAISED;
          if (stick.since !== null) {
            stick.since += step;
            if (stick.since < DOWN) {
              const t = stick.since / DOWN;
              pitch = RAISED + (-down - RAISED) * t * t;
            } else {
              if (!stick.struck) {
                stick.struck = true;
                const [x, z] = tipAt(-down);
                o.ripples?.add(x, z, (RING[0] + (RING[1] - RING[0]) * stick.hard) * head.radius);
              }
              const t = Math.min((stick.since - DOWN) / BACK, 1);
              const eased = 1 - (1 - t) ** 3;
              pitch = -down + (RAISED + down) * eased + Math.sin(t * Math.PI) * SPRING * stick.hard;
              if (t >= 1) stick.since = null;
            }
          }

          way.set((flat[0] / far) * Math.cos(pitch), Math.sin(pitch), (flat[1] / far) * Math.cos(pitch));
          turn.setFromUnitVectors(ahead, way);
          butt.x = hold[0] - way.x * long * HELD_AT;
          butt.y = hold[1] - way.y * long * HELD_AT;
          butt.z = hold[2] - way.z * long * HELD_AT;
          // Eased, so it settles into its size.
          drawn.put(i, butt, turn, long * stick.shown * stick.shown * (3 - 2 * stick.shown));
        });
        drawn.show(last);
      },
      dispose: drawn.dispose,
    };
  },
};

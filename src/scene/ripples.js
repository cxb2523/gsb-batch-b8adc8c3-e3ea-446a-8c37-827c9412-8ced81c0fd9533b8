// Rings on a surface that gives: each a crest and a trough travelling out from where
// something landed, dying away as it goes. The rings live in uniforms, so a shader and the
// code that moves things over the surface both read the same rings with the same formula:
// `node` for the one and `at` for the other. How rings travel is the water's unless the
// place says otherwise (`tune`).
import { Vector4 } from 'three/webgpu';
import { cos, exp, float, length, uniform, vec2 } from 'three/tsl';

// On water: how fast a ring spreads, in world units a second, and how fast it dies away.
export const RING_SPEED = 5;
export const RING_FADE = 1.3;
// How tightly a ring's crest is packed, and how short its train of waves is.
const WAVE = 2.6;
const TRAIN = 0.7;
// How quickly a ring flattens with distance from where it started.
const SPREAD = 0.25;
const WATER = { speed: RING_SPEED, fade: RING_FADE, wave: WAVE, train: TRAIN, spread: SPREAD };
// A ring older than this, in seconds, is too faint to see and is let go.
const LONGEST = 6;

export function createRipples(most = 6) {
  // Each ring: x and z where it started, its age in seconds, and its strength (0 for a
  // ring not in use).
  const rings = Array.from({ length: most }, () => uniform(new Vector4(0, 0, 0, 0)));
  // How rings travel here, for the code and for the shaders.
  const how = { ...WATER };
  const told = Object.fromEntries(Object.keys(WATER).map((name) => [name, uniform(WATER[name])]));

  // Sets how rings travel: any of `speed`, `fade`, `wave`, `train` and `spread`, as the
  // water's are named above, the rest being the water's.
  function tune(given = null) {
    Object.assign(how, WATER, given ?? {});
    for (const name of Object.keys(WATER)) told[name].value = how[name];
  }

  // Starts a ring at `x`, `z`, in a free place, or in place of the oldest when all are in use.
  function add(x, z, strength) {
    let slot = rings.find(({ value }) => value.w === 0);
    if (!slot) slot = rings.reduce((oldest, ring) => (ring.value.z > oldest.value.z ? ring : oldest));
    slot.value.set(x, z, 0, strength);
  }

  // Ages every ring by `dt` seconds.
  function step(dt) {
    if (!(dt > 0)) return;
    for (const { value } of rings) {
      if (value.w === 0) continue;
      value.z += dt;
      if (value.z > LONGEST) value.set(0, 0, 0, 0);
    }
  }

  // How far the rings move the surface at `x`, `z` of the world, in world units.
  function at(x, z) {
    let sum = 0;
    for (const { value: ring } of rings) {
      if (ring.w === 0) continue;
      const d = Math.hypot(x - ring.x, z - ring.y);
      const off = d - ring.z * how.speed;
      const pulse = Math.cos(off * how.wave) * Math.exp(-how.train * off * off);
      sum -= (pulse * ring.w * Math.exp(-ring.z * how.fade)) / (d * how.spread + 1);
    }
    return sum;
  }

  // The same as `at`, as a float node from the float nodes `x` and `z`.
  function node(x, z) {
    let sum = float(0);
    for (const ring of rings) {
      const d = length(vec2(x, z).sub(ring.xy));
      const off = d.sub(ring.z.mul(told.speed));
      const pulse = cos(off.mul(told.wave)).mul(exp(off.mul(off).mul(told.train).negate()));
      sum = sum.sub(pulse.mul(ring.w).mul(exp(ring.z.mul(told.fade).negate())).div(d.mul(told.spread).add(1)));
    }
    return sum;
  }

  return { add, step, at, node, tune };
}

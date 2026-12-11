// Lava: a crust of dark rock broken into plates on a river of molten rock that glows
// through every crack between them and pours out bright wherever the crust has gone. It is
// the matte rock of lib/flock.js where it has cooled, and gives off light of its own where
// it is hot, from dull red through orange to yellow, brighter with the bass. The plates
// drift along the way the river flows.
import { clamp, dFdx, dFdy, float, length, max, mix, mx_fractal_noise_float, mx_noise_float, mx_worley_noise_vec2, smoothstep, sqrt, vec2, vec3 } from 'three/tsl';
import { flock } from './flock.js';

// The rock's own colours, as a flock's: where it lies dark and where it is paler.
export const BASALT = { thick: [0.045, 0.037, 0.034], thin: [0.13, 0.11, 0.1] };
// The glow, from cool to hot: each a temperature, 0 to 1, and the light given off there.
const GLOW = [
  [0, [0, 0, 0]],
  [0.25, [0.35, 0.02, 0.004]],
  [0.5, [0.95, 0.13, 0.012]],
  [0.75, [1.55, 0.46, 0.05]],
  [1, [2.05, 1.2, 0.38]],
];
// The plates of crust: how many lie along a world unit, how wide the crack round each one
// is, as a share of a plate, at its narrowest and its widest, and how hot it glows there.
// The crust either side of a crack is warmed by it, out to this many times its width.
const PLATES = 0.32;
const CRACK = [0.025, 0.08];
const CRACK_HEAT = 0.66;
const HALO = 4;
const HALO_HEAT = 0.3;
// How much one stretch of crust is darker or paler than the next, in patches this many to
// a world unit.
const UNEVEN = 0.35;
const UNEVEN_PATCHES = 0.6;
// A crack thinner than a pixel is spread over it, fading between these shares of a pixel,
// as this much of the glow it would give.
const CRACK_LOST = [0.18, 0.6];
const CRACK_MEAN = 0.3;
// Where the crust has gone: the patches of molten rock, how many lie along a world unit,
// how fast they change, in their picture's units a second, and the share of hot ground
// they cover with no music lifting it.
const POOLS = 0.035;
const POOLS_CHANGE = 0.03;
const POOLED = 0.55;
// How far the music raising the ground opens its crust, at its highest.
const LIFT_OPENS = 0.1;
// How hot the molten rock is, between these temperatures, in streaks this many to a world
// unit across the flow and this many along it.
const MOLTEN = [0.46, 0.74];
const STREAKS = [0.35, 0.06];
// The molten rock is this much cooler where it slopes steeply, so that its shape shows,
// and this much hotter where the music has raised it.
const SLOPED = 0.3;
const RAISED = 0.14;
// Skins of cooler rock drift on it in threads, this many to a world unit across the flow
// and this many along it, covering about this share of it, and this much cooler.
const SKINS = [0.9, 0.12];
const SKINNED = 0.3;
const SKIN_COOLER = 0.22;
// How fast the river flows, in world units a second, towards the camera's side of world z.
const FLOW = 1.6;
// The bass makes all of the glow this much brighter at its fullest.
const BASS = 0.45;
// The light the glow throws on the crust near it, as a share of the glow.
const UNDERGLOW = 0.12;

// The light given off at the temperature `t`, 0 to 1.
export function glowAt(t) {
  let light = vec3(...GLOW[0][1]);
  for (let i = 1; i < GLOW.length; i++) light = mix(light, vec3(...GLOW[i][1]), smoothstep(GLOW[i - 1][0], GLOW[i][0], t));
  return light;
}

// Lava of the rock colour `colour`, called as `flock` is, and with: `heat`, 0 to 1, how
// hot the ground is here (0 is cold rock, 1 the river); `lift`, 0 to 1, how far the music
// has raised it, which breaks its crust up and makes it hotter; `time`; and `bass`, the
// signal. `tint` and `tinted`, if given, are a colour its glow is dyed with and how far.
export function molten({ world, normal, colour, sky = null, shadow = null, stir = null, heat, lift = float(0), time, bass = float(0), tint = null, tinted = float(0) }) {
  const at = vec2(world.x, world.z.sub(time.mul(FLOW)));
  const pixel = max(length(dFdx(world)), length(dFdy(world)));

  // The cracks round the plates, glowing.
  const plates = mx_worley_noise_vec2(at.mul(PLATES));
  const edge = sqrt(plates.y).sub(sqrt(plates.x));
  const fine = smoothstep(CRACK_LOST[1], CRACK_LOST[0], pixel.mul(PLATES));
  const wide = mix(float(CRACK[0]), float(CRACK[1]), mx_noise_float(vec3(at.mul(PLATES * 0.7), 4.2)).mul(0.5).add(0.5));
  const crack = mix(float(CRACK_MEAN), smoothstep(wide, wide.mul(0.3), edge), fine);
  const halo = smoothstep(wide.mul(HALO), wide, edge).mul(fine);

  // The pools where the crust has gone, more of them where the ground is hotter or the
  // music has raised it.
  const pools = mx_fractal_noise_float(vec3(at.x.mul(POOLS), time.mul(POOLS_CHANGE), at.y.mul(POOLS)), 3, 2, 0.5).mul(0.5).add(0.5);
  const open = smoothstep(0.04, 0.12, heat.mul(pools).add(lift.mul(LIFT_OPENS)).sub(float(1).sub(POOLED)).add(0.04));
  const streak = mx_noise_float(vec3(at.x.mul(STREAKS[0]), at.y.mul(STREAKS[1]), time.mul(0.2))).mul(0.5).add(0.5);
  const skin = smoothstep(1 - SKINNED, 1 - SKINNED + 0.12, mx_noise_float(vec3(at.x.mul(SKINS[0]), at.y.mul(SKINS[1]), time.mul(0.1))).mul(0.5).add(0.5));
  const pooled = mix(float(MOLTEN[0]), float(MOLTEN[1]), streak)
    .add(lift.mul(RAISED))
    .sub(float(1).sub(normal.y.abs()).mul(SLOPED))
    .sub(skin.mul(SKIN_COOLER));

  // How hot each part of the ground glows: the pools, the cracks of the crust, nothing
  // on cold rock.
  const hot = smoothstep(0.02, 0.35, heat);
  const cracked = max(crack.mul(CRACK_HEAT), halo.mul(HALO_HEAT)).mul(hot).add(lift.mul(0.1).mul(crack));
  const t = clamp(mix(cracked, pooled, open), 0, 1);
  let glow = glowAt(t).mul(bass.mul(BASS).add(1));
  if (tint) glow = mix(glow, tint.mul(glow.r.add(glow.g).mul(0.5)), tinted);

  // The crust is rock, lit by the sky and warmed by the glow near it.
  const uneven = mx_noise_float(vec3(at.mul(UNEVEN_PATCHES), 8.1)).mul(UNEVEN).add(1);
  const rock = flock({ world, normal, colour: colour.mul(uneven), sky, shadow, stir });
  const warmed = rock.add(colour.mul(glowAt(float(0.6))).mul(UNDERGLOW).mul(hot));
  return mix(warmed, vec3(0), open).add(glow);
}

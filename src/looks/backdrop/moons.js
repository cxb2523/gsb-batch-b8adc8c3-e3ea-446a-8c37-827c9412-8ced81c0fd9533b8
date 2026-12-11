// A desert sky with two moons: the last of the day's glow along the horizon, deep sky
// overhead with the first stars in it, and two moons of different sizes hanging in it,
// each lit from where the sun went down. The glow swells with the music. On a light
// palette it is the same sky by day, the moons pale in it.
import { clamp, dot, exp, length, mix, mx_noise_float, normalize, screenUV, smoothstep, sqrt, uniform, vec2, vec3 } from 'three/tsl';
import { centred, createView, dither, follow, lift, stars } from '../lib/backdrop-kit.js';

// The moons: where each stands, in picture heights to the right of straight ahead and
// above the horizon, how big its disc is, in picture heights, which of the palette's
// colours tints it and how far, and where its light comes from, as a direction from the
// moon: to the right, upwards and towards the eye. A light from behind the moon leaves a
// crescent.
const MOONS = [
  { at: [0.27, 0.21], size: 0.07, stop: 1, tinted: 0.22, lit: [-0.62, -0.25, 0.74] },
  { at: [-0.1, 0.165], size: 0.03, stop: 2, tinted: 0.5, lit: [-0.8, -0.3, -0.25] },
];
// How soft a moon's edge is, in picture heights, how soft the edge of its shadow, as a
// part of its facing the light, how many of its markings lie across it and how dark they
// are, and how much of the sky's own light its dark side still has by night.
const EDGE = 0.0025;
const SHADOW_EDGE = 0.16;
const MARKS = 2.6;
const MARKED = 0.22;
const DARK_SIDE = 0.08;
// Where the sun went down, in picture heights to the right of straight ahead, and how far
// along the horizon and above it its glow reaches.
const SUNSET = -0.42;
const GLOW = [0.9, 0.16];
// The first stars: how many cells of them fit the picture's height, and how much of the
// way up from the horizon it is before they show.
const STARS = 58;
const STARS_FROM = [0.06, 0.3];

export default {
  name: 'moons',
  build: ({ uv, background, stops, light, resolution, time, pinned }) => {
    const view = createView();
    const glow = uniform(0.4);
    const p = centred(uv, resolution);
    // As a scene's sky the horizon is the scene's; on its own it is kept low on the screen,
    // to leave the sky room.
    const horizon = pinned ? view.horizon : clamp(view.horizon, 0.34, 0.52);
    const v = uv.y.sub(horizon);

    // The air: deep overhead, the day's last warmth low down, most of it where the sun
    // went, and below the horizon sinking back into the background.
    const warm = mix(stops[1], stops[2], 0.6);
    const deep = mix(mix(background, stops[0], 0.2).mul(0.5), mix(background, stops[0], 0.5), light);
    const low = mix(mix(background, warm, 0.34), mix(background, warm, 0.26), light);
    const air = (up) => mix(
      mix(low, deep, smoothstep(0, 0.42, up.max(0).pow(0.75))),
      mix(background.mul(0.75), background, light),
      smoothstep(0, 0.4, up.negate()),
    );
    const pool = exp(length(vec2(p.x.sub(SUNSET).div(GLOW[0]), v.div(GLOW[1]))).pow(2).negate()).mul(glow.mul(0.5).add(0.7)).mul(smoothstep(-0.03, 0.01, v));
    const sky = lift(air(v), warm, pool.mul(0.5), light);
    let colour = sky;

    // The first stars, by night.
    const starLight = stars(p, { cells: STARS, share: 0.26, seed: 14, resolution, time, twinkle: 0.2 })
      .mul(smoothstep(STARS_FROM[0], STARS_FROM[1], v)).mul(light.oneMinus());
    colour = colour.add(mix(stops[1], vec3(1), 0.7).mul(starLight).mul(0.8));

    // The moons: each a ball lit from one side, its dark side lost in the sky.
    for (const moon of MOONS) {
      const at = p.sub(vec2(moon.at[0], horizon.sub(0.5).add(moon.at[1]))).div(moon.size);
      const from = length(at);
      const disc = smoothstep(1, 1 - EDGE / moon.size, from);
      // The ball's surface where the eye meets it, and how squarely it faces its light.
      const n = vec3(at, sqrt(from.mul(from).oneMinus().max(0)));
      const facing = dot(n, normalize(vec3(...moon.lit)));
      const day = smoothstep(-SHADOW_EDGE, SHADOW_EDGE, facing);
      const marks = mx_noise_float(vec3(at.mul(MARKS), moon.size * 91)).mul(0.5).add(0.5);
      const face = mix(stops[moon.stop], vec3(1), 1 - moon.tinted).mul(marks.mul(MARKED).oneMinus()).mul(mix(0.82, 1, n.z));
      const lit = mix(face, mix(sky, face, 0.82), light);
      const dark = mix(sky.add(face.mul(DARK_SIDE)), sky, light);
      // A soft light round it, by night.
      colour = colour.add(face.mul(exp(from.sub(1).max(0).mul(-2.2)).mul(0.1)).mul(light.oneMinus()).mul(smoothstep(0, 0.03, v)));
      colour = mix(colour, mix(dark, lit, day), disc.mul(smoothstep(0, 0.02, v)));
    }

    return {
      colour: colour.add(dither()),
      // The ridge's curtains are painted as the empty air, and its lines fade into it.
      veil: () => air(screenUV.y.oneMinus().sub(horizon)),
      solid: true,
      frame: ({ dt, camera, shared }) => {
        view.update(camera);
        glow.value = follow(glow.value, shared.signals.energy?.value ?? 0.4, dt, 3);
      },
    };
  },
};

// A fair-weather sky as the old landscape renderers drew them: a deck of cloud laid flat
// far overhead, so that it crowds together and thins to streaks towards the horizon, a low
// sun in its own glare, and the air paling to haze where it meets the ground. The cloud
// drifts faster as the music fills out. On a dark palette it is the same sky by moonlight.
import { clamp, exp, length, mix, mx_fractal_noise_float, screenUV, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { centred, createView, dither, follow, skyward } from '../lib/backdrop-kit.js';

// Where the sun stands: picture heights to the right of straight ahead and above the
// horizon. And how big its disc is, in picture heights.
const SUN = [-0.34, 0.16];
const DISC = 0.042;
// The cloud deck: how many of its billows fit in its own height over the eye, how much of
// it is cloud (0 to 1), and the heights, as the upward part of a direction, between which
// it is lost in the haze along the horizon.
const BILLOWS = 0.55;
const COVER = 0.52;
const LOST = [0.008, 0.1];
// How far towards the sun a cloud is looked through to tell its lit side from its shaded.
const THROUGH = 0.22;

export default {
  name: 'daydream',
  build: ({ uv, background, stops, light, resolution, time, pinned, atScale }) => {
    const view = createView();
    // How far the deck has drifted, in billows, and how hard the sun glares.
    const drift = uniform(0);
    const glare = uniform(0.4);
    const p = centred(uv, resolution);
    // As a scene's sky the horizon is the scene's; on its own it is kept low on the screen,
    // to leave the sky room.
    const horizon = pinned ? view.horizon : clamp(view.horizon, 0.34, 0.52);
    const v = uv.y.sub(horizon);
    const d = skyward(p.x, v);

    // The air: deep overhead, pale along the horizon, and below it the haze sinking back
    // into the background.
    const deep = mix(mix(background, stops[0], 0.2).mul(0.62), mix(background, stops[0], 0.42), light);
    const pale = mix(mix(background, stops[1], 0.34), mix(background, vec3(1), 0.7), light);
    const air = (up) => mix(
      mix(pale, deep, smoothstep(0, 0.62, up.max(0).pow(0.6))),
      mix(background.mul(0.8), background, light),
      smoothstep(0, 0.35, up.negate()),
    );

    // The sun, and the glare round it that lights the haze.
    const s = vec2(p.x.sub(SUN[0]), v.sub(SUN[1]));
    const from = length(s);
    const face = mix(mix(stops[2], vec3(1), 0.7), mix(stops[2], vec3(1), 0.55), light);
    const halo = exp(from.mul(-9)).mul(0.5).add(exp(from.mul(-2.6)).mul(0.16)).mul(glare.mul(0.5).add(0.75));
    const disc = smoothstep(DISC, DISC - 0.004, from);

    // The deck: a flat layer far overhead, read where the line of sight meets it, so that
    // its billows are large overhead and small and close-packed towards the horizon. It is
    // soft, so it is worked out at half the screen's resolution.
    const reach = d.y.max(0.01);
    const over = vec2(d.x, d.z).div(reach).mul(BILLOWS).add(vec2(drift, drift.mul(0.35)));
    const billow = (at) => mx_fractal_noise_float(vec3(at, time.mul(0.012)), 4, 2, 0.5).mul(0.5).add(0.5);
    const here = billow(over);
    const sunward = vec2(SUN[0], 0.6).normalize();
    const lit = clamp(here.sub(billow(over.add(sunward.mul(THROUGH)))).mul(2.2).add(0.55), 0, 1);
    const cover = smoothstep(1 - COVER, 1 - COVER + 0.22, here).mul(smoothstep(LOST[0], LOST[1], d.y));
    const cloud = atScale(vec4(lit, cover, 0, 1), 0.5);
    const bright = mix(mix(stops[1], vec3(1), 0.55), mix(background, vec3(1), 0.85), light);
    const shaded = mix(mix(background, stops[0], 0.3).mul(0.9), mix(background, stops[0], 0.3), light);
    // Cloud near the sun is lit through.
    const body = mix(shaded, bright, cloud.x).add(face.mul(exp(from.mul(-4)).mul(0.25)));

    let colour = air(v.div(0.5)).add(face.mul(halo).mul(mix(1, 0.35, light)));
    colour = mix(colour, face, disc);
    // Far off, the cloud takes the colour of the haze it is seen through.
    colour = mix(colour, mix(pale, body, smoothstep(LOST[0], 0.26, d.y)), cloud.y.mul(0.92));

    return {
      colour: colour.add(dither()),
      // The ridge's curtains are painted as the empty air, and its lines fade into it.
      veil: () => air(screenUV.y.oneMinus().sub(horizon).div(0.5)),
      solid: true,
      frame: ({ dt, camera, shared }) => {
        view.update(camera);
        const energy = shared.signals.energy?.value ?? 0.4;
        drift.value += dt * (0.012 + 0.05 * energy);
        glare.value = follow(glare.value, energy, dt, 3);
      },
    };
  },
};

// A summer's day: clear air, deep blue overhead and paler towards the horizon, and a few
// bright clouds far overhead, small and close together where they near the horizon. The
// cloud drifts faster as the music fills out. On a dark palette it is the same sky at night.
import { clamp, mix, mx_fractal_noise_float, screenUV, smoothstep, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { centred, createView, dither, skyward } from '../lib/backdrop-kit.js';

// The air takes the palette's first colour: deepened overhead, by raising it to this power,
// and mixed this far towards white along the horizon. It is at its deepest this many half
// picture heights above the horizon.
const DEEPENED = 1.45;
const PALED = 0.24;
const DEEPEST = 0.75;
// By night the air is the background mixed this far towards the palette's first colour
// along the horizon, and overhead that much again but dimmed to this.
const NIGHT = 0.25;
const NIGHT_DIM = 0.5;
// The clouds lie in a layer far overhead: how many of their billows fit in the layer's own
// height over the eye, how much of the sky they fill (0 to 1), how soft their edges are,
// as a share of the way from no cloud to all cloud, and the heights, as the upward part
// of a direction, between which they are lost along the horizon. The layer bows down
// towards the horizon, by this much of its height, so that a cloud far off is small but
// keeps its shape, where on a flat layer it would be drawn out into a streak.
const BILLOWS = 1.5;
const COVER = 0.39;
const EDGE = 0.06;
const LOST = [0.004, 0.06];
const BOWED = 0.3;
// The sun is out of the picture, up and to the left. Which way that is across the layer,
// how far towards it a cloud is looked through to tell its lit side from its shaded, and
// how far a cloud's shaded side is mixed from white towards the air's colour.
const SUNWARD = [-0.5, 0.85];
const THROUGH = 0.12;
const SHADED = 0.32;
// Far off, a cloud takes the colour of the air it is seen through, up to this height.
const AFAR = 0.16;
// How fast the layer drifts, in billows a second, at rest and at the music's fullest, and
// how fast its billows change shape as they go.
const DRIFT = [0.012, 0.062];
const CHANGE = 0.012;

export default {
  name: 'summer',
  build: ({ uv, background, stops, light, resolution, time, pinned, atScale }) => {
    const view = createView();
    // How far the layer has drifted, in billows.
    const drift = uniform(0);
    const p = centred(uv, resolution);
    // As a scene's sky the horizon is the scene's; on its own it is kept low on the screen,
    // to leave the sky room.
    const horizon = pinned ? view.horizon : clamp(view.horizon, 0.34, 0.52);
    const v = uv.y.sub(horizon);
    const d = skyward(p.x, v);

    // The air: deep overhead, paler along the horizon, and below it sinking back into the
    // background.
    const deep = mix(mix(background, stops[0], NIGHT * 2).mul(NIGHT_DIM), stops[0].pow(DEEPENED), light);
    const pale = mix(mix(background, stops[0], NIGHT), mix(stops[0], vec3(1), PALED), light);
    const air = (up) => mix(
      mix(pale, deep, smoothstep(0, DEEPEST, up.max(0).pow(0.6))),
      mix(background.mul(0.8), background, light),
      smoothstep(0, 0.35, up.negate()),
    );

    // The clouds, read where the line of sight meets their layer, so that they are large
    // overhead and smaller and closer together towards the horizon. A cloud is lit on the side
    // it turns to the sun. Worked out at half the screen's resolution.
    const reach = d.y.max(0).add(BOWED);
    const over = vec2(d.x, d.z).div(reach).mul(BILLOWS).add(vec2(drift, drift.mul(0.35)));
    const billow = (at) => mx_fractal_noise_float(vec3(at, time.mul(CHANGE)), 5, 2, 0.5).mul(0.5).add(0.5);
    const here = billow(over);
    const sunward = vec2(...SUNWARD).normalize();
    const lit = clamp(here.sub(billow(over.add(sunward.mul(THROUGH)))).mul(2.4).add(0.72), 0, 1);
    const cover = smoothstep(1 - COVER, 1 - COVER + EDGE, here).mul(smoothstep(LOST[0], LOST[1], d.y));
    const cloud = atScale(vec4(lit, cover, 0, 1), 0.5);
    const bright = mix(mix(background, mix(stops[0], vec3(1), 0.7), 0.55), vec3(1), light);
    const shaded = mix(bright, deep, SHADED);
    const body = mix(shaded, bright, cloud.x);

    const clear = air(v.div(0.5));
    const colour = mix(clear, mix(pale, body, smoothstep(LOST[0], AFAR, d.y)), cloud.y);

    return {
      colour: colour.add(dither()),
      // The ridge's curtains are painted as the empty air, and its lines fade into it.
      veil: () => air(screenUV.y.oneMinus().sub(horizon).div(0.5)),
      solid: true,
      frame: ({ dt, camera, shared }) => {
        view.update(camera);
        const energy = shared.signals.energy?.value ?? 0.4;
        drift.value += dt * (DRIFT[0] + (DRIFT[1] - DRIFT[0]) * energy);
      },
    };
  },
};

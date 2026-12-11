// The sky of a world with no air: black, crowded with stars that do not twinkle, right
// down to the horizon, and the Earth hanging in it, a small bright ball of sea, land and
// cloud, lit from one side and turning slowly, with a thin shell of air round it that
// glows with the music. On a light palette it is the same sky drawn on paper, the Earth
// pale in it.
import { clamp, cos, dot, exp, length, mix, mx_fractal_noise_float, normalize, screenUV, sin, smoothstep, sqrt, uniform, vec2, vec3 } from 'three/tsl';
import { centred, createView, dither, follow, stars } from '../lib/backdrop-kit.js';

// The Earth: where it hangs, in picture heights to the right of straight ahead and above
// the horizon, how big its disc is, in picture heights, and where its light comes from, as
// a direction from it: to the right, upwards and towards the eye.
const AT = [0.3, 0.27];
const SIZE = 0.085;
const LIT = [-0.8, 0.36, 0.48];
// How soft its edge is, in picture heights, and how soft the edge of its night, as a part
// of its facing the light.
const EDGE = 0.002;
const NIGHT_EDGE = 0.12;
// The axis it turns about, leaning from the upright, and how many radians a second it turns.
const AXIS = [0.39, 0.92, 0];
const TURNS = 0.012;
// Its face: how many lands lie across it and how much of it is land; how many clouds lie
// across it, how much of it they cover (between these values of their own picture), and
// how fast they drift over the lands; and how near its poles the ice begins.
const LANDS = 1.5;
const LAND = [0.02, 0.1];
const CLOUDS = 2.6;
const CLOUDED = [0.02, 0.45];
const CLOUD_DRIFT = 0.006;
const ICE = [0.78, 0.9];
// Its own colours, each mixed this far towards one of the palette's.
const SEA = [0.03, 0.16, 0.42];
const SHORE = [0.2, 0.34, 0.12];
const INLAND = [0.5, 0.42, 0.26];
const DYED = 0.3;
// The shell of air: how far outside the disc it glows, as a share of the disc's radius,
// and how bright, at rest and at the music's fullest.
const SHELL = 0.09;
const SHELL_BRIGHT = [0.5, 1.1];
// The sky: how dark space is, as a share of the background, and the stars, in two sizes:
// how many cells of each fit the picture's height, and how many of the cells hold one.
const SPACE = 0.12;
const STARS = [{ cells: 96, share: 0.27, seed: 3, size: 0.9 }, { cells: 30, share: 0.2, seed: 21, size: 1.5 }];

// The point `p` turned `angle` radians about the unit axis `axis`.
const turned = (p, axis, angle) => p.mul(cos(angle)).add(axis.cross(p).mul(sin(angle))).add(axis.mul(dot(axis, p)).mul(cos(angle).oneMinus()));

export default {
  name: 'earthrise',
  build: ({ uv, background, stops, light, resolution, time, pinned }) => {
    const view = createView();
    const glow = uniform(0.4);
    const p = centred(uv, resolution);
    // As a scene's sky the horizon is the scene's; on its own it is kept low on the screen,
    // to leave the sky room.
    const horizon = pinned ? view.horizon : clamp(view.horizon, 0.3, 0.5);
    const v = uv.y.sub(horizon);

    // Space, by night; by day the paper. Below the horizon it sinks back into the background.
    const space = mix(background.mul(SPACE), background, light);
    const air = (up) => mix(space, mix(background.mul(0.6), background, light), smoothstep(0, 0.4, up.negate()));
    let colour = air(v);

    // The stars, steady, down to the horizon.
    let starLight = stars(p, { ...STARS[0], resolution });
    starLight = starLight.add(stars(p, { ...STARS[1], resolution }));
    const starry = mix(stops[1], vec3(1), 0.8).mul(starLight).mul(smoothstep(0, 0.012, v));
    colour = mix(colour.add(starry), mix(colour, stops[0], starLight.mul(0.5).min(1).mul(smoothstep(0, 0.012, v))), light);

    // The Earth: a ball, its face read where the eye meets it and turned about its axis.
    const at = p.sub(vec2(AT[0], horizon.sub(0.5).add(AT[1]))).div(SIZE);
    const from = length(at);
    const disc = smoothstep(1, 1 - EDGE / SIZE, from);
    const n = vec3(at, sqrt(from.mul(from).oneMinus().max(0)));
    const axis = normalize(vec3(...AXIS));
    const face = turned(n, axis, time.mul(TURNS));
    const sun = normalize(vec3(...LIT));
    const day = smoothstep(-NIGHT_EDGE, NIGHT_EDGE, dot(n, sun));

    const dye = (own, stop) => mix(vec3(...own), stop, DYED);
    const high = mx_fractal_noise_float(face.mul(LANDS).add(7.3), 4, 2, 0.55);
    const land = smoothstep(LAND[0], LAND[1], high);
    const ground = mix(dye(SHORE, stops[1]), dye(INLAND, stops[2]), smoothstep(LAND[1], LAND[1] + 0.25, high));
    let surface = mix(dye(SEA, stops[0]), ground, land);
    surface = mix(surface, vec3(0.92, 0.95, 1), smoothstep(ICE[0], ICE[1], dot(face, axis).abs()));
    const drift = turned(face, axis, time.mul(CLOUD_DRIFT));
    const cloud = smoothstep(CLOUDED[0], CLOUDED[1], mx_fractal_noise_float(vec3(drift.x, drift.y.mul(1.9), drift.z).mul(CLOUDS).add(19.1), 4, 2.1, 0.55));
    surface = mix(surface, vec3(1), cloud.mul(0.9));
    // The air over it pales its rim, and the sea glints where the light bounces to the eye.
    // Both are kept to the disc: far outside it they would grow past what a number holds.
    const rim = from.min(1).pow(6);
    const hazy = mix(surface, mix(dye(SEA, stops[0]), vec3(1), 0.6), rim.mul(0.6));
    const glint = dot(normalize(sun.add(vec3(0, 0, 1))), n).clamp(0, 1).pow(40).mul(land.oneMinus()).mul(cloud.oneMinus()).mul(0.5);
    const lit = hazy.mul(mix(0.75, 1.15, n.z)).add(glint);
    const night = hazy.mul(0.02);
    const ball = mix(mix(night, lit, day), mix(background, mix(night, lit, day), 0.55), light);

    // The shell of air round it, brightest on the day side.
    const shell = exp(from.sub(1).max(0).div(SHELL).negate()).mul(smoothstep(-0.4, 0.5, dot(normalize(vec3(at, 0.2)), sun)));
    const bright = mix(SHELL_BRIGHT[0], SHELL_BRIGHT[1], glow);
    const up = smoothstep(0, 0.012, v);
    colour = colour.add(mix(dye(SEA, stops[0]), vec3(1), 0.45).mul(shell).mul(bright).mul(light.oneMinus()).mul(up));
    colour = mix(colour, ball, disc.mul(up));

    return {
      colour: colour.add(dither()),
      // The ridge's curtains are painted as the empty sky, and its lines fade into it.
      veil: () => air(screenUV.y.oneMinus().sub(horizon)),
      solid: true,
      frame: ({ dt, camera, shared }) => {
        view.update(camera);
        glow.value = follow(glow.value, shared.signals.energy?.value ?? 0.4, dt, 2);
      },
    };
  },
};

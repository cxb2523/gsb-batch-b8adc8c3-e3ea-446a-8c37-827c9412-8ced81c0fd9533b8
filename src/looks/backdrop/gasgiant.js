// Another world's sky: a great banded planet low over the horizon, half lit, its rings
// tilted across it and its lower limb sinking into the haze, with stars beyond. The bands
// slide round as the music plays, and the rings glitter with the treble. On a light
// background, the planet in ink on the page.
import { abs, clamp, dot, exp, length, mix, mx_noise_float, normalize, rotate, sin, smoothstep, sqrt, uniform, vec2, vec3 } from 'three/tsl';
import { centred, createView, dither, follow, lift, signal, stars } from '../lib/backdrop-kit.js';

// Where the planet's middle is: picture heights to the right of straight ahead and above
// the horizon. And its radius, in picture heights.
const PLANET = [0.36, 0.125];
const RADIUS = 0.14;
// The way the light falls on it, from the upper left and a little in front.
const LIGHT = [-0.84, 0.36, 0.3];
// The rings: how far they are tipped from level, in radians, how flat they are seen, and
// the radii, in the planet's own, between which they lie.
const TIP = -0.36;
const FLAT = 0.24;
const RINGS = [1.32, 2.25];

export default {
  name: 'gasgiant',
  build: ({ uv, background, stops, light, resolution, time, pinned, signals }) => {
    const view = createView();
    // How far the bands have slid round, and how brightly the planet's air glows.
    const spin = uniform(0);
    const glow = uniform(0.4);
    const p = centred(uv, resolution);
    const horizon = pinned ? view.horizon : clamp(view.horizon, 0.4, 0.6);
    const v = uv.y.sub(horizon);

    // The sky: dark overhead, a band of haze glowing along the horizon, stars above it.
    const hazy = mix(background, mix(stops[0], stops[1], 0.5), 0.36);
    const haze = exp(v.abs().mul(-7));
    const air = mix(mix(background.mul(0.5), background.mul(0.32), smoothstep(0, 0.5, v)), hazy, haze);
    const twinkle = signal(signals, 'treble').mul(0.4).add(0.12);
    const starLight = stars(p, { cells: 64, share: 0.3, seed: 11, resolution, size: 0.9, time, twinkle }).mul(0.6)
      .add(stars(p, { cells: 26, share: 0.22, seed: 12, resolution, size: 1.2, time, twinkle }))
      .mul(smoothstep(0.02, 0.2, v));

    // The planet, as a ball: the point of its face under this pixel, lit from one side.
    const q = vec2(p.x.sub(PLANET[0]), v.sub(PLANET[1])).div(RADIUS);
    const r = length(q);
    const inside = smoothstep(1, 0.985, r);
    const n = vec3(q, sqrt(r.mul(r).oneMinus().max(0)));
    const sun = normalize(vec3(...LIGHT));
    const day = smoothstep(-0.12, 0.3, dot(n, sun));
    // Bands along its lines of latitude, which lie tipped as the rings do, their edges
    // wandering and the whole sliding slowly round.
    const turned = rotate(q, TIP);
    const round = turned.x.div(sqrt(turned.y.mul(turned.y).oneMinus().max(0.02))).mul(1.2).add(spin);
    const wander = mx_noise_float(vec2(round.mul(1.6), turned.y.mul(5))).mul(0.07);
    const band = sin(turned.y.add(wander).mul(17)).mul(0.5).add(0.5);
    const storm = mx_noise_float(vec2(round.mul(3.1), turned.y.mul(11).add(3))).mul(0.5).add(0.5);
    const face = mix(mix(stops[0], stops[1], band), mix(stops[2], vec3(1), 0.35), smoothstep(0.55, 0.9, band.mul(0.6).add(storm.mul(0.4))));
    // Darker towards its edge, and its own night side barely lit by the sky.
    const ball = face.mul(mix(0.06, 1, day)).mul(mix(0.55, 1, n.z));
    // A thin shell of air glowing along the lit edge.
    const rim = exp(abs(r.sub(1)).mul(-26)).mul(smoothstep(-0.2, 0.5, dot(normalize(vec3(q, 0.2)), sun))).mul(glow.mul(0.5).add(0.5));

    // The rings: a flat disc round the planet's middle, seen nearly edge on. `across` is
    // how far out a point of it is, in the planet's radii. Their near half passes in front
    // of the planet, their far half behind it, and the planet's shadow falls across them.
    const across = length(vec2(turned.x, turned.y.div(FLAT)));
    const grooves = sin(across.mul(46)).mul(0.5).add(0.5).mul(0.45).add(sin(across.mul(13).add(1.3)).mul(0.5).add(0.5).mul(0.55));
    const gap = smoothstep(0.02, 0.05, abs(across.sub(1.86)));
    const ringed = smoothstep(RINGS[0], RINGS[0] + 0.05, across).mul(smoothstep(RINGS[1], RINGS[1] - 0.08, across)).mul(gap).mul(grooves.mul(0.7).add(0.3));
    const near = smoothstep(-0.01, 0.01, turned.y.negate());
    const shadowed = smoothstep(0.9, 1.15, abs(rotate(q, -0.55).y)).oneMinus().mul(smoothstep(0, 0.3, rotate(q, -0.55).x));
    const glitter = sin(across.mul(210).add(time.mul(3))).mul(0.5).add(0.5).mul(signal(signals, 'treble')).mul(0.5).add(0.85);
    const ringLight = mix(stops[1], vec3(1), 0.55).mul(ringed).mul(mix(1, 0.12, shadowed)).mul(glitter);
    const ringShows = ringed.mul(mix(inside.oneMinus(), 1, near));

    // Put together: the stars, the planet over them, the rings where they show, and the
    // haze along the horizon over the planet's foot.
    let night = air.add(vec3(starLight.mul(inside.oneMinus())));
    night = mix(night, ball, inside).add(mix(stops[1], vec3(1), 0.4).mul(rim.mul(0.5)));
    night = mix(night, ringLight, ringShows.mul(0.9));
    night = mix(night, hazy, haze.mul(0.75));
    // On the page: the planet a pale disc with its bands and its night side in ink.
    const inked = clamp(inside.mul(mix(0.75, band.mul(0.3).add(0.08), day)).add(ringShows.mul(0.55)).add(starLight.mul(0.8)), 0, 1);
    const paper = lift(mix(background, vec3(1), inside.mul(0.35)), stops[0], inked, light);
    return {
      colour: mix(night, paper, light).add(dither()),
      // The ridge's curtains are solid, so nothing of the sky shows through the ridge.
      veil: () => mix(background.mul(0.6), background, light),
      solid: true,
      frame: ({ dt, camera, shared }) => {
        view.update(camera);
        const s = shared.signals;
        spin.value += dt * (0.004 + 0.02 * (s.energy?.value ?? 0.4));
        glow.value = follow(glow.value, s.level?.value ?? 0.4, dt, 1.2);
      },
    };
  },
};

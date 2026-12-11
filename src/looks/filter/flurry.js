// Snow falling through the whole picture, near and far: big soft flakes drifting past the
// eye, smaller ones among the rows, and the finest far behind them. The flakes stay where
// they are in the world as the camera turns, and pass in front of the ridge and behind it.
// The snow falls faster as the music fills out, is blown sideways on the bass, and a few
// flakes glint with the treble. On a light background, grey flakes of ash.
import { exp, float, mix, pow, sin, smoothstep, step, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { follow, hash21, hash22 } from '../lib/backdrop-kit.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { signal } from '../lib/filter-kit.js';
import { weatherOf } from '../lib/filter-weather.js';

// The layers: how far from the eye (world units), how wide their cells (world units, one
// flake to a cell at most), the share of cells that hold one, and how fast each falls
// against the others.
const LAYERS = [
  [2.5, 1.3, 0.35, 1.25],
  [4.5, 1.1, 0.5, 1.1],
  [7.5, 1, 0.6, 1],
  [12, 0.9, 0.7, 0.9],
  [19, 0.85, 0.75, 0.8],
  [30, 0.8, 0.8, 0.72],
  [46, 0.8, 0.8, 0.65],
];
// The smallest and largest flake's radius (world units).
const FLAKE = [0.02, 0.06];
// How fast the snow falls (world units a second), at rest and how much more as the music
// fills out; how fast it is blown sideways, and how much more on the bass.
const FALL = [0.55, 0.9];
const WIND = [0.3, 1.8];
// How quickly the light of a far flake fades (per world unit along the line of sight).
const FADE = 0.035;

export default {
  name: 'flurry',
  build: (context) => {
    const { colour, uv, stops, light, signals, time } = context;
    const treble = signal(signals, 'treble');
    // How far the snow has fallen and been blown, in world units.
    const fall = uniform(0);
    const wind = uniform(0);
    let gust = 0;
    const weather = weatherOf(context);

    // The light of the flakes, and how much of the picture they cover.
    let glow = float(0);
    let cover = float(0);
    LAYERS.forEach(([radius, cell, share, pace], i) => {
      const l = weather.layer(radius, cell, vec2(wind, fall.mul(pace)));
      const n = hash22(l.id.add(i * 17.3));
      const k = hash21(l.id.add(i * 5.1 + 2.7));
      const held = step(hash21(l.id.add(i * 3.7 + 9.9)), share);
      // Each flake sways a little either side of its place, inside its own cell.
      const sway = sin(time.mul(mix(0.4, 0.9, k)).add(k.mul(40))).mul(0.12);
      const centre = n.mul(0.5).add(0.25).add(vec2(sway, 0));
      const off = l.inCell.sub(centre).mul(l.size).length();
      const radius0 = mix(FLAKE[0], FLAKE[1], pow(k, 2.5));
      // A flake smaller than a pixel is spread over one, as dim as it is small.
      const soft = radius0.max(l.pixel.mul(0.7));
      const flake = exp(off.div(soft).pow(2).negate()).mul(radius0.div(soft).pow(2)).mul(held);
      // A few flakes catch the light as the treble glitters.
      const glint = step(0.86, k).mul(treble).mul(sin(time.mul(17).add(n.x.mul(60))).mul(0.5).add(0.5));
      const seen = flake.mul(weather.shows(l.t)).mul(exp(l.t.mul(-FADE))).mul(smoothstep(-0.6, 0, l.height));
      glow = glow.add(seen.mul(glint.mul(1.5).add(0.75)));
      cover = cover.add(seen);
    });

    const snow = mix(stops[0], vec3(1), 0.82);
    const ash = mix(stops[0].mul(0.35), vec3(0.28), 0.6);
    const lit = colour.rgb.add(snow.mul(glow));
    const inked = mix(colour.rgb, ash, cover.mul(0.9).min(1));
    const output = vec4(mix(lit, inked, light), 1);

    function frame({ dt, shared }) {
      const s = shared.signals;
      fall.value += dt * (FALL[0] + FALL[1] * (s.energy?.value ?? 0.5));
      gust = follow(gust, s.bass?.value ?? 0, dt, 0.8);
      wind.value += dt * (WIND[0] + WIND[1] * gust);
    }

    // A filter after this one sees the backdrop as it was (the flakes aside, which are
    // small and few).
    const ground = groundOf(context);
    return { output: handOn(output, ground), frame };
  },
};

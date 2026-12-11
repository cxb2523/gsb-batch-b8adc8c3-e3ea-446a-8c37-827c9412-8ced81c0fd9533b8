// A warm night: dark overhead with a few stars, and the glow of a fire low down behind the
// ridge. On a light background, a page warmed where the glow would be. The `sparks` object
// is the fire's cinders, rising off the ridge in front of it.
import { exp, mix, smoothstep, vec3 } from 'three/tsl';
import { centred, dither, stars } from '../lib/backdrop-kit.js';

export default {
  name: 'cinders',
  colour: ({ uv, background, stops, light, resolution, time }) => {
    const p = centred(uv, resolution);
    const fire = mix(stops[2], vec3(1, 0.45, 0.15), 0.5);
    const glow = exp(p.y.add(0.1).max(0).mul(-5)).mul(0.16).mul(smoothstep(-0.5, -0.1, p.y));
    const night = mix(background.mul(0.75), background.mul(0.45), smoothstep(-0.3, 0.5, p.y)).add(fire.mul(glow))
      .add(vec3(stars(p, { cells: 46, share: 0.14, seed: 6, resolution, time, twinkle: 0.2 }).mul(0.3).mul(smoothstep(0.05, 0.35, p.y))));
    const page = mix(background, mix(background, fire, 0.12), glow.mul(4));
    return mix(night, page, light).add(dither());
  },
};

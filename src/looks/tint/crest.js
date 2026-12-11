// The palette as it is written, with the tops of the loudest peaks catching the light: the
// tallest twentieth of the picture lifts a little towards white (towards ink on a light
// background), and further on a beat.
import { mix, smoothstep } from 'three/tsl';
import { contrast, rampPlain } from '../lib/colour.js';

// How far the tops lift, at rest and on a beat.
const LIFT = [0.3, 0.65];

export default {
  name: 'crest',
  colour: ({ t, height, stops, light, signals }) => {
    const top = smoothstep(signals.hot.sub(0.04), signals.hot.add(0.1), height);
    return mix(rampPlain(stops, t), contrast(light), top.mul(signals.beat.mul(LIFT[1] - LIFT[0]).add(LIFT[0])));
  },
};

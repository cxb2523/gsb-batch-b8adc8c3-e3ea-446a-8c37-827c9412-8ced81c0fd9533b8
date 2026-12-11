// The palette as it is written, with the rhythm drawn into it: a row cut on a beat is a
// shade brighter than its neighbours (darker on a light background) and stays so as it
// travels back, so the stack carries a faint ruler of the last few bars.
import { mix, smoothstep, varying } from 'three/tsl';
import { contrast, rampPlain } from '../lib/colour.js';

// How far a row cut on a beat lifts towards white, or towards ink.
const LIFT = 0.5;

export default {
  name: 'wake',
  colour: ({ t, row, stops, light }) => {
    const struck = smoothstep(0.45, 0.8, varying(row.born.beat));
    return mix(rampPlain(stops, t), contrast(light), struck.mul(LIFT));
  },
};

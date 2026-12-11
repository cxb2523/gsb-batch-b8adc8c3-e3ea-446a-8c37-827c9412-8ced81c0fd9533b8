// The palette as it is written at the front, each row a little fainter than the one before
// it as they go back, so the stack reads as depth without any colour turning into another.
import { mix } from 'three/tsl';
import { rampPlain } from '../lib/colour.js';

// How much of the furthest row is given up to the background.
const FAINT = 0.8;

export default {
  name: 'recede',
  colour: ({ t, far, stops, background }) => mix(rampPlain(stops, t), background, far.pow(1.2).mul(FAINT)),
};

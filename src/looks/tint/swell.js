// The palette as it is written, riding the music: in a quiet passage only the tallest peaks
// reach its last colour, and as the sound fills out that colour comes down the slopes to
// meet them. The colours themselves are never changed.
import { clamp } from 'three/tsl';
import { rampPlain } from '../lib/colour.js';

// How far up the palette a point of a given height is carried, in a lull and at the
// music's fullest: under 1 the top colour is out of reach, over 1 it starts lower down.
const CARRY = [0.8, 1.4];

export default {
  name: 'swell',
  colour: ({ t, stops, signals }) => rampPlain(stops, clamp(t.mul(signals.energy.mul(CARRY[1] - CARRY[0]).add(CARRY[0])), 0, 1)),
};

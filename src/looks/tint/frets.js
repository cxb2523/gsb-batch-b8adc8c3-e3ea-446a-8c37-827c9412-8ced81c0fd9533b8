// Five bands across a row, in the colours of a note highway's five lanes: green, red,
// yellow, blue and orange, left to right, whatever the palette. Where two bands meet, one
// blends into the next over a short way.
import { mix, smoothstep, vec3 } from 'three/tsl';
import { hex } from '../lib/colour.js';
import { FRETS, LANES } from '../lib/frets.js';

// The share of a row's width over which one band blends into the next.
const BLEND = 0.012;
// How far the colours are deepened towards black on a light background, to hold as ink.
const DEEPEN = 0.25;

export default {
  name: 'frets',
  colour: ({ along, light }) => {
    let colour = hex(FRETS[0]);
    for (let i = 1; i < LANES; i++) colour = mix(colour, hex(FRETS[i]), smoothstep(i / LANES - BLEND / 2, i / LANES + BLEND / 2, along));
    return mix(colour, vec3(0), light.mul(DEEPEN));
  },
};

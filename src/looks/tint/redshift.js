// Colour by age, as on a graph that plots a signal's history in fading traces: the newest
// row a clear blue, then violet, pink and orange as rows go back, the oldest a deep red.
// A shape that draws the ridge twice has the run split between its copies: the first in
// the cool foreground colours, blue to pink, the second in the warm ones behind them,
// orange to deep red, each going through its half from its newest row to its oldest.
// Colours of its own, not the palette's; on a light background they are the same run in
// darker inks.
import { mix, select } from 'three/tsl';
import { rampN } from '../lib/colour.js';

// From the newest row to the oldest, on a dark background and on a light one.
const WHOLE = { dark: ['#3d5bff', '#8b4cf4', '#d24bc0', '#ea4a26', '#a81004'], light: ['#1f33c8', '#5a1fb8', '#a3157f', '#b8300c', '#7a0a02'] };
// The two halves, for a ridge drawn twice.
const COOL = { dark: ['#3d5bff', '#6a54fa', '#8b4cf4', '#d24bc0'], light: ['#1f33c8', '#3a28c0', '#5a1fb8', '#a3157f'] };
const WARM = { dark: ['#f2702a', '#ea4a26', '#c42410', '#8c0c02'], light: ['#c0500c', '#b8300c', '#961a06', '#6a0802'] };

const run = (colours, age, light) => mix(rampN(colours.dark, age), rampN(colours.light, age), light);

export default {
  name: 'redshift',
  colour: ({ age, light, copy, copies = 1 }) => (copies > 1
    ? select(copy.greaterThan(0.5), run(WARM, age, light), run(COOL, age, light))
    : run(WHOLE, age, light)),
};

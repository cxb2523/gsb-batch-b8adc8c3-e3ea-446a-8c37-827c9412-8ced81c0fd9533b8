// The whole ridge as one sheet of liquid metal: every row joined to the next in a single
// polished surface that mirrors a studio of bright lights, or the backdrop's picture, and
// ripples with the bass. The tint is the metal's colour.
import { METAL_SURFACE, metalSkin } from '../lib/line-metal.js';

export default {
  name: 'mercury',
  build: (c) => metalSkin(c),
  surface: METAL_SURFACE,
};

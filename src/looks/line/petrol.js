// The ridge as one sheet of liquid metal under a film of oil: the same polished surface as
// mercury, in rainbows that run with the angle it is seen from and drift slowly across it.
import { METAL_SURFACE, metalSkin } from '../lib/line-metal.js';

export default {
  name: 'petrol',
  build: (c) => metalSkin(c, { film: true }),
  surface: METAL_SURFACE,
};

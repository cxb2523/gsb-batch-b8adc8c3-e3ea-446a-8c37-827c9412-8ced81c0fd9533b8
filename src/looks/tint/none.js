// No tint: the palette as it is written, its three stops up through the height of the
// lines, with nothing added and nothing following the music.
import { rampPlain } from '../lib/colour.js';

export default {
  name: 'none',
  colour: ({ t, stops }) => rampPlain(stops, t),
};

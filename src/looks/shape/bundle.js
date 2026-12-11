// Two bundles of waves, as a tracking instrument plots two signals it is bringing into
// step: seen square on and flat, each row is a sine wave right across the picture with the
// music standing up off it, and each is cut a little further along its wave than the row
// before. So the history fans out into a braid of strands, the newest leading. The ridge
// is drawn twice, and the two braids crawl across the screen at the same speed in opposite
// directions, passing through each other and falling into line now and then. The
// backdrop draws the graph's frame and axes behind them.
import { float, fract, max, select, sin, vec3 } from 'three/tsl';
import { squash } from '../lib/shape-kit.js';

// The picture this shape is drawn for is TALL units high, its middle on the origin, and
// the camera's front view looks at it square on.
const TALL = 9;
// The wave: one cycle every WAVELENGTH units across, its strands AMPLITUDE units either
// side of the middle.
const WAVELENGTH = 7.8;
const AMPLITUDE = 2.2;
// How much louder rows swing wider: the share of the amplitude a silent row keeps, and
// the share a row at full level adds to it.
const QUIET = 0.86;
const LOUD = 0.28;
// Each row is cut 1 / ROWS_PER_CYCLE of a cycle further along the wave than the row
// before. A power of two, so the count of rows cut wraps on a whole number of cycles.
const ROWS_PER_CYCLE = 128;
// The strands run this much wider than the picture, so their ends are never seen.
const OVER = 1.06;
// The highest the music may raise a strand, in units above the middle: just under the
// plot's top rail in the backdrop. A peak eases in towards it rather than crossing it.
const CEILING = 3.25;

export default {
  name: 'bundle',
  // Square on and level, with the picture's height in view and the camera held there,
  // so the strands stay lined up with the backdrop's axes.
  layout: { sleeve: false, tilt: 0, framing: TALL, target: [0, 0, 0], orbit: { azimuth: [0, 0], polar: [90, 90] } },
  // The first braid travels to the right, the second to the left.
  copies: 2,
  place: ({ along, height, row, cuts, phase, resolution, copy }) => {
    const x = along.sub(0.5).mul(resolution.x.div(resolution.y).mul(TALL * OVER));
    // How many rows along the wave this row was cut: the live row moves on smoothly
    // towards the next cut; a history row keeps the place it was cut at.
    const cut = select(row.live, cuts.add(phase), row.serial.add(1));
    const turn = fract(cut.div(ROWS_PER_CYCLE)).mul(Math.PI * 2);
    const swing = row.born.level.clamp(0, 1).mul(LOUD).add(QUIET).mul(AMPLITUDE);
    const way = select(copy.greaterThan(0.5), float(-1), float(1));
    const wave = sin(x.mul((Math.PI * 2) / WAVELENGTH).sub(turn.mul(way))).mul(swing);
    return vec3(x, wave.add(squash(height, max(float(CEILING).sub(wave), 0.05))), float(0));
  },
};

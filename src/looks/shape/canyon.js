// A gorge between two walls of sound: the ridge stood on end at either hand, bass at the
// foot of both walls and treble at their rims, with the peaks reaching across the gap.
import { float, select, vec3 } from 'three/tsl';
import { squash } from '../lib/shape-kit.js';

// Half the width of the gorge, and the height of its walls.
const GAP = 5;
const WALL = 9;

export default {
  name: 'canyon',
  // Level and halfway up the walls, which run from the foot of the picture to its head.
  layout: { sleeve: false, fits: true, tilt: 0, framing: 9, target: [0, WALL / 2, -8], orbit: { azimuth: [-20, 20], polar: [60, 120] } },
  copies: 2,
  place: ({ along, height, row, copy, fit }) => {
    // The second copy is the wall on the other hand.
    const side = select(copy.greaterThan(0.5), float(1), float(-1));
    // The walls close in a little on a row cut with a kick drum, and stay so as it goes.
    const gap = fit.x.mul(GAP).mul(float(1).sub(row.born.beat.mul(0.12)));
    return vec3(side.mul(gap.sub(squash(height, fit.x.mul(GAP * 0.9)))), along.mul(WALL).mul(fit.y), row.z);
  },
};

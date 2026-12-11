// A hallway with sound on every side: the ridge runs along the floor and up the wall on
// the right, and a second one, turned end for end, along the ceiling and down the wall on
// the left, so the eye looks down a passage whose four sides all reach for its middle.
import { clamp, float, max, min, select, vec3 } from 'three/tsl';
import { nearZ, squash } from '../lib/shape-kit.js';

// The passage's width and height in a 16:9 picture; in a taller one it is made narrower
// and taller to match.
const WIDE = 16;
const TALL = 9;
// Each side keeps this share of its length clear at either end, the spectrum drawn
// together into what is left, so that neither its bass nor its treble sits in a corner.
const INSET = 0.1;
// A peak may come this share of the way to the line where it would meet its neighbour's.
const KEEP = 0.9;

// The first half of a row is the floor and the second the wall: how far a point is along
// its own side, 0 at the side's first corner and 1 at its second.
const sideOf = (along) => select(along.lessThan(0.5), along.mul(2), along.mul(2).sub(1));

export default {
  name: 'hallway',
  // Level and on the passage's middle, far enough back to see all four sides of the
  // nearest row.
  layout: { sleeve: false, fits: true, tilt: 0, framing: 13.5, target: [0, TALL / 2, -9], orbit: { azimuth: [-30, 30], polar: [70, 110] } },
  copies: 2,
  // Every side reads the whole spectrum, bass at its first corner and treble at its
  // second, so each corner has the treble of one side beside the bass of the next.
  fold: (along) => clamp(sideOf(along).sub(INSET).div(1 - 2 * INSET), 0, 1),
  place: ({ along, height, row, u, copy, fit }) => {
    const wide = fit.x.mul(WIDE);
    const tall = fit.y.mul(TALL);
    const wall = along.greaterThanEqual(0.5);
    const s = sideOf(along);
    // The passage is shared out along the lines that run from each corner at 45 degrees
    // and along the middle of its longer way: a peak this far from its nearest corner has just as
    // far to rise before it leaves its side's share. Held short of that, however loud,
    // the sides never cross each other, and peaks shrink to nothing into the corners.
    const corner = min(s, s.oneMinus()).mul(select(wall, tall, wide));
    const room = max(min(corner, min(wide, tall).div(2)).mul(KEEP), 1e-3);
    const h = squash(height, room);
    // From the passage's middle: the floor from left to right, then the wall from its
    // foot up, peaks pointing in.
    const x = select(wall, wide.div(2).sub(h), s.sub(0.5).mul(wide));
    const y = select(wall, s.mul(tall), h).sub(tall.div(2));
    // A row cut with a kick drum is a little smaller all round, and stays so as it goes.
    // The second copy is the first turned half a turn about the passage's middle.
    const scale = row.born.beat.mul(0.08).oneMinus().mul(select(copy.greaterThan(0.5), float(-1), float(1)));
    // Whichever way the rows flow, the nearest is at the same place.
    return vec3(x.mul(scale), y.mul(scale).add(tall.div(2)), row.z.sub(nearZ(u)));
  },
};

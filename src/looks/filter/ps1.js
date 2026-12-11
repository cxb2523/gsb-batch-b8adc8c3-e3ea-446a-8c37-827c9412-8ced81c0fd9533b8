// The picture as an early 3D games console drew it: at a low resolution with no smoothing,
// so every edge is a staircase; in 32 steps of each colour, with a fine ordered dither
// between them; and with what is on each surface drawn as a texture on big flat polygons.
// Such a console drew a texture straight across a polygon, taking no account of how the
// polygon leans away, so what is on a surface bends more the more it leans away from the
// eye, and creases along the polygons' edges, while the outline of every thing stays where
// it is. It could also only put a polygon's corners on whole pixels, so the whole picture
// creeps and snaps a very little; a beat shakes it a little more.
import { abs, clamp, dot, float, floor, fract, pow, rand, select, vec2, vec4 } from 'three/tsl';
import { createCells } from '../lib/filter-cells.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { deepOf } from '../lib/filter-haze-volume.js';
import { bayer4, signal, toDisplay, toLinear } from '../lib/filter-kit.js';

// The size of one pixel, in CSS pixels: in a scene, and where the ridge is on its own, whose
// rows lie too close together for pixels that big.
const BLOCK = 4;
const BLOCK_FLAT = 3;
// How much of a pixel the ridge's lines have to cover, strength and all, for the pixel to
// take the strongest colour inside it.
const COVER = 0.2;
// The steps of each colour.
const LEVELS = 32;
// The side of the squares the screen is cut into, each of them two polygons, in CSS pixels.
const FACET = 96;
// How far what is on a surface bends over a polygon: 1 is as far as it would on the
// console, 0 not at all.
const BEND = 1;
// No corner of a polygon counts as more than this many times nearer or further than the
// point being drawn, so a floor that runs to the horizon bends no further than this.
const LEAN = 3;
// A point is drawn from somewhere else on its surface only if that place is as near as the
// surface's slope says it should be, to within this share: anything else is another thing,
// or the edge of this one.
const SAME = 0.05;
// How far a corner creeps before it snaps back, in the picture's own pixels either way, at
// rest and how much more on a beat; and the fewest and most times it does so in a second.
const CREEP = [0.2, 0.15];
const PACE = [0.1, 0.5];

export default {
  name: 'ps1',
  build: (context) => {
    const { colour, uv, resolution, pixelRatio, depth, camera, time, signals, scenic } = context;
    const beat = signals.hit ?? signal(signals, 'beat');
    const ground = groundOf(context);
    // Only the first filter is shown the scene itself, whose depth lines up with its picture.
    const deep = !colour.isRTTNode && depth ? deepOf(depth, camera) : null;
    const facet = pixelRatio.mul(FACET);
    const side = scenic ? BLOCK : BLOCK_FLAT;
    const block = pixelRatio.mul(side);

    // How far a corner of the polygons, at whole squares `v`, has crept, in squares.
    const creptAt = (v) => {
      const pace = vec2(rand(v.add(3.1)), rand(v.add(7.7))).mul(PACE[1] - PACE[0]).add(PACE[0]);
      const phase = vec2(rand(v), rand(v.add(5.3)));
      const crept = fract(phase.add(time.mul(pace))).sub(0.5).mul(2);
      return crept.mul(beat.mul(CREEP[1]).add(CREEP[0])).mul(side / FACET);
    };
    // The polygon a screen point is in: its square is cut corner to corner into two, and
    // the point has a share in each of its polygon's three corners.
    const polygonAt = (at) => {
      const within = at.mul(resolution).div(facet);
      const square = floor(within);
      const f = fract(within);
      const lower = f.x.add(f.y).lessThan(1);
      return {
        within,
        corners: [square.add(select(lower, vec2(0), vec2(1))), square.add(vec2(1, 0)), square.add(vec2(0, 1))],
        shares: [
          select(lower, float(1).sub(f.x).sub(f.y), f.x.add(f.y).sub(1)),
          select(lower, f.x, float(1).sub(f.y)),
          select(lower, f.y, float(1).sub(f.x)),
        ],
      };
    };
    const toScreen = (squares) => squares.mul(facet).div(resolution);
    // Where in the picture the screen point `at` shows.
    const shownAt = (at) => {
      const { within, corners, shares } = polygonAt(at);
      let crept = vec2(0);
      corners.forEach((v, i) => {
        crept = crept.add(creptAt(v).mul(shares[i]));
      });
      let from = at;
      // The ridge on its own has no surfaces to carry a texture, so nothing there bends.
      if (deep && scenic) {
        // How near the surface at this point is, as one over its distance, which runs
        // evenly across the screen over a flat surface; and how that changes over a
        // square, from whichever neighbour either way is more nearly level with it, so
        // that the edge of the thing does not count as its slope.
        const nearAt = (p) => float(1).div(deep(clamp(p, 0, 1)));
        const near = nearAt(at);
        const step = block.div(resolution);
        const slope = vec2(...[vec2(step.x, 0), vec2(0, step.y)].map((to) => {
          const ahead = nearAt(at.add(to)).sub(near);
          const back = near.sub(nearAt(at.sub(to)));
          return select(abs(ahead).lessThan(abs(back)), ahead, back);
        })).mul(FACET / side);
        // The point's place among the corners is weighed by how far away the surface would
        // be at each, which is what drawing a texture straight across does to it.
        let sum = float(0);
        let moved = vec2(0);
        corners.forEach((v, i) => {
          const there = clamp(near.add(dot(slope, v.sub(within))), near.div(LEAN), near.mul(LEAN));
          const share = shares[i].mul(pow(near.div(there), BEND));
          sum = sum.add(share);
          moved = moved.add(v.mul(share));
        });
        const shift = moved.div(sum).sub(within);
        const there = clamp(at.add(toScreen(shift)), 0, 1);
        const same = abs(nearAt(there).sub(near.add(dot(slope, shift)))).lessThan(near.mul(SAME));
        from = select(same, there, at);
      }
      return clamp(from.add(toScreen(crept)), 0, 1);
    };

    // The middle of the pixel a screen point is in, and the pixel's whole coordinates.
    const pixelOf = (at) => floor(at.mul(resolution).div(block));
    const middle = (at) => pixelOf(at).add(0.5).mul(block).div(resolution);
    // A colour in the console's steps, the dither choosing between neighbours.
    const stepped = (rgb, pixel) => toLinear(floor(toDisplay(rgb).mul(LEVELS - 1).add(bayer4(pixel))).div(LEVELS - 1));

    // A pixel shows the one point at its middle, as the console would have drawn it. The
    // ridge's lines alone are thinner than a pixel and would break up, so a pixel they
    // cover enough of takes the strongest colour inside it.
    const cells = scenic ? null : createCells(context, [side, side], { ground, via: shownAt, mean: true });
    const point = colour.sample(shownAt(middle(uv))).rgb;
    const cell = cells?.at(cells.cellOf(uv));
    const seen = cells ? select(cell.a.greaterThan(COVER), cell.rgb, point) : point;
    const output = handOn(vec4(stepped(seen, pixelOf(uv)), 1), (at) => stepped(ground(middle(at)), pixelOf(at)));
    return { output, frame: () => cells?.frame(), dispose: () => cells?.dispose() };
  },
};

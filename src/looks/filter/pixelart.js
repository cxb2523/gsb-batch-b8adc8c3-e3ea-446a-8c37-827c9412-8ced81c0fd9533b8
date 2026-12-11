// The picture as pixel art: big square pixels in a few shades of each colour, drawn the way
// a pixel artist would. In a scene the near side of every edge, where one thing stands in
// front of another, is drawn darker, and a ridge or corner that faces the eye catches a
// lighter line. Where the ridge is on its own each of its lines is drawn one pixel thick
// however it crosses the pixels, and rows too close together to draw apart are drawn as
// every other one. A beat brightens the lines and the highlights.
import { ceil, clamp, dot, float, floor, max, normalize, select, step, vec2, vec4 } from 'three/tsl';
import { createCells, createGrid } from '../lib/filter-cells.js';
import { groundOf, handOn } from '../lib/filter-ground.js';
import { deepOf } from '../lib/filter-haze-volume.js';
import { fullHueOf, signal, standoutOf, toDisplay, toLinear } from '../lib/filter-kit.js';

// The size of one pixel, in CSS pixels: in a scene, and where the ridge is on its own.
const BLOCK = 5;
const BLOCK_FLAT = 3;
// The shades of a colour, from its darkest to its full strength.
const SHADES = 6;
// How much darker an outline is drawn than what it is on, and how much lighter a highlight.
const OUTLINE = 0.45;
const HIGHLIGHT = 0.3;
// How much nearer than its neighbour a pixel has to be to count as standing in front of
// it, as a share of its distance, beyond this many times the step its own surface takes
// from one pixel to the next: a floor seen from low over it steps a long way.
const EDGE = 0.05;
const STEEP = 2.5;
// The cosine of the angle a surface has to turn through from one pixel to the next, about
// a pixel nearer than its neighbours, to be a ridge that faces the eye.
const TURN = Math.cos((35 * Math.PI) / 180);
// And how much nearer than the two neighbours either side of it such a pixel has to be,
// as a share of its distance: less is a seam between two things that lie nearly level.
const PROUD = 0.003;
// A pixel beside it lies in a notch if it is behind its own neighbours by this share of that.
const NOTCH = 0.5;
// The share of a pixel something has to cover to be drawn there whatever its neighbours
// hold: the inside of anything solid.
const SOLID = 0.62;

// A line runs steeply through a pixel that it covers at least this much of what it covers
// of the pixel above or below.
const STEEP_LINE = 0.7;

const AROUND = [[1, 0], [-1, 0], [0, 1], [0, -1]];

export default {
  name: 'pixelart',
  build: (context) => {
    const { colour, uv, resolution, depth, camera, background, stops, signals, scenic } = context;
    const beat = signal(signals, 'beat');
    const ground = groundOf(context);

    if (scenic) {
      // Only the first filter is shown the scene itself, whose depth lines up with its
      // picture; after another there are the pixels and their shades alone.
      const deep = !colour.isRTTNode && depth ? deepOf(depth, camera) : null;
      const grid = createGrid(context, [BLOCK, BLOCK]);
      const pixel = grid.cellOf(uv);
      const middleOf = (cell) => cell.add(0.5).mul(grid.size).div(resolution);
      // Each colour keeps its hue and takes the nearest of a few shades.
      const shaded = (rgb) => {
        const shown = toDisplay(rgb);
        const value = max(max(shown.r, shown.g), shown.b).max(1e-4);
        return toLinear(shown.mul(floor(value.mul(SHADES)).add(0.5).div(SHADES).div(value)));
      };
      let lit = float(1);
      if (deep) {
        // Where the scene is at the middle of a pixel, as the camera sees it, and how near:
        // one over its distance, which runs evenly across the screen over any flat surface.
        const seenAt = (cell) => {
          const at = clamp(middleOf(cell), 0, 1);
          const through = camera.projectionInverse.mul(vec4(at.x.mul(2).sub(1), float(1).sub(at.y.mul(2)), 0.5, 1));
          const far = deep(at);
          return { place: through.xyz.div(through.z.negate()).mul(far), near: float(1).div(far) };
        };
        const here = seenAt(pixel);
        const around = AROUND.map(([x, y]) => seenAt(pixel.add(vec2(x, y))));
        // How far each neighbour falls away behind this pixel, beyond the slope the opposite
        // neighbour shows its surface to have.
        let fall = float(0);
        around.forEach((there, i) => {
          const opposite = around[i ^ 1];
          fall = fall.add(max(here.near.sub(there.near).sub(max(opposite.near.sub(here.near), 0).mul(STEEP)), 0));
        });
        // An outline at half strength where the fall is slight, at full where it is twice that.
        const edge = clamp(floor(fall.div(here.near).div(EDGE)), 0, 2).div(2);
        // A ridge: the surface turns sharply here, across or up and down, and this pixel
        // stands proud of the two either side of it. Where one thing hangs just over
        // another, the pixel beyond its edge lies in a notch behind both its own
        // neighbours, which no ridge has beside it; that is a seam and is left alone.
        const proudOf = (pixel, before, after) => pixel.mul(2).sub(before).sub(after).div(here.near);
        let crest = float(0);
        for (const i of [0, 2]) {
          const [a, b] = [around[i], around[i + 1]];
          const [beyondA, beyondB] = [i, i + 1].map((n) => seenAt(pixel.add(vec2(...AROUND[n]).mul(2))).near);
          const turn = dot(normalize(here.place.sub(b.place)), normalize(a.place.sub(here.place)));
          const proud = proudOf(here.near, a.near, b.near);
          const notch = proud.mul(-NOTCH);
          const whole = step(notch, proudOf(a.near, here.near, beyondA)).mul(step(notch, proudOf(b.near, here.near, beyondB)));
          crest = max(crest, step(turn, TURN).mul(step(PROUD, proud)).mul(whole));
        }
        lit = select(edge.greaterThan(0), float(1).sub(edge.mul(OUTLINE)), crest.mul(beat.mul(0.5).add(1)).mul(HIGHLIGHT).add(1));
      }
      const output = handOn(vec4(shaded(colour.sample(middleOf(pixel)).rgb).mul(lit), 1), (at) => shaded(ground(middleOf(grid.cellOf(at)))));
      return { output, frame: () => grid.fit() };
    }

    const standout = standoutOf(background, stops);
    const fullHue = fullHueOf(background, stops);
    // Each pixel holds the strongest colour inside it (rgb) and how much of it the ridge's
    // lines cover (a).
    const cells = createCells(context, [BLOCK_FLAT, BLOCK_FLAT], { mean: true, ground });
    const pixel = cells.cellOf(uv);
    const middle = pixel.add(0.5).mul(cells.size).div(resolution);
    const here = cells.at(pixel);
    const [right, left, below, above] = AROUND.map(([x, y]) => cells.at(pixel.add(vec2(x, y))).a);
    // What is behind the ridge in this pixel, and how strongly the strongest line in it is drawn.
    const empty = ground(middle);
    const strongest = standout(here.rgb, empty);
    // A line is drawn in the pixels it covers most of, going down the screen or, where it
    // runs steeply, going across: so it is one pixel thick wherever it runs, and of rows
    // closer together than the pixels only those that fall squarely on a row of pixels
    // are drawn. Anything that fills most of a pixel is drawn there whatever is beside it.
    const most = (before, after) => here.a.greaterThanEqual(before).and(here.a.greaterThan(after));
    const steep = here.a.greaterThan(max(above, below).mul(STEEP_LINE));
    const solid = here.a.greaterThan(strongest.mul(SOLID));
    const drawn = most(above, below).or(most(left, right).and(steep)).or(solid).and(here.a.greaterThan(0.02));
    // The line at one of a few strengths.
    const strength = clamp(strongest.mul(beat.mul(0.3).add(1)), 0, 1);
    const shade = ceil(strength.sub(0.04).mul(SHADES)).div(SHADES).max(0);
    const line = empty.add(fullHue(here.rgb, empty).sub(empty).mul(shade));
    const output = handOn(vec4(select(drawn, line, empty), 1), (at) => ground(cells.cellOf(at).add(0.5).mul(cells.size).div(resolution)));
    return { output, frame: cells.frame, dispose: cells.dispose };
  },
};

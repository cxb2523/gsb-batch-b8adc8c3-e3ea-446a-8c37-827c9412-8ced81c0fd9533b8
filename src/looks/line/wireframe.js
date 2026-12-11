// Wire tubes, as an instrument draws a tube in outline: each row a ribbon with a bright
// line along both edges, a dim fill between them, and rings round it at even steps, as the
// cross-sections of a tube seen from the side. The rings of each row are set a little
// along from the last row's, so a stack of tubes shows them in slanting files. Overlapping
// tubes keep the brightest light of each, so a dense bundle stays legible.
import { abs, exp, float, max, mod, select, smoothstep, sqrt, varying, vec2, vec3 } from 'three/tsl';
import { keepBrightest, px, toPixels } from '../lib/line-kit.js';

// The tube's width, as a share of the picture's height per two units of the line width
// setting, so it keeps its place in a picture of any size.
const RIBBON = 0.0125;
// The edge lines' width, in CSS pixels, and how far in from the tube's edge they run.
const EDGE = 0.9;
const EDGE_IN = 1.3;
// How strong the fill between the edges is, against an edge.
const FILL = 0.3;
// Rings: one every RING_STEP of the picture's height along a row, each row's set
// STAGGER of a step along from the last's, a ring as long as RING_LONG of the tube's
// width, and its far half drawn this much fainter than its near half.
const RING_STEP = 0.07;
const STAGGER = 0.37;
const RING_LONG = 0.95;
const RING_BACK = 0.45;
// How far the edge lines are lifted towards white on a dark background.
const HOT = 0.22;

export default {
  name: 'wireframe',
  build: (c) => {
    // Half the tube's width, in device pixels.
    const half = c.resolution.y.mul(RIBBON / 2).mul(c.u.lineWidth.div(2));
    // How long the row is on screen, end to end, and where this row's rings start.
    const ends = toPixels(c, c.place(float(0), float(0))).sub(toPixels(c, c.place(float(1), float(0))));
    const step = c.resolution.y.mul(RING_STEP);
    const kept = varying(vec2(ends.length(), c.row.serial.mod(1024).mul(STAGGER).mul(step)));

    const d = abs(c.across).mul(half);
    const thin = px(c, EDGE);
    const edge = exp(d.sub(half.sub(px(c, EDGE_IN))).div(thin).pow(2).negate());
    const fill = float(FILL).mul(float(1).sub(smoothstep(half.sub(px(c, 1)), half, d)));
    // A ring is an ellipse across the tube: at this point across, the ring's line is
    // this far either side of the ring's middle along it.
    const along = c.along.mul(kept.x).add(kept.y);
    const local = mod(along, step).sub(step.mul(0.5));
    const reach = half.mul(RING_LONG).mul(sqrt(max(float(1).sub(c.across.mul(c.across)), 0)));
    const ring = exp(abs(local).sub(reach).div(thin).pow(2).negate())
      .mul(select(local.greaterThan(0), float(1), float(RING_BACK)))
      .mul(float(1).sub(smoothstep(0.85, 0.98, abs(c.across))));
    const lines = max(edge, ring);
    const strength = max(lines, fill).mul(c.fade);
    const hot = c.tint.add(vec3(1).sub(c.tint).mul(lines.mul(HOT).mul(c.light.oneMinus())));
    return {
      width: half.div(c.u.lineWidth.mul(c.pixelRatio).mul(0.5)),
      colour: c.ground.add(hot.sub(c.ground).mul(strength)),
      curtain: false,
      ...keepBrightest(c),
    };
  },
};

// Five scopes, four for bands of the sound and the last for the whole of it: the ridge
// itself is not drawn, and in its place each of five lanes down the screen shows the live
// spectrum of its own band (the last lane the whole live ridge, turned on end) as a glowing
// trace, its frequencies running up the lane from the lowest at the bottom and its peaks
// pushing out sideways, towards the lane's bar. The last few moments hang behind the live
// trace as fading echoes, as a scope's phosphor holds its light. It is drawn flat on the
// screen, whatever the line style, and lines up with the `channels` backdrop (the layout is
// in lib/channels.js). It is the `polygraph` preset's own shape.
//
// The levels are the ridge's own, so the music reactivity settings shape them as they
// shape any ridge. Each lane is scaled by its band's own recent loudest, so a quiet band
// fills its lane as a loud one does, and `peak` sets how far the peaks push out.
import { DoubleSide, Mesh, NodeMaterial, PlaneGeometry, Vector2 } from 'three/webgpu';
import { abs, clamp, exp, float, floor, int, ivec2, max, mix, positionGeometry, select, smoothstep, sqrt, textureLoad, uniform, uv, vec3, vec4 } from 'three/tsl';
import { hex } from '../lib/colour.js';
import { ACROSS, BANDS, REACH, REST } from '../lib/channels.js';

// How far a level pushes a trace out: its band's recent loudest, at the peak setting's 1,
// takes it this far towards its widest, easing in rather than leaving its lane.
const PUSH = 3.5;
// A band's recent loudest forgets over FORGET seconds, and is never taken as less than
// LEAST (in the ridge's levels), so near silence is not blown up to fill the lane.
const FORGET = 4;
const LEAST = 0.08;
// The echoes: how many, how many of the ridge's rows apart, and each one's strength
// against the one before it.
const ECHOES = 4;
const ECHO_STEP = 2;
const ECHO_FADE = 0.5;
// The trace: half its width, as a share of the screen's height per two units of the line
// width setting, and its glow's reach (in widths) and strength. An echo is drawn this much
// thinner than the live trace.
const HALF = 0.0032;
const GLOW_REACH = 3.2;
const GLOW = 0.32;
const ECHO_THIN = 0.6;
// The pen's colours: a pale cyan line in a cyan glow on a dark ground, a dark teal ink on
// a light one.
const CORE = '#d8fbf4';
const HALO = '#4fd6c8';
const INK = '#0c3a44';

// Where each band starts and ends among the ridge's points, as (first, last), from the
// band position the ridge gives each of its points (`axis`, -1 for a point outside the
// spectrum's span) and its count of bands, laid out evenly in pitch from 50 Hz to 16 kHz.
function rangesOf(axis, bands, out) {
  const at = (hz) => (Math.log(hz / 50) / Math.log(16000 / 50)) * (bands - 1);
  BANDS.forEach(({ from, to }, b) => {
    const low = at(from);
    const high = at(to);
    let first = -1;
    let last = -1;
    for (let j = 0; j < axis.length; j++) {
      const a = axis[j];
      if (a < 0) continue;
      if (first < 0 && a >= low) first = j;
      if (a <= high) last = j;
    }
    if (first < 0 || last <= first) out[b].set(Math.max(first, 0), Math.max(first, 0) + 1);
    else out[b].set(first, last);
  });
}

export default {
  name: 'traces',
  // The ridge and its line are not drawn: the scopes stand in for them.
  ridge: false,
  // The rows are laid out as the plain ridge's are, though nothing of them shows.
  place: ({ along, height, row, WIDTH }) => vec3(along.sub(0.5).mul(WIDTH), height, row.z),
  extras: (c) => {
    const lanes = BANDS.length;
    const { texture, newest, capacity, points } = c.ridge;
    // Each lane's first and last point, and what its levels are scaled by.
    const ranges = BANDS.map(() => uniform(new Vector2(0, 1)));
    const gains = BANDS.map(() => uniform(1));

    // This pixel, in device pixels from the bottom left, and the lane it is in.
    const at = uv().mul(c.resolution);
    const lane = c.resolution.x.div(ACROSS);
    const which = floor(at.x.div(lane));
    const inLane = which.greaterThanEqual(0).and(which.lessThan(lanes));
    const pick = (list) => list.slice(1).reduce((chosen, r, i) => select(which.equal(i + 1), r, chosen), list[0]);
    const range = pick(ranges);
    const rest = which.add(REST).mul(lane);
    const reach = lane.mul(REACH);
    // Which of the ridge's points this height is at, and how far on towards the next.
    const span = range.y.sub(range.x);
    const place = range.x.add(at.y.div(c.resolution.y).mul(span));
    const below = floor(place);
    const t = place.sub(below);
    // How far apart the points are up the screen, in device pixels.
    const rise = c.resolution.y.div(max(span, 1));

    // How far this pixel is from the trace of the ridge's texture row `row`: the levels are
    // joined by a smooth curve through the points either side, pushed out by how loud they
    // are, and the distance across is taken against the curve's slope.
    const lowest = int(floor(range.x));
    const highest = int(floor(range.y).add(1)).min(points - 1);
    const push = c.u.peak.mul(PUSH).mul(pick(gains));
    const distanceIn = (row) => {
      const level = (o) => textureLoad(texture, ivec2(clamp(int(below).add(o), lowest, highest), row)).x;
      const [p0, p1, p2, p3] = [-1, 0, 1, 2].map(level);
      // Catmull-Rom between p1 and p2, and its rate of change along t.
      const a = p1.mul(2);
      const b = p2.sub(p0);
      const d2 = p0.mul(2).sub(p1.mul(5)).add(p2.mul(4)).sub(p3);
      const d3 = p1.mul(3).sub(p0).sub(p2.mul(3)).add(p3);
      const value = a.add(b.mul(t)).add(d2.mul(t.mul(t))).add(d3.mul(t.mul(t).mul(t))).mul(0.5).max(0);
      const slope = b.add(d2.mul(t).mul(2)).add(d3.mul(t.mul(t)).mul(3)).mul(0.5);
      const eased = exp(value.mul(push).negate());
      const x = rest.sub(reach.mul(float(1).sub(eased)));
      const across = reach.mul(push).mul(eased).mul(slope).div(rise);
      return abs(at.x.sub(x)).div(sqrt(across.mul(across).add(1)));
    };

    const half = c.resolution.y.mul(HALF / 2).mul(c.u.lineWidth);
    const soft = c.pixelRatio.mul(0.75);
    const lineAt = (d, width) => float(1).sub(smoothstep(width.sub(soft), width.add(soft), d));
    // The live trace, from the live row.
    const live = distanceIn(int(0));
    const core = lineAt(live, half);
    let strength = max(core, exp(live.div(half.mul(GLOW_REACH)).pow(2).negate()).mul(GLOW));
    // The echoes, from the rows cut before it, each fainter and thinner.
    for (let e = 1; e <= ECHOES; e++) {
      const row = newest.sub(e * ECHO_STEP - 1).add(capacity).mod(capacity).add(1);
      strength = max(strength, lineAt(distanceIn(row), half.mul(ECHO_THIN)).mul(ECHO_FADE ** e));
    }
    strength = strength.mul(select(inLane, float(1), float(0)));
    const lit = mix(hex(HALO), hex(CORE), core);
    const colour = mix(lit, hex(INK), c.light);

    const material = new NodeMaterial();
    material.side = DoubleSide;
    material.transparent = true;
    material.depthTest = false;
    material.depthWrite = false;
    material.fog = false;
    material.lights = false;
    // Fixed to the screen, over everything the backdrop draws.
    material.vertexNode = vec4(positionGeometry.xy, 0.1, 1);
    material.colorNode = colour;
    material.opacityNode = strength;
    const sheet = new PlaneGeometry(2, 2);
    const scopes = new Mesh(sheet, material);
    scopes.frustumCulled = false;
    scopes.renderOrder = 10;

    const found = BANDS.map(() => new Vector2());
    const loudest = BANDS.map(() => LEAST);
    return [{
      object: scopes,
      material,
      // The ridge's frequency axis follows its settings, so each lane's points are found
      // again every frame.
      frame: ({ dt }, ridge) => {
        if (!ridge) return;
        rangesOf(ridge.axis, ridge.bands, found);
        const forget = Math.exp(-Math.max(dt, 0) / FORGET);
        found.forEach((r, b) => {
          ranges[b].value.copy(r);
          let most = 0;
          for (let j = Math.floor(r.x); j <= Math.ceil(r.y); j++) most = Math.max(most, ridge.grained[j] ?? 0);
          loudest[b] = Math.max(most, loudest[b] * forget, LEAST);
          gains[b].value = 1 / loudest[b];
        });
      },
      dispose: () => {
        sheet.dispose();
        material.dispose();
      },
    }];
  },
};

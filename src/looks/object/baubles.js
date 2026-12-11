// Christmas tree baubles dropped on the beat to bounce and roll about: balls of coloured
// glass, each a colour of its own, mirroring what is round them, with a frosted band of
// zigzags round the middle and a gilt cap and loop to hang by. Without a solid surface to
// land on, a shape has none.
import { CylinderGeometry, SphereGeometry, TorusGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { atan, float, fract, instanceIndex, max, mix, positionGeometry, select, smoothstep, varying, vec3 } from 'three/tsl';
import { dropped, shiny } from '../lib/object-kit.js';

// Each bauble's radius, in the order they are shown.
const SIZES = [1, 0.75, 0.9, 0.65, 0.85, 0.7, 0.95, 0.8];
const BOUNCE = 0.5;
// How much of what is round it the glass shows.
const GLOSS = 0.7;
// A bauble of radius 1. Its cap: how wide it is, how high it stands over the glass, and
// the radius and thickness of the loop on it.
const CAP = { wide: 0.2, high: 0.14, loop: 0.1, wire: 0.022 };
// Its band: the zigzag reaches this far either side of the middle, in this many points
// round the bauble, in a line this thick, between two rings this far from the middle.
const BAND = { high: 0.17, points: 9, line: 0.045, rings: 0.3 };
// The colours of the glass that are not the palette's, the frosting and the gilt.
const RED = [0.85, 0.05, 0.08];
const GOLD = [1, 0.7, 0.2];
const GREEN = [0.04, 0.55, 0.2];
const BLUE = [0.1, 0.3, 0.95];
const SILVER = [0.85, 0.87, 0.9];
const PURPLE = [0.55, 0.15, 0.8];
const FROST = [0.96, 0.96, 0.94];

// The bauble, its cap along y.
function bauble() {
  const parts = [
    new SphereGeometry(1, 44, 28),
    new CylinderGeometry(CAP.wide, CAP.wide, CAP.high + 0.06, 20).translate(0, 0.97 + CAP.high / 2, 0),
    new TorusGeometry(CAP.loop, CAP.wire, 8, 20).translate(0, 1 + CAP.high + CAP.loop * 0.8, 0),
  ];
  const whole = mergeGeometries(parts);
  for (const part of parts) part.dispose();
  whole.deleteAttribute('uv');
  return whole;
}

export default {
  name: 'baubles',
  most: SIZES.length,
  needs: 'surface',
  build: (o) => {
    // Which bauble a point is of, and where on it the point is.
    const which = varying(float(instanceIndex));
    const at = positionGeometry;
    const is = (i) => which.greaterThan(i - 0.5).and(which.lessThan(i + 0.5));
    const glass = select(is(0), vec3(...RED), select(is(1), vec3(...GOLD), select(is(2), vec3(...GREEN), select(is(3), o.stops[2],
      select(is(4), vec3(...BLUE), select(is(5), vec3(...SILVER), select(is(6), o.stops[0], vec3(...PURPLE))))))));
    // The band: a zigzag round the middle between two rings.
    const round = atan(at.z, at.x).div(2 * Math.PI);
    const zigzag = fract(round.mul(BAND.points)).sub(0.5).abs().mul(4).sub(1).mul(BAND.high);
    const line = (off) => smoothstep(BAND.line / 2 + 0.01, BAND.line / 2 - 0.01, off.abs());
    const frosted = max(line(at.y.sub(zigzag)), max(line(at.y.sub(BAND.rings)), line(at.y.add(BAND.rings))));
    const capped = smoothstep(0.985, 0.995, at.y);
    const colour = mix(mix(glass, vec3(...FROST), frosted), vec3(...GOLD), capped);
    return dropped(o, bauble(), shiny(o, { colour, gloss: GLOSS }), SIZES, { bounce: BOUNCE });
  },
};

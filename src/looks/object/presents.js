// Presents dropped on the beat: boxes in wrapping paper, plain, striped and spotted, each
// tied with a ribbon and a bow. They tumble as they fall and come to rest the right way
// up on whatever they land on, sliding about as it heaves under them. Each is a ball to
// the world. Without a solid surface to land on, a shape has none.
import { BoxGeometry, BufferAttribute, SphereGeometry, TorusGeometry } from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, fract, instanceIndex, length, max, mix, select, smoothstep, uv, varying, vec2, vec3 } from 'three/tsl';
import { laid, shiny } from '../lib/object-kit.js';

// Each present's width, in world units, in the order they are shown, and the radius of
// the ball it is to the world, as a share of that.
const SIZES = [2, 1.5, 2.3, 1.7, 1.9, 1.4];
const BALL = 0.52;
const BOUNCE = 0.3;
// A present 1 wide and 1 deep: how high it is, and how wide its ribbon.
const HIGH = 0.68;
const RIBBON = 0.15;
// Its bow: two loops of this radius and thickness, leaning this far apart, in radians,
// about a knot this big.
const BOW = { loop: 0.13, thick: 0.035, lean: 0.95, knot: 0.065 };
// The paper's patterns: how many stripes cross a side, and how many spots.
const STRIPES = 5;
const SPOTS = 4;
// How much of what is round it the paper shows.
const GLOSS = 0.12;
// The colours that are not the palette's.
const RED = [0.8, 0.05, 0.08];
const GREEN = [0.05, 0.45, 0.18];
const WHITE = [0.94, 0.93, 0.9];
const GOLD = [1, 0.72, 0.2];

// The geometry `geometry` as part number `part` of the present: 0 a side, 1 the top or
// the bottom, 2 the bow.
function as(part, geometry) {
  const count = geometry.getAttribute('position').count;
  geometry.setAttribute('part', new BufferAttribute(new Float32Array(count).fill(part), 1));
  return geometry;
}

// The present, its middle on the origin, the right way up along y.
function present() {
  const box = as(0, new BoxGeometry(1, HIGH, 1));
  // The ribbon runs across the top and bottom both ways, and straight down each side.
  const normal = box.getAttribute('normal');
  const part = box.getAttribute('part');
  for (let i = 0; i < normal.count; i++) if (Math.abs(normal.getY(i)) > 0.5) part.setX(i, 1);
  const parts = [box, as(2, new SphereGeometry(BOW.knot, 12, 8).translate(0, HIGH / 2 + BOW.knot * 0.6, 0))];
  for (const side of [-1, 1]) {
    parts.push(as(2, new TorusGeometry(BOW.loop, BOW.thick, 8, 18).scale(1, 1, 2.2).translate(0, BOW.loop, 0).rotateZ(side * BOW.lean).translate(0, HIGH / 2 + BOW.knot * 0.4, 0)));
  }
  const whole = mergeGeometries(parts);
  for (const made of parts) made.dispose();
  return whole;
}

export default {
  name: 'presents',
  most: SIZES.length,
  needs: 'surface',
  build: (o) => {
    // Which present a point is of, and what part of it.
    const which = varying(float(instanceIndex));
    const part = attribute('part', 'float');
    const is = (i) => which.greaterThan(i - 0.5).and(which.lessThan(i + 0.5));
    const pick = (colours) => colours.slice(0, -1).reduceRight((rest, colour, i) => select(is(i), colour, rest), colours.at(-1));
    const [red, green, white, gold] = [RED, GREEN, WHITE, GOLD].map((c) => vec3(...c));
    const paper = pick([red, green, o.stops[0], white, o.stops[2], gold]);
    const other = pick([white, red, gold, red, white, green]);
    const ribbon = pick([gold, white, white, green, gold, red]);
    // The paper: the first two plain, then striped, then spotted, in turn.
    const at = uv();
    const striped = smoothstep(0.46, 0.5, fract(at.x.add(at.y).mul(STRIPES)).sub(0.5).abs().mul(2).oneMinus());
    const spotted = smoothstep(0.3, 0.26, length(fract(at.mul(SPOTS)).sub(vec2(0.5))));
    const pattern = select(which.lessThan(1.5), float(0), select(which.mod(2).lessThan(0.5), striped, spotted));
    const wrapped = mix(paper, other, pattern);
    // The ribbon, and the bow in its colour.
    const strip = (along) => smoothstep(RIBBON / 2 + 0.008, RIBBON / 2 - 0.008, along.sub(0.5).abs());
    const tied = max(strip(at.x), strip(at.y).mul(smoothstep(0.5, 0.51, part)));
    const colour = select(part.greaterThan(1.5), ribbon, mix(wrapped, ribbon, tied));
    return laid(o, present(), shiny(o, { colour, gloss: GLOSS }), SIZES, { radiusOf: (size) => size * BALL, bounce: BOUNCE, thick: HIGH });
  },
};

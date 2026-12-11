// What a reel of home cine film picks up over the years, worked out for each pixel from a
// few numbers that change once a film frame: grain, dust, fibres and running scratches.
// Positions are in gate units: the projected frame is one unit tall, with (0, 0) in its
// middle and y running down. `px` is one CSS pixel in those units. Call these inside a
// `Fn`: dust and scratches are only worked out where there may be some.
import { If, abs, clamp, cos, exp, float, floor, fract, length, mix, sin, smoothstep, step, vec2, vec3 } from 'three/tsl';
import { hash11, hash21, hash22 } from './backdrop-kit.js';

// Smooth value noise, 0 to 1, over cells one unit across: soft clumps rather than hard
// squares, as the silver in film clumps.
const clumps = (p) => {
  const i = floor(p);
  const f = fract(p);
  const s = f.mul(f).mul(f.mul(-2).add(3));
  const a = hash21(i);
  const b = hash21(i.add(vec2(1, 0)));
  const c = hash21(i.add(vec2(0, 1)));
  const d = hash21(i.add(vec2(1, 1)));
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
};

// The same for two numbers at once, for the dye layers' own grain.
const clumps2 = (p) => {
  const i = floor(p);
  const f = fract(p);
  const s = f.mul(f).mul(f.mul(-2).add(3));
  const a = hash22(i);
  const b = hash22(i.add(vec2(1, 0)));
  const c = hash22(i.add(vec2(0, 1)));
  const d = hash22(i.add(vec2(1, 1)));
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
};

// Grain at CSS pixel position `css` for the frame whose random offset is `seed` (a vec2):
// two layers of clumps, `sizes` CSS pixels across, mostly shared by the three dye layers
// and partly their own (`colour` of it). Sizes and colour may be numbers or nodes. About
// -0.5 to 0.5, centred on 0.
export function grainOf(css, seed, sizes, colour) {
  const fine = clumps(css.div(sizes[0]).add(seed)).sub(0.5);
  const coarse = clumps(css.div(sizes[1]).add(seed.yx.mul(1.7))).sub(0.5);
  const shared = fine.mul(1.1).add(coarse.mul(0.9));
  const own = clumps2(css.div(float(sizes[0]).mul(1.6)).add(seed.mul(2.3))).sub(0.5).mul(float(colour).mul(2));
  return vec3(shared).add(vec3(own.x, own.x.add(own.y).mul(-0.5), own.y));
}

// A rotation of `p` by the angle whose cosine and sine are `turn` (a vec2).
const turned = (p, turn) => vec2(p.x.mul(turn.x).add(p.y.mul(turn.y)), p.y.mul(turn.x).sub(p.x.mul(turn.y)));
// The cosine and sine of `angle`, for `turned`.
export const turnOf = (angle) => vec2(cos(angle), sin(angle));

// A fibre: a short curved stroke centred on the origin, lying along x after turning by
// `turn` (as `turnOf` gives it), `long` units end to end, its ends bent `bend` of its length
// off the straight, `wide` units thick, with soft edges `soft` wide. 0 to 1.
export function fibreAt(p, turn, long, bend, wide, soft) {
  const q = turned(p, turn);
  const t = q.x.mul(2).div(long.max(1e-6));
  const off = abs(q.y.sub(bend.mul(long).mul(t.mul(t))));
  const along = float(1).sub(smoothstep(long.mul(0.5).sub(soft), long.mul(0.5), abs(q.x)));
  return float(1).sub(smoothstep(wide.sub(soft), wide.add(soft), off)).mul(along);
}

// Dust on this frame at gate point `g`: a grid of `cells` to the gate's height, shifted
// by `seed` each frame, with a speck or fibre in `share` of its cells, `fibres` of them
// fibres. Returns how much there is here (x) and whether it is dark or light (y: 1 dark,
// 0 light), as a vec2.
export function dustAt(g, seed, px, { cells, share, fibres }) {
  const q = g.mul(cells).add(seed);
  const id = floor(q);
  const found = vec2(0, 1).toVar();
  If(hash21(id).lessThan(share), () => {
    // Within the cell, in gate units.
    const at = fract(q).sub(0.5).div(cells);
    const where = hash22(id.add(11.3)).sub(0.5).mul(0.45 / cells);
    const pick = hash22(id.add(5.7));
    const shape = hash22(id.add(23.1));
    const p = at.sub(where);
    const turn = turnOf(pick.y.mul(6.28));
    // Specks are 1 to 4 CSS pixels across and a little out of round; fibres 12 to 40 long.
    const radius = mix(0.6, 2.2, shape.x.mul(shape.x)).mul(px);
    const squash = vec2(1, mix(0.6, 1.2, shape.y));
    const speck = float(1).sub(smoothstep(radius.sub(px.mul(0.6)), radius.add(px.mul(0.6)), length(turned(p, turn).mul(squash))));
    const fibre = fibreAt(p, turn, mix(12, 40, shape.x).mul(px), shape.y.sub(0.5).mul(0.5), px.mul(0.45), px.mul(0.5));
    const amount = mix(speck, fibre, step(pick.x, fibres)).mul(mix(0.55, 1, shape.y));
    // Most dust is dark, sitting on the film and blocking the lamp; some is the emulsion
    // itself flaked away, which lets the lamp through bright.
    found.assign(vec2(amount, step(fract(pick.x.mul(7.3)), 0.6)));
  });
  return found;
}

// A scratch running down the gate at x position `x`, `strength` deep this frame: a thin
// line `px` CSS pixels to the unit, broken here and there along its length (`seed` moves
// the breaks each frame).
export function scratchAt(g, x, strength, seed, px) {
  const across = abs(g.x.sub(x));
  const found = float(0).toVar();
  If(across.lessThan(px.mul(1.1)), () => {
    const line = float(1).sub(smoothstep(px.mul(0.35), px.mul(1.1), across));
    const run = g.y.mul(5).add(seed);
    const i = floor(run);
    const f = fract(run);
    const breaks = smoothstep(0.25, 0.45, mix(hash11(i), hash11(i.add(1)), f.mul(f).mul(f.mul(-2).add(3))));
    found.assign(clamp(line.mul(breaks).mul(strength), 0, 1));
  });
  return found;
}

// Soft scorch-brown, the colour film turns as the lamp heats it, in display values, and
// the brown of its dyes cooked through, with the lamp behind them.
export const SCORCH = vec3(0.52, 0.26, 0.08);
export const COOKED = vec3(0.4, 0.2, 0.07);
// Char at the edge of a burnt hole, and the molten rim just inside it.
export const CHAR = vec3(0.07, 0.03, 0.015);
export const MOLTEN = vec3(1.0, 0.55, 0.16);
// The lamp seen through a hole in the film, warm, and through melted film, amber.
export const LAMP = vec3(1.0, 0.86, 0.6);
export const AMBER = vec3(0.92, 0.5, 0.15);

// The light of a leak at gate point `g`, `strength` strong where it comes in at `from` (a
// point on the gate's edge), reaching `depth` into the frame and spreading `spread` along
// the edge, with `flare` (-1 to 1) breaking it up. Deep red where it is faint, through
// orange to gold where it is strong. Display values to screen over the picture.
export function leakAt(g, from, depth, spread, flare, strength) {
  const v = g.sub(from);
  const r = length(vec2(v.x.div(depth), v.y.div(spread)));
  const light = exp(r.mul(r).mul(-2.5)).mul(flare.mul(0.35).add(0.85)).mul(strength).clamp(0, 1);
  const red = vec3(0.9, 0.1, 0.03);
  const orange = vec3(1.0, 0.45, 0.07);
  const gold = vec3(1.0, 0.85, 0.5);
  return mix(mix(red, orange, smoothstep(0.15, 0.55, light)), gold, smoothstep(0.6, 1, light)).mul(light.pow(0.8));
}

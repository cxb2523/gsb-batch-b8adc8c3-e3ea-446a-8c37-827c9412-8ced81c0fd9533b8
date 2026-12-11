// The ruled marks of a technical drawing, worked out for each pixel as coverage from 0 to
// 1: straight rules, arrowheads, and dimension lines that measure between two points with
// their extension lines and an arrowhead at either end. Points and lengths are in device
// pixels; edges are smoothed over one pixel.
import { abs, clamp, dot, float, length, max, smoothstep, vec2 } from 'three/tsl';

// `v` at unit length, or nothing at all when it has no length to speak of (where a plain
// normalise would give no number).
export const unit = (v) => v.div(length(v).max(1e-4));

// A rule from `a` to `b`, `half` pixels either side of its centre line, at point `p`.
export const rule = (p, a, b, half) => {
  const ab = b.sub(a);
  const t = clamp(dot(p.sub(a), ab).div(dot(ab, ab).max(1e-4)), 0, 1);
  const d = length(p.sub(a.add(ab.mul(t))));
  return float(1).sub(smoothstep(half.sub(0.5), half.add(0.5), d));
};

// A filled arrowhead with its point at `tip`, pointing along the unit vector `dir`, `long`
// pixels from point to base and `wide` across the base.
export const arrowhead = (p, tip, dir, long, wide) => {
  const q = p.sub(tip);
  const back = dot(q, dir).negate();
  const across = abs(dot(q, vec2(dir.y.negate(), dir.x)));
  const half = back.div(long).mul(wide.mul(0.5));
  const within = clamp(half.sub(across).add(0.5), 0, 1);
  return within.mul(clamp(back.add(0.5), 0, 1)).mul(clamp(long.sub(back).add(0.5), 0, 1));
};

// A dimension measuring from `a` to `b`: its line stands `off` pixels out from them along
// the unit vector `out`, with extension lines from `gap` pixels off each point to `over`
// beyond the dimension line, and arrowheads `long` by `wide` at its ends. `half` is the
// half width of every rule. Returns the coverage and the middle of the dimension line.
export const dimension = (p, a, b, out, { off, gap, over, half, long, wide }) => {
  const a2 = a.add(out.mul(off));
  const b2 = b.add(out.mul(off));
  const along = unit(b2.sub(a2));
  const extensions = max(rule(p, a.add(out.mul(gap)), a2.add(out.mul(over)), half), rule(p, b.add(out.mul(gap)), b2.add(out.mul(over)), half));
  const shaft = rule(p, a2.add(along.mul(long.mul(0.6))), b2.sub(along.mul(long.mul(0.6))), half);
  const heads = max(arrowhead(p, a2, along.negate(), long, wide), arrowhead(p, b2, along, long, wide));
  return { cover: max(max(extensions, shaft), heads), middle: a2.add(b2).mul(0.5) };
};

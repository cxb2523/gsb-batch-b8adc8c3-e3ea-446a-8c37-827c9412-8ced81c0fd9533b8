
fn tuv(g: vec2f) -> vec2f { return vec2f(g.x, 1.0 - g.y); }
fn ign(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn hash12(p: vec2f) -> f32 {
  var p3 = fract(vec3f(p.x, p.y, p.x) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
fn luma(c: vec3f) -> f32 { return dot(c, vec3f(0.2126, 0.7152, 0.0722)); }

struct V { @builtin(position) clip: vec4f, @location(0) vUv: vec2f };
@vertex fn vs_main(@builtin(vertex_index) i: u32) -> V {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u));
  var o: V;
  o.clip = vec4f(xy * 2.0 - 1.0, 0.0, 1.0);
  o.vUv = xy;
  return o;
}

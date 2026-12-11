
fn s(vUv: vec2f, o: vec2f) -> pvec3 { return min(max(pvec3(tSrcAt(vUv + o * pu.a.xy).rgb), pvec3(0.0)), pvec3(400.0)); }
fn kw(c: pvec3) -> pf { return pf(1.0) / (pf(1.0) + dot(c, pvec3(0.2126, 0.7152, 0.0722)) * pf(0.08)); }
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let v = in.vUv;
  let a = s(v, vec2f(-2.0, 2.0)); let b = s(v, vec2f(0.0, 2.0)); let c = s(v, vec2f(2.0, 2.0));
  let d = s(v, vec2f(-2.0, 0.0)); let e = s(v, vec2f(0.0, 0.0)); let f = s(v, vec2f(2.0, 0.0));
  let g = s(v, vec2f(-2.0, -2.0)); let h = s(v, vec2f(0.0, -2.0)); let i = s(v, vec2f(2.0, -2.0));
  let j = s(v, vec2f(-1.0, 1.0)); let k = s(v, vec2f(1.0, 1.0)); let l = s(v, vec2f(-1.0, -1.0)); let m = s(v, vec2f(1.0, -1.0));
  var col: pvec3;
  if (pu.a.z > 0.5) {
    let g0 = (a + b + d + e) * pf(0.25); let g1 = (b + c + e + f) * pf(0.25); let g2 = (d + e + g + h) * pf(0.25);
    let g3 = (e + f + h + i) * pf(0.25); let g4 = (j + k + l + m) * pf(0.25);
    let w0 = kw(g0) * pf(0.125); let w1 = kw(g1) * pf(0.125); let w2 = kw(g2) * pf(0.125); let w3 = kw(g3) * pf(0.125); let w4 = kw(g4) * pf(0.5);
    col = (g0 * w0 + g1 * w1 + g2 * w2 + g3 * w3 + g4 * w4) / (w0 + w1 + w2 + w3 + w4);
  } else {
    col = e * pf(0.125) + (a + c + g + i) * pf(0.03125) + (b + d + f + h) * pf(0.0625) + (j + k + l + m) * pf(0.125);
  }
  return vec4f(vec3f(col), 1.0);
}

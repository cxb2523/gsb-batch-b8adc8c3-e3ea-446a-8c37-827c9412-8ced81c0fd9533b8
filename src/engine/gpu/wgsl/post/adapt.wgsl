
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  var ls = 0.0;
  var ws = 0.0;
  for (var y = 0; y < 5; y++) {
    for (var x = 0; x < 7; x++) {
      let uv = (vec2f(f32(x), f32(y)) + 0.5) / vec2f(7.0, 5.0);
      let c = uv - 0.5;
      let w = 1.0 - 0.75 * smoothstep(0.1, 0.55, length(c));
      let l = luma(tLumAt(uv).rgb);
      ls += log(max(l, 1e-4)) * w;
      ws += w;
    }
  }
  let avg = clamp(exp(ls / ws), 0.002, 40.0);
  var vis = 0.0;
  for (var i = 0; i < 12; i++) {
    let r = sqrt((f32(i) + 0.5) / 12.0) * 0.011;
    let th = f32(i) * 2.39996323;
    let uv = u.g1.yz + vec2f(cos(th) / u.cam.z, sin(th)) * r;
    if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) {
      vis += 1.0;
    } else {
      vis += select(0.0, step(0.99999, tDepthAt(uv)), !isViewmodel(uv));
    }
  }
  vis = vis / 12.0 * u.g1.w;
  let prev = textureLoad(tPrev, vec2i(0), 0);
  var a = mix(prev.r, avg, pu.a.x);
  if (!(a > 0.0) || a > 1e4) { a = avg; }
  var v = mix(prev.g, vis, pu.a.y);
  if (!(v >= 0.0)) { v = vis; }
  return vec4f(a, v, 0.0, 1.0);
}
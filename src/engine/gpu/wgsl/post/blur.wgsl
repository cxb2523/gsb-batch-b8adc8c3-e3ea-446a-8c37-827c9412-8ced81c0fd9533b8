
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  let zc = min(tDepthHalfAt(vUv).r, 300.0);
  var acc = pvec4(0.0);
  var ws = pf(0.0);
  for (var i = -3; i <= 3; i++) {
    let uv = vUv + pu.a.xy * f32(i);
    let z = min(tDepthHalfAt(uv).r, 300.0);
    let w = pf((1.0 - abs(f32(i)) * 0.22) * max(0.0, 1.0 - abs(z - zc) / (pu.a.z * zc + 0.02)));
    acc += pvec4(tSrcN(uv)) * w;
    ws += w;
  }
  return select(tSrcN(vUv), vec4f(acc / ws), ws > pf(1e-4));
}

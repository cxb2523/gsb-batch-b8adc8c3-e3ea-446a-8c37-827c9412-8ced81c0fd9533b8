
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let thr = pf(pu.a.z / max(slExposure(), 0.2));
  var acc = pvec3(0.0);
  var ws = pf(0.0);
  for (var i = -7; i <= 7; i++) {
    let x = f32(i);
    let w = pf(exp(-x * x / 18.0));
    let c = max(pvec3(tSrcAt(in.vUv + pu.a.xy * x).rgb) - pvec3(thr), pvec3(0.0));
    acc += c * w;
    ws += w;
  }
  return vec4f(vec3f(acc / ws), 1.0);
}

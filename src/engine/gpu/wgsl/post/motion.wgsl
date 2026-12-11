
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  let c0 = tColorN(vUv);
  if (isViewmodel(vUv)) { return c0; }
  let d = tDepthAt(vUv);
  var wp = u.invViewProj * vec4f(vUv * 2.0 - 1.0, d * 2.0 - 1.0, 1.0);
  wp /= wp.w;
  let pc = u.prevViewProj * wp;
  let puv = pc.xy / max(pc.w, 1e-4) * 0.5 + 0.5;
  var vel = (vUv - puv) * u.g5.y;
  let len = length(vel);
  if (pc.w <= 0.0 || len * u.res.w < 0.75) { return c0; }
  vel *= min(1.0, 0.018 / len);
  let j = ign(in.clip.xy) - 0.5;
  var acc = c0.rgb;
  var ws = 1.0;
  for (var i = 0; i < 9; i++) {
    let uv = vUv + vel * ((f32(i) + 0.5 + j) / 9.0 - 0.5);
    let w = select(1.0, 0.0, isViewmodel(uv));
    acc += tColorAt(uv).rgb * w;
    ws += w;
  }
  return vec4f(acc / ws, 1.0);
}
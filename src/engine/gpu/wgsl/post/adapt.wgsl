
// Eye adaptation + sun occlusion meter (1x1 ping-pong, driven by post.ts).
// Output texel:
//   r = smoothed weighted log-geometric scene key (pre-exposure linear luminance)
//   g = smoothed sun-occlusion visibility weight
//   b = smoothed weighted log2 luminance spread in stops (drives grade.wgsl adaptive LE)
//   a = 1
// pu.a carries (rateBright, visRate, rateDark, dtSeconds): the temporal blend is
// frame-rate independent (1 - exp(-rate*dt)). Brightening uses the fast rate so
// sodium-lit wet ground cannot snap to white; darkening uses the slow rate so a
// container-shadow / interior transition opens smoothly instead of pumping.
// The 7x5 metering grid doubles as the contrast-spread estimator: weighted log2
// second moment -> RMS deviation -> a robust stop spread (a single spark only
// moves the variance slightly because every sample carries its center weight).
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  var ls = 0.0;
  var ws = 0.0;
  var l2s = 0.0;
  var l2q = 0.0;
  for (var y = 0; y < 5; y++) {
    for (var x = 0; x < 7; x++) {
      let uv = (vec2f(f32(x), f32(y)) + 0.5) / vec2f(7.0, 5.0);
      let c = uv - 0.5;
      let w = 1.0 - 0.75 * smoothstep(0.1, 0.55, length(c));
      let l = luma(tLumAt(uv).rgb);
      let lc = max(l, 1e-4);
      let l2 = log2(lc);
      ls += log(lc) * w;
      l2s += l2 * w;
      l2q += l2 * l2 * w;
      ws += w;
    }
  }
  let avg = clamp(exp(ls / ws), 0.002, 40.0);
  let mean2 = l2s / ws;
  let var2 = max(l2q / ws - mean2 * mean2, 0.0);
  // 2.2 * RMS roughly spans a bimodal bright/dark distribution (e.g. 3-stop sigma -> ~6.6 stops).
  let spreadTarget = clamp(2.2 * sqrt(var2), 0.0, 12.0);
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
  let sdt = min(max(pu.a.w, 0.0), 0.25);
  let keyRate = select(pu.a.z, pu.a.x, avg > prev.r);
  let blend = 1.0 - exp(-keyRate * sdt);
  var a = mix(prev.r, avg, blend);
  if (!(a > 0.0) || a > 1e4) { a = avg; }
  let vBlend = 1.0 - exp(-pu.a.y * sdt);
  var v = mix(prev.g, vis, vBlend);
  if (!(v >= 0.0)) { v = vis; }
  // Seed the spread channel from the current measurement when the ping-pong texel
  // is uninitialized (first frame); otherwise smooth it with the key response.
  var sp = mix(prev.b, spreadTarget, blend);
  if (!(prev.b > 0.0) || prev.b > 12.0) { sp = spreadTarget; }
  return vec4f(a, v, sp, 1.0);
}

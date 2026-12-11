
fn vpos(uv: vec2f, z: f32) -> vec3f { return vec3f((uv * 2.0 - 1.0) * u.cam.xy * z, -z); }
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  let texel = 1.0 / u.res.xy;
  let z0 = tDepthHalfAt(vUv).r;
  if (z0 < 0.05 || z0 > 140.0) { return vec4f(1.0); }
  let vp = vpos(vUv, z0);
  let ox = vec2f(texel.x, 0.0);
  let oy = vec2f(0.0, texel.y);
  let zl = tDepthHalfAt(vUv - ox).r;
  let zr = tDepthHalfAt(vUv + ox).r;
  let zd = tDepthHalfAt(vUv - oy).r;
  let zu = tDepthHalfAt(vUv + oy).r;
  let dx = select(vpos(vUv + ox, zr) - vp, vp - vpos(vUv - ox, zl), abs(zl - z0) < abs(zr - z0));
  let dy = select(vpos(vUv + oy, zu) - vp, vp - vpos(vUv - oy, zd), abs(zd - z0) < abs(zu - z0));
  let n = normalize(cross(dx, dy));
  let R = u.horAway.w * (0.6 + 0.4 * clamp(z0 / 12.0, 0.0, 1.0));
  let rUv = clamp(R / (2.0 * z0 * u.cam.y), 3.0 * texel.y, 0.14);
  let R2 = R * R;
  let rot = ign(in.clip.xy) * 6.2831853;
  var sum = 0.0;
  for (var i = 0; i < 12; i++) {
    let a = (f32(i) + 0.5) / f32(12);
    let th = a * 6.2831853 * 3.0 + rot;
    var o = vec2f(cos(th), sin(th)) * a * rUv;
    o.x /= u.cam.z;
    let uv2 = vUv + o;
    let z2 = tDepthHalfAt(uv2).r;
    let v = vpos(uv2, z2) - vp;
    let vv = dot(v, v);
    let vn = dot(v, n);
    let f = max(R2 - vv, 0.0);
    sum += f * f * f * max((vn - (0.015 + 0.004 * z0)) / (vv + 0.004), 0.0);
  }
  var ao = max(0.0, 1.0 - u.boxMin.w * sum * 5.0 / (R2 * R2 * R2 * f32(12)));
  ao = mix(ao, 1.0, smoothstep(70.0, 140.0, z0));

  // Screen-space contact shadows (SSCS): 6-step jittered raymarch toward sunDir in view space.
  // Packed into .g of the half-res AO buffer and bilaterally blurred/upsampled for free.
  var cs = 1.0;
  let distFade = 1.0 - smoothstep(32.0, 55.0, z0);
  if (distFade > 0.01 && u.camPos.w > 0.5) {
    let sunView = normalize(vec3f(
      dot(u.camWorld[0].xyz, u.sunDir.xyz),
      dot(u.camWorld[1].xyz, u.sunDir.xyz),
      dot(u.camWorld[2].xyz, u.sunDir.xyz),
    ));
    let ndl = dot(n, sunView);
    if (ndl > 0.06) {
      let rayLen = clamp(0.08 + 0.018 * z0, 0.12, 0.65);
      let stepLen = rayLen / 6.0;
      let jitter = ign(in.clip.xy + vec2f(17.0, 31.0));
      let origin = vp + n * (0.014 + 0.002 * z0);
      let bias = 0.008 + 0.0015 * z0;
      let thick = 0.055 + 0.014 * z0;
      var occ = 0.0;
      for (var s = 0; s < 6; s++) {
        let Q = origin + sunView * ((f32(s) + jitter) * stepLen);
        let qDepth = -Q.z;
        if (qDepth <= 0.05) { break; }
        let qUv = (Q.xy / (u.cam.xy * qDepth)) * 0.5 + 0.5;
        if (qUv.x < 0.0 || qUv.x > 1.0 || qUv.y < 0.0 || qUv.y > 1.0) { break; }
        let sampleZ = tDepthHalfAt(qUv).r;
        let diff = qDepth - sampleZ;
        if (diff > bias && diff < thick) {
          let edge = min(min(qUv.x, 1.0 - qUv.x), min(qUv.y, 1.0 - qUv.y));
          let edgeFade = smoothstep(0.0, 0.04, edge);
          let hit = (1.0 - smoothstep(thick * 0.55, thick, diff)) * edgeFade;
          occ = max(occ, hit);
        }
      }
      cs = 1.0 - occ * 0.52 * distFade * smoothstep(0.06, 0.25, ndl);
    }
  }
  return vec4f(ao, cs, ao, 1.0);
}
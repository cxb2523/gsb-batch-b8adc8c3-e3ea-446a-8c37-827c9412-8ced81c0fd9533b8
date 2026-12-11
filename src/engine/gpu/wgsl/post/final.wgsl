
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  let texel = 1.0 / u.res.zw;
  let M = tSrcAt(vUv);
  var col = M.rgb;
  let NW = tSrcAt(vUv + vec2f(-1.0, -1.0) * texel); let NE = tSrcAt(vUv + vec2f(1.0, -1.0) * texel);
  let SW = tSrcAt(vUv + vec2f(-1.0, 1.0) * texel); let SE = tSrcAt(vUv + vec2f(1.0, 1.0) * texel);
  let lMin = min(M.a, min(min(NW.a, NE.a), min(SW.a, SE.a)));
  let lMax = max(M.a, max(max(NW.a, NE.a), max(SW.a, SE.a)));
  let contrast = lMax - lMin;
  if (u.fin.z > 0.5 && contrast > max(0.0312, lMax * 0.10)) {
    var dir = vec2f(-((NW.a + NE.a) - (SW.a + SE.a)), (NW.a + SW.a) - (NE.a + SE.a));
    let dirReduce = max((NW.a + NE.a + SW.a + SE.a) * 0.03125, 0.0078125);
    let rcp = 1.0 / (min(abs(dir.x), abs(dir.y)) + dirReduce);
    dir = clamp(dir * rcp, vec2f(-8.0), vec2f(8.0)) * texel;
    let A = 0.5 * (tSrcAt(vUv + dir * (1.0 / 3.0 - 0.5)) + tSrcAt(vUv + dir * (2.0 / 3.0 - 0.5)));
    let B = A * 0.5 + 0.25 * (tSrcAt(vUv - dir * 0.5) + tSrcAt(vUv + dir * 0.5));
    col = select(B.rgb, A.rgb, B.a < lMin || B.a > lMax);
  }
  let blur = (NW.rgb + NE.rgb + SW.rgb + SE.rgb) * 0.25;
  col += (M.rgb - blur) * u.fin.y * (1.0 - smoothstep(0.04, 0.22, contrast));
  let seed = in.clip.xy + fract(u.misc.w * vec2f(7.31, 3.17)) * vec2f(311.7, 173.3);
  let g = hash12(seed) + hash12(seed + 57.3) - 1.0;
  let l = dot(col, vec3f(0.299, 0.587, 0.114));
  col += g * u.fin.x * mix(1.0, 0.30, smoothstep(0.25, 0.9, l)) * (0.35 + 0.65 * smoothstep(0.0, 0.08, l));
  col += (hash12(in.clip.xy * 1.37 + 11.0) + hash12(in.clip.xy * 0.71 + 3.0) - 1.0) / 255.0;
  return vec4f(col, 1.0);
}

@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let v = in.vUv;
  let o = pu.a.xy;
  var t = pvec3(tLowAt(v).rgb) * pf(4.0);
  t += (pvec3(tLowAt(v + vec2f(o.x, 0.0)).rgb) + pvec3(tLowAt(v - vec2f(o.x, 0.0)).rgb) + pvec3(tLowAt(v + vec2f(0.0, o.y)).rgb) + pvec3(tLowAt(v - vec2f(0.0, o.y)).rgb)) * pf(2.0);
  t += pvec3(tLowAt(v + o).rgb) + pvec3(tLowAt(v - o).rgb) + pvec3(tLowAt(v + vec2f(o.x, -o.y)).rgb) + pvec3(tLowAt(v + vec2f(-o.x, o.y)).rgb);
  t *= pf(0.0625);
  let outCol = mix(pvec3(tHighAt(v).rgb), t, pf(u.g5.z));
  return vec4f(vec3f(outCol), 1.0);
}

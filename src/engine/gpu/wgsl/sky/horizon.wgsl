
fn skyToSunP(d: vec3f, sunDir: vec3f) -> f32 {
  return clamp(dot(normalize(d.xz + vec2f(1e-5)), normalize(sunDir.xz)) * 0.5 + 0.5, 0.0, 1.0);
}
fn horizonColorP(d: vec3f, sunDir: vec3f, hor: vec3f, horAway: vec3f) -> vec3f {
  let ts = skyToSunP(d, sunDir);
  var c = mix(horAway, horAway * 1.25 + vec3f(0.05, 0.03, 0.02), smoothstep(0.2, 0.75, ts));
  c = mix(c, hor * vec3f(1.9, 1.55, 1.2), pow(ts, 6.0));
  c = mix(c, vec3f(1.0, 0.60, 0.24) * 3.4, pow(ts, 34.0));
  return c;
}


@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  let aspect = 16.0 / 9.0;
  let p = vUv * vec2f(aspect, 1.0);
  var acc = 0.0;
  for (var i = 0; i < 70; i++) {
    let fi = f32(i);
    let c = vec2f(hash12(vec2f(fi, 1.7)), hash12(vec2f(fi, 9.2))) * vec2f(aspect, 1.0);
    let sz = mix(0.012, 0.085, pow(hash12(vec2f(fi, 4.4)), 3.0));
    let r = length(p - c) / sz;
    let disc = (1.0 - smoothstep(0.86, 1.0, r)) * (0.35 + 0.65 * smoothstep(0.35, 0.98, r));
    acc += disc * mix(0.15, 0.7, hash12(vec2f(fi, 6.1)));
  }
  let smudge = fbm5(vUv * vec2f(5.0, 9.0) + 3.0) * fbm3(vUv * 2.3 + 9.0);
  let streaks = pow(n2(vec2f(vUv.x * 90.0, vUv.y * 2.0)), 4.0) * 0.25;
  var v = acc * 0.55 + smudge * 0.9 + streaks;
  v *= 0.45 + 0.9 * smoothstep(0.15, 0.75, length(vUv - 0.5));
  return vec4f(vec3f(v) * vec3f(1.0, 0.96, 0.9), 1.0);
}
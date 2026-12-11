fn surf(uv: vec2f) {
  var chip: f32;
  var stain: f32;
  var run: f32;
  paintDmg(uv, 1.4, &chip, &stain, &run);
  let c = evalN3(uv, chip, stain, run, 1.0, 0.5);
  var s = fract((uv.x + uv.y) * 5.0);
  var yel = smoothstep(0.244, 0.256, abs(s - 0.5) + (fbm(uv, vec2f(80.0), 2, 41.0) - 0.5) * 0.02);
  var pc = mix(L(0.1, 0.1, 0.11), L(0.86, 0.66, 0.1), yel);
  emit(c.nt + pc * c.ta, 1.0, c.h, c.ao, c.r, c.m);
}

fn surf(uv: vec2f) {
  var chip: f32;
  var stain: f32;
  var run: f32;
  paintDmg(uv, U.uP.x, &chip, &stain, &run);
  let c = evalN3(uv, chip, stain, run, 0.8, 0.40);
  emit(c.nt, c.ta, c.h, c.ao, c.r, c.m);
}

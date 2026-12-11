fn n2Tex(p: vec2f, t: texture_2d<f32>, s: sampler) -> f32 {
  let i = floor(p);
  var f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return textureSampleLevel(t, s, (i + f + 0.5) / 256.0, 0.0).r;
}

const FBM_M = mat2x2f(1.6, 1.2, -1.2, 1.6);

fn fbm5Tex(p0: vec2f, t: texture_2d<f32>, s: sampler) -> f32 {
  var p = p0;
  var a = 0.5;
  var sAcc = 0.0;
  for (var i = 0; i < 5; i++) {
    sAcc += a * n2Tex(p, t, s);
    p = FBM_M * p + 17.3;
    a *= 0.5;
  }
  return sAcc / 0.96875;
}

fn fbm3Tex(p0: vec2f, t: texture_2d<f32>, s: sampler) -> f32 {
  var p = p0;
  var a = 0.5;
  var sAcc = 0.0;
  for (var i = 0; i < 3; i++) {
    sAcc += a * n2Tex(p, t, s);
    p = FBM_M * p + 17.3;
    a *= 0.5;
  }
  return sAcc / 0.875;
}

// Legacy implicit-binding wrappers for `?raw` consumers (stripped by WESL DCE for WESL callers)
fn n2(p: vec2f) -> f32 { return n2Tex(p, tNoise, noiseSamp); }
fn fbm5(p0: vec2f) -> f32 { return fbm5Tex(p0, tNoise, noiseSamp); }
fn fbm3(p0: vec2f) -> f32 { return fbm3Tex(p0, tNoise, noiseSamp); }

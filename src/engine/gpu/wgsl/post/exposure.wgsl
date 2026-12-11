
fn slExposure() -> f32 {
  let a = textureLoad(tAdapt, vec2i(0), 0).r;
  return u.expo.x * mix(1.0, clamp(pow(u.expo.y / max(a, 1e-4), 0.85), u.expo.z, u.expo.w), u.misc.x);
}

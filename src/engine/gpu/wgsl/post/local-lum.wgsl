// Local exposure "base": edge-preserving blur of log2 luminance at 1/8 res, blended with very wide blur at LE_BLEND
// (UE Local Exposure BlurredLuminanceBlend, default 0.6; ThreeRT post chain same approach).
// Edge-aware: neighbor weight × exp(−Δ² / 2σ²), Δ = log2 luminance delta (stops). σ = 1 stop:
// sodium lamp beside dark wall 4–6 stops apart → weight ~0, lamp won't halo the wall.
const LE_RADIUS = 4;
const LE_SPATIAL = 2.5;   // spatial Gaussian σ (1/8 res pixels)
const LE_RANGE = 1.0;     // luminance-delta σ (stops)
const LE_BLEND = 0.6;
fn leLog(c: vec3f) -> f32 { return log2(max(luma(c), 1e-4)); }
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(tSrc));
  let center = tSrcAt(in.vUv).r;
  var sum = 0.0;
  var ws = 0.0;
  for (var y = -LE_RADIUS; y <= LE_RADIUS; y++) {
    let l = tSrcAt(in.vUv + vec2f(0.0, f32(y) * texel.y)).r;
    let d = l - center;
    let w = exp(-f32(y * y) / (2.0 * LE_SPATIAL * LE_SPATIAL) - d * d / (2.0 * LE_RANGE * LE_RANGE));
    sum += l * w;
    ws += w;
  }
  let edgeAware = sum / ws;
  let wide = leLog(tWideAt(in.vUv).rgb);
  return vec4f(mix(edgeAware, wide, LE_BLEND), 0.0, 0.0, 1.0);
}
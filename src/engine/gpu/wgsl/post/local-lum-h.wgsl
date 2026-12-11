// 局部曝光可分离保边模糊第 1 步（横向 9-tap）：输出 1/8 分辨率 r16float log2 亮度底子。
const LE_RADIUS = 4;
const LE_SPATIAL = 2.5;
const LE_RANGE = 1.0;
fn leLog(c: vec3f) -> f32 { return log2(max(luma(c), 1e-4)); }
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let texel = 1.0 / vec2f(textureDimensions(tSrc));
  let center = leLog(tSrcAt(in.vUv).rgb);
  var sum = 0.0;
  var ws = 0.0;
  for (var x = -LE_RADIUS; x <= LE_RADIUS; x++) {
    let l = leLog(tSrcAt(in.vUv + vec2f(f32(x) * texel.x, 0.0)).rgb);
    let d = l - center;
    let w = exp(-f32(x * x) / (2.0 * LE_SPATIAL * LE_SPATIAL) - d * d / (2.0 * LE_RANGE * LE_RANGE));
    sum += l * w;
    ws += w;
  }
  return vec4f(sum / ws, 0.0, 0.0, 1.0);
}

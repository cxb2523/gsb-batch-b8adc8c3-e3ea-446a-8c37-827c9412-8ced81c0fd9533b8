
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let full = vec2f(textureDimensions(tDepth));
  let p = min(vec2i(in.clip.xy) * 2, vec2i(full) - 1);
  let d = textureLoad(tDepth, p, 0);
  let vm = textureLoad(tVmDepth, p, 0);
  let z = select(linZ(d), 0.01, vm < 1.0);
  return vec4f(z, 0.0, 0.0, 1.0);
}
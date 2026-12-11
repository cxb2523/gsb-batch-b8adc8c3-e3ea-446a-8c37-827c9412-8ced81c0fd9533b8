// Fragment stage for emissive particles (sparks, flashes) — systems/particles/layer.ts glow layer, additive blend.
// Shape from atlas coverage; color precomputed on CPU from blackbody (aTint); multiply shape here.

@fragment fn fs_main(in: PartOut) -> @location(0) vec4f {
  let k = textureSample(uTex, uTexSamp, in.uv).a * in.tint.a;
  if (k < 0.002) { discard; }
  return vec4f(in.tint.rgb * k, 0.0);
}
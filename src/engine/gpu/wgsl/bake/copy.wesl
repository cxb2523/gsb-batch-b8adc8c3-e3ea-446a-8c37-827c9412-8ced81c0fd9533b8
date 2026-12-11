import package::bake::vs::bakeVertex;
import package::bake::blit_header::U;

@group(0) @binding(1) var tA: texture_2d<f32>;
@group(0) @binding(2) var sA: sampler;

@vertex fn vs_main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return bakeVertex(i);
}

@fragment fn fs_main(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
  let vUv = fragCoord.xy * U.uTexel;
  let t = textureSampleLevel(tA, sA, vUv, 0.0);
  return select(t, vec4f(t.rgb * t.rgb, t.a), U.uSq > 0.5);
}

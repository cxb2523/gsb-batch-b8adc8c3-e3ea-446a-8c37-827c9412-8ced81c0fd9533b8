import package::bake::vs::bakeVertex;
import package::bake::blit_header::U;

@group(0) @binding(1) var tH: texture_2d<f32>;
@group(0) @binding(2) var sH: sampler;

@vertex fn vs_main(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  return bakeVertex(i);
}

// GLSL samples no-mip textures at level 0; SampleLevel avoids unified control-flow constraints
fn H(uv: vec2f) -> f32 { let t = textureSampleLevel(tH, sH, uv, 0.0); return t.r + t.g / 255.0; }
@fragment fn fs_main(@builtin(position) fragCoord: vec4f) -> @location(0) vec4f {
  let vUv = fragCoord.xy * U.uTexel;
  let e = vec2f(U.uTexel, 0.0);
  let l = H(vUv - e.xy); let r = H(vUv + e.xy); let d = H(vUv - e.yx); let u = H(vUv + e.yx);
  let ld = H(vUv - e.xx); let rd = H(vUv + vec2f(e.x, -e.x)); let lu = H(vUv + vec2f(-e.x, e.x)); let ru = H(vUv + e.xx);
  let gx = (r - l) * 0.5 + (ru + rd - lu - ld) * 0.25; let gy = (u - d) * 0.5 + (ru + lu - rd - ld) * 0.25;
  let n = normalize(vec3f(-gx * U.uK.x, -gy * U.uK.y, 1.0));
  return vec4f(n * 0.5 + 0.5, 1.0);
}

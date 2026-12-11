import package::sky::uniforms::sky;
import package::sky::common::{V, skyColor, skyVertex};

@vertex fn vs_main(@builtin(vertex_index) i: u32) -> V {
  return skyVertex(i);
}

@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let p = sky.invViewRot * vec4f(in.ndc, 1.0, 1.0);
  return vec4f(skyColor(p.xyz, sky.zen.w), 1.0);
}

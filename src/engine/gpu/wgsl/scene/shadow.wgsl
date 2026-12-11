struct ShadowFrame { lvp: mat4x4f };
@group(0) @binding(0) var<uniform> shadowFrame: ShadowFrame;

@vertex fn vs_static(v: VIn, @builtin(instance_index) objIdx: u32) -> @builtin(position) vec4f {
  return shadowFrame.lvp * objs[objIdx].model * vec4f(v.pos, 1.0);
}
@vertex fn vs_instanced(
  v: VIn,
  @location(4) m0: vec4f, @location(5) m1: vec4f, @location(6) m2: vec4f, @location(7) m3: vec4f,
  @location(8) ic: vec3f,
) -> @builtin(position) vec4f {
  return shadowFrame.lvp * objs[0u].model * mat4x4f(m0, m1, m2, m3) * vec4f(v.pos, 1.0);
}
@vertex fn vs_skinned(
  v: VIn,
  @location(4) si: vec4f, @location(5) sw: vec4f,
  @builtin(instance_index) objIdx: u32,
) -> @builtin(position) vec4f {
  return shadowFrame.lvp * objs[objIdx].model * (skinMatrix(si, sw) * vec4f(v.pos, 1.0));
}

// Cutout shadow projection: three depth material map + alphaTest
@group(2) @binding(0) var mapTex: texture_2d<f32>;
@group(2) @binding(3) var mapSamp: sampler;
struct CutOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @interpolate(flat) @location(1) objIdx: u32,
};
fn cutUv(obj: Obj, uv: vec2f) -> vec2f {
  return vec2f(dot(obj.uv0.xyz, vec3f(uv, 1.0)), dot(obj.uv1.xyz, vec3f(uv, 1.0)));
}
@vertex fn vs_static_cut(v: VIn, @builtin(instance_index) objIdx: u32) -> CutOut {
  let obj = objs[objIdx];
  var o: CutOut;
  o.clip = shadowFrame.lvp * obj.model * vec4f(v.pos, 1.0);
  o.uv = cutUv(obj, v.uv);
  o.objIdx = objIdx;
  return o;
}
@vertex fn vs_instanced_cut(
  v: VIn,
  @location(4) m0: vec4f, @location(5) m1: vec4f, @location(6) m2: vec4f, @location(7) m3: vec4f,
  @location(8) ic: vec3f,
) -> CutOut {
  let obj = objs[0u];
  var o: CutOut;
  o.clip = shadowFrame.lvp * obj.model * mat4x4f(m0, m1, m2, m3) * vec4f(v.pos, 1.0);
  o.uv = cutUv(obj, v.uv);
  o.objIdx = 0u;
  return o;
}
@fragment fn fs_cut(in: CutOut) {
  let obj = objs[in.objIdx];
  let a = textureSample(mapTex, mapSamp, in.uv).a * obj.color.a;
  if (a < obj.params.w) { discard; }
}

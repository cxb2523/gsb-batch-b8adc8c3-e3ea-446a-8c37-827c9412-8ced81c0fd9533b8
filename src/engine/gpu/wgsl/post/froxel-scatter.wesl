struct FroxelU {
  camWorld: mat4x4f,
  prevViewProj: mat4x4f,
  shadowMat: mat4x4f,
  camPos: vec4f,
  cam: vec4f,
  sunDir: vec4f,
  sunRad: vec4f,
  amb: vec4f,
  hor: vec4f,
  horAway: vec4f,
  opt: vec4f,
  boxes: array<vec4f, 8>,
  lightsPos: array<vec4f, 16>,
  lightsCol: array<vec4f, 16>,
};

@group(0) @binding(0) var<uniform> fu: FroxelU;
@group(0) @binding(1) var tLight: texture_3d<f32>;
@group(0) @binding(2) var tScatter: texture_storage_3d<rgba16float, write>;

const FROXEL_W: u32 = 160u;
const FROXEL_H: u32 = 90u;
const FROXEL_D: u32 = 64u;

fn sliceToZ(s: f32) -> f32 {
  return fu.cam.z * pow(fu.cam.w / fu.cam.z, clamp(s, 0.0, 1.0));
}

@compute @workgroup_size(8, 8, 1)
fn cs_scatter(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= FROXEL_W || gid.y >= FROXEL_H) {
    return;
  }

  let texUv = (vec2f(gid.xy) + 0.5) / vec2f(f32(FROXEL_W), f32(FROXEL_H));
  let vUv = vec2f(texUv.x, 1.0 - texUv.y);
  let rl = length(vec3f((vUv * 2.0 - 1.0) * fu.cam.xy, -1.0));

  var acc = vec3f(0.0);
  var T = 1.0;
  var zPrev = 0.0;

  for (var z = 0u; z < FROXEL_D; z++) {
    let zNext = sliceToZ(f32(z + 1u) / f32(FROXEL_D));
    let ds = (zNext - zPrev) * rl;
    let v = textureLoad(tLight, vec3i(i32(gid.x), i32(gid.y), i32(z)), 0);
    let ext = max(v.a, 0.0);
    let sliceT = exp(-ext * ds);
    // Energy-conserving analytical integration (Frostbite 2015)
    let integ = select(v.rgb * ds, v.rgb * ((1.0 - sliceT) / max(ext, 1e-5)), ext > 1e-5);
    acc += T * integ;
    T *= sliceT;
    textureStore(tScatter, vec3i(i32(gid.x), i32(gid.y), i32(z)), vec4f(acc, T));
    zPrev = zNext;
  }
}

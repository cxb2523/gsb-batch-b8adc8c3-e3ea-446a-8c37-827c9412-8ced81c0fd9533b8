const PI = 3.141592653589793;
const MAX_POINT_LIGHTS = 16u;

struct PointLight { posRange: vec4f, colorDecay: vec4f };
struct Frame {
  viewProj: mat4x4f,
  camPos: vec4f,
  sunDir: vec4f,      // xyz toward sun, w intensity
  sunColor: vec4f,
  env: vec4f,         // x outdoor env intensity (scene.environmentIntensity), y interior probe default, z use interior probe this pass, w max lod
  envAux: vec4f,      // x has sky env, y has interior probe, z capturing interior probe (interior mats skip env), w −1 = mirrored view
  lvp0: mat4x4f,
  lvp1: mat4x4f,
  misc: vec4f,        // x cascade split distance, y sample shadows, z time, w point light count
  shadowExtent: vec4f, // x near width (m), y far width, z depth span (m)
  points: array<PointLight, 16>,
  view: mat4x4f,      // view matrix (custom material billboards need camera right/up)
  screen: vec4f,      // x target pixel height, y projection [5] (world size per pixel at dist 1 = 2 / (y · x)), z viewmodel light rig strength (0 = none)
  probeMin: array<vec4f, 4>, // interior probe boxes (xyz min), one per building, count in envAux.y
  probeMax: array<vec4f, 4>,
};
// 256 bytes (dynamic offset stride)
struct Obj {
  model: mat4x4f,
  n0: vec4f, n1: vec4f, n2: vec4f,   // normal matrix (transpose inverse of model 3×3)
  color: vec4f,                      // rgb linear (three diffuse), a opacity
  emissive: vec4f,                   // rgb emissive, w aoMapIntensity
  params: vec4f,                     // x roughness, y metalness, z flags, w alphaTest
  uv0: vec4f,                        // map uv transform row 0; w normalScale.x
  uv1: vec4f,                        // row 1; w normalScale.y
  slWetP: vec4f,                     // decals uSlWetP: x darken, y wet roughness mult, z vertical streaks, w droplets
  slMacro: vec4f,                    // uSlMacro: x albedo variation, y roughness variation, z frequency, w grime
  slMisc: vec4f,                     // x triplanar scale (uSlUv.z), y interior wetness (uSlX.x), z SL_TINT, w patch flags
  slWet: vec4f,                      // x global wetness (uSlWet)
};
struct Skin { bind: mat4x4f, bindInv: mat4x4f, bones: array<mat4x4f> };

const FLAG_VERTEX_COLORS = 1u;
const FLAG_UNLIT = 2u;
const FLAG_RECEIVE_SHADOW = 4u;
const FLAG_MAP = 8u;
const FLAG_NORMAL_MAP = 16u;
const FLAG_ROUGH_MAP = 32u;
const FLAG_METAL_MAP = 64u;
const FLAG_AO_MAP = 128u;
const FLAG_DOUBLE_SIDED = 256u;
const FLAG_BACK_SIDE = 512u;
const FLAG_INTERIOR = 1024u;
const FLAG_RIFLE = 2048u;
const SL_ON = 1u;
const SL_TRIPLANAR = 2u;
const SL_FX = 4u;
const SL_ACUT = 8u;

@group(3) @binding(0) var<storage, read> skin: Skin;

struct VIn {
  @location(0) pos: vec3f,
  @location(1) nrm: vec3f,
  @location(2) uv: vec2f,
  @location(3) col: vec3f,
};

fn flagsOf(o: Obj) -> u32 { return u32(o.params.z); }
fn slBitsOf(o: Obj) -> u32 { return u32(o.slMisc.w); }
fn normalMatOf(o: Obj) -> mat3x3f { return mat3x3f(o.n0.xyz, o.n1.xyz, o.n2.xyz); }
fn model3Of(o: Obj) -> mat3x3f { return mat3x3f(o.model[0].xyz, o.model[1].xyz, o.model[2].xyz); }

// three skinning: bindMatrixInverse · Σ wᵢ·boneᵢ · bindMatrix
fn skinMatrix(si: vec4f, sw: vec4f) -> mat4x4f {
  let m = skin.bones[u32(si.x)] * sw.x + skin.bones[u32(si.y)] * sw.y
        + skin.bones[u32(si.z)] * sw.z + skin.bones[u32(si.w)] * sw.w;
  return skin.bindInv * m * skin.bind;
}
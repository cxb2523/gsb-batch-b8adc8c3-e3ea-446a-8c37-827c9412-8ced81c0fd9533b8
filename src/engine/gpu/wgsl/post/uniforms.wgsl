
struct U {
  expo: vec4f,      // x manual exposure, y key, z min auto exposure, w max
  misc: vec4f,      // x auto exposure on/off, y near, z far, w time
  cam: vec4f,       // x tanHalfX, y tanHalfY, z aspect (tanX / tanY), w farZ
  res: vec4f,       // x half-res width, y height, z full-res width, w height
  camWorld: mat4x4f,
  invViewProj: mat4x4f,   // GL clip space (z ∈ [−1, 1])
  prevViewProj: mat4x4f,
  shadowMat: mat4x4f,     // far cascade WebGPU clip matrix
  camPos: vec4f,    // w has shadows
  sunRad: vec4f,    // w volumetric max distance
  amb: vec4f,       // w sigma
  sunDir: vec4f,    // w far haze
  hor: vec4f,       // w interior dust
  horAway: vec4f,   // w AO radius
  boxMin: vec4f,    // w AO intensity
  boxMax: vec4f,    // w AO blend strength
  sunCol: vec4f,    // w AO on/off
  g1: vec4f,        // x volumetrics on, yz sun screen uv (GL), w sun visibility weight
  g2: vec4f,        // bloom, dirt, streak, flare
  g3: vec4f,        // 色差，暗角，受伤，低血量
  g4: vec4f,        // 开镜，闪光，渐隐，饱和度
  g5: vec4f,        // AgX 混合，快门，bloom 上采样混合，雷电
  fin: vec4f,       // 颗粒，锐化，FXAA，保留
  opt: vec4f,       // x 体积光步数，y 平面反射开关（>0.5 时跳过地面重复 SSR），z 室内盒数量（0..4），w 保留
  boxes: array<vec4f, 8>, // 最多 4 个室内盒：[2i] = min, [2i+1] = max
};
struct P { a: vec4f, b: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var linS: sampler;
@group(0) @binding(2) var nearS: sampler;
@group(0) @binding(3) var<uniform> pu: P;
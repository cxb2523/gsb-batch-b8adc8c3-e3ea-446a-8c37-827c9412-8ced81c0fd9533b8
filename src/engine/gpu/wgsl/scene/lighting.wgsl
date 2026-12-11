@group(0) @binding(0) var<uniform> frame: Frame;
@group(0) @binding(1) var shadowMap: texture_depth_2d_array;
@group(0) @binding(2) var shadowSamp: sampler_comparison;
@group(0) @binding(3) var envCube: texture_cube<f32>;
@group(0) @binding(4) var envSamp: sampler;
@group(0) @binding(5) var interiorCube: texture_cube_array<f32>;

// ---- three r180 physical BRDF ----
fn F_Schlick(f0: vec3f, dotVH: f32) -> vec3f {
  let fresnel = exp2((-5.55473 * dotVH - 6.98316) * dotVH);
  return f0 * (1.0 - fresnel) + vec3f(fresnel);
}
fn V_GGX(alpha: f32, dotNL: f32, dotNV: f32) -> f32 {
  let a2 = alpha * alpha;
  let gv = dotNL * sqrt(a2 + (1.0 - a2) * dotNV * dotNV);
  let gl = dotNV * sqrt(a2 + (1.0 - a2) * dotNL * dotNL);
  return 0.5 / max(gv + gl, 1e-6);
}
fn D_GGX(alpha: f32, dotNH: f32) -> f32 {
  let a2 = alpha * alpha;
  let d = dotNH * dotNH * (a2 - 1.0) + 1.0;
  return a2 / (PI * d * d);
}
// Direct-light energy terms: once per pixel, shared by all lights (view, roughness, f0 only)
struct DirectK { spec: vec3f, diff: f32 };
// spec: multi-scatter missing from single-bounce GGX, Turquin 2019 eq. 16 (1 + f0 (1 − E) / E, E = directional albedo at f0=1);
// rough metals stay bright. diff: energy removed from diffuse toward specular view (Kulla & Conty 2017, view side only).
// Both use dfgApprox split-sum, same as IBL multi-scatter below — consistent direct/IBL energy.
fn directKFromFab(fab: vec2f, spec: vec3f) -> DirectK {
  let e = max(fab.x + fab.y, 1e-4);
  var k: DirectK;
  k.spec = 1.0 + spec * (1.0 - e) / e;
  let total = (spec * fab.x + vec3f(fab.y)) * k.spec;
  k.diff = clamp(1.0 - max(max(total.r, total.g), total.b), 0.0, 1.0);
  return k;
}
fn directK(rough: f32, dotNV: f32, spec: vec3f) -> DirectK {
  return directKFromFab(dfgApprox(rough, dotNV), spec);
}
fn directLight(L: vec3f, radiance: vec3f, N: vec3f, V: vec3f, diffuse: vec3f, spec: vec3f, rough: f32, k: DirectK) -> vec3f {
  let dotNL = dot(N, L);
  if (dotNL <= 0.0) { return vec3f(0.0); }
  let H = normalize(L + V);
  let dotNV = clamp(dot(N, V), 0.0, 1.0);
  let dotNH = clamp(dot(N, H), 0.0, 1.0);
  let dotVH = clamp(dot(V, H), 0.0, 1.0);
  let alpha = rough * rough;
  let specular = F_Schlick(spec, dotVH) * (V_GGX(alpha, dotNL, dotNV) * D_GGX(alpha, dotNH)) * k.spec;
  return radiance * dotNL * (diffuse * (k.diff / PI) + specular);
}
// three DFGApprox (EnvironmentBRDF)
fn dfgApprox(rough: f32, dotNV: f32) -> vec2f {
  let c0 = vec4f(-1.0, -0.0275, -0.572, 0.022);
  let c1 = vec4f(1.0, 0.0425, 1.04, -0.04);
  let r = rough * c0 + c1;
  let a004 = min(r.x * r.x, exp2(-9.28 * dotNV)) * r.x + r.y;
  return vec2f(-1.04, 1.04) * a004 + r.zw;
}
// three computeSpecularOcclusion
fn specOcclusion(dotNV: f32, ao: f32, rough: f32) -> f32 {
  return clamp(pow(dotNV + ao, exp2(-16.0 * rough - 1.0)) - 1.0 + ao, 0.0, 1.0);
}
// three envmap_physical_pars: textureCubeUV(envMap, dir, roughness); prefilter level i roughness = i / max lod
fn envSample(dir: vec3f, rough: f32, interior: bool) -> vec3f {
  return envSampleAt(dir, rough, interior, 0);
}
/** Interior probe for a world position: the building box that contains it, else the nearest box. */
fn probeLayer(p: vec3f) -> i32 {
  let n = i32(frame.envAux.y);
  var best = 0;
  var bestD = 1e9;
  for (var i = 0; i < 4; i += 1) {
    if (i >= n) { break; }
    let lo = frame.probeMin[i].xyz;
    let hi = frame.probeMax[i].xyz;
    let d = length(max(max(lo - p, p - hi), vec3f(0.0)));
    if (d < bestD) { bestD = d; best = i; }
  }
  return best;
}
fn envSampleAt(dir: vec3f, rough: f32, interior: bool, layer: i32) -> vec3f {
  let lod = rough * frame.env.w;
  if (interior) {
    return textureSampleLevel(interiorCube, envSamp, dir, layer, lod).rgb;
  }
  return textureSampleLevel(envCube, envSamp, dir, lod).rgb;
}

// PCSS soft shadows (Vogel disk, IGN rotation, receiver-plane bias).
// Two CSM cascades in metres. Ortho shadow matrix outputs 0..1 depth;
// SHADOW_EXTENT = (near width, far width, depth span metres).
const SHADOW_TAPS = 16;
const SHADOW_SEARCH = 8;
const SHADOW_RADIUS = 1.0;
const SHADOW_BIAS_M = -0.008;
const SHADOW_NORMAL_BIAS = 0.035;
const VOGEL_8 = array<vec2f, 8>(
  vec2f(0.250000, 0.000000), vec2f(-0.319290, 0.292496), vec2f(0.048872, -0.556877), vec2f(0.402444, 0.524918),
  vec2f(-0.738535, -0.130636), vec2f(0.699605, -0.445031), vec2f(-0.234004, 0.870484), vec2f(-0.446271, -0.859268),
);
const VOGEL_12 = array<vec2f, 12>(
  vec2f(0.204124, 0.000000), vec2f(-0.260699, 0.238822), vec2f(0.039904, -0.454688), vec2f(0.328594, 0.428594),
  vec2f(-0.603011, -0.106664), vec2f(0.571225, -0.363366), vec2f(-0.191063, 0.710747), vec2f(-0.364379, -0.701589),
  vec2f(0.822977, 0.181938), vec2f(-0.742921, 0.489635), vec2f(0.265410, -0.892074), vec2f(0.448486, 0.870744),
);
fn slIGN(p: vec2f) -> f32 { return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715)))); }
fn rot2(v: vec2f, cs: vec2f) -> vec2f {
  return vec2f(v.x * cs.x - v.y * cs.y, v.x * cs.y + v.y * cs.x);
}
fn shadowUvz(p: vec4f) -> vec3f {
  let ndc = p.xyz / max(p.w, 1e-4);
  return vec3f(ndc.xy * vec2f(0.5, -0.5) + vec2f(0.5), ndc.z);
}
fn shadowDepthAt(uv: vec2f, layer: i32) -> f32 {
  let size = vec2f(textureDimensions(shadowMap));
  let c = clamp(vec2i(uv * size), vec2i(0), vec2i(size) - 1);
  return textureLoad(shadowMap, c, layer, 0);
}
fn shadowDepthAtFast(uv: vec2f, layer: i32, size: vec2f, maxCoord: vec2i) -> f32 {
  let c = clamp(vec2i(uv * size), vec2i(0), maxCoord);
  return textureLoad(shadowMap, c, layer, 0);
}
// sc: shadow map uv + depth; dx/dy: screen derivatives (compute at top level — not inside branches)
fn pcss(sc: vec3f, dx: vec3f, dy: vec3f, layer: i32, frustumM: f32, depthM: f32, fragXY: vec2f) -> f32 {
  let dim = textureDimensions(shadowMap);
  let size = vec2f(dim);
  let maxCoord = vec2i(dim) - 1;
  let texel = 1.0 / size;
  let det = dx.x * dy.y - dx.y * dy.x;
  var dz = vec2f(0.0);
  if (abs(det) > 1e-12) { dz = vec2f(dy.y * dx.z - dx.y * dy.z, dx.x * dy.z - dy.x * dx.z) / det; }
  let maxSlope = 0.0030 / max(texel.x, texel.y);
  dz = clamp(dz, vec2f(-maxSlope), vec2f(maxSlope));
  let zr = sc.z + SHADOW_BIAS_M / depthM - (abs(dz.x) * texel.x + abs(dz.y) * texel.y) * 0.35;
  let phi = slIGN(fragXY) * 6.2831853;
  let cs = vec2f(cos(phi), sin(phi));
  let searchR = (0.55 * SHADOW_RADIUS) / frustumM;
  var blk = 0.0;
  var nb = 0.0;
  for (var i = 0; i < SHADOW_SEARCH; i++) {
    let o = rot2(VOGEL_8[i], cs) * searchR;
    let d = shadowDepthAtFast(sc.xy + o, layer, size, maxCoord);
    if (d < zr + dot(o, dz)) { blk += d; nb += 1.0; }
  }
  if (nb < 0.5) { return 1.0; }
  let avg = blk / nb;
  let distM = max(zr - avg, 0.0) * depthM;
  let penM = clamp(distM * 0.022 * SHADOW_RADIUS, 0.012 * SHADOW_RADIUS, 0.60 * SHADOW_RADIUS);
  let filtR = max(vec2f(penM / frustumM), texel * 1.25);
  var lit = 0.0;
  // 硬件 2×2 双线性 PCF（shadowSamp）：近级 12 tap（等价 48 次点采样）、远级 8 tap（等价 32 次点采样）
  if (layer == 0) {
    for (var i = 0; i < 12; i++) {
      let o = rot2(VOGEL_12[i], cs) * filtR;
      let uv = clamp(sc.xy + o, vec2f(0.0), vec2f(1.0));
      lit += textureSampleCompareLevel(shadowMap, shadowSamp, uv, layer, clamp(zr + dot(o, dz), 0.0, 1.0));
    }
    return lit / 12.0;
  }
  for (var i = 0; i < 8; i++) {
    let o = rot2(VOGEL_8[i], cs) * filtR;
    let uv = clamp(sc.xy + o, vec2f(0.0), vec2f(1.0));
    lit += textureSampleCompareLevel(shadowMap, shadowSamp, uv, layer, clamp(zr + dot(o, dz), 0.0, 1.0));
  }
  return lit / 8.0;
}
fn inMap(sc: vec3f) -> bool {
  return all(sc.xy >= vec2f(0.0)) && all(sc.xy <= vec2f(1.0)) && sc.z <= 1.0;
}
// Near cascade only inside its frustum — avoids shadowless ring between near box and split; far edge fades (legacy smoothstep(0, 0.02))
fn sunShadowEval(
  wposIn: vec3f,
  scN: vec3f, dxN: vec3f, dyN: vec3f,
  scF: vec3f, dxF: vec3f, dyF: vec3f,
  fragXY: vec2f,
) -> f32 {
  let dist = length(wposIn - frame.camPos.xyz);
  let split = max(frame.misc.x, 1.0);
  let eN = min(scN.xy, 1.0 - scN.xy);
  let nearIn = inMap(scN) && min(eN.x, eN.y) > 0.02;
  let nearW = select(0.0, 1.0 - smoothstep(split * 0.85, split * 1.15, dist), nearIn);
  var s = 1.0;
  if (nearW > 0.0) {
    s = pcss(scN, dxN, dyN, 0, frame.shadowExtent.x, frame.shadowExtent.z, fragXY);
  }
  if (nearW < 1.0) {
    var f = 1.0;
    if (inMap(scF)) {
      let eF = min(scF.xy, 1.0 - scF.xy);
      f = mix(1.0, pcss(scF, dxF, dyF, 1, frame.shadowExtent.y, frame.shadowExtent.z, fragXY), smoothstep(0.0, 0.02, min(eF.x, eF.y)));
    }
    s = mix(f, s, nearW);
  }
  return s;
}
fn sunShadow(wposIn: vec3f, nrm: vec3f, fragXY: vec2f) -> f32 {
  let w = vec4f(wposIn + nrm * SHADOW_NORMAL_BIAS, 1.0);
  let scN = shadowUvz(frame.lvp0 * w);
  let scF = shadowUvz(frame.lvp1 * w);
  let dxN = dpdx(scN); let dyN = dpdy(scN);
  let dxF = dpdx(scF); let dyF = dpdy(scF);
  return sunShadowEval(wposIn, scN, dxN, dyN, scF, dxF, dyF, fragXY);
}


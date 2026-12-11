
struct WOut { @builtin(position) clip: vec4f, @location(0) world: vec3f, @location(1) amp: f32 };
struct Split { diff: vec3f, spec: vec3f };
fn directSplit(L: vec3f, radiance: vec3f, N: vec3f, V: vec3f, diffuse: vec3f, spec: vec3f, rough: f32) -> Split {
  var o: Split;
  let dotNL = clamp(dot(N, L), 0.0, 1.0);
  let H = normalize(L + V);
  let dotNV = clamp(dot(N, V), 0.0, 1.0);
  let dotNH = clamp(dot(N, H), 0.0, 1.0);
  let dotVH = clamp(dot(V, H), 0.0, 1.0);
  let alpha = rough * rough;
  o.diff = radiance * dotNL * diffuse / PI;
  o.spec = radiance * dotNL * F_Schlick(spec, dotVH) * (V_GGX(alpha, dotNL, dotNV) * D_GGX(alpha, dotNH));
  return o;
}
fn directAll(wpos: vec3f, N: vec3f, V: vec3f, diffuse: vec3f, spec: vec3f, rough: f32, shadow: f32) -> Split {
  var acc = directSplit(frame.sunDir.xyz, frame.sunColor.rgb * frame.sunDir.w * shadow, N, V, diffuse, spec, rough);
  let count = min(u32(frame.misc.w), MAX_POINT_LIGHTS);
  for (var i = 0u; i < count; i++) {
    let pl = frame.points[i];
    let toL = pl.posRange.xyz - wpos;
    let d2 = dot(toL, toL);
    let range = pl.posRange.w;
    if (range > 0.0 && d2 >= range * range) { continue; }
    if (dot(N, toL) <= 0.0) { continue; }
    let d = sqrt(d2);
    var falloff = 1.0 / max(pow(d, pl.colorDecay.w), 0.01);
    if (range > 0.0) {
      let q = d / range;
      let q2 = q * q;
      let r = max(0.0, 1.0 - q2 * q2);
      falloff *= r * r;
    }
    let s = directSplit(toL / max(d, 1e-4), pl.colorDecay.rgb * falloff, N, V, diffuse, spec, rough);
    acc.diff += s.diff;
    acc.spec += s.spec;
  }
  return acc;
}
// three RE_IndirectSpecular_Physical (no AO map): returns (indirect diffuse, indirect specular)
fn indirect(N: vec3f, V: vec3f, diffuse: vec3f, spec: vec3f, rough: f32, irradiance: vec3f, radiance: vec3f) -> Split {
  var o: Split;
  let dotNV = clamp(dot(N, V), 0.0, 1.0);
  let fab = dfgApprox(rough, dotNV);
  let fssEss = spec * fab.x + vec3f(fab.y);
  let ems = 1.0 - (fab.x + fab.y);
  let fAvg = spec + (1.0 - spec) * 0.047619;
  let fms = fssEss * fAvg / (1.0 - ems * fAvg);
  let multi = fms * ems;
  let total = fssEss + multi;
  let cw = irradiance / PI;
  o.diff = diffuse * (1.0 - max(max(total.r, total.g), total.b)) * cw;
  o.spec = radiance * fssEss + multi * cw;
  return o;
}
fn envI() -> f32 { return frame.env.x * frame.envAux.x; }

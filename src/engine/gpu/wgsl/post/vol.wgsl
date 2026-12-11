
fn shape(h: f32) -> f32 { return 0.30 + 0.70 * exp(-max(h, 0.0) / 5.5); }
// Low-flow harbor mist wisp: near ground (y < 4 m) dual-frequency wind drift; fades to 1 aloft so skyline stays clear
fn mistWisp(p: vec3f, t: f32) -> f32 {
  let low = exp(-max(p.y, 0.0) * 0.26);
  let q1 = p.xz * 0.065 + vec2f(t * 0.14, t * 0.08);
  let q2 = p.xz * 0.145 + vec2f(-t * 0.11, t * 0.19) + p.y * 0.22;
  let w1 = sin(q1.x + cos(q1.y * 1.15)) * cos(q1.y - sin(q1.x * 0.85));
  let w2 = sin(q2.x * 0.9 - q2.y * 0.7);
  return 1.0 + low * (0.28 * w1 + 0.12 * w2);
}
fn hg(mu: f32, g: f32) -> f32 { let g2 = g * g; return (1.0 - g2) / (12.566371 * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5)); }
fn sunVisLinear(ndc: vec3f, dims: vec2f, maxCoord: vec2i) -> f32 {
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z > 1.0 || ndc.z < 0.0) { return 1.0; }
  let d = textureLoad(tShadow, clamp(vec2i(uv * dims), vec2i(0), maxCoord), 1, 0);
  return step(ndc.z - 0.0002, d);
}
fn inAnyInterior(p: vec3f, boxCount: u32) -> f32 {
  for (var i = 0u; i < boxCount; i++) {
    let bq = step(u.boxes[i * 2u].xyz, p) * step(p, u.boxes[i * 2u + 1u].xyz);
    if (bq.x * bq.y * bq.z > 0.5) { return 1.0; }
  }
  return 0.0;
}
fn horizonColor(d: vec3f) -> vec3f { return horizonColorP(d, u.sunDir.xyz, u.hor.xyz, u.horAway.xyz); }
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  let z = tDepthHalfAt(vUv).r;
  if (z < 0.05) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  let vd = vec3f((vUv * 2.0 - 1.0) * u.cam.xy, -1.0);
  let rl = length(vd);
  let rd = normalize(mat3x3f(u.camWorld[0].xyz, u.camWorld[1].xyz, u.camWorld[2].xyz) * vd);
  let dist = z * rl;
  let isSky = z > u.cam.w * 0.97;
  let maxD = min(dist, select(u.sunRad.w, u.sunRad.w * 0.55, isSky));
  let mu = dot(rd, u.sunDir.xyz);
  let ph = pf(min(hg(mu, 0.78) * 0.55 + hg(mu, 0.25) * 0.45, 1.15));
  let sunRad = pvec3(u.sunRad.xyz);
  let hcSky = pvec3(horizonColor(rd));
  let ambCol = mix(pvec3(u.amb.xyz), hcSky * pf(0.55), pf(0.28));
  let mistT = u.misc.w;
  let j = ign(in.clip.xy);
  let steps = clamp(i32(u.opt.x + 0.5), 8, 40);
  let invSteps = 1.0 / f32(steps);
  let boxCount = min(u32(u.opt.z + 0.5), 4u);
  let hasShadow = u.camPos.w > 0.5;
  // 远级阴影是正交投影：把起点和步进方向提前变换到阴影 NDC，循环内零矩阵乘法
  let shOrigin = (u.shadowMat * vec4f(u.camPos.xyz, 1.0)).xyz;
  let shStep = (u.shadowMat * vec4f(rd, 0.0)).xyz;
  let shDimU = textureDimensions(tShadow);
  let shDims = vec2f(shDimU);
  let shMax = vec2i(shDimU) - 1;
  var acc = pvec3(0.0);
  var T = pf(1.0);
  var tPrev = 0.0;
  for (var i = 0; i < steps; i++) {
    let f = (f32(i) + 1.0) * invSteps;
    let t1 = maxD * f * (0.35 + 0.65 * f);
    let ds = t1 - tPrev;
    let tSample = tPrev + ds * j;
    let p = u.camPos.xyz + rd * tSample;
    let sh = pf(select(1.0, sunVisLinear(shOrigin + shStep * tSample, shDims, shMax), hasShadow));
    let inb = select(0.0, inAnyInterior(p, boxCount), boxCount > 0u);
    let wisp = select(1.0, mistWisp(p, mistT), inb < 0.5 && p.y < 16.0);
    let ext = u.amb.w * shape(p.y) * wisp * (1.0 + u.hor.w * inb);
    let Ti = pf(exp(-ext * ds));
    let nearW = pf(mix(2.3, 0.55, smoothstep(4.0, 85.0, tSample)));
    let inbH = pf(inb);
    let src = sunRad * (ph * sh * mix(nearW, pf(1.6), inbH)) + ambCol * (pf(0.40) + pf(0.60) * sh) * mix(pf(1.0), pf(0.22), inbH);
    acc += T * src * (pf(1.0) - Ti);
    T *= Ti;
    tPrev = t1;
  }
  if (!isSky && dist > u.sunRad.w) {
    let h1 = u.camPos.y + rd.y * u.sunRad.w;
    let h2 = u.camPos.y + rd.y * dist;
    let tau = u.amb.w * u.sunDir.w * (dist - u.sunRad.w) * 0.5 * (shape(h1) + shape(h2));
    let Tf = pf(exp(-tau));
    let hc = hcSky * pf(0.50) + ambCol * pf(0.6);
    acc += T * hc * (pf(1.0) - Tf);
    T *= Tf;
  }
  return vec4f(vec3f(acc), f32(T));
}

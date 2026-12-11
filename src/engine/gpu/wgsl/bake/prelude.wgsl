
// Uniform buffer 32 bytes: offset 0 uP(vec4f), 16 uSeed(f32), 20 uTexel(f32), 24..32 struct padding
struct BakeUniforms { uP: vec4f, uSeed: f32, uTexel: f32 }
@group(0) @binding(0) var<uniform> U: BakeUniforms;
// GLSL out o0/o1/o2 written by emit(); fs_main returns them at end
var<private> o0: vec4f;
var<private> o1: vec4f;
var<private> o2: vec4f;
const TAU: f32 = 6.28318530718;
fn sat(x: f32) -> f32 { return clamp(x, 0.0, 1.0); }
// GLSL mod is x - y*floor(x/y) (same sign as y); WGSL % truncates — differs for negatives
fn glmod(x: f32, y: f32) -> f32 { return x - y * floor(x / y); }
fn glmod2(x: vec2f, y: vec2f) -> vec2f { return x - y * floor(x / y); }
// OV macro: original mutated nt/ta locals; pointer params do the same here
fn OV(nt: ptr<function, vec3f>, ta: ptr<function, f32>, D: vec3f, k: f32) {
  let k_ = sat(k); *nt = mix(*nt, D, k_); *ta = mix(*ta, 0.0, k_);
}
fn L(r: f32, g: f32, b: f32) -> vec3f { return pow(vec3f(r, g, b), vec3f(2.2)); }
// u32 multiply-add wraps at 2^32 in WGSL, same as GLSL uint
fn pcg3(v0: vec3u) -> vec3u {
  var v = v0 * 1664525u + 1013904223u;
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  v ^= v >> vec3u(16u);
  v.x += v.y * v.z; v.y += v.z * v.x; v.z += v.x * v.y;
  return v;
}
// After glmod c >= 0 (rounding to ~−1e-6); +0.5 then positive, u32() truncates like GLSL uint();
// negative s + uSeed is undefined in GLSL; WGSL clamps to 0
fn h3(c0: vec2f, per: vec2f, s: f32) -> vec3f {
  let c = glmod2(c0, per);
  return vec3f(pcg3(vec3u(u32(c.x + 0.5), u32(c.y + 0.5), u32(s + U.uSeed)))) * (1.0 / 4294967296.0);
}
fn gn(p: vec2f, per: vec2f, s: f32) -> f32 {
  let i = floor(p); let f = p - i; let u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  let a = dot(h3(i, per, s).xy * 2.0 - 1.0, f);
  let b = dot(h3(i + vec2f(1.0, 0.0), per, s).xy * 2.0 - 1.0, f - vec2f(1.0, 0.0));
  let c = dot(h3(i + vec2f(0.0, 1.0), per, s).xy * 2.0 - 1.0, f - vec2f(0.0, 1.0));
  let d = dot(h3(i + vec2f(1.0, 1.0), per, s).xy * 2.0 - 1.0, f - vec2f(1.0, 1.0));
  return mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
}
// fractal noise, ~0..1 centred on 0.5 (std ~0.18)
fn fbm(uv: vec2f, f0: vec2f, oct: i32, s: f32) -> f32 {
  var f = f0; var a = 0.5; var v = 0.0; var t = 0.0;
  for (var i = 0; i < oct; i++) { v += a * gn(uv * f, f, s + f32(i) * 7.0); t += a; a *= 0.5; f *= 2.0; }
  return sat(v / t * 1.8 + 0.5);
}
// voronoi: x = F1, y = F2, z = cell random, w = second cell random
fn vor(p: vec2f, per: vec2f, s: f32) -> vec4f {
  let i = floor(p); let f = p - i; var d1 = 9.0; var d2 = 9.0; var id = vec2f(0.0);
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let o = vec2f(f32(x), f32(y)); let r = h3(i + o, per, s); let d = o + r.xy - f; let dd = dot(d, d);
      if (dd < d1) { d2 = d1; d1 = dd; id = vec2f(r.z, fract(r.z * 37.0 + r.x * 11.0)); } else if (dd < d2) { d2 = dd; }
    }
  }
  return vec4f(sqrt(d1), sqrt(d2), id);
}
// scattered straight scratches: f cells per tile, w half-width (cells), base angle + spread, density 0..1
fn scr(uv: vec2f, f: f32, s: f32, w: f32, ang: f32, spread: f32, dens: f32) -> f32 {
  let p = uv * f; let i = floor(p); let fr = p - i; var m = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let o = vec2f(f32(x), f32(y)); let r = h3(i + o, vec2f(f), s); let r2 = h3(i + o, vec2f(f), s + 31.0);
      let c = o + r.xy - fr; let a = ang + (r.z - 0.5) * spread; let dir = vec2f(cos(a), sin(a));
      let al = dot(c, dir); let ac = dot(c, vec2f(-dir.y, dir.x)); let len = 0.15 + r2.x * 0.8;
      m = max(m, (1.0 - smoothstep(w * 0.3, w, abs(ac))) * (1.0 - smoothstep(len * 0.7, len, abs(al))) * step(r2.y, dens) * (0.35 + 0.65 * r2.z));
    }
  }
  return m;
}
fn emit(c: vec3f, a: f32, h: f32, ao: f32, r: f32, m: f32) {
  o0 = vec4f(sqrt(clamp(c, vec3f(0.0), vec3f(1.0))), sat(a));
  o1 = vec4f(sat(ao), clamp(r, 0.03, 1.0), sat(m), 1.0);
  let hh = sat(h) * 255.0; let fl = floor(hh); o2 = vec4f(fl / 255.0, hh - fl, 0.0, 1.0);
}
// soft, grainy rust patch mask: f = patch frequency, th = threshold (higher = rarer)
fn rustMask(uv: vec2f, f: vec2f, th: f32, s: f32) -> f32 {
  let n = fbm(uv, f, 5, s); let g = fbm(uv, f * 14.0, 3, s + 50.0);
  return smoothstep(th, th + 0.14, n + (g - 0.5) * 0.3) * (0.5 + 0.5 * g);
}
// ---- shared paint damage model ----
fn chipsF(uv: vec2f, f: vec2f, s: f32, dens: f32, rmax: f32) -> f32 {
  let v = vor(uv * f, f, s); let e = fbm(uv, f * 3.0, 3, s + 3.0) - 0.5; let r = rmax * (0.25 + 0.75 * v.w);
  return step(v.z, dens) * (1.0 - smoothstep(r * 0.55, r, v.x + e * 0.6));
}
// chip: 0 = intact paint .. 1 = through to substrate; stain: thin oxide halo; run: rust run below damage (-V is down)
// GLSL out parameter → ptr<function, f32>
fn paintDmg(uv: vec2f, amt: f32, chip: ptr<function, f32>, stain: ptr<function, f32>, run: ptr<function, f32>) {
  let wearN = fbm(uv, vec2f(3.0), 6, 21.0);
  let zone = smoothstep(0.58, 0.82, fbm(uv, vec2f(2.0), 3, 22.0));
  let dn = (0.012 + 0.085 * zone) * (0.5 + amt);
  let c1 = chipsF(uv, vec2f(20.0, 11.0), 23.0, dn, 0.24);
  let c2 = chipsF(uv, vec2f(64.0, 40.0), 24.0, dn * 1.6, 0.34);
  let th = 0.925 - 0.06 * amt;
  let c3 = smoothstep(th, th + 0.03, wearN + (fbm(uv, vec2f(40.0), 3, 25.0) - 0.5) * 0.12);
  let s1 = scr(uv, 5.0, 26.0, 0.0035, 0.0, 0.4, 0.2 + 0.25 * amt);
  let s2 = scr(uv, 16.0, 27.0, 0.009, 1.57, 0.5, 0.12 + 0.2 * amt);
  let sbreak = smoothstep(0.4, 0.65, fbm(uv, vec2f(50.0), 2, 28.0));
  *chip = sat(max(max(c1, c2), max(c3, max(s1, s2) * sbreak)));
  let v = vor(uv * vec2f(20.0, 11.0), vec2f(20.0, 11.0), 23.0);
  let b1 = step(v.z, dn) * (1.0 - smoothstep(0.14, 0.42, v.x)) * (0.3 + 0.7 * v.w);
  let bn = fbm(uv, vec2f(36.0), 4, 29.0);
  *stain = sat(max(b1 * smoothstep(0.4, 0.7, bn) * 0.8, smoothstep(th - 0.03, th + 0.02, wearN) * smoothstep(0.4, 0.7, bn) * 0.7));
  let streak = fbm(uv, vec2f(120.0, 1.0), 3, 30.0);
  var rr = 0.0;
  for (var i = 1; i <= 4; i++) {
    let q = uv + vec2f(0.0, f32(i) * 0.034);
    let src = max(chipsF(q, vec2f(20.0, 11.0), 23.0, dn, 0.24), smoothstep(th, th + 0.03, fbm(q, vec2f(3.0), 6, 21.0)));
    rr = max(rr, src * (1.0 - f32(i) / 5.0));
  }
  *run = rr * smoothstep(0.5, 0.78, streak);
}

// Muzzle flash (systems/weapon/muzzle-flash.ts): aType picks shape, additive blend, brightness × uInt (~9.5 at shot, sqrt decay to 0).
// Each flame tongue bends with noise-torn edges: white-hot core, orange to dark red outward;
// uSeed shifts noise per shot so bend, length, and gaps differ every round.
struct FOut { @builtin(position) clip: vec4f, @location(0) uv: vec2f, @location(1) kind: f32 };
@vertex fn vs_main(v: VIn, @location(4) aType: f32) -> FOut {
  var o: FOut;
  o.uv = v.uv;
  o.kind = aType;
  o.clip = frame.viewProj * (obj.model * vec4f(v.pos, 1.0));
  return o;
}

// 2D value noise: lattice randoms smoothed; uSeed offsets lattice per shot
fn lattice(p: vec2f) -> f32 {
  let q = p + vec2f(cu.uSeed * 1.37, cu.uSeed * 0.71);
  return fract(sin(dot(floor(q), vec2f(41.3, 289.1))) * 15731.743);
}
fn vnoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  let a = lattice(i);
  let b = lattice(i + vec2f(1.0, 0.0));
  let c = lattice(i + vec2f(0.0, 1.0));
  let d = lattice(i + vec2f(1.0, 1.0));
  return mix(mix(a, b, s.x), mix(c, d, s.x), s.y);
}
fn fbm(p: vec2f) -> f32 {
  return 0.55 * vnoise(p) + 0.3 * vnoise(p * 2.3 + 3.1) + 0.15 * vnoise(p * 5.1 + 7.7);
}

// Temperature 0..1 → color: dark red → orange → yellow-white
fn heat(t: f32) -> vec3f {
  let ember = vec3f(0.7, 0.12, 0.02);
  let flame = vec3f(1.0, 0.45, 0.08);
  let white = vec3f(1.0, 0.94, 0.82);
  return mix(mix(ember, flame, smoothstep(0.0, 0.45, t)), white, smoothstep(0.5, 0.95, t));
}

// One tongue: x −1..1, y root 0 to tip 1; returns (brightness, temperature).
// Bend centerline with noise, draw by distance to center: hard edge, noise gaps, white-hot core.
fn tongue(x: f32, y: f32, width: f32, lane: f32) -> vec2f {
  let bend = (vnoise(vec2f(y * 2.6, lane * 5.0)) - 0.5) * 0.7 * y;
  let d = abs(x - bend);
  let n = fbm(vec2f((x - bend) * 3.0 + lane * 9.0, y * 5.5));
  // Cap width within quad half-width so quad edge does not cut straight
  let w = min(width * pow(max(1.0 - y, 0.0), 0.75) * (0.55 + 0.9 * n), 0.95);
  let body = 1.0 - smoothstep(w * 0.78, w, d);
  let core = 1.0 - smoothstep(0.0, w * 0.45, d);
  let tip = 1.0 - smoothstep(0.55 + 0.35 * n, 1.0, y);
  let root = smoothstep(0.0, 0.05, y);
  return vec2f(body * tip * root, mix(0.3, 1.0, core) * (1.0 - 0.55 * y));
}

@fragment fn fs_main(in: FOut) -> @location(0) vec4f {
  let p = in.uv * 2.0 - 1.0;
  var f = vec2f(0.0);
  if (in.kind < 0.5) {
    // Forward cone: short, narrow
    f = tongue(p.x, in.uv.y, 0.6, 0.0);
  } else if (in.kind < 1.5) {
    // Side main tongues: quad length up to uJet cap 1.2; left/right aType ±0.2 for different noise lanes
    let y = in.uv.y * 1.2 / max(cu.uJet, 0.3);
    f = tongue(p.x, y, 0.8, in.kind * 10.0);
  } else if (in.kind < 2.5) {
    // Upper small tongues (brake top ports): shorter, dimmer
    let y = in.uv.y / max(cu.uJet * 0.8, 0.3);
    f = tongue(p.x, y, 0.65, in.kind * 10.0);
    f.x *= 0.6;
  } else if (in.kind < 3.5) {
    // Core: rational peak (bright center, long tail), subtract edge so quad border hits zero
    let r = length(p);
    let k = 1.0 / (1.0 + 36.0 * r * r) - 1.0 / 37.0;
    f = vec2f(max(k, 0.0) * 2.1, 1.0 - r * 0.5);
  } else {
    // Afterglow: dark red ring outside muzzle, brightness from uHeat (hot barrel) decaying with flash
    let r = length(p);
    let band = max(1.0 - abs(r - 0.45) / 0.4, 0.0);
    f = vec2f(band * band * cu.uHeat * 0.15, 0.12);
  }
  return vec4f(heat(clamp(f.y, 0.0, 1.0)) * f.x * cu.uInt * 0.16, 1.0);
}
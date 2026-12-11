// Shared rain helpers (world/rain.ts) for streaks, drips, splashes.
// uBoxMin / uBoxMax: BOX_SLOTS nearest interior boxes (empty slot min = max = 0). uBoxMin.w = gable eave height:
// when > 0 ridge along x at z center, height uBoxMax.y, sides to eaves at z; when 0 flat roof at uBoxMax.y.
// uGround: shoreline x, ground y, sea y. uBox: camera-following rain volume; uWind: current wind; uDrift: accumulated horizontal wind offset.

const BOX_SLOTS = 4;
const SKY_SLOTS = 8;
/** Max rain rate (uRain = 1): 40 mm/h, heavy rain. */
const MAX_RATE = 40.0;

struct RainOut {
  @builtin(position) clip: vec4f,
  @location(0) col: vec3f,
  @location(1) a: f32,
  @location(2) uv: vec2f,
  @location(3) life: f32,
};
/** Cull vertex by sending to off-screen clip space. */
const HIDDEN = vec4f(2.0, 2.0, 2.0, 1.0);

fn hiddenOut() -> RainOut {
  var o: RainOut;
  o.clip = HIDDEN;
  o.col = vec3f(0.0);
  o.a = 0.0;
  o.uv = vec2f(0.0);
  o.life = 0.0;
  return o;
}

/** Dave Hoskins "Hash without Sine" (MIT, shadertoy.com/view/4djSRW): pseudo-random 0–1. */
fn rainHash(p: vec3f) -> f32 {
  var q = fract(p * 0.1031);
  q += dot(q, q.zyx + 31.32);
  return fract((q.x + q.y) * q.z);
}

fn boxOn(i: i32) -> bool { return any(cu.uBoxMax[i].xyz > cu.uBoxMin[i].xyz); }
/** Roof height at xz inside interior box i. */
fn roofY(i: i32, xz: vec2f) -> f32 {
  let lo = cu.uBoxMin[i];
  let hi = cu.uBoxMax[i];
  if (lo.w <= 0.0) { return hi.y; }
  let half = max(0.5 * (hi.z - lo.z), 1e-3);
  return mix(hi.y, lo.w, clamp(abs(xz.y - (lo.z + half)) / half, 0.0, 1.0));
}
/** Indoors: inside a box and below roof (±0.15 m xz, −1 m floor, +0.3 m roof slack). */
fn indoors(p: vec3f) -> bool {
  for (var i = 0; i < BOX_SLOTS; i++) {
    if (boxOn(i) && all(p.xz > cu.uBoxMin[i].xz - 0.15) && all(p.xz < cu.uBoxMax[i].xz + 0.15)
        && p.y > cu.uBoxMin[i].y - 1.0 && p.y < roofY(i, p.xz) + 0.3) {
      return true;
    }
  }
  return false;
}
/** Surface height at xz: roof (in a box), ground inside shoreline, sea outside. kind: 0 ground, 1 sea, 2 roof. */
fn landing(xz: vec2f) -> vec2f {
  var y = select(cu.uGround.y, cu.uGround.z, xz.x > cu.uGround.x);
  var kind = select(0.0, 1.0, xz.x > cu.uGround.x);
  for (var i = 0; i < BOX_SLOTS; i++) {
    if (boxOn(i) && all(xz > cu.uBoxMin[i].xz) && all(xz < cu.uBoxMax[i].xz)) {
      y = roofY(i, xz);
      kind = 2.0;
    }
  }
  return vec2f(y, kind);
}

/** Marshall–Palmer slope Λ = 4.1 R^−0.21 (mm⁻¹, R rain rate mm/h). */
fn mpSlope(r: f32) -> f32 { return 4.1 * pow(r, -0.21); }
/**
 * Drop diameter (mm), clamped 0.5–5. Under one drop per m³ in instances (real rain has thousands) — sample for visibility:
 * brightness ∝ D², sample D² N(D) (Marshall–Palmer at max rate × D² = Gamma shape 3, sum of three exponentials).
 * Per-drop diameter (and terminal speed) fixed so rain rate changes don't pop.
 */
fn dropDiameter(s: vec4f) -> f32 {
  let u = vec3f(rainHash(s.xyz * 91.7 + 1.3), rainHash(s.zxy * 57.1 + 4.9), rainHash(s.yzx * 33.3 + 8.1));
  let e = -log(1.0 - 0.999 * u);
  return clamp(0.5 + (e.x + e.y + e.z) / mpSlope(MAX_RATE), 0.5, 5.0);
}
/**
 * Keep probability for current rain (uRain 0–1 → 1–40 mm/h): ratio of distributions e^(−(Λ_R − Λ_max)(D − 0.5));
 * times uRain^0.6 visibility: light drizzle looks like fog, fewer visible streaks.
 */
fn rainKeep(d: f32) -> f32 {
  let r = 1.0 + (MAX_RATE - 1.0) * cu.uRain;
  return pow(cu.uRain, 0.6) * exp(-(mpSlope(r) - mpSlope(MAX_RATE)) * (d - 0.5));
}
/** Terminal fall speed (m/s): Atlas et al. (1973) 9.65 − 10.3 e^(−0.6 D). */
fn terminalSpeed(d: f32) -> f32 { return max(1.0, 9.65 - 10.3 * exp(-0.6 * d)); }

/** Airborne drop: position, velocity, diameter (mm), keep flag for current rain rate. */
struct Drop { p: vec3f, vel: vec3f, dia: f32, keep: bool };
/**
 * Drop for seed s: wraps in camera-following box. Horizontal uses accumulated wind uDrift (integrated per frame in rain.ts)
 * so gusts don't pop. Same seed for streaks and splashes (splash = impact).
 */
fn dropAt(s: vec4f, cam: vec3f) -> Drop {
  var d: Drop;
  d.dia = dropDiameter(s);
  let fall = terminalSpeed(d.dia);
  d.vel = vec3f(cu.uWind.x, -fall, cu.uWind.z);
  let q = s.xyz * cu.uBox + vec3f(cu.uDrift.x, -fall * cu.uTime, cu.uDrift.y);
  d.p = cam + (fract((q - cam) / cu.uBox + 0.5) - 0.5) * cu.uBox;
  d.keep = rainHash(s.xyz * 17.0 + 3.1) < rainKeep(d.dia);
  return d;
}

/**
 * Drop color: ambient + forward-scattered sun + lightning flash (uFlash). view = camera→drop.
 * Henyey–Greenstein g 0.87: mm-scale geometric asymmetry (Hansen & Travis 1974).
 */
fn rainLight(view: vec3f) -> vec3f {
  let g = 0.87;
  let k = 1.0 + g * g - 2.0 * g * dot(view, cu.uSunDir);
  return cu.uAmb + cu.uSunCol * (1.0 - g * g) / (12.566 * k * sqrt(k)) + vec3f(cu.uFlash);
}
/** Unit vector ⊥ to both dir and toP (quad width); if parallel, arbitrary horizontal. */
fn sideOf(dir: vec3f, toP: vec3f) -> vec3f {
  let c = cross(dir, toP);
  return select(vec3f(1.0, 0.0, 0.0), c / sqrt(max(dot(c, c), 1e-12)), dot(c, c) > 1e-10);
}
// Red-dot reflex lens (systems/weapon/reflex-lens.ts).
//
// Reticle: collimated sight places LED image at infinity — reticle depends only on sight angle vs optic, not lens position.
// Vertex transforms view dir to sight (model) space; fragment d.xy / −d.z is deflection from optical axis (radians).
// Sizes from real optic specs in MOA (1 MOA = 1/60°), min 2 px dot, 1 px ring width.
//
// Lens: two glass surfaces (Fresnel) set background attenuation; faint coating tint (purple/green vs angle);
// rain droplets on lens, some sliding down.
struct LensOut {
  @builtin(position) clip: vec4f,
  @location(0) sightDir: vec3f,  // eye→fragment direction in sight coordinates
  @location(1) lensUv: vec2f,
  @location(2) worldPos: vec3f,
};
@vertex fn vs_main(v: VIn) -> LensOut {
  var o: LensOut;
  let world = obj.model * vec4f(v.pos, 1.0);
  o.worldPos = world.xyz;
  // Model is rotation, translation, uniform scale: transpose = inverse rotation; scale normalized in fragment
  o.sightDir = transpose(model3Of(obj)) * (world.xyz - frame.camPos.xyz);
  o.lensUv = v.uv;
  o.clip = frame.viewProj * world;
  return o;
}

const MOA: f32 = 0.000290888;

// lowbias32 (Chris Wellons, public domain): 32-bit mix for droplet cell randoms
fn mix32(x0: u32) -> u32 {
  var x = x0;
  x = x ^ (x >> 16u);
  x = x * 0x7feb352du;
  x = x ^ (x >> 15u);
  x = x * 0x846ca68bu;
  x = x ^ (x >> 16u);
  return x;
}
fn rand2(cell: vec2f, salt: u32) -> f32 {
  let c = vec2i(cell);
  let h = mix32(bitcast<u32>(c.x) ^ mix32(bitcast<u32>(c.y) ^ salt));
  return f32(h >> 8u) / 16777216.0;
}

// Coverage from signed distance sd (negative inside), px-wide edge
fn cover(sd: f32, px: f32) -> f32 {
  return clamp(0.5 - sd / px, 0.0, 1.0);
}

// Reticle (angle a rad): 2 MOA dot, 60 MOA ring in four segments (gaps at cardinals), downward triangle 14–20 MOA
fn reticle(a: vec2f, px: f32) -> f32 {
  let r = length(a);
  let dotSd = r - max(1.0 * MOA, px);
  let ringSd = abs(r - 30.0 * MOA) - max(0.6 * MOA, 0.5 * px);
  let theta = atan2(abs(a.y), abs(a.x));
  let gap = smoothstep(0.42, 0.46, abs(theta - 0.7854));
  let arc = cover(ringSd, px) * (1.0 - gap);
  let down = -a.y / MOA;
  let half = max((down - 14.0) / 6.0, 0.0) * 2.2 * MOA;
  let triSd = max(abs(a.x) - half, max(14.0 - down, down - 20.0) * MOA);
  return max(cover(dotSd, px), max(arc, cover(triSd, px)));
}

// Droplets: uv cells, rain decides presence; some columns slide down slowly.
// Returns (coverage, dark rim, lower bright arc, highlight)
fn droplets(uv: vec2f, aspect: f32, rain: f32) -> vec4f {
  var best = vec4f(0.0);
  let t = frame.misc.z;
  for (var layer = 0u; layer < 2u; layer = layer + 1u) {
    let scale = 4.0 + f32(layer) * 2.7;
    let q = vec2f(uv.x * aspect, uv.y) * scale;
    let column = floor(q.x);
    let slide = rand2(vec2f(column, 3.0), layer) * rand2(vec2f(column, 5.0), layer);
    let qs = vec2f(q.x, q.y + t * slide * 0.3);
    let cell = floor(qs);
    let live = step(rand2(cell, 11u + layer), rain * 0.22);
    let centre = cell + vec2f(0.3, 0.3) + 0.4 * vec2f(rand2(cell, 17u), rand2(cell, 23u));
    // Keep center ≥0.3 from cell edge; radius (incl. 1.12 stretch) ≤0.27 — not clipped square
    let radius = 0.12 + 0.12 * rand2(cell, 29u);
    let d = (qs - centre) / vec2f(radius, radius * 1.12);
    let r = length(d);
    let px = max(fwidth(r), 1e-4);
    let inside = cover(r - 1.0, px) * live;
    let rim = smoothstep(0.62, 0.97, r) * inside;
    let lower = smoothstep(0.1, 0.75, -d.y) * (1.0 - smoothstep(0.6, 0.98, r)) * inside;
    let glint = cover(length(d - vec2f(-0.38, 0.42)) - 0.16, max(px * 1.5, 0.02)) * inside;
    best = max(best, vec4f(inside, rim, lower, glint));
  }
  return best;
}

@fragment fn fs_main(in: LensOut) -> @location(0) vec4f {
  let sight = normalize(in.sightDir);
  let a = sight.xy / max(-sight.z, 1e-4);
  let px = max(length(fwidth(a)), 1e-6);
  // Saturated red LED (slight green/blue so bloom is not pure red block)
  let led = vec3f(1.0, 0.05, 0.025) * cu.uGlow;
  var light = led * reticle(a, px);

  // Lens normal: sight +Z (toward eye) in world
  let n = normalize(model3Of(obj) * vec3f(0.0, 0.0, 1.0));
  let view = normalize(in.worldPos - frame.camPos.xyz);
  let cosI = abs(dot(view, n));
  // One glass surface reflectance (Schlick n=1.5); two surfaces → transmit (1−R)²
  let refl = 0.04 + 0.96 * pow(1.0 - cosI, 5.0);
  var through = (1.0 - refl) * (1.0 - refl);
  // AR coating residual color: optical path in film vs angle (n=1.5), phase shift per channel — purple/green-ish (not full thin-film sim; R still bare glass)
  let phase = 2.2 * sqrt(max(1.0 - (1.0 - cosI * cosI) / 2.25, 0.0));
  let film = 0.55 + 0.45 * cos(6.2832 * (phase + vec3f(0.0, 0.36, 0.68)));
  let bounce = reflect(view, n);
  var sky = mix(cu.uHor, cu.uZen, clamp(bounce.y * 1.6, 0.0, 1.0));
  sky += frame.sunColor.rgb * frame.sunDir.w * 3.0 * pow(max(dot(bounce, frame.sunDir.xyz), 0.0), 220.0);
  light += sky * film * (refl * 2.0);

  // Lens edge: body light leak — transmittance falls toward window edge
  let edge = min(min(in.lensUv.x, 1.0 - in.lensUv.x) * cu.uAspect, min(in.lensUv.y, 1.0 - in.lensUv.y));
  through *= mix(0.35, 1.0, smoothstep(0.0, 0.1, edge));

  if (cu.uRain > 0.01) {
    let drop = droplets(in.lensUv, cu.uAspect, cu.uRain);
    // Highlights are sky reflection on droplets, not fixed white — dark view → dim sky glint
    light = light * (1.0 - drop.x * 0.35) + sky * (drop.z * 1.4 + drop.w * 2.5);
    through *= 1.0 - drop.y * 0.6 - drop.x * 0.1;
  }
  // Premultiplied: background × transmittance + emitted lens light
  return vec4f(light, clamp(1.0 - through, 0.0, 1.0));
}
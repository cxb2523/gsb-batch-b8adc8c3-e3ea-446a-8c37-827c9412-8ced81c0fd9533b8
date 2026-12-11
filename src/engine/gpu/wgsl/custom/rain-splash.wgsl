// Rain splashes (world/rain.ts).
// Each instance shares seed with matching streak (rain-shared.wgsl dropAt): splash is that drop hitting ground, sea, or roof;
// impact position, timing, size from the drop (larger drops → larger splash). Puddle splashes brighter (water supports droplets).
// One camera-facing vertical quad; fragment draws ejected droplets, central jet, expanding ring at impact.

/** Splash duration (s): crown ~0.2 s, ring spreads a bit longer. */
const SPLASH_LIFE = 0.4;

/** Puddle when apron height (mask R, world/apron-field.ts) is uWater.w below water level uWater.x (same as isPuddle in ground shader). */
fn puddle(xz: vec2f) -> f32 {
  let uv = (xz - cu.uMaskRect.xy) * cu.uMaskRect.zw;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 0.0; }
  let h = cu.uWater.y + cu.uWater.z * textureSampleLevel(uMask, uMaskSamp, uv, 0.0).r;
  return step(cu.uWater.w, cu.uWater.x - h);
}

fn shelterHeight(xz: vec2f) -> f32 {
  let uv = (xz - cu.uMaskRect.xy) * cu.uMaskRect.zw;
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) { return 0.0; }
  return textureSampleLevel(uOcc, uOccSamp, uv, 0.0).r * 24.0;
}

fn landingWithOcc(xz: vec2f) -> vec2f {
  var hit = landing(xz);
  let occH = shelterHeight(xz);
  let occY = cu.uGround.y + occH;
  if (occH > 0.35 && occY > hit.x + 0.15) {
    hit = vec2f(occY, 2.0);
  }
  return hit;
}

@vertex fn vs_main(v: VIn, @location(4) aSeed: vec4f) -> RainOut {
  let cam = frame.camPos.xyz;
  let d = dropAt(aSeed, cam);
  if (!d.keep) { return hiddenOut(); }
  // Wrapped fall: time since last crossing impact surface (below surface or wrapped to box top)
  let hit = landingWithOcc(d.p.xz);
  let fall = -d.vel.y;
  let h = cu.uBox.y;
  if (abs(hit.x - cam.y) > 0.5 * h) { return hiddenOut(); }
  let since = select((hit.x - d.p.y + h) / fall, (hit.x - d.p.y) / fall, d.p.y <= hit.x);
  let life = since / SPLASH_LIFE;
  // Impact position: rewind horizontal by wind travel over since
  let xz = d.p.xz - vec2f(d.vel.x, d.vel.z) * since;
  let hitAt = landingWithOcc(xz);
  let p = vec3f(xz.x, hitAt.x + 0.003, xz.y);
  let toP = p - cam;
  let dist = length(toP);
  let reach = dist / (0.5 * cu.uBox.x);
  if (life >= 1.0 || reach >= 1.0 || (indoors(p + vec3f(0.0, 0.1, 0.0)) && hitAt.y < 1.5)) { return hiddenOut(); }
  var o: RainOut;
  o.uv = v.pos.xy;
  o.life = life;
  // Crown size ~20–30× drop diameter
  let size = 0.02 + 0.015 * d.dia;
  let side = sideOf(vec3f(0.0, 1.0, 0.0), toP);
  let wp = p + side * (size * 3.0 * v.pos.x) + vec3f(0.0, size * 2.5 * v.pos.y, 0.0);
  let bright = select(1.0, mix(0.6, 1.0, puddle(xz)), hit.y < 0.5);
  // Splash droplets brighter than falling rain: each acts as tiny lens focusing sky/sun
  o.col = rainLight(toP / max(dist, 1e-3)) * 2.5;
  o.a = (1.0 - life) * (1.0 - smoothstep(0.7, 1.0, reach)) * bright;
  o.clip = frame.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment fn fs_main(in: RainOut) -> @location(0) vec4f {
  // Quad coords: x −1..1, y 0..1 upward
  let q = vec2f(in.uv.x * 2.0, in.uv.y);
  let t = in.life;
  var a = 0.0;
  // Crown: six droplets on parabolic arcs outward/up then down
  for (var k = 0; k < 6; k++) {
    // Golden-ratio jitter per droplet so splash is not symmetric
    let jit = fract(f32(k) * 0.618 + 0.3);
    let dirx = (f32(k) - 2.5) / 2.5 * (0.7 + 0.5 * jit);
    let c = vec2f(dirx * t * 0.9, (0.3 + 0.5 * fract(jit * 3.7)) * sin(3.14159 * t));
    let d = length((q - c) * vec2f(1.0, 1.6));
    a += (1.0 - smoothstep(0.0, 0.12, d));
  }
  // Central jet: up first half, collapses second half
  let jet = (1.0 - smoothstep(0.0, 0.08, abs(q.x))) * step(q.y, 0.7 * sin(3.14159 * min(1.0, t * 1.6)));
  // Expanding ring at impact
  let ring = (1.0 - smoothstep(0.0, 0.06, abs(length(vec2f(q.x, q.y * 6.0)) - t))) * step(q.y, 0.08);
  let alpha = clamp(a * 0.9 + jet * 0.8 + ring * 0.6, 0.0, 1.0) * in.a;
  if (alpha < 0.003) { discard; }
  return vec4f(in.col, alpha);
}
// Quay apron ground (world/apron.ts).
// Zones: shoreline to uApronX = cast concrete wharf front (bay joints, saw cuts); inland = paved asphalt (patches, sealed cracks).
// Water: uMask.r pavement height (world/apron-field.ts); below uWater.x collects; rain wets all; puddle rims have wet band;
// Wet darkening by porosity (open asphalt darker than concrete); film smooths micro-roughness; puddles = water surface: Fresnel, planar reflection, rain ripples.

/** Ground albedo: fresh asphalt ~0.05, aged exposed aggregate 0.1–0.15; fresh concrete >0.3, weathered oily quay concrete ~0.2–0.25. */
const ASPHALT_NEW = vec3f(0.05, 0.05, 0.055);
const ASPHALT_OLD = vec3f(0.13, 0.128, 0.125);
const CONCRETE = vec3f(0.22, 0.215, 0.2);
/**
 * Road marking paint: RAL 1023 traffic yellow, RAL 9016 white → linear,
 * ×0.55: quay paint soiled/abraded by tires and grime — albedo ~half of fresh.
 */
const PAINT_YELLOW = vec3f(0.93, 0.46, 0.0) * 0.55;
const PAINT_WHITE = vec3f(0.88, 0.87, 0.82) * 0.55;
/** Sealant in cracks and patch seams: nearly black. */
const SEALANT = vec3f(0.025, 0.025, 0.028);
/** Muddy pooled water color (visible when depth a few cm+). */
const SILT = vec3f(0.045, 0.04, 0.03);
/** Rain ripple: capillary-gravity ring wavelength (m), group speed (m/s), decay time (s). */
const RIPPLE_LAMBDA = 0.018;
const RIPPLE_SPEED = 0.23;
const RIPPLE_DECAY = 0.35;
/** Ripple cell size (m): one impact per cell. */
const RIPPLE_CELL = 0.3;
/** Height map edge fade (m): outside treated flat dry pavement — no hard line. */
const MASK_FADE = 3.0;

struct ApronOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
};

@vertex fn vs_main(v: VIn) -> ApronOut {
  var o: ApronOut;
  let w = obj.model * vec4f(v.pos, 1.0);
  o.world = w.xyz;
  o.clip = frame.viewProj * w;
  return o;
}

/** PCG hash (Jarzynski & Olano 2020, Hash Functions for GPU Rendering). */
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
/** Integer cell → two 0–1 randoms. */
fn cellRand(c: vec2i, salt: u32) -> vec2f {
  let h = pcg(bitcast<u32>(c.x) ^ pcg(bitcast<u32>(c.y) ^ salt));
  return vec2f(f32(h & 0xffffu), f32(h >> 16u)) / 65535.0;
}

/** Height map cubic B-spline (four bilinear taps, GPU Gems 2 ch.20): 20 cm texels — plain bilinear shows blocks. */
fn maskSmooth(uv: vec2f) -> vec4f {
  let res = vec2f(textureDimensions(uMask));
  let p = uv * res - 0.5;
  let i = floor(p);
  let f = p - i;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  let w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0;
  let w3 = f * f * f / 6.0;
  let w2 = 1.0 - w0 - w1 - w3;
  let a = w0 + w1;
  let b = w2 + w3;
  let lo = (i - 0.5 + w1 / a) / res;
  let hi = (i + 1.5 + w3 / b) / res;
  let s00 = textureSampleLevel(uMask, uMaskSamp, vec2f(lo.x, lo.y), 0.0);
  let s10 = textureSampleLevel(uMask, uMaskSamp, vec2f(hi.x, lo.y), 0.0);
  let s01 = textureSampleLevel(uMask, uMaskSamp, vec2f(lo.x, hi.y), 0.0);
  let s11 = textureSampleLevel(uMask, uMaskSamp, vec2f(hi.x, hi.y), 0.0);
  return (s00 * a.x + s10 * b.x) * a.y + (s01 * a.x + s11 * b.x) * b.y;
}

/**
 * Line width (m) in pixels: d distance from line center, aa pixel width along line.
 * Thinner than a pixel → fade by area (distant cracks not 1 px black grid).
 */
fn lineCover(d: f32, width: f32, aa: f32) -> f32 {
  let half = 0.5 * width;
  return (1.0 - smoothstep(half - 0.5 * aa, half + 0.5 * aa, d)) * min(1.0, width / max(aa, 1e-5));
}

/** Asphalt patches: 7 m grid, ~¼ cells get 2–5 m new asphalt. Returns (in patch, patch seam). */
fn patches(xz: vec2f, aa: vec2f) -> vec2f {
  let cell = floor(xz / 7.0);
  let r = cellRand(vec2i(cell), 17u);
  if (r.x > 0.25) { return vec2f(0.0); }
  let size = mix(vec2f(2.0), vec2f(5.0), cellRand(vec2i(cell), 29u));
  let lo = cell * 7.0 + (7.0 - size) * r.y;
  let off = abs(xz - lo - size * 0.5) - size * 0.5;
  let inside = (1.0 - smoothstep(-aa.x, aa.x, off.x)) * (1.0 - smoothstep(-aa.y, aa.y, off.y));
  // Seam: 5 cm sealant along patch edges
  let seam = max(lineCover(abs(off.x), 0.05, aa.x) * step(off.y, 0.0), lineCover(abs(off.y), 0.05, aa.y) * step(off.x, 0.0));
  return vec2f(inside, seam);
}

/** Concrete bay saw cuts: ~6 mm groove, ~2.5 cm surface seal; both axis groups, AA by pixel width per axis. */
fn joints(xz: vec2f, bay: f32, aa: vec2f) -> f32 {
  let f = fract(xz / bay);
  let d = min(f, 1.0 - f) * bay;
  return max(lineCover(d.x, 0.025, aa.x), lineCover(d.y, 0.025, aa.y));
}

/**
 * Rain ripples on water: one impact per RIPPLE_CELL; rain-rate random timing; each an outward capillary packet
 * (sine × Gaussian envelope, decaying). Returns water slope (xz). Near puddles only (3×3 cells).
 */
fn ripples(xz: vec2f, t: f32, perCell: f32) -> vec2f {
  let base = vec2i(floor(xz / RIPPLE_CELL));
  var slope = vec2f(0.0);
  for (var dz = -1; dz <= 1; dz++) {
    for (var dx = -1; dx <= 1; dx++) {
      let c = base + vec2i(dx, dz);
      let r = cellRand(c, 41u);
      let period = 1.0 / max(perCell * (0.6 + 0.8 * r.x), 1e-3);
      let age = fract(t / period + r.y) * period;
      // Each impact has its own randoms (impact id in hash)
      let hitN = u32(i32(floor(t / period + r.y)) & 0xffff);
      let at = (vec2f(c) + cellRand(c, 53u ^ pcg(hitN))) * RIPPLE_CELL;
      let off = xz - at;
      let dist = length(off);
      let front = dist - RIPPLE_SPEED * age;
      let envelope = exp(-front * front / (0.0004 + 0.0016 * age)) * exp(-age / RIPPLE_DECAY);
      let k = 6.2832 / RIPPLE_LAMBDA;
      slope += off / max(dist, 1e-4) * cos(k * front) * k * 0.0004 * envelope;
    }
  }
  return slope;
}

struct Ground { albedo: vec3f, rough: f32, porous: f32, nxz: vec2f, grain: f32 };
/** 干的路面：分区、骨料、斑驳、补丁、裂缝、缩缝、轨道边的磨亮、油污。mk = (高度, 车轮磨亮, 油污, —)。 */
fn dryGround(xz: vec2f, mk: vec4f) -> Ground {
  var g: Ground;
  let d1 = textureSample(uDetail, uDetailSamp, xz / 1.6);
  let d2 = textureSample(uDetail, uDetailSamp, xz / 9.0);
  let d3 = textureSample(uDetail, uDetailSamp, xz / 20.0);
  let n1 = textureSample(uDetailN, uDetailNSamp, xz / 1.6);
  let aa = vec2f(fwidth(xz.x), fwidth(xz.y)) + 0.001;
  let concrete = smoothstep(cu.uApronX - aa.x, cu.uApronX + aa.x, xz.x + (d2.g - 0.5) * 0.04);
  // Asphalt: aggregate highlights, aging from mottling; patches darker; cracks/seams sealed
  let aging = clamp(d2.g * 0.7 + d2.a * 0.5 - 0.1, 0.0, 1.0);
  var asphalt = mix(ASPHALT_NEW, ASPHALT_OLD, aging) * (0.75 + 0.5 * d1.r);
  let repair = patches(xz, aa);
  asphalt = mix(asphalt, ASPHALT_NEW * (0.85 + 0.3 * d1.r), repair.x * 0.85);
  // Crack net: 20 m tile, five cells ~4 m; ~4 cm seal strips; more cracks where heavily aged
  let crackAa = fwidth(d3.b) + 0.002;
  let crack = smoothstep(0.9 - crackAa, 0.92 + crackAa, d3.b) * smoothstep(0.3, 0.5, d2.a) * (1.0 - repair.x);
  asphalt = mix(asphalt, SEALANT, max(crack, repair.y) * 0.9);
  // Concrete: mottling, stains (container rig drips), aggregate, bay joints
  var conc = CONCRETE * (0.82 + 0.36 * d2.g) * (0.9 + 0.2 * d1.r) * (0.7 + 0.45 * d3.a);
  conc = mix(conc, SEALANT * 2.0, joints(xz, cu.uBay, aa) * 0.85);
  // Construction joint: asphalt/concrete boundary along z, AA by x pixel width
  let seam = lineCover(abs(xz.x - cu.uApronX), 0.025, aa.x);
  g.albedo = mix(mix(asphalt, conc, concrete), SEALANT, seam * 0.8);
  // Wheel polish (lighter, smoother), oil (half albedo, smoother)
  g.albedo = mix(g.albedo, g.albedo * 1.25 + 0.02, mk.g * (1.0 - concrete * 0.5) * 0.5);
  g.albedo *= 1.0 - 0.5 * mk.b;
  g.rough = clamp(mix(0.88, 0.72, concrete) - 0.25 * mk.g - 0.3 * mk.b - 0.15 * max(crack, repair.y) + (d1.r - 0.5) * 0.15, 0.3, 1.0);
  // Porosity 0–1: open asphalt absorbs more than concrete; mottling varies; polish/oil nearly impermeable
  g.porous = clamp(mix(0.9, 0.8, concrete) * (0.75 + 0.5 * d2.g) * (1.0 - 0.6 * mk.g) * (1.0 - mk.b), 0.0, 1.0);
  g.nxz = (n1.rg - 0.5) * mix(1.4, 0.6, concrete);
  g.grain = d1.r;
  return g;
}

/** Markings: paint overlay, worn where wheels pass; denser, smoother than pavement. */
fn paint(g: Ground, xz: vec2f, mk: vec4f) -> Ground {
  var o = g;
  let kuv = (xz - cu.uMarkRect.xy) * cu.uMarkRect.zw;
  let inside = step(0.0, kuv.x) * step(kuv.x, 1.0) * step(0.0, kuv.y) * step(kuv.y, 1.0);
  let m = textureSample(uMarks, uMarksSamp, kuv).rgb * inside;
  let chip = textureSample(uDetail, uDetailSamp, xz / 0.7).r * 0.5 + textureSample(uDetail, uDetailSamp, xz / 3.1).a * 0.5;
  // Paint edge: decal transition plus 1 px — sharp near, stable far
  let edge = max(fwidth(m.r), fwidth(m.g)) + 0.04;
  // Wear: more wheel traffic → more loss following aggregate chunks
  let worn = clamp(0.15 + 0.7 * mk.g + 0.5 * m.b, 0.0, 0.9);
  let keep = clamp((chip - worn) / max(fwidth(chip), 0.05) + 0.5, 0.0, 1.0);
  let yellow = smoothstep(0.5 - edge, 0.5 + edge, m.r) * keep;
  let white = smoothstep(0.5 - edge, 0.5 + edge, m.g) * keep;
  // Tire marks and oil (marking map B): dark, glossy
  o.albedo *= 1.0 - 0.5 * m.b;
  o.albedo = mix(o.albedo, PAINT_YELLOW, yellow);
  o.albedo = mix(o.albedo, PAINT_WHITE, white);
  let p = max(yellow, white);
  o.rough = mix(o.rough, 0.55, p) - 0.15 * m.b;
  o.porous *= 1.0 - 0.7 * p;
  return o;
}

/** Planar reflection (world/mirror.ts): sample shifted along horizontal normal (~L·slope for objects L from water). */
fn planarAt(world: vec3f, N: vec3f, rough: f32, dist: f32) -> vec4f {
  let at = world + vec3f(N.x, 0.0, N.z) * min(dist, 30.0);
  let c = cu.uReflMatrix * vec4f(at.x, world.y, at.z, 1.0);
  let uv = vec2f(c.x / max(c.w, 1e-4), 1.0 - c.y / max(c.w, 1e-4));
  let inside = smoothstep(0.0, 0.02, min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)));
  let col = textureSampleLevel(uRefl, uReflSamp, clamp(uv, vec2f(0.001), vec2f(0.999)), cu.uReflLod + rough * 7.0).rgb;
  return vec4f(col, inside);
}

/** Height map (height, polish, oil); edge fades within MASK_FADE m to flat dry unpolished pavement. */
fn maskAt(xz: vec2f) -> vec4f {
  let muv = (xz - cu.uMaskRect.xy) * cu.uMaskRect.zw;
  let toEdge = min(min(muv.x, 1.0 - muv.x) / cu.uMaskRect.z, min(muv.y, 1.0 - muv.y) / cu.uMaskRect.w);
  let plain = vec4f((-cu.uWater.y + 0.01) / cu.uWater.z, 0.1, 0.0, 1.0);
  if (toEdge <= 0.0) { return plain; }
  return mix(plain, maskSmooth(clamp(muv, vec2f(0.0), vec2f(1.0))), smoothstep(0.0, MASK_FADE, toEdge));
}

@fragment fn fs_main(in: ApronOut) -> @location(0) vec4f {
  let xz = in.world.xz;
  let dist = length(frame.camPos.xyz - in.world);
  let V = normalize(frame.camPos.xyz - in.world);
  let mk = maskAt(xz);
  let g = paint(dryGround(xz, mk), xz, mk);
  let footprint = length(fwidth(xz));

  // Top-down rain shelter mask (world/rain-occlusion.ts): dry & ripple-free under canopies, containers, and crane decks
  let occUv = (xz - cu.uMaskRect.xy) * cu.uMaskRect.zw;
  let inOcc = all(occUv >= vec2f(0.0)) && all(occUv <= vec2f(1.0));
  let occRaw = select(0.0, textureSampleLevel(uOcc, uOccSamp, clamp(occUv, vec2f(0.0), vec2f(1.0)), 0.0).r, inOcc);
  let shelter = smoothstep(0.02, 0.06, occRaw);

  // 水：水深 = 水位 − 路面高（骨料让水边有一点不规则）；水面以门槛为中心过渡，和 isPuddle 对得上
  let grain = g.grain;
  let w = cu.uWater;
  let depth = w.x - (w.y + mk.r * w.z) + (grain - 0.5) * 0.0006;
  let water = smoothstep(0.5 * w.w, 1.5 * w.w, depth) * cu.uWetG * (1.0 - 0.85 * shelter);
  let deep = smoothstep(w.w, 0.03, depth) * cu.uWetG * (1.0 - 0.85 * shelter);
  // All wet in rain; within 6 mm of puddle rim capillary soaks deeper
  let film = clamp(cu.uRain * 2.0, 0.0, 1.0) * cu.uWetG;
  let soak = smoothstep(-0.006, 0.0, depth) * cu.uWetG;
  let wet = max(film * 0.8, soak) * mix(1.0, 0.28, shelter);
  // Wet darkening: water fills pores, multi-scatter exit — porous areas much darker (up to half when soaked)
  var albedo = g.albedo * (1.0 - 0.5 * wet * g.porous);
  albedo = mix(albedo, albedo * 0.8 + SILT * 0.2, deep);
  // Roughness: film ~0.25; puddle is water surface
  var rough = mix(g.rough, 0.25, wet * 0.85);
  rough = mix(rough, 0.03, water);
  var nxz = g.nxz * (1.0 - 0.6 * wet) * (1.0 - water);
  // Rain ripples in near puddles by rain rate (impacts/s/cell; large drops for visible rings);
  // Rings finer than 2 px fade by pixel width to avoid sparkle
  let rippleSeen = (1.0 - smoothstep(0.25 * RIPPLE_LAMBDA, 0.5 * RIPPLE_LAMBDA, footprint)) * (1.0 - shelter);
  if (water * rippleSeen > 0.01) {
    let perCell = 0.3 + 0.06 * (1.0 + 39.0 * cu.uRain);
    nxz += ripples(xz, cu.uTime, perCell) * water * rippleSeen;
  }
  // Specular AA: per-pixel normal variance added to GGX alpha² (distant detail fuzzy not sparkly)
  let dn = vec2f(length(fwidth(nxz.x)), length(fwidth(nxz.y)));
  let alpha2 = rough * rough * rough * rough + 2.0 * dot(dn, dn);
  let r = clamp(sqrt(sqrt(alpha2)), 0.03, 1.0);
  let N = normalize(vec3f(-nxz.x, 1.0, -nxz.y));
  let spec = vec3f(mix(0.04, 0.02, water));
  let shadow = sunShadow(in.world, vec3f(0.0, 1.0, 0.0), in.clip.xy);
  let d = directAll(in.world, N, V, albedo, spec, r, shadow);
  let irr = PI * envSample(N, 1.0, false) * envI();
  var rad = envSample(normalize(mix(reflect(-V, N), N, r * r)), r, false) * envI();
  if (cu.uReflOn > 0.5) {
    let p = planarAt(in.world, N, r, dist);
    // Wet pavement: blurred reflection; dry too rough — env only, no planar reflection
    let weight = max(water, wet * (1.0 - smoothstep(0.3, 0.6, r))) * p.w;
    rad = mix(rad, p.rgb, weight);
  }
  let ind = indirect(N, V, albedo, spec, r, irr, rad);
  return vec4f(d.diff + d.spec + ind.diff + ind.spec, 1.0);
}

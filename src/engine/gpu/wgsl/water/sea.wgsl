// Sea surface (world/sea.ts, world/sea-waves.ts).
// uWaveA[i] = (dir x, dir z, amplitude, wavenumber k); uWaveB[i] = (phase now, —, Gerstner q, group).
// Three wave groups weighted by position (groupWeights, same formula as world/sea-waves.ts; constants via uGate, uBreakwater).
// Lighting: dielectric water (n=1.33, F0 0.02); reflection from planar map (world/mirror.ts at sea level), broken by wave normals,
// outside/far falls back to env; transmitted is port turbid upwelling; sun-facing crests green; foam at quay walls, hull waterline, breaking crests outside breakwater.

const WAVES = 14;
/**
 * Port turbid upwelling fraction of incident: nearshore Case-2 Rrs ~0.0025 / 0.006 / 0.002 sr⁻¹
 * (443/555/670 nm, IOCCG Report 3 coastal), irradiance reflectance R = π·Rrs, RGB from 670/555/443.
 */
const WATER_ALBEDO = vec3f(0.0063, 0.0188, 0.0079);
/** Crest transmission color: thin layer transmit, green-biased part of water color above. */
const CREST_TINT = vec3f(0.08, 0.2, 0.12);
/** Rain extinction (1/m): ~3 km visibility (Koschmieder 3.9/visibility; distant props have no extra fog — sea must match). */
const HAZE = 0.0012;
/** Rain haze forward scatter (HG g 0.7): toward sun, horizon tint warms. */
const HAZE_G = 0.7;
/** Calm water micro-roughness (GGX alpha): finer jitter beyond resolved ripples. */
const CALM_ALPHA = 0.02;

struct SeaOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) weight: vec3f,
  @location(2) lift: f32,
};

fn groupWeights(xz: vec2f) -> vec3f {
  if (cu.uSwell < 0.5) { return vec3f(0.0, 0.0, 1.0); }
  let b = cu.uBreakwater;
  let g = cu.uGate;
  let outside = smoothstep(b.x - g.x, b.x + g.x, xz.x);
  let lit = smoothstep(b.y - g.y, b.y, xz.y) * (1.0 - smoothstep(b.z, b.z + g.y, xz.y));
  let through = (g.z + g.w * lit) * exp(-max(0.0, b.x - xz.x) / b.w);
  return vec3f(outside + (1.0 - outside) * through, outside, 1.0 - outside);
}
fn weightOf(w: vec3f, group: f32) -> f32 {
  return select(select(w.z, w.y, group < 1.5), w.x, group < 0.5);
}
fn theta(i: i32, xz: vec2f) -> f32 {
  let a = cu.uWaveA[i];
  return a.w * dot(a.xy, xz) + cu.uWaveB[i].x;
}
/** Grid cell size at xz (world/sea-waves.ts cellAt). */
fn cellAt(xz: vec2f) -> f32 {
  let g0 = cu.uGrid[0];
  let g1 = cu.uGrid[1];
  let dx = xz.x - cu.uLevel.x;
  let sea = min(g0.z, g0.x + g0.y * max(dx, 0.0));
  let land = min(g1.y, g0.w + g1.x * max(-dx, 0.0));
  let cx = select(land, sea, dx >= 0.0);
  let cz = min(g0.z, g1.z + g1.w * abs(xz.y));
  return max(cx, cz);
}

@vertex fn vs_main(v: VIn) -> SeaOut {
  var o: SeaOut;
  let p = (obj.model * vec4f(v.pos, 1.0)).xyz;
  let w = groupWeights(p.xz);
  let cell = cellAt(p.xz);
  var d = vec3f(0.0);
  for (var i = 0; i < WAVES; i++) {
    let a = cu.uWaveA[i];
    if (a.z <= 0.0) { continue; }
    // Waves shorter than 4 cells: no displacement (alias); ≥8 cells full (world/sea-waves.ts shownOnGrid)
    let k = weightOf(w, cu.uWaveB[i].w) * smoothstep(4.0 * cell, 8.0 * cell, 6.2832 / a.w);
    let t = theta(i, p.xz);
    let h = cu.uWaveB[i].z * a.z * cos(t) * k;
    d += vec3f(a.x * h, a.z * sin(t) * k, a.y * h);
  }
  o.world = p + d;
  o.weight = w;
  o.lift = d.y;
  o.clip = frame.viewProj * vec4f(o.world, 1.0);
  return o;
}

/** Horizontal distance to cargo ship waterline (m, positive outside hull): uHull = (centerline x, stern z, bow z, has ship); uHullW 16 station half-widths. */
fn hullDistance(xz: vec2f) -> f32 {
  let h = cu.uHull;
  if (h.w < 0.5) { return 1e4; }
  let f = clamp((xz.y - h.y) / (h.z - h.y), 0.0, 1.0) * 15.0;
  let i = min(i32(f), 14);
  let a = cu.uHullW[i / 4][i % 4];
  let b = cu.uHullW[(i + 1) / 4][(i + 1) % 4];
  let half = mix(a, b, f - f32(i));
  let along = max(h.y - xz.y, xz.y - h.z);
  return max(abs(xz.x - h.x) - half, along);
}

struct Surface { n: vec3f, alpha2: f32, crest: f32 };
/**
 * Wave normals: weighted slope sum. Unresolvable short waves: slope variance (a·k)²/2 added to GGX alpha²
 * (alpha² ≈ twice slope variance): distant sea "fuzzy", sun glint broadens.
 */
fn waveSurface(xz: vec2f, w: vec3f, footprint: f32) -> Surface {
  var s: Surface;
  var slope = vec2f(0.0);
  var lost = 0.0;
  var crest = 0.0;
  for (var i = 0; i < WAVES; i++) {
    let a = cu.uWaveA[i];
    if (a.z <= 0.0) { continue; }
    let g = weightOf(w, cu.uWaveB[i].w);
    let ak = a.z * a.w * g;
    let seen = smoothstep(2.0 * footprint, 6.0 * footprint, 6.2832 / a.w);
    let t = theta(i, xz);
    slope += a.xy * ak * cos(t) * seen;
    lost += 0.5 * ak * ak * (1.0 - seen);
    crest += g * a.z * sin(t);
  }
  s.n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  s.alpha2 = 2.0 * lost;
  s.crest = crest;
  return s;
}

/** Detail layer i (world/sea.ts LAYERS) uv at xz: scale, (coarse) rotation, current scroll. */
fn layerUv(i: i32, xz: vec2f) -> vec2f {
  let l0 = cu.uLayers[0];
  let l1 = cu.uLayers[1];
  let scale = select(select(select(select(l1.x, l0.w, i == 3), l0.z, i == 2), l0.y, i == 1), l0.x, i == 0);
  let p = select(xz, vec2f(l1.y * xz.x + l1.z * xz.y, -l1.z * xz.x + l1.y * xz.y), i == 1);
  let s = cu.uScroll[i / 2];
  return p * scale + select(s.zw, s.xy, i % 2 == 0);
}

/** Foam coverage (0–1). */
fn foamCover(xz: vec2f, s: Surface, w: vec3f, lift: f32) -> f32 {
  // Quay wall and hull: foam stripe where waves hit; sparser with distance; higher waves reach farther
  let shore = select(1e4, xz.x - cu.uLevel.x, xz.x > cu.uLevel.x - 1.0 && abs(xz.y) < cu.uLevel.z);
  let edge = max(min(shore, hullDistance(xz)), 0.0);
  let band = exp(-edge / (0.8 + 3.0 * max(lift, 0.0)));
  // Breaking crests outside breakwater: break when crest ~30–40 cm
  let caps = w.y * smoothstep(0.3, 0.6, s.crest);
  let amount = max(band, caps);
  // Foam patches: two noise layers; more foam where density crosses threshold
  let cover = textureSample(uDetail, uDetailSamp, layerUv(3, xz)).g * 0.55
    + textureSample(uDetail, uDetailSamp, layerUv(4, xz)).a * 0.45;
  return clamp((cover - (1.0 - amount)) * 5.0, 0.0, 1.0);
}

/**
 * Reflection: planar map, outside/far → env. Tilted water shifts reflection by ~L·slope for objects L from surface:
 * Sample point shifted along horizontal normal component (most reflection within tens of m; L = camera distance, max 60 m).
 */
fn reflected(world: vec3f, N: vec3f, V: vec3f, rough: f32, dist: f32) -> vec3f {
  let R = reflect(-V, N);
  var col = envSample(normalize(mix(R, N, rough * rough)), rough, false) * envI();
  if (cu.uReflOn > 0.5) {
    let at = world + vec3f(N.x, 0.0, N.z) * min(dist, 60.0);
    let c = cu.uReflMatrix * vec4f(at.x, cu.uLevel.y, at.z, 1.0);
    let uv = vec2f(c.x / max(c.w, 1e-4), 1.0 - c.y / max(c.w, 1e-4));
    let inside = smoothstep(0.0, 0.03, min(min(uv.x, uv.y), min(1.0 - uv.x, 1.0 - uv.y)));
    let planar = textureSampleLevel(uRefl, uReflSamp, clamp(uv, vec2f(0.001), vec2f(0.999)), cu.uReflLod + rough * 8.0).rgb;
    col = mix(col, planar, inside * (1.0 - smoothstep(150.0, 400.0, dist)));
  }
  return col;
}

/** Rain aerial perspective: farther → horizon color; toward sun biased by HG phase to sun-side horizon. */
fn haze(col: vec3f, V: vec3f, dist: f32) -> vec3f {
  let c = dot(-V, frame.sunDir.xyz);
  let k = 1.0 + HAZE_G * HAZE_G - 2.0 * HAZE_G * c;
  let peak = (1.0 - HAZE_G) * (1.0 - HAZE_G) * (1.0 - HAZE_G);
  let toward = clamp(peak / (k * sqrt(k)), 0.0, 1.0);
  return mix(mix(cu.uHorizonAway, cu.uHorizon, toward), col, exp(-HAZE * dist));
}

@fragment fn fs_main(in: SeaOut) -> @location(0) vec4f {
  let xz = in.world.xz;
  let toCam = frame.camPos.xyz - in.world;
  let dist = length(toCam);
  let V = toCam / max(dist, 1e-3);
  let s = waveSurface(xz, in.weight, max(length(dpdx(xz)), length(dpdy(xz))));

  // Fine ripples (wind, rain), coarse, distant wind streaks; unresolved fine ripples → roughness
  let near = 1.0 - smoothstep(15.0, 120.0, dist);
  let far = smoothstep(40.0, 200.0, dist) * (1.0 - smoothstep(500.0, 800.0, dist));
  let fine = textureSample(uDetailN, uDetailNSamp, layerUv(0, xz)).ba - 0.5;
  let coarse = textureSample(uDetailN, uDetailNSamp, layerUv(1, xz)).ba - 0.5;
  let gusts = textureSample(uDetailN, uDetailNSamp, layerUv(2, xz)).ba - 0.5;
  let ripple = (fine * (0.15 + 0.35 * cu.uRain) + coarse * 0.35) * near + gusts * 0.5 * far;
  let N = normalize(s.n + vec3f(-ripple.x, 0.0, -ripple.y));
  // GGX alpha² variance sum: calm water, unresolved waves, rain pits, distant fine ripples
  let alpha2 = CALM_ALPHA * CALM_ALPHA + s.alpha2 + 0.002 * cu.uRain + 0.002 * (1.0 - near);
  let rough = clamp(sqrt(sqrt(alpha2)), 0.05, 0.7);

  let foam = foamCover(xz, s, in.weight, in.lift);
  let F = 0.02 + 0.98 * pow(1.0 - clamp(dot(N, V), 0.0, 1.0), 5.0);
  let shadow = sunShadow(in.world, vec3f(0.0, 1.0, 0.0), in.clip.xy);
  let refl = reflected(in.world, N, V, rough, dist);

  // Transmission: turbid upwelling (sky + sun); sun-facing thin crest transmits green
  let sun = frame.sunColor.rgb * frame.sunDir.w * shadow;
  let sky = PI * envSample(N, 1.0, false) * envI();
  let L = frame.sunDir.xyz;
  let lit = sky + sun * max(dot(N, L), 0.0);
  let thin = smoothstep(0.0, 0.25, s.crest) * pow(clamp(dot(-V, L) * 0.5 + 0.5, 0.0, 1.0), 4.0);
  // R is irradiance ratio; upwelling radiance = R/π × incident irradiance
  let body = (WATER_ALBEDO * lit + CREST_TINT * sun * thin * 0.15) / PI;

  // Sun specular (GGX, roughness includes unresolved ripples)
  let d = directAll(in.world, N, V, vec3f(0.0), vec3f(0.02), rough, shadow);
  var col = body * (1.0 - F) + refl * F + d.spec;
  // Foam as white diffuse layer (albedo ~0.7)
  col = mix(col, vec3f(0.7) * lit / PI, foam * 0.85);
  return vec4f(haze(col, V, dist), 1.0);
}

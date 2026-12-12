
const LOOK_POWER = 1.1;
const LOOK_SAT = 1.18;
const SL_REC2020_TO_SRGB = mat3x3f(vec3f(1.6605, -0.1246, -0.0182), vec3f(-0.5876, 1.1329, -0.1006), vec3f(-0.0728, -0.0083, 1.1187));
const SL_SRGB_TO_REC2020 = mat3x3f(vec3f(0.6274, 0.0691, 0.0164), vec3f(0.3293, 0.9195, 0.0880), vec3f(0.0433, 0.0113, 0.8956));
const SL_AGX_INSET = mat3x3f(
  vec3f(0.856627153315983, 0.137318972929847, 0.11189821299995),
  vec3f(0.0951212405381588, 0.761241990602591, 0.0767994186031903),
  vec3f(0.0482516061458583, 0.101439036467562, 0.811302368396859),
) * SL_SRGB_TO_REC2020;
const SL_AGX_OUTSET = mat3x3f(
  vec3f(1.1271005818144368, -0.1413297634984383, -0.14132976349843826),
  vec3f(-0.11060664309660323, 1.157823702216272, -0.11060664309660294),
  vec3f(-0.016493938717834573, -0.016493938717834257, 1.2519364065950405),
);
fn slAgxContrast(x: vec3f) -> vec3f {
  let x2 = x * x; let x4 = x2 * x2;
  return 15.5 * x4 * x2 - 40.14 * x4 * x + 31.96 * x4 - 6.868 * x2 * x + 0.4298 * x2 + 0.1191 * x - 0.00232;
}
fn slAgx(colorIn: vec3f) -> vec3f {
  let minEv = -12.47393;
  let maxEv = 4.026069;
  var color = SL_AGX_INSET * colorIn;
  color = clamp((log2(max(color, vec3f(1e-10))) - minEv) / (maxEv - minEv), vec3f(0.0), vec3f(1.0));
  color = slAgxContrast(color);
  let l = dot(color, vec3f(0.2126, 0.7152, 0.0722));
  color = pow(max(color, vec3f(0.0)), vec3f(LOOK_POWER));
  color = l + (color - l) * LOOK_SAT;
  color = SL_AGX_OUTSET * color;
  color = pow(max(color, vec3f(0.0)), vec3f(2.2));
  return clamp(SL_REC2020_TO_SRGB * color, vec3f(0.0), vec3f(1.0));
}
fn slRRTODT(v: vec3f) -> vec3f { let a = v * (v + 0.0245786) - 0.000090537; let b = v * (0.983729 * v + 0.4329510) + 0.238081; return a / b; }
fn slAces(c: vec3f) -> vec3f {
  let inM = mat3x3f(vec3f(0.59719, 0.07600, 0.02840), vec3f(0.35458, 0.90834, 0.13383), vec3f(0.04823, 0.01566, 0.83777));
  let outM = mat3x3f(vec3f(1.60475, -0.10208, -0.00327), vec3f(-0.53108, 1.10813, -0.07276), vec3f(-0.07367, -0.00605, 1.07602));
  return clamp(outM * slRRTODT(inM * (c * 1.3)), vec3f(0.0), vec3f(1.0));
}
fn toSRGB(c: vec3f) -> vec3f {
  return mix(c * 12.92, 1.055 * pow(max(c, vec3f(0.0)), vec3f(1.0 / 2.4)) - 0.055, step(vec3f(0.0031308), c));
}
fn flare(uv: vec2f, sun: vec2f, vis: f32) -> vec3f {
  let sunCol = u.sunCol.xyz;
  let asp = vec2f(u.cam.z, 1.0);
  let p = (uv - 0.5) * asp;
  let s = (sun - 0.5) * asp;
  let dv = p - s;
  let r = length(dv);
  var c = vec3f(0.0);
  let ang = atan2(dv.y, dv.x);
  let spikes = pow(abs(cos(ang * 3.0 + 0.4)), 24.0) + 0.6 * pow(abs(cos(ang * 4.0 - 1.1)), 40.0);
  c += sunCol * (0.020 / (r * r * 9.0 + 0.010) + 0.10 * exp(-r * 3.2));
  c += sunCol * spikes * 0.16 * exp(-r * 6.5);
  var g = vec3f(0.0);
  let k0 = length(p + s * 0.38); g += vec3f(0.30, 0.75, 0.55) * (1.0 - smoothstep(0.06, 0.085, k0)) * 0.050;
  let k1 = length(p + s * 0.82); g += vec3f(0.85, 0.45, 0.25) * (1.0 - smoothstep(0.030, 0.045, k1)) * 0.075;
  let k2 = length(p + s * 1.35); g += vec3f(0.35, 0.50, 0.95) * (1.0 - smoothstep(0.12, 0.17, k2)) * (0.4 + 0.6 * smoothstep(0.05, 0.16, k2)) * 0.040;
  let k3 = length(p - s * 0.45); g += vec3f(0.80, 0.70, 0.35) * (1.0 - smoothstep(0.018, 0.030, k3)) * 0.060;
  let hr = length(p + s * 0.15);
  g += vec3f(0.45, 0.55, 0.85) * exp(-pow((hr - 0.52) * 16.0, 2.0)) * 0.035 * smoothstep(0.1, 0.5, length(s));
  c += g * sunCol * 2.4;
  return c * vis;
}
// Local exposure (UE Local Exposure, ThreeRT post): split post-exposure log2 luminance into base (local-lum.wgsl edge-aware blur)
// and detail; compress only base distance from the metered anchor (adapt.r * expo), detail × pu.a.w stays 1:1 so crisp detail
// survives and the image never turns into a gray wash. pu.a.x off disables (?skip=localLum).
//
// The highlight/shadow factors are NOT fixed constants: adapt.wgsl measures the scene's log2 luminance spread (ad.b, smoothed)
// from the same metering grid, and the curve below maps spread -> kHi/kSh. At LE_SPREAD_REF the curve reproduces the shipped
// 0.75 / 0.90 look (pu.a.y / pu.a.z are those reference factors from post.ts); a wide container-shadow -> sodium-ground range
// adds compression (kHi down to ~0.60, kSh ~0.82); a flat scene eases toward weak compression (0.88 / 0.96). Because the driver
// is per-frame scene data, quality tier / resolution / MSAA switches cannot change the response for the same view (A2 coherence).
// The TS oracle is gpu/tone-control.ts mapSpreadToStrengths; tone-curve-parity.test.ts locks the constants/formula in sync.
// Base is 1/8 res: joint bilateral upsample (Kopf 2007) using this pixel's luminance — 3×3 low-res neighbors with similar brightness — no halos at edges.
const LE_SPREAD_FLAT = 1.0;
const LE_SPREAD_REF = 4.5;
const LE_SPREAD_WIDE = 8.0;
const LE_SPREAD_MAX = 12.0;
const LE_K_HI_FLAT = 0.88;
const LE_K_SH_FLAT = 0.96;
const LE_HI_BOOST = 0.15;
const LE_SH_BOOST = 0.08;
const LE_K_HI_FLOOR = 0.58;
const LE_K_HI_CEIL = 0.95;
const LE_K_SH_FLOOR = 0.8;
const LE_K_SH_CEIL = 0.99;
fn leSmooth01(x: f32) -> f32 {
  let t = clamp(x, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
fn leStrengths(spreadArg: f32) -> vec2f {
  let spread = clamp(spreadArg, 0.0, LE_SPREAD_MAX);
  let tFlat = leSmooth01((spread - LE_SPREAD_FLAT) / (LE_SPREAD_REF - LE_SPREAD_FLAT));
  let tWide = clamp((spread - LE_SPREAD_REF) / (LE_SPREAD_WIDE - LE_SPREAD_REF), 0.0, 1.0);
  // Interpolate the compression amount c = 1 - k (flat endpoints -> shipped reference from pu.a -> wide boost).
  let cHi = (1.0 - LE_K_HI_FLAT) + ((1.0 - pu.a.y) - (1.0 - LE_K_HI_FLAT)) * tFlat + LE_HI_BOOST * tWide;
  let cSh = (1.0 - LE_K_SH_FLAT) + ((1.0 - pu.a.z) - (1.0 - LE_K_SH_FLAT)) * tFlat + LE_SH_BOOST * tWide;
  let kHi = clamp(1.0 - cHi, LE_K_HI_FLOOR, LE_K_HI_CEIL);
  let kSh = clamp(1.0 - cSh, LE_K_SH_FLOOR, LE_K_SH_CEIL);
  return vec2f(kHi, kSh);
}
fn localExposure(col: vec3f, uv: vec2f, midLog: f32, expoLog: f32, spread: f32) -> vec3f {
  if (pu.a.x < 0.5) { return col; }
  let l = log2(max(luma(col), 1e-6));
  let texel = 1.0 / vec2f(textureDimensions(tLocal));
  var base = 0.0;
  var ws = 0.0;
  var sum9 = 0.0;
  for (var y = -1; y <= 1; y++) {
    for (var x = -1; x <= 1; x++) {
      let b = tLocalAt(uv + vec2f(f32(x), f32(y)) * texel).r + expoLog;
      sum9 += b;
      let d = b - l;
      let w = exp(-d * d / 2.0) * select(1.0, 2.0, x == 0 && y == 0);
      base += b * w;
      ws += w;
    }
  }
  // All 9 neighbors 5–6 stops away (tiny ember, bulb in shadow) → weights ~0:
  // fall back to unweighted mean so base is not pulled toward log 0
  base = select(base / ws, sum9 / 9.0, ws < 1e-4);
  let ks = leStrengths(spread);
  let k = select(ks.y, ks.x, base > midLog);
  let want = midLog + (base - midLog) * k + (l - base) * pu.a.w;
  return col * exp2(want - l);
}
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let vUv = in.vUv;
  let aspect = u.cam.z;
  let uBloom = u.g2.x; let uDirt = u.g2.y; let uStreak = u.g2.z; let uFlare = u.g2.w;
  let uCA = u.g3.x; let uVignette = u.g3.y; let uDamage = u.g3.z; let uLowHealth = u.g3.w;
  let uAds = u.g4.x; let uFlash = u.g4.y; let uFade = u.g4.z; let uSaturation = u.g4.w;
  let c = vUv - 0.5;
  let r2 = dot(c * vec2f(aspect, 1.0), c * vec2f(aspect, 1.0)) / (0.25 * (aspect * aspect + 1.0));
  let ad = textureLoad(tAdapt, vec2i(0), 0);
  let off = c * r2 * (uCA + uDamage * 0.006);
  var col = vec3f(tSceneAt(vUv + off).r, tSceneAt(vUv).g, tSceneAt(vUv - off).b);
  if (uAds > 0.001) {
    let soft = tBlurAt(vUv).rgb;
    col = mix(col, soft, uAds * 0.75 * smoothstep(0.22, 0.85, r2));
  }
  let bloom = tBloomAt(vUv).rgb;
  let dirt = tDirtAt(vUv).rgb;
  col = mix(col, bloom, uBloom);
  col += bloom * dirt * uDirt;
  col += tStreakAt(vUv).rgb * vec3f(0.45, 0.62, 1.0) * uStreak;
  let vis = ad.g * u.g1.w;
  if (vis > 0.002) {
    let fl = flare(vUv, u.g1.yz, vis) * uFlare;
    col += fl * (1.0 + dirt * 1.5);
  }
  let expo = slExposure();
  col *= expo;
  col = localExposure(col, vUv, log2(max(ad.r * expo, 1e-6)), log2(expo), ad.b);
  col += vec3f(1.0, 0.97, 0.9) * uFlash * 2.5;
  col = mix(slAces(col), slAgx(col), u.g5.x);
  var l = luma(col);
  let sh = vec3f(0.80, 1.01, 1.13);
  let hi = vec3f(1.07, 1.0, 0.90);
  col *= mix(sh, hi, smoothstep(0.03, 0.55, l));
  col = mix(col, col * col * (3.0 - 2.0 * col), 0.22);
  col = col * 0.985 + vec3f(0.01, 0.012, 0.014);
  let sat = uSaturation * (1.0 - 0.65 * uLowHealth) * (1.0 - 0.5 * uDamage);
  l = luma(col);
  col = mix(vec3f(l), col, sat);
  let vig = uVignette + uLowHealth * 0.55 + uAds * 0.22;
  let vr = smoothstep(0.15 - uAds * 0.08, 1.05, r2);
  col *= 1.0 - vig * vr * vr * (3.0 - 2.0 * vr);
  let edge = smoothstep(0.18, 1.0, r2);
  col = mix(col, vec3f(0.55, 0.02, 0.01) * (0.35 + l), clamp(uDamage * edge * 0.85 + uLowHealth * edge * edge * 0.25 * (0.75 + 0.25 * sin(u.misc.w * 5.0)), 0.0, 1.0));
  col *= 1.0 - uFade;
  col = toSRGB(clamp(col, vec3f(0.0), vec3f(1.0)));
  return vec4f(col, dot(col, vec3f(0.299, 0.587, 0.114)));
}
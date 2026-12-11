
import package::sky::uniforms::{sky, tNoise, noiseSamp};
import package::sky::horizon::{skyToSunP, horizonColorP};
import package::sky::noise2::{n2Tex, fbm3Tex, fbm5Tex};

fn n2(p: vec2f) -> f32 { return n2Tex(p, tNoise, noiseSamp); }
fn fbm3(p: vec2f) -> f32 { return fbm3Tex(p, tNoise, noiseSamp); }
fn fbm5(p: vec2f) -> f32 { return fbm5Tex(p, tNoise, noiseSamp); }

fn skyToSun(d: vec3f) -> f32 { return skyToSunP(d, sky.sunDir.xyz); }
fn horizonColor(d: vec3f) -> vec3f {
  let warmC = horizonColorP(d, sky.sunDir.xyz, sky.hor.rgb, sky.horAway.rgb);
  // Horizon without sunset glow (horizonColorP minus sun-facing warm layers), blended back by weather.z
  let ts = skyToSunP(d, sky.sunDir.xyz);
  let plainC = mix(sky.horAway.rgb, sky.horAway.rgb * 1.25 + vec3f(0.05, 0.03, 0.02), smoothstep(0.2, 0.75, ts));
  return mix(plainC, warmC, sky.weather.z);
}

const SKY_SEAM_BAND: f32 = 0.35;

struct SkyClouds { color: vec3f, cov: f32, scud: f32 };

// How much sun remains visible: high overcast hides disc, halo, and sun-lit warm edges (default 1)
fn skySunSeen() -> f32 { return 1.0 - smoothstep(0.3, 0.85, sky.weather.y); }

fn skyClouds(cuv: vec2f, d: vec3f, h: f32, ts: f32, mu: f32, s: f32, hc: vec3f) -> SkyClouds {
  let uSunDir = sky.sunDir.xyz;
  let uSunCol = sky.sunCol.rgb;
  let uHor = sky.hor.rgb;
  let uTime = sky.sunDir.w;
  let uFlash = sky.hor.w;
  let wind = vec2f(-0.012, 0.004) * uTime;
  let q = cuv + wind;
  let warp = fbm3(q * 0.45 + 7.1);
  let qq = q + (warp - 0.5) * 1.3;
  var dens = fbm5(qq);
  let ridg = 1.0 - abs(2.0 * fbm3(qq * 3.1 + 5.0) - 1.0);
  dens = dens * 0.86 + (ridg - 0.6) * 0.16 * smoothstep(0.03, 0.25, h);
  let big = n2(q * 0.19 + 3.7);
  let body = dens * 0.74 + big * 0.36;
  var cov = smoothstep(0.31 - sky.weather.x, 0.50 - sky.weather.x, body);
  let edge = mix(0.030, 0.285, pow(ts, 1.7));
  let rag = (n2(q * 0.9 + 11.0) - 0.5) * 0.16 + (dens - 0.5) * 0.10;
  let deck = smoothstep(edge - 0.035, edge + 0.11, h + rag * (0.35 + ts));
  cov *= deck;
  let hole = smoothstep(0.972, 0.9985, mu + (dens - 0.5) * 0.012);
  cov *= 1.0 - 0.93 * hole;
  let scud = smoothstep(0.55, 0.85, fbm3(q * vec2f(0.55, 1.9) + 31.0)) * (1.0 - deck) * smoothstep(0.02, 0.10, h) * 0.55 * (1.0 - 0.8 * hole);

  let sd = normalize(uSunDir.xz);
  let densS = fbm5(qq + sd * 0.22);
  let relief = clamp((dens - densS) * 4.5 + 0.5, 0.0, 1.0);
  let thick = smoothstep(0.40, 0.72, body);
  var cool = mix(vec3f(0.155, 0.195, 0.255), vec3f(0.030, 0.042, 0.064), thick);
  cool *= 0.55 + 0.9 * relief * relief;
  cool += vec3f(0.07, 0.10, 0.15) * pow(1.0 - thick, 3.0);
  let nearSun = pow(ts, 5.0) * exp(-max(h - edge, 0.0) * 4.5) * 0.9 + pow(s, 7.0) * 0.9;
  var warm = (uHor * vec3f(1.30, 0.66, 0.40)) * nearSun * (0.05 + 2.2 * relief * relief * relief) * 1.15 * sky.weather.z;
  let rim = cov * (1.0 - cov) * 4.0;
  warm += uSunCol * rim * pow(ts, 4.0) * (0.5 + 1.6 * pow(s, 6.0)) * (1.0 - 0.85 * hole) * sky.weather.z * skySunSeen();
  var cloudC = cool + warm;
  let fl = uFlash * pow(max(dot(d, sky.flashDir.xyz), 0.0), 5.0);
  cloudC += vec3f(0.55, 0.68, 1.0) * fl * (0.4 + 2.2 * dens * dens);
  cloudC = mix(cloudC, hc * 0.55 + cloudC * 0.45, exp(-h * 11.0));
  return SkyClouds(cloudC, cov, scud);
}

fn skyColor(dIn: vec3f, env: f32) -> vec3f {
  let d = normalize(dIn);
  let uSunDir = sky.sunDir.xyz;
  let uSunCol = sky.sunCol.rgb;
  let uHor = sky.hor.rgb;
  let uHorAway = sky.horAway.rgb;
  let uTime = sky.sunDir.w;
  let uFlash = sky.hor.w;
  let h = max(d.y, 0.0);
  let mu = dot(d, uSunDir);
  let s = max(mu, 0.0);
  let ts = skyToSun(d);

  let hc = horizonColor(d);
  let midC = mix(vec3f(0.15, 0.24, 0.36), vec3f(0.72, 0.50, 0.34), pow(ts, 3.0) * (1.0 - 0.55 * smoothstep(0.2, 0.7, h)) * sky.weather.z);
  var clearC = mix(hc, midC, smoothstep(0.0, 0.17, h));
  clearC = mix(clearC, vec3f(0.085, 0.145, 0.24), smoothstep(0.10, 0.5, h));
  clearC *= sky.tint.rgb;
  // Overcast: halo and disc fully occluded by clouds (blend-only would still leak a bright point)
  let sunSeen = skySunSeen();
  if (d.y < 0.0) {
    let t = clamp(-d.y * 5.0, 0.0, 1.0);
    var low = mix(uHorAway * 0.42, vec3f(0.060, 0.064, 0.070), env);
    low += uHor * 0.55 * pow(ts, 6.0) * exp(d.y * 7.0) * sky.weather.z;
    var col = mix(hc + uSunCol * pow(s, 48.0) * 1.5 * sunSeen, low, smoothstep(0.0, 1.0, t));
    col = mix(col, min(col, vec3f(6.0)), env);
    return max(col, vec3f(0.0));
  }
  clearC += uSunCol * vec3f(1.0, 0.86, 0.68) * (pow(s, 8.0) * 0.14 + pow(s, 64.0) * 0.55 + pow(s, 600.0) * 2.2 + pow(s, 6000.0) * 14.0) * sunSeen;

  let cuvPlanar = d.xz / (h + 0.10) * vec2f(0.62, 0.95);
  let hi = smoothstep(0.08, 0.42, h);
  // High clouds sampled by azimuth atan2; at north (d.z < 0, d.x = 0) azimuth jumps +π to −π — vertical seam.
  // Near north, second sample with continuous azimuth (discontinuity moved to south); cross-fade both
  let az = atan2(d.x, d.z);
  let seamW = smoothstep(3.14159265 - SKY_SEAM_BAND, 3.14159265, abs(az)) * step(0.0001, hi);
  let elev = asin(clamp(d.y, -1.0, 1.0)) * 0.95;
  let cuvSphere = vec2f(az * 0.28, elev);
  var cl = skyClouds(mix(cuvPlanar, cuvSphere, hi), d, h, ts, mu, s, hc);
  if (seamW > 0.0) {
    let cuvSphere2 = vec2f(select(az, az + 6.28318531, az < 0.0) * 0.28, elev);
    let cl2 = skyClouds(mix(cuvPlanar, cuvSphere2, hi), d, h, ts, mu, s, hc);
    cl = SkyClouds(mix(cl.color, cl2.color, seamW), mix(cl.cov, cl2.cov, seamW), mix(cl.scud, cl2.scud, seamW));
  }
  let cov = cl.cov;
  let scud = cl.scud;
  let cloudC = cl.color;

  var col = mix(clearC, cloudC, cov * 0.985);
  let scudC = mix(vec3f(0.10, 0.11, 0.14), uHor * 1.5, pow(ts, 3.0) * sky.weather.z) + uSunCol * pow(s, 24.0) * 2.0 * sunSeen;
  col = mix(col, scudC, scud);

  // Overcast: flatten to gray deck, darker toward zenith; disc and halo occluded together
  let overcast = sky.weather.y;
  let deckC = mix(sky.horAway.rgb * 0.9 + vec3f(0.035, 0.038, 0.044), vec3f(0.045, 0.05, 0.058), smoothstep(0.0, 0.6, h));
  col = mix(col, deckC, overcast * smoothstep(-0.02, 0.06, h));
  let veil = (1.0 - cov * 0.92) * (1.0 - scud * 0.7) * sunSeen;
  let disk = smoothstep(0.999905, 0.999955, mu);
  col += vec3f(1.0, 0.80, 0.52) * disk * 110.0 * veil * (1.0 - env);

  col = mix(col, min(col, vec3f(6.0)), env);
  return max(col, vec3f(0.0));
}

struct V { @builtin(position) clip: vec4f, @location(0) ndc: vec2f };
fn skyVertex(i: u32) -> V {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: V;
  o.clip = vec4f(xy, 1.0, 1.0);
  o.ndc = xy;
  return o;
}


struct P { face: u32, roughness: f32, srcSize: f32, samples: u32 };
@group(0) @binding(0) var<uniform> pf: P;
@group(0) @binding(1) var src: texture_cube<f32>;
@group(0) @binding(2) var samp: sampler;
const PI = 3.141592653589793;

struct V { @builtin(position) clip: vec4f, @location(0) ndc: vec2f };
@vertex fn vs_main(@builtin(vertex_index) i: u32) -> V {
  let xy = vec2f(f32((i << 1u) & 2u), f32(i & 2u)) * 2.0 - 1.0;
  var o: V;
  o.clip = vec4f(xy, 0.0, 1.0);
  o.ndc = xy;
  return o;
}
fn cubeFaceDir(face: u32, ndc: vec2f) -> vec3f {
  // Texture coords: +v downward; ndc.y upward
  let u = ndc.x;
  let v = -ndc.y;
  switch face {
    case 0u: { return normalize(vec3f(1.0, -v, -u)); }
    case 1u: { return normalize(vec3f(-1.0, -v, u)); }
    case 2u: { return normalize(vec3f(u, 1.0, v)); }
    case 3u: { return normalize(vec3f(u, -1.0, -v)); }
    case 4u: { return normalize(vec3f(u, -v, 1.0)); }
    default: { return normalize(vec3f(-u, -v, -1.0)); }
  }
}
fn hammersley(i: u32, n: u32) -> vec2f {
  var b = i;
  b = (b << 16u) | (b >> 16u);
  b = ((b & 0x55555555u) << 1u) | ((b & 0xAAAAAAAAu) >> 1u);
  b = ((b & 0x33333333u) << 2u) | ((b & 0xCCCCCCCCu) >> 2u);
  b = ((b & 0x0F0F0F0Fu) << 4u) | ((b & 0xF0F0F0F0u) >> 4u);
  b = ((b & 0x00FF00FFu) << 8u) | ((b & 0xFF00FF00u) >> 8u);
  return vec2f(f32(i) / f32(n), f32(b) * 2.3283064365386963e-10);
}
@fragment fn fs_main(in: V) -> @location(0) vec4f {
  let N = cubeFaceDir(pf.face, in.ndc);
  if (pf.roughness <= 0.0) {
    return vec4f(textureSampleLevel(src, samp, N, 0.0).rgb, 1.0);
  }
  let a = pf.roughness * pf.roughness;
  let up = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(N.z) < 0.999);
  let T = normalize(cross(up, N));
  let B = cross(N, T);
  var sum = vec3f(0.0);
  var w = 0.0;
  let texelSA = 4.0 * PI / (6.0 * pf.srcSize * pf.srcSize);
  for (var i = 0u; i < pf.samples; i++) {
    let xi = hammersley(i, pf.samples);
    let phi = 2.0 * PI * xi.x;
    let cosT = sqrt((1.0 - xi.y) / (1.0 + (a * a - 1.0) * xi.y));
    let sinT = sqrt(1.0 - cosT * cosT);
    let H = T * (cos(phi) * sinT) + B * (sin(phi) * sinT) + N * cosT;
    let L = 2.0 * dot(N, H) * H - N;
    let nl = dot(N, L);
    if (nl > 0.0) {
      // Pick source mip by pdf — avoids fireflies with few samples
      let d = (a * a - 1.0) * cosT * cosT + 1.0;
      let D = a * a / (PI * d * d);
      let pdf = D * 0.25;
      let sampleSA = 1.0 / (f32(pf.samples) * pdf + 1e-4);
      let lod = max(0.5 * log2(sampleSA / texelSA) + 1.0, 0.0);
      sum += textureSampleLevel(src, samp, L, lod).rgb * nl;
      w += nl;
    }
  }
  return vec4f(sum / max(w, 1e-4), 1.0);
}

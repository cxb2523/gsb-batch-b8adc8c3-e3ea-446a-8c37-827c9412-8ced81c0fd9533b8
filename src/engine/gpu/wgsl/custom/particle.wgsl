// Particle vertex stage (systems/particles/layer.ts), shared by smoke and glow layers.
// Instance: aCenter = (position, radius), aDir = (stretch dir or plane normal, spin angle),
// aTint = (color, alpha), aMeta = (atlas cell, mode 0 camera 1 stretch 2 on-plane, material 0 smoke 1 liquid, ground height).
// uShade > 0.5 layers compute sun on puff via shadow map in vertex.

struct PartOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) tint: vec4f,
  @location(2) world: vec3f,
  @location(3) tanX: vec3f,
  @location(4) tanY: vec3f,
  @location(5) sun: vec3f,
  @location(6) face: vec3f,
  @location(7) @interpolate(flat) info: vec4f,
};

/** Shadow lit at p (1 = lit): near cascade in range else far; outside both → lit. Vertex stage (no derivatives). */
fn litAt(p: vec3f) -> f32 {
  let w = vec4f(p, 1.0);
  var sc = shadowUvz(frame.lvp0 * w);
  var layer = 0;
  if (!inMap(sc)) {
    sc = shadowUvz(frame.lvp1 * w);
    layer = 1;
    if (!inMap(sc)) { return 1.0; }
  }
  // 5 cm margin: particles are not in shadow map; guards depth quantization
  let eps = 0.05 / max(frame.shadowExtent.z, 1.0);
  return select(0.0, 1.0, sc.z <= shadowDepthAt(sc.xy, layer) + eps);
}
/** Sun on a puff: average shadow at center and four offset points (half shadow → half bright). */
fn puffSun(c: vec3f, r: f32) -> vec3f {
  let h = 0.5 * r;
  let lit = (litAt(c) * 2.0 + litAt(c + vec3f(h, 0.0, 0.0)) + litAt(c - vec3f(h, 0.0, 0.0))
    + litAt(c + vec3f(0.0, h, h)) + litAt(c - vec3f(0.0, h, h))) / 6.0;
  return frame.sunColor.rgb * frame.sunDir.w * lit;
}

@vertex fn vs_main(v: VIn, @location(4) aCenter: vec4f, @location(5) aDir: vec4f, @location(6) aTint: vec4f, @location(7) aMeta: vec4f) -> PartOut {
  var o: PartOut;
  let q = v.pos.xy;
  let c = aCenter.xyz;
  let size = aCenter.w;
  let mode = aMeta.y;
  let toCam = frame.camPos.xyz - c;
  let dist = max(length(toCam), 1e-3);
  let f = toCam / dist;
  // Camera-facing: billboard from camera position (no flip overhead), then spin angle
  let upRef = select(vec3f(0.0, 1.0, 0.0), vec3f(1.0, 0.0, 0.0), abs(f.y) > 0.98);
  let right = normalize(cross(upRef, f));
  let up = cross(f, right);
  let s = sin(aDir.w);
  let k = cos(aDir.w);
  var tx = right * k + up * s;
  var ty = up * k - right * s;
  var off = (tx * q.x + ty * q.y) * size;
  var dim = 1.0;
  o.face = vec3f(0.0);
  if (mode > 1.5) {
    // On plane: spread in normal's tangent plane
    let n = normalize(aDir.xyz);
    let a = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), abs(n.z) > 0.9);
    let t0 = normalize(cross(a, n));
    let b0 = cross(n, t0);
    tx = t0 * k + b0 * s;
    ty = b0 * k - t0 * s;
    off = (tx * q.x + ty * q.y) * size;
    o.face = n;
  } else if (mode > 0.5) {
    // Stretched: along dir, min 1 px wide; darken when widened (constant energy, no distance sparkle)
    let len = length(aDir.xyz);
    let d = aDir.xyz / max(len, 1e-5);
    let cr = cross(d, f);
    let side = select(right, normalize(cr), length(cr) > 1e-3);
    let px = 2.0 * dist / max(frame.screen.y * frame.screen.x, 1e-3);
    let w = max(size, 0.5 * px);
    dim = size / w;
    tx = d;
    ty = side;
    off = d * (q.x * 0.5 * len) + side * (q.y * w);
  }
  o.world = c + off;
  o.clip = frame.viewProj * vec4f(o.world, 1.0);
  let cell = vec2f(aMeta.x % cu.uAtlas.x, floor(aMeta.x / cu.uAtlas.x));
  o.uv = (cell + q * 0.5 + 0.5) / cu.uAtlas;
  o.tint = vec4f(aTint.rgb * dim, aTint.a);
  o.tanX = tx;
  o.tanY = ty;
  o.sun = select(vec3f(0.0), puffSun(c, size), cu.uShade > 0.5);
  o.info = vec4f(aMeta.z, aMeta.w, mode, size);
  return o;
}
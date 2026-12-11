import package::sky::horizon::horizonColorP;

struct FroxelU {
  camWorld: mat4x4f,
  prevViewProj: mat4x4f,
  shadowMat: mat4x4f,
  camPos: vec4f,
  cam: vec4f,
  sunDir: vec4f,
  sunRad: vec4f,
  amb: vec4f,
  hor: vec4f,
  horAway: vec4f,
  opt: vec4f,
  boxes: array<vec4f, 8>,
  lightsPos: array<vec4f, 16>,
  lightsCol: array<vec4f, 16>,
};

@group(0) @binding(0) var<uniform> fu: FroxelU;
@group(0) @binding(1) var tShadow: texture_depth_2d_array;
@group(0) @binding(2) var tHistory: texture_3d<f32>;
@group(0) @binding(3) var linS: sampler;
@group(0) @binding(4) var tOut: texture_storage_3d<rgba16float, write>;

const FROXEL_W: u32 = 160u;
const FROXEL_H: u32 = 90u;
const FROXEL_D: u32 = 64u;

fn froxelShape(h: f32) -> f32 {
  return 0.30 + 0.70 * exp(-max(h, 0.0) / 5.5);
}

fn froxelMistWisp(p: vec3f, t: f32) -> f32 {
  let low = exp(-max(p.y, 0.0) * 0.26);
  let q1 = p.xz * 0.065 + vec2f(t * 0.14, t * 0.08);
  let q2 = p.xz * 0.145 + vec2f(-t * 0.11, t * 0.19) + p.y * 0.22;
  let w1 = sin(q1.x + cos(q1.y * 1.15)) * cos(q1.y - sin(q1.x * 0.85));
  let w2 = sin(q2.x * 0.9 - q2.y * 0.7);
  return 1.0 + low * (0.28 * w1 + 0.12 * w2);
}

fn froxelHg(mu: f32, g: f32) -> f32 {
  let g2 = g * g;
  return (1.0 - g2) / (12.566371 * pow(max(1.0 + g2 - 2.0 * g * mu, 1e-4), 1.5));
}

fn froxelIgn(p: vec2f) -> f32 {
  return fract(52.9829189 * fract(dot(p, vec2f(0.06711056, 0.00583715))));
}

fn froxelSunVis(p: vec3f, dims: vec2f, maxCoord: vec2i) -> f32 {
  let ndc = (fu.shadowMat * vec4f(p, 1.0)).xyz;
  let uv = ndc.xy * vec2f(0.5, -0.5) + 0.5;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0 || ndc.z > 1.0 || ndc.z < 0.0) {
    return 1.0;
  }
  let d = textureLoad(tShadow, clamp(vec2i(uv * dims), vec2i(0), maxCoord), 1, 0);
  return step(ndc.z - 0.00025, d);
}

fn froxelInInterior(p: vec3f, boxCount: u32) -> f32 {
  for (var i = 0u; i < boxCount; i++) {
    let bq = step(fu.boxes[i * 2u].xyz, p) * step(p, fu.boxes[i * 2u + 1u].xyz);
    if (bq.x * bq.y * bq.z > 0.5) {
      return 1.0;
    }
  }
  return 0.0;
}

fn sliceToZ(s: f32) -> f32 {
  return fu.cam.z * pow(fu.cam.w / fu.cam.z, clamp(s, 0.0, 1.0));
}

@compute @workgroup_size(8, 8, 1)
fn cs_inject(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= FROXEL_W || gid.y >= FROXEL_H || gid.z >= FROXEL_D) {
    return;
  }

  let texUv = (vec2f(gid.xy) + 0.5) / vec2f(f32(FROXEL_W), f32(FROXEL_H));
  // Match post/helpers.wgsl bottom-left GL vUv convention
  let vUv = vec2f(texUv.x, 1.0 - texUv.y);
  let vd = vec3f((vUv * 2.0 - 1.0) * fu.cam.xy, -1.0);
  let rl = length(vd);
  let camRot = mat3x3f(fu.camWorld[0].xyz, fu.camWorld[1].xyz, fu.camWorld[2].xyz);
  let rd = normalize(camRot * vd);

  let jit = fract(froxelIgn(vec2f(gid.xy) + vec2f(f32(gid.z) * 17.0, 0.0)) + fu.horAway.w);
  let sCenter = (f32(gid.z) + 0.5) / f32(FROXEL_D);
  let sJitter = (f32(gid.z) + 0.15 + 0.70 * jit) / f32(FROXEL_D);
  let zCenter = sliceToZ(sCenter);
  let zSample = sliceToZ(sJitter);

  let pCenter = fu.camPos.xyz + rd * (zCenter * rl);
  let p = fu.camPos.xyz + rd * (zSample * rl);

  let boxCount = min(u32(fu.opt.x + 0.5), 4u);
  let inb = select(0.0, froxelInInterior(p, boxCount), boxCount > 0u);
  let wisp = select(1.0, froxelMistWisp(p, fu.sunRad.w), inb < 0.5 && p.y < 16.0);
  let ext = fu.amb.w * froxelShape(p.y) * wisp * (1.0 + fu.hor.w * inb);

  let shDimU = textureDimensions(tShadow);
  let shDims = vec2f(shDimU);
  let shMax = vec2i(shDimU) - 1;
  let sh = select(1.0, froxelSunVis(p, shDims, shMax), fu.camPos.w > 0.5);

  let mu = dot(rd, fu.sunDir.xyz);
  let ph = min(froxelHg(mu, 0.78) * 0.55 + froxelHg(mu, 0.25) * 0.45, 1.15);
  let hcSky = horizonColorP(rd, fu.sunDir.xyz, fu.hor.xyz, fu.horAway.xyz);
  let ambCol = mix(fu.amb.xyz, hcSky * 0.55, 0.28);
  let nearW = mix(2.3, 0.55, smoothstep(4.0, 85.0, zSample * rl));
  var rad = fu.sunRad.xyz * (ph * sh * mix(nearW, 1.6, inb))
    + ambCol * (0.40 + 0.60 * sh) * mix(1.0, 0.22, inb);

  // Inject dynamic point lights (sodium yard lamps, beacons, muzzle flashes)
  let lightCount = min(u32(fu.opt.y + 0.5), 16u);
  for (var li = 0u; li < lightCount; li++) {
    let lp = fu.lightsPos[li];
    let lc = fu.lightsCol[li];
    let toL = lp.xyz - p;
    let d2 = dot(toL, toL);
    let range = max(lp.w, 0.1);
    if (d2 < range * range) {
      let d = sqrt(d2);
      let lDir = toL / max(d, 1e-4);
      let falloff = clamp(1.0 - d / range, 0.0, 1.0);
      let att = (falloff * falloff) / (1.0 + d2 * 0.18);
      let lPh = 0.28 + 0.72 * min(froxelHg(dot(rd, lDir), 0.52), 1.4);
      rad += lc.rgb * (att * lPh * 0.95);
    }
  }

  var curr = vec4f(rad * ext, ext);

  // Temporal reprojection into previous frame's froxel volume
  let tempW = fu.opt.z;
  if (tempW > 0.01) {
    let prevClip = fu.prevViewProj * vec4f(pCenter, 1.0);
    if (prevClip.w > fu.cam.z) {
      let prevNdc = prevClip.xyz / prevClip.w;
      let prevTexUv = vec2f(prevNdc.x * 0.5 + 0.5, 0.5 - prevNdc.y * 0.5);
      // Reconstruct linear view Z from GL clip depth & prevClip.w (perspective w = viewZ)
      let prevSlice = log(clamp(prevClip.w, fu.cam.z, fu.cam.w) / fu.cam.z) * fu.opt.w;
      if (
        prevTexUv.x >= 0.0 && prevTexUv.x <= 1.0 &&
        prevTexUv.y >= 0.0 && prevTexUv.y <= 1.0 &&
        prevSlice >= 0.0 && prevSlice <= 1.0
      ) {
        let hist = textureSampleLevel(tHistory, linS, vec3f(prevTexUv, prevSlice), 0.0);
        curr = mix(curr, hist, tempW);
      }
    }
  }

  textureStore(tOut, vec3i(gid), curr);
}

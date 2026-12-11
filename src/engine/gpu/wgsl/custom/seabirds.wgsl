// Seabirds (world/seabirds.ts): position, orientation, wing flap in vertex shader; mesh holds one bird's local shape
// (x forward, y up, z span); per-bird path params in aPath, aFlight.
// aPath = (orbit center xyz, radius); aFlight = (angular velocity rad/s, sign = orbit direction; phase; flap frequency rad/s; bank rad).
// Flattened elliptical orbit, two vertical bounces per loop; flap on climb, M-shaped glide on descent (inner wing up, outer down).

// ROOT, ELBOW (root/elbow span from body) and PATH (orbit x/y/z scale) prepended from world/seabirds.ts SEABIRD_WGSL.

fn flightPos(path: vec4f, a: f32) -> vec3f {
  let r = path.w;
  return path.xyz + vec3f(cos(a) * r * PATH.x, sin(2.0 * a) * r * PATH.y, sin(a) * r * PATH.z);
}

@vertex fn vs_main(v: VIn, @location(4) aPath: vec4f, @location(5) aFlight: vec4f) -> @builtin(position) vec4f {
  let t = cu.uTime;
  let a = aFlight.y + t * aFlight.x;
  let p = flightPos(aPath, a);
  // Velocity: path derivative × angular sign so clockwise birds still face forward
  let r = aPath.w;
  let vel = vec3f(-sin(a) * r * PATH.x, cos(2.0 * a) * 2.0 * r * PATH.y, cos(a) * r * PATH.z) * sign(aFlight.x);
  let fw = normalize(vel);
  let side0 = normalize(cross(fw, vec3f(0.0, 1.0, 0.0)));
  let up0 = cross(side0, fw);
  // Bank into turn: side0 points inward for CCW (positive ω), outward for CW
  let bank = -aFlight.w * sign(aFlight.x);
  let side = side0 * cos(bank) + up0 * sin(bank);
  let up = up0 * cos(bank) - side0 * sin(bank);
  // Flap on climb, M-glide on descent
  let climb = smoothstep(-0.02, 0.12, fw.y);
  let flap = sin(t * aFlight.z + aFlight.y * 5.0) * 0.55 * climb;
  let inner = mix(0.14, 0.05, climb) + flap;
  let outer = inner + mix(-0.32, 0.0, climb) + flap * 0.6;
  // Only wing beyond root flaps; body and tail still
  let s = max(abs(v.pos.z) - ROOT, 0.0);
  let sIn = min(s, ELBOW - ROOT);
  let sOut = max(s - (ELBOW - ROOT), 0.0);
  let lift = sIn * sin(inner) + sOut * sin(outer);
  let reach = (min(abs(v.pos.z), ROOT) + sIn * cos(inner) + sOut * cos(outer)) * sign(v.pos.z);
  let world = p + fw * v.pos.x + side * reach + up * (v.pos.y + lift);
  return frame.viewProj * (obj.model * vec4f(world, 1.0));
}

@fragment fn fs_main() -> @location(0) vec4f { return obj.color; }
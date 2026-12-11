// Lamp batch (world/lamps.ts): vertex color × brightness. aLamp = (period s, phase 0..1, lit fraction of period); period ≤ 0 = always on.
// LED beacon flash: ~10 ms rise to full, exponential decay after off (~80 ms to 10%), 4% floor when dark.
struct LampOut { @builtin(position) clip: vec4f, @location(0) col: vec3f, @location(1) level: f32 };

fn lampLevel(lamp: vec3f, t: f32) -> f32 {
  if (lamp.x <= 0.0) { return 1.0; }
  let into = fract(t / lamp.x + lamp.y) * lamp.x;
  let lit = lamp.z * lamp.x;
  if (into < lit) { return max(0.04, 1.0 - exp(-into * 300.0)); }
  return max(0.04, exp(-(into - lit) * 28.0));
}

@vertex fn vs_main(v: VIn, @location(4) aLamp: vec3f) -> LampOut {
  var o: LampOut;
  o.clip = frame.viewProj * (obj.model * vec4f(v.pos, 1.0));
  o.col = v.col;
  o.level = lampLevel(aLamp, cu.uTime);
  return o;
}

@fragment fn fs_main(in: LampOut) -> @location(0) vec4f {
  return vec4f(obj.color.rgb * in.col * in.level, obj.color.a);
}

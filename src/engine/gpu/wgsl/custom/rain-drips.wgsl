// Eaves drips (world/rain.ts).
// One drip point per instance on eaves of nearest buildings to camera: flat roof drips on all four edges by edge length;
// gable roof drips only on two eaves (z sides). uDrip[i]: x = drip offset from wall (gutter lip), y = drip height.
// Water accumulates, free-falls to ground or sea, then accumulates again.

@vertex fn vs_main(v: VIn, @location(4) aSeed: vec4f) -> RainOut {
  let i = i32(min(f32(BOX_SLOTS - 1), floor(aSeed.x * f32(BOX_SLOTS))));
  if (!boxOn(i)) { return hiddenOut(); }
  let lo = cu.uBoxMin[i];
  let hi = cu.uBoxMax[i];
  let off = cu.uDrip[i].x;
  let top = cu.uDrip[i].y;
  let w = hi.x - lo.x;
  let dz = select(hi.z - lo.z, 0.0, lo.w > 0.0);
  let t = aSeed.y * 2.0 * (w + dz);
  var e: vec2f;
  if (t < w) { e = vec2f(lo.x + t, lo.z - off); }
  else if (t < 2.0 * w) { e = vec2f(lo.x + t - w, hi.z + off); }
  else if (t < 2.0 * w + dz) { e = vec2f(lo.x - off, lo.z + t - 2.0 * w); }
  else { e = vec2f(hi.x + off, lo.z + t - 2.0 * w - dz); }
  let fall = sqrt(2.0 * max(0.1, top - landing(e).x) / 9.81);
  // Accumulation time per drop 0.4–2 s; heavier rain fills faster
  let period = fall + (0.4 + 1.6 * aSeed.z) * (1.5 - cu.uRain);
  let tt = fract(cu.uTime / period + aSeed.w) * period;
  if (tt > fall || rainHash(aSeed.xyz * 41.0) > 0.3 + 0.7 * cu.uRain) { return hiddenOut(); }
  let p = vec3f(e.x, top - 4.905 * tt * tt, e.y);
  let vel = vec3f(0.0, -9.81 * tt - 0.5, 0.0);
  let cam = frame.camPos.xyz;
  let toP = p - cam;
  let dist = length(toP);
  let reach = dist / (0.5 * cu.uBox.x);
  var o: RainOut;
  o.uv = v.pos.xy;
  o.life = 0.0;
  // ~4 mm eaves drops, same raster as streaks
  let pix = 2.0 / max(1.0, frame.screen.y * frame.screen.x);
  let wTrue = 0.007;
  let wd = max(wTrue, dist * pix * 0.8);
  let wp = p + normalize(vel) * (length(vel) / 30.0 * (v.pos.y - 0.5)) + sideOf(vec3f(0.0, -1.0, 0.0), toP) * (wd * v.pos.x);
  o.a = (wTrue / wd) * smoothstep(0.3, 1.5, dist) * (1.0 - smoothstep(0.7, 1.0, reach));
  o.col = rainLight(toP / max(dist, 1e-3));
  o.clip = frame.viewProj * vec4f(wp, 1.0);
  return o;
}

@fragment fn fs_main(in: RainOut) -> @location(0) vec4f {
  let across = 1.0 - (2.0 * in.uv.x) * (2.0 * in.uv.x);
  let along = sqrt(max(0.0, sin(3.14159 * in.uv.y)));
  return vec4f(in.col, in.a * across * along);
}
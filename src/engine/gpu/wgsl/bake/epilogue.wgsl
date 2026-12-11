
struct BakeOut { @location(0) o0: vec4f, @location(1) o1: vec4f, @location(2) o2: vec4f }
@fragment fn fs_main(@builtin(position) fragCoord: vec4f) -> BakeOut {
  let vUv = fragCoord.xy * U.uTexel;
  surf(vUv);
  return BakeOut(o0, o1, o2);
}


struct Sky {
  invViewRot: mat4x4f,   // (ndc.x, ndc.y, 1, 1) → world direction (unnormalized)
  sunDir: vec4f,         // w time
  zen: vec4f,            // w uEnv (env capture: no sun disc, darker below horizon)
  hor: vec4f,            // w lightning intensity
  horAway: vec4f,
  sunCol: vec4f,
  flashDir: vec4f,
  // Weather (gpu/sky.ts SkyParams): x cloud amount offset (positive = more clouds), y overcast 0..1 (flatten gray, hide sun),
  // z sunset warmth multiplier, w unused. Default (0, 0, 1, 0) matches sky before these params
  weather: vec4f,
  // Clear-sky tint multiplier (rgb), default 1
  tint: vec4f,
};
@group(0) @binding(0) var<uniform> sky: Sky;
@group(0) @binding(1) var tNoise: texture_2d<f32>;
@group(0) @binding(2) var noiseSamp: sampler;
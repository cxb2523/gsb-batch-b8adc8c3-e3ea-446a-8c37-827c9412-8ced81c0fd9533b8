/**
 * Sky dome WGSL plus environment cube capture / GGX prefilter
 * (replaces three's PMREMGenerator).
 */

import horizonWgsl from './wgsl/sky/horizon.wgsl?raw';
import noise2Wgsl from './wgsl/sky/noise2.wgsl?raw';
import domeWgsl from './wgsl/sky/dome.wesl?static';
import envWgsl from './wgsl/sky/env.wesl?static';
import prefilterWgsl from './wgsl/sky/prefilter.wesl?static';

/** chunks/noise2.glsl: value noise and fbm (used by legacy `?raw` post-dirt pass until Wave 3). */
export const NOISE2_WGSL = noise2Wgsl;

/** chunks/sky-horizon.glsl: horizon color (used by legacy `?raw` post passes until Wave 3). */
export const SKY_HORIZON_WGSL = horizonWgsl;

/** Main-pass sky: fullscreen triangle, depth 1 (visible only where nothing was drawn). */
export const SKY_SHADER = domeWgsl;

/** One cubemap face: invViewRot holds clip → direction for this face; env always 1. */
export const SKY_ENV_SHADER = envWgsl;

/**
 * GGX prefilter: convolve source cubemap by roughness into one face/level of the target.
 * Direction convention matches cubeFaceDir (WebGPU faces: +X −X +Y −Y +Z −Z).
 */
export const PREFILTER_SHADER = prefilterWgsl;

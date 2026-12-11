/**
 * Custom WGSL material specs for custom.ts.
 * vs_main's first argument is shared VIn (locations 0–3); extra attributes start at 4, same order as `attributes`.
 */

import type { CustomSpec } from './custom';
import { apron, sea } from './water-specs';
import lampsWgsl from './wgsl/custom/lamps.wgsl?raw';
import seabirdsWgsl from './wgsl/custom/seabirds.wgsl?raw';
import { SEABIRD_WGSL } from '../core/seabird-spec';
import rainSharedWgsl from './wgsl/custom/rain-shared.wgsl?raw';
import rainStreaksWgsl from './wgsl/custom/rain-streaks.wgsl?raw';
import rainDripsWgsl from './wgsl/custom/rain-drips.wgsl?raw';
import rainSplashWgsl from './wgsl/custom/rain-splash.wgsl?raw';
import reflexWgsl from './wgsl/custom/reflex.wgsl?raw';
import particleWgsl from './wgsl/custom/particle.wgsl?raw';
import particleSmokeWgsl from './wgsl/custom/particle-smoke.wgsl?raw';
import particleGlowWgsl from './wgsl/custom/particle-glow.wgsl?raw';
import muzzleWgsl from './wgsl/custom/muzzle.wgsl?raw';

/** world/lamps.ts createLamps: distant lamps, vertex color × brightness from aLamp (period, phase, lit fraction) — MeshBasicMaterial. */
const lamps: CustomSpec = {
  key: 'lamps',
  uniforms: [['uTime', 'f32']],
  textures: [],
  attributes: [['aLamp', 'float32x3']],
  code: lampsWgsl,
};

/** world/seabirds.ts buildSeabirds: seabirds, flight path and wing flap in vertex shader — solid MeshBasicMaterial. */
const seabirds: CustomSpec = {
  key: 'seabirds',
  uniforms: [['uTime', 'f32']],
  textures: [],
  attributes: [
    ['aPath', 'float32x4'],
    ['aFlight', 'float32x4'],
  ],
  code: SEABIRD_WGSL + seabirdsWgsl,
};

/** Shared uniforms for world/rain.ts streaks, drips, splashes (see rain-shared.wgsl). */
const RAIN_SHARED: CustomSpec['uniforms'] = [
  ['uTime', 'f32'],
  ['uRain', 'f32'],
  ['uFlash', 'f32'],
  ['uBoxMin', 'vec4x4'],
  ['uBoxMax', 'vec4x4'],
  ['uSunDir', 'vec3'],
  ['uSunCol', 'vec3'],
  ['uAmb', 'vec3'],
  ['uGround', 'vec3'],
  ['uWind', 'vec3'],
  ['uDrift', 'vec2'],
  ['uBox', 'vec3'],
];
const RAIN_SEED: CustomSpec['attributes'] = [['aSeed', 'float32x4']];

/** world/rain.ts createRain: looping rain streaks around the camera (additive blend; rain-streaks.wgsl). */
const rain: CustomSpec = {
  key: 'rain',
  uniforms: [...RAIN_SHARED, ['uSky', 'vec4x8'], ['uMaskRect', 'vec4']],
  textures: ['uOcc'],
  attributes: RAIN_SEED,
  code: rainSharedWgsl + rainStreaksWgsl,
};

/** world/rain.ts createRain: eaves drips on nearest buildings (rain-drips.wgsl). */
const rainDrip: CustomSpec = {
  key: 'rainDrip',
  uniforms: [...RAIN_SHARED, ['uDrip', 'vec4x4']],
  textures: [],
  attributes: RAIN_SEED,
  code: rainSharedWgsl + rainDripsWgsl,
};

/** world/rain.ts createRain: splashes on ground, sea, roofs (rain-splash.wgsl). */
const rainSplash: CustomSpec = {
  key: 'rainSplash',
  uniforms: [...RAIN_SHARED, ['uMaskRect', 'vec4'], ['uWater', 'vec4']],
  textures: ['uMask', 'uOcc'],
  attributes: RAIN_SEED,
  code: rainSharedWgsl + rainSplashWgsl,
};

const PARTICLE_ATTRIBUTES: CustomSpec['attributes'] = [
  ['aCenter', 'float32x4'],
  ['aDir', 'float32x4'],
  ['aTint', 'float32x4'],
  ['aMeta', 'float32x4'],
];
/** systems/particles/layer.ts: lit smoke, dust, droplets (particle-smoke.wgsl). */
const particleSmoke: CustomSpec = {
  key: 'particleSmoke',
  uniforms: [
    ['uAtlas', 'vec2'],
    ['uShade', 'f32'],
  ],
  textures: ['uTex'],
  attributes: PARTICLE_ATTRIBUTES,
  code: particleWgsl + particleSmokeWgsl,
};
/** systems/particles/layer.ts: emissive sparks, flashes (particle-glow.wgsl). */
const particleGlow: CustomSpec = {
  key: 'particleGlow',
  uniforms: [
    ['uAtlas', 'vec2'],
    ['uShade', 'f32'],
  ],
  textures: ['uTex'],
  attributes: PARTICLE_ATTRIBUTES,
  code: particleWgsl + particleGlowWgsl,
};

/** systems/weapon/reflex-lens.ts red-dot lens: reticle, coating reflections, rain droplets. */
const reflex: CustomSpec = {
  key: 'reflex',
  uniforms: [
    ['uGlow', 'f32'],
    ['uRain', 'f32'],
    ['uAspect', 'f32'],
    ['uZen', 'vec3'],
    ['uHor', 'vec3'],
  ],
  textures: [],
  attributes: [],
  code: reflexWgsl,
};

/** systems/weapon/muzzle-flash.ts muzzle flash: forward cone, brake side/top tongues, core, afterglow (aType selects shape, additive). */
const muzzle: CustomSpec = {
  key: 'muzzle',
  uniforms: [
    ['uSeed', 'f32'],
    ['uInt', 'f32'],
    ['uHeat', 'f32'],
    ['uJet', 'f32'],
  ],
  textures: [],
  attributes: [['aType', 'float32']],
  code: muzzleWgsl,
};

/** All custom material specs by key (material → spec mapping is in render/extract.ts). */
export const CUSTOM_SPECS: readonly CustomSpec[] = [
  reflex,
  muzzle,
  lamps,
  seabirds,
  rain,
  rainDrip,
  rainSplash,
  particleSmoke,
  particleGlow,
  sea,
  apron,
];

/**
 * Post-chain WGSL sources.
 * Shader vUv keeps bottom-left / Y-up; tuv() flips to WebGPU texture space.
 * Uniform layout U matches post.ts writeUniforms.
 */

import { NOISE2_WGSL, SKY_HORIZON_WGSL } from './sky-shaders';
import precF16Wgsl from './wgsl/post/prec-f16.wgsl?raw';
import precF32Wgsl from './wgsl/post/prec-f32.wgsl?raw';
import uniformsWgsl from './wgsl/post/uniforms.wgsl?raw';
import helpersWgsl from './wgsl/post/helpers.wgsl?raw';
import exposureWgsl from './wgsl/post/exposure.wgsl?raw';
import viewmodelWgsl from './wgsl/post/viewmodel.wgsl?raw';
import depthHalfWgsl from './wgsl/post/depth-half.wgsl?raw';
import ssaoWgsl from './wgsl/post/ssao.wgsl?raw';
import blurWgsl from './wgsl/post/blur.wgsl?raw';
import volWgsl from './wgsl/post/vol.wgsl?raw';
import compositeWgsl from './wgsl/post/composite.wgsl?raw';
import motionWgsl from './wgsl/post/motion.wgsl?raw';
import downWgsl from './wgsl/post/down.wgsl?raw';
import upWgsl from './wgsl/post/up.wgsl?raw';
import streakWgsl from './wgsl/post/streak.wgsl?raw';
import adaptWgsl from './wgsl/post/adapt.wgsl?raw';
import dirtSamplerWgsl from './wgsl/post/dirt-sampler.wgsl?raw';
import dirtWgsl from './wgsl/post/dirt.wgsl?raw';
import gradeWgsl from './wgsl/post/grade.wgsl?raw';
import localLumHWgsl from './wgsl/post/local-lum-h.wgsl?raw';
import localLumWgsl from './wgsl/post/local-lum.wgsl?raw';
import finalWgsl from './wgsl/post/final.wgsl?raw';

export type PostTexKind = 'float' | 'float3d' | 'unfilterable' | 'depth' | 'depthArray';
export type PostTexSpec = readonly [name: string, kind: PostTexKind];

const U_STRUCT = uniformsWgsl;

const HELPERS = helpersWgsl;

const texDecl = (specs: readonly PostTexSpec[]): string =>
  specs
    .map(([name, kind], i) => {
      const type =
        kind === 'depth'
          ? 'texture_depth_2d'
          : kind === 'depthArray'
            ? 'texture_depth_2d_array'
            : kind === 'float3d'
              ? 'texture_3d<f32>'
              : 'texture_2d<f32>';
      return `@group(0) @binding(${4 + i}) var ${name}: ${type};`;
    })
    .join('\n');

/** Sampling helpers per texture kind; generated from textures used in the pass. */
const texHelpers = (specs: readonly PostTexSpec[]): string =>
  specs
    .map(([name, kind]) => {
      if (kind === 'depth') {
        return `fn ${name}At(g: vec2f) -> f32 {
  let d = vec2f(textureDimensions(${name}));
  return textureLoad(${name}, clamp(vec2i(tuv(g) * d), vec2i(0), vec2i(d) - 1), 0);
}`;
      }
      if (kind === 'unfilterable') {
        return `fn ${name}At(g: vec2f) -> vec4f {
  let d = vec2f(textureDimensions(${name}));
  return textureLoad(${name}, clamp(vec2i(tuv(g) * d), vec2i(0), vec2i(d) - 1), 0);
}`;
      }
      if (kind === 'float') {
        return `fn ${name}At(g: vec2f) -> vec4f { return textureSampleLevel(${name}, linS, tuv(g), 0.0); }
fn ${name}N(g: vec2f) -> vec4f { return textureSampleLevel(${name}, nearS, tuv(g), 0.0); }`;
      }
      return '';
    })
    .join('\n');

const EXPOSURE = exposureWgsl;

/** Pixels covered by viewmodel (arms / gun): legacy single depth buffer with d < 0.05. */
const VIEWMODEL = viewmodelWgsl;

/** repeatSampler: extra repeat-address linear sampler after textures (noise); f16: half-precision color/weight ops when shader-f16 enabled. */
export type PostPassSpec = {
  textures: readonly PostTexSpec[];
  body: string;
  repeatSampler?: boolean;
  f16?: boolean;
};

/** Assemble a full shader for one pass. */
export const postShader = (spec: PostPassSpec, useF16 = false): string =>
  `${spec.f16 && useF16 ? precF16Wgsl : precF32Wgsl}\n${U_STRUCT}\n${texDecl(spec.textures)}\n${HELPERS}\n${texHelpers(spec.textures)}\n${spec.body}`;

export const POST_PASSES = {
  /** shaderPostExposure: half-res linear depth (viewmodel writes 0.01). */
  depthHalf: {
    textures: [
      ['tDepth', 'depth'],
      ['tVmDepth', 'depth'],
    ],
    body: VIEWMODEL + depthHalfWgsl,
  },
  /** shaders/post/ssao.frag */
  ao: {
    textures: [['tDepthHalf', 'unfilterable']],
    body: ssaoWgsl,
  },
  /** shaderDepthAwareBlur (pu.a.xy direction, pu.a.z BLUR_TOL). */
  blur: {
    textures: [
      ['tSrc', 'float'],
      ['tDepthHalf', 'unfilterable'],
    ],
    f16: true,
    body: blurWgsl,
  },
  /** shaderVolumetric (prelude.ts): far CSM level as sun shadow. */
  vol: {
    textures: [
      ['tDepthHalf', 'unfilterable'],
      ['tShadow', 'depthArray'],
    ],
    f16: true,
    body: SKY_HORIZON_WGSL + volWgsl,
  },
  /** shaders/post/composite-pack.frag */
  composite: {
    textures: [
      ['tColor', 'float'],
      ['tDepth', 'depth'],
      ['tVmDepth', 'depth'],
      ['tDepthHalf', 'unfilterable'],
      ['tAO', 'float'],
      ['tVol', 'float'],
      ['tAdapt', 'float'],
      ['tFroxel', 'float3d'],
    ],
    body: SKY_HORIZON_WGSL + VIEWMODEL + EXPOSURE + compositeWgsl,
  },
  /** shaders/post/motion.frag */
  motion: {
    textures: [
      ['tColor', 'float'],
      ['tDepth', 'depth'],
      ['tVmDepth', 'depth'],
    ],
    body: VIEWMODEL + motionWgsl,
  },
  /** shaders/post/dual-filter.frag (pu.a.xy texel, pu.a.z first level) */
  down: {
    textures: [['tSrc', 'float']],
    f16: true,
    body: downWgsl,
  },
  /** shaderPostCommon (bloom upsample, pu.a.xy texel of lower level) */
  up: {
    textures: [
      ['tLow', 'float'],
      ['tHigh', 'float'],
    ],
    f16: true,
    body: upWgsl,
  },
  /** postShaderPackA: horizontal streak (pu.a.xy direction, pu.a.z threshold) */
  streak: {
    textures: [
      ['tSrc', 'float'],
      ['tAdapt', 'float'],
    ],
    f16: true,
    body: EXPOSURE + streakWgsl,
  },
  /** shaders/post/godrays.frag: metering + sun occlusion (1×1, pu.a.x rate, pu.a.y visRate) */
  adapt: {
    textures: [
      ['tPrev', 'float'],
      ['tLum', 'float'],
      ['tDepth', 'depth'],
      ['tVmDepth', 'depth'],
    ],
    body: VIEWMODEL + adaptWgsl,
  },
  /** shaders/post/flare.frag: lens dirt (generate once, 512×288) */
  dirt: {
    textures: [['tNoise', 'float']],
    repeatSampler: true,
    body: dirtSamplerWgsl + NOISE2_WGSL + dirtWgsl,
  },
  /** 局部曝光可分离保边模糊第 1 步（横向 9-tap → r16float） */
  localLumH: {
    textures: [['tSrc', 'float']],
    body: localLumHWgsl,
  },
  /** 局部曝光可分离保边模糊第 2 步（纵向 9-tap + 宽模糊混合 → r16float） */
  localLum: {
    textures: [
      ['tSrc', 'float'],
      ['tWide', 'float'],
    ],
    body: localLumWgsl,
  },
  /** shaders/post/tonemap.frag: CA, bloom, dirt, streak, glow, exposure, local exposure (pu.a), ACES/AgX, grade, vignette, damage (sRGB out, a = luminance) */
  grade: {
    textures: [
      ['tScene', 'float'],
      ['tBloom', 'float'],
      ['tBlur', 'float'],
      ['tStreak', 'float'],
      ['tDirt', 'float'],
      ['tAdapt', 'float'],
      ['tLocal', 'float'],
    ],
    body: EXPOSURE + gradeWgsl,
  },
  /** shaders/post/grain.frag: FXAA, sharpen, grain, dither (writes canvas) */
  final: {
    textures: [['tSrc', 'float']],
    body: finalWgsl,
  },
} satisfies Record<string, PostPassSpec>;

export type PostPassName = keyof typeof POST_PASSES;

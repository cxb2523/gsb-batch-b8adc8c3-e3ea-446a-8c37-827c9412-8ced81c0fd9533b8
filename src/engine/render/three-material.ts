/**
 * three material conventions mapped to renderer data: where custom uniforms live, three blend constants → WebGPU blend.
 * extract.ts only; gpu/ does not know three constants.
 */

import type { UniformSource } from '../gpu/custom';

/**
 * Prefer userData.shaderUniforms (patched MeshStandard / MeshBasic) over material.uniforms (ShaderMaterial).
 * Order matters: shim Material always has an empty uniforms object.
 */
export const uniformSource = (m: {
  userData?: Record<string, unknown>;
  uniforms?: unknown;
}): UniformSource =>
  (m.userData?.['shaderUniforms'] as UniformSource | undefined) ??
  (m.uniforms as UniformSource | undefined) ??
  {};

/** three blend mode/factors → WebGPU (NormalBlending 1, AdditiveBlending 2, CustomBlending 5). */
const FACTOR: Record<number, GPUBlendFactor> = {
  200: 'zero',
  201: 'one',
  202: 'src',
  203: 'one-minus-src',
  204: 'src-alpha',
  205: 'one-minus-src-alpha',
  206: 'dst-alpha',
  207: 'one-minus-dst-alpha',
  208: 'dst',
  209: 'one-minus-dst',
};
export type BlendLike = {
  transparent?: boolean;
  blending?: number;
  blendSrc?: number;
  blendDst?: number;
  blendSrcAlpha?: number | null;
  blendDstAlpha?: number | null;
  premultipliedAlpha?: boolean;
};
export const blendState = (m: BlendLike): GPUBlendState | undefined => {
  const b = m.blending ?? 1;
  if (b === 2)
    return {
      color: { srcFactor: 'src-alpha', dstFactor: 'one' },
      alpha: { srcFactor: 'one', dstFactor: 'one' },
    };
  if (b === 5) {
    const src = FACTOR[m.blendSrc ?? 204] ?? 'src-alpha';
    const dst = FACTOR[m.blendDst ?? 205] ?? 'one-minus-src-alpha';
    return {
      color: { srcFactor: src, dstFactor: dst },
      alpha: {
        srcFactor: FACTOR[m.blendSrcAlpha ?? -1] ?? src,
        dstFactor: FACTOR[m.blendDstAlpha ?? -1] ?? dst,
      },
    };
  }
  // three NormalBlending + premultipliedAlpha: color One / OneMinusSrcAlpha
  if (m.transparent && m.premultipliedAlpha) {
    return {
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
  }
  if (m.transparent) {
    return {
      color: { srcFactor: 'src-alpha', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
    };
  }
  return undefined;
};

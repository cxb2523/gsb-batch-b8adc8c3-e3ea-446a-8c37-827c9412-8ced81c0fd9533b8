import { describe, expect, it } from 'vitest';

import { blendState, uniformSource } from './three-material';

describe('three material conventions', () => {
  it('prefers closure uniforms over the empty uniforms object every shim material has', () => {
    const own = { uTime: { value: 1 } };
    expect(uniformSource({ uniforms: {}, userData: { shaderUniforms: own } })).toBe(own);
    expect(uniformSource({ uniforms: own })).toBe(own);
  });

  it('maps three blending to WebGPU blend states', () => {
    expect(blendState({ blending: 2 })?.color).toEqual({
      srcFactor: 'src-alpha',
      dstFactor: 'one',
    });
    expect(
      blendState({
        blending: 5,
        blendSrc: 201,
        blendDst: 205,
        blendSrcAlpha: 200,
        blendDstAlpha: 201,
      }),
    ).toEqual({
      color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha' },
      alpha: { srcFactor: 'zero', dstFactor: 'one' },
    });
    expect(blendState({ blending: 1 })).toBeUndefined();
  });
});

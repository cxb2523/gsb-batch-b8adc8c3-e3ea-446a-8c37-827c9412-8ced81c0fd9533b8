import { describe, expect, it } from 'vitest';

import { customHeader, packUniforms, uniformLayout, type CustomSpec } from './custom';

const spec: CustomSpec = {
  key: 't',
  uniforms: [
    ['uTime', 'f32'],
    ['uDir', 'vec3'],
    ['uRect', 'vec4'],
    ['uBoxes', 'vec4x2'],
    ['uM', 'mat4'],
  ],
  textures: ['uTex'],
  attributes: [],
  code: '',
};

describe('custom material bridge', () => {
  it('lays every uniform out on 16-byte boundaries, in declaration order', () => {
    expect(uniformLayout(spec.uniforms)).toEqual({ offsets: [0, 16, 32, 48, 80], size: 144 });
    const wgsl = customHeader(spec);
    expect(wgsl).toContain('@align(16) uBoxes: array<vec4f, 2>');
    expect(wgsl).toContain('@group(2) @binding(1) var uTex: texture_2d<f32>;');
    expect(wgsl).toContain('@group(2) @binding(2) var uTexSamp: sampler;');
  });

  it('packs numbers, vectors, colours, arrays and matrices by name', () => {
    const out = new Float32Array(144 / 4);
    const m = Array.from({ length: 16 }, (_, i) => i);
    packUniforms(
      spec,
      {
        uTime: { value: 2.5 },
        uDir: { value: { r: 1, g: 2, b: 3 } },
        uRect: { value: { x: 4, y: 5, z: 6, w: 7 } },
        uBoxes: {
          value: [
            { x: 8, y: 9, z: 10 },
            { x: 11, y: 12, z: 13 },
          ],
        },
        uM: { value: { elements: m } },
      },
      out,
    );
    expect(out[0]).toBe(2.5);
    expect(Array.from(out.slice(4, 7))).toEqual([1, 2, 3]);
    expect(Array.from(out.slice(8, 12))).toEqual([4, 5, 6, 7]);
    expect(Array.from(out.slice(12, 15))).toEqual([8, 9, 10]);
    expect(Array.from(out.slice(16, 19))).toEqual([11, 12, 13]);
    expect(Array.from(out.slice(20, 36))).toEqual(m);
  });
});

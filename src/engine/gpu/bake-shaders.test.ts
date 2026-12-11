import { describe, expect, it } from 'vitest';

import {
  BAKE_COPY_SHADER,
  BAKE_NORMAL_SHADER,
  BAKE_SURFACES,
  bakeSurfaceShader,
} from './bake-shaders';

const GLSL_TOKENS = ['vec3(', 'float ', 'uniform ', '#define', 'texture('];

const expectWgslOnly = (src: string): void => {
  const code = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
  for (const token of GLSL_TOKENS) {
    expect(code).not.toContain(token);
  }
};

describe('bake shaders (WGSL)', () => {
  it('lists the 27 surfaces', () => {
    expect(BAKE_SURFACES).toHaveLength(27);
    expect(new Set(BAKE_SURFACES).size).toBe(27);
  });

  it.each(BAKE_SURFACES)('builds a full MRT module for %s', (surface) => {
    const src = bakeSurfaceShader(surface);
    expect(src).toContain('fn vs_main');
    expect(src).toContain('fn fs_main');
    expect(src).toContain('fn surf(');
    for (const loc of [0, 1, 2]) {
      expect(src).toContain(`@location(${loc})`);
    }
    expectWgslOnly(src);
  });

  it('throws for an unknown surface', () => {
    expect(() => bakeSurfaceShader('lava')).toThrow(/unknown surface/);
    expect(() => bakeSurfaceShader('toString')).toThrow(/unknown surface/);
  });

  it('builds the normal and copy resolve modules', () => {
    for (const src of [BAKE_NORMAL_SHADER, BAKE_COPY_SHADER]) {
      expect(src).toContain('fn vs_main');
      expect(src).toContain('fn fs_main');
      expect(src).toContain('@location(0)');
      expect(src).toContain('@binding(2)');
      expectWgslOnly(src);
    }
  });
});

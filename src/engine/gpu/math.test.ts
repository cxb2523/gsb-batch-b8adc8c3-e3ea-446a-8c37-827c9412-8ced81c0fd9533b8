import { describe, expect, it } from 'vitest';

import {
  mat4Identity,
  mat4Invert,
  mat4LookAt,
  mat4Multiply,
  mat4Perspective,
  vec3,
  vec3Normalize,
} from './math';

describe('gpu math', () => {
  it('builds perspective + lookAt matrices', () => {
    const proj = mat4Perspective(mat4Identity(), Math.PI / 3, 16 / 9, 0.1, 100);
    expect(proj[0]).toBeGreaterThan(0);
    expect(proj[5]).toBeGreaterThan(0);
    const view = mat4LookAt(mat4Identity(), vec3(0, 1, 5), vec3(0, 0, 0), vec3(0, 1, 0));
    expect(view[15]).toBe(1);
    const n = vec3Normalize(vec3(), vec3(3, 0, 0));
    expect(n.x).toBeCloseTo(1, 5);
  });

  it('inverts a view-projection matrix', () => {
    const proj = mat4Perspective(mat4Identity(), 1.1, 1.6, 0.08, 900);
    const view = mat4LookAt(mat4Identity(), vec3(3, 1.7, -8), vec3(10, 2, 4), vec3(0, 1, 0));
    const vp = mat4Multiply(mat4Identity(), proj, view);
    const id = mat4Multiply(mat4Identity(), mat4Invert(mat4Identity(), vp), vp);
    id.forEach((v, i) => expect(v).toBeCloseTo(i % 5 === 0 ? 1 : 0, 4));
  });
});

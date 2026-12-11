import { describe, expect, it } from 'vitest';
import {
  FROXEL_FAR,
  FROXEL_INJECT_SHADER,
  FROXEL_MAX_LIGHTS,
  FROXEL_NEAR,
  FROXEL_SCATTER_SHADER,
  FROXEL_U_FLOATS,
  packFroxelUniforms,
} from './froxel';
import type { PointLightItem } from './render-list';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 2, 0, 1];

describe('froxel volumetric fog', () => {
  it('assembles inject and scatter compute shaders with expected entry points', () => {
    expect(FROXEL_INJECT_SHADER).toContain('fn horizonColorP(');
    expect(FROXEL_INJECT_SHADER).toContain('fn cs_inject(');
    expect(FROXEL_SCATTER_SHADER).toContain('fn cs_scatter(');
  });

  it('packs uniforms, caps and sorts dynamic point lights by distance, and computes invLogRatio', () => {
    const out = new Float32Array(FROXEL_U_FLOATS);
    const lights: PointLightItem[] = Array.from({ length: 24 }, (_, i) => ({
      x: (24 - i) * 4,
      y: 3,
      z: 0,
      range: 18,
      r: 2.0,
      g: 1.2,
      b: 0.4,
      decay: 2,
    }));
    const count = packFroxelUniforms(out, {
      camWorld: IDENTITY,
      prevViewProj: IDENTITY,
      shadowMatrix: IDENTITY,
      tanHalfX: 1.0,
      tanHalfY: 0.5625,
      sunDir: [0, 0.5, 0.866],
      sunRad: [2, 1.5, 1],
      amb: [0.2, 0.25, 0.3],
      horizon: [0.6, 0.5, 0.4],
      horizonAway: [0.3, 0.35, 0.45],
      sigma: 0.0034,
      farHaze: 0.42,
      interiorDust: 6,
      time: 12.5,
      frameIndex: 3,
      hasHistory: true,
      boxes: [{ min: [-5, 0, -5], max: [5, 4, 5] }],
      lights,
    });

    expect(count).toBe(FROXEL_MAX_LIGHTS);
    expect(out[76]).toBe(1); // boxCount
    expect(out[77]).toBe(FROXEL_MAX_LIGHTS); // lightCount
    expect(out[78]).toBeCloseTo(0.85, 5); // temporal blend weight
    expect(out[79]).toBeCloseTo(1 / Math.log(FROXEL_FAR / FROXEL_NEAR), 5);
    // Nearest light (x = 4) should be sorted first
    expect(out[112]).toBe(4);
    expect(out[115]).toBe(18);
  });
});

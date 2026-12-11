import { describe, expect, it } from 'vitest';
import { Vector3 } from '../../three/binds';
import { createArmIkOutput, DEFAULT_ARM_IK, solveArmIk } from './arm-ik';

describe('analytic 2-bone arm IK', () => {
  it('places the elbow at exact bone lengths and biased toward the anatomical pole', () => {
    const out = createArmIkOutput();
    const cfg = DEFAULT_ARM_IK.left;
    const wrist = new Vector3(-0.08, -0.14, -0.34);
    solveArmIk(cfg, wrist, out);

    const upperDist = out.elbow.distanceTo(out.shoulder);
    const lowerDist = out.wrist.distanceTo(out.elbow);
    expect(upperDist).toBeCloseTo(cfg.upperLen, 4);
    expect(lowerDist).toBeCloseTo(cfg.lowerLen, 4);
    // Elbow must stay below and outside (left of) the shoulder-wrist midpoint.
    const mid = out.shoulder.clone().add(out.wrist).multiplyScalar(0.5);
    expect(out.elbow.x).toBeLessThan(mid.x);
    expect(out.elbow.y).toBeLessThan(mid.y);
  });

  it('aligns upper and forearm local +Y axes along shoulder->elbow and elbow->wrist', () => {
    const out = createArmIkOutput();
    const cfg = DEFAULT_ARM_IK.right;
    const wrist = new Vector3(0.11, -0.16, -0.28);
    solveArmIk(cfg, wrist, out, new Vector3(1, 0.3, 0).normalize());

    const upperTip = new Vector3(0, cfg.upperLen * out.upperScaleY, 0)
      .applyQuaternion(out.upperQuat)
      .add(out.shoulder);
    const lowerTip = new Vector3(0, cfg.lowerLen * out.lowerScaleY, 0)
      .applyQuaternion(out.lowerQuat)
      .add(out.elbow);
    expect(upperTip.distanceTo(out.elbow)).toBeLessThan(1e-5);
    expect(lowerTip.distanceTo(wrist)).toBeLessThan(1e-5);
  });

  it('stays finite and reaches gracefully even when wrist stretches beyond arm length', () => {
    const out = createArmIkOutput();
    const cfg = DEFAULT_ARM_IK.left;
    const farWrist = new Vector3(-0.1, -0.1, -0.9);
    solveArmIk(cfg, farWrist, out);

    expect(Number.isFinite(out.elbow.x)).toBe(true);
    expect(Number.isFinite(out.elbow.y)).toBe(true);
    expect(Number.isFinite(out.elbow.z)).toBe(true);
    const lowerTip = new Vector3(0, cfg.lowerLen * out.lowerScaleY, 0)
      .applyQuaternion(out.lowerQuat)
      .add(out.elbow);
    expect(lowerTip.distanceTo(farWrist)).toBeLessThan(1e-4);
  });
});

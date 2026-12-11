import { describe, expect, it } from 'vitest';
import { assistLook } from './aim-assist';

// View at the origin looking down −Z (yaw 0, pitch 0)
const view = { yaw: 0, pitch: 0, eye: { x: 0, y: 0, z: 0 } };
const still = { dx: 0, dy: 0, ads: 0, moving: false, dt: 1 / 60 };
const always = (): boolean => true;

describe('assistLook', () => {
  it('leaves input alone with no target in the cone', () => {
    const r = assistLook(view, { ...still, dx: 0.01 }, [{ x: 10, y: 0, z: -10 }], always);
    expect(r).toEqual({ dx: 0.01, dy: 0, yaw: 0, pitch: 0 });
  });

  it('slows look input on a centred target, most at the centre', () => {
    const centred = assistLook(view, { ...still, dx: 0.01 }, [{ x: 0, y: 0, z: -20 }], always);
    const offset = assistLook(view, { ...still, dx: 0.01 }, [{ x: 1, y: 0, z: -20 }], always);
    expect(centred.dx).toBeCloseTo(0.005, 5);
    expect(offset.dx).toBeGreaterThan(centred.dx);
    expect(offset.dx).toBeLessThan(0.01);
  });

  it('pulls toward the target only while the player turns or moves, never past it', () => {
    const target = [{ x: 0.6, y: 0, z: -20 }];
    expect(assistLook(view, still, target, always).yaw).toBe(0);
    const moving = assistLook(view, { ...still, moving: true }, target, always);
    // Target is to the +x side: yaw toward it is negative (forward = (−sin yaw, ·, −cos yaw))
    expect(moving.yaw).toBeLessThan(0);
    expect(Math.abs(moving.yaw)).toBeLessThan(0.12 / 60 + 1e-9);
  });

  it('does nothing during a flick or without line of sight', () => {
    const target = [{ x: 0, y: 0, z: -20 }];
    expect(assistLook(view, { ...still, dx: 0.05 }, target, always).dx).toBe(0.05);
    expect(assistLook(view, { ...still, dx: 0.01 }, target, () => false).dx).toBe(0.01);
  });

  it('treats flicks by speed, the same at any frame rate', () => {
    const target = [{ x: 0, y: 0, z: -20 }];
    // 3 rad/s: a flick at 60 Hz (0.05/frame) and at 144 Hz (≈0.0208/frame)
    expect(assistLook(view, { ...still, dx: 0.05, dt: 1 / 60 }, target, always).dx).toBe(0.05);
    expect(assistLook(view, { ...still, dx: 3 / 144, dt: 1 / 144 }, target, always).dx).toBe(
      3 / 144,
    );
  });

  it('pulls up toward a target above the crosshair', () => {
    const r = assistLook(view, { ...still, moving: true }, [{ x: 0, y: 0.6, z: -20 }], always);
    expect(r.pitch).toBeGreaterThan(0);
    expect(r.yaw).toBeCloseTo(0, 9);
  });

  it('widens the cone while aiming down sights', () => {
    // ≈6° off: outside the hip cone (≈5.2°), inside the ADS cone (≈7°)
    const target = [{ x: 2.1, y: 0, z: -20 }];
    expect(assistLook(view, { ...still, dx: 0.01 }, target, always).dx).toBe(0.01);
    expect(assistLook(view, { ...still, dx: 0.01, ads: 1 }, target, always).dx).toBeLessThan(0.01);
  });

  it('shrinks with a scope: a target inside the hip cone is outside it at 4x', () => {
    const target = [{ x: 1.0, y: 0, z: -20 }];
    expect(assistLook(view, { ...still, dx: 0.01 }, target, always).dx).toBeLessThan(0.01);
    expect(assistLook(view, { ...still, dx: 0.01, zoom: 4 }, target, always).dx).toBe(0.01);
  });

  it('ignores targets beyond range', () => {
    const r = assistLook(view, { ...still, dx: 0.01 }, [{ x: 0, y: 0, z: -80 }], always);
    expect(r.dx).toBe(0.01);
  });
});

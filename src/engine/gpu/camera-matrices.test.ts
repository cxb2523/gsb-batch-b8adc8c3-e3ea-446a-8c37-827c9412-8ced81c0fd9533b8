import { describe, expect, it } from 'vitest';

import { PerspectiveCamera, Vector3 } from '../three/binds';
import { toWebGpuProjection } from './camera-matrices';

const project = (m: Float32Array, view: ArrayLike<number>, p: Vector3): number[] => {
  const v = p.clone().applyMatrix4({ elements: view } as never);
  const x = m[0]! * v.x + m[4]! * v.y + m[8]! * v.z + m[12]!;
  const y = m[1]! * v.x + m[5]! * v.y + m[9]! * v.z + m[13]!;
  const z = m[2]! * v.x + m[6]! * v.y + m[10]! * v.z + m[14]!;
  const w = m[3]! * v.x + m[7]! * v.y + m[11]! * v.z + m[15]!;
  return [x / w, y / w, z / w];
};

describe('game camera to WebGPU clip space', () => {
  it('maps the near plane to depth 0 and the far plane to depth 1', () => {
    const cam = new PerspectiveCamera(74, 16 / 9, 0.08, 900);
    cam.updateMatrixWorld();
    const proj = toWebGpuProjection(cam.projectionMatrix.elements);
    expect(project(proj, cam.matrixWorldInverse.elements, new Vector3(0, 0, -0.08))[2]).toBeCloseTo(
      0,
      5,
    );
    expect(project(proj, cam.matrixWorldInverse.elements, new Vector3(0, 0, -900))[2]).toBeCloseTo(
      1,
      4,
    );
  });

  it('puts what a YXZ camera looks at (-Z after yaw / pitch, with roll) at the screen centre', () => {
    const cam = new PerspectiveCamera(74, 16 / 9, 0.08, 900);
    cam.position.set(-32, 1.68, 6);
    cam.rotation.set(0.3, 0.9, 0.2, 'YXZ');
    cam.updateMatrixWorld();
    const ahead = new Vector3(0, 0, -10).applyQuaternion(cam.quaternion).add(cam.position);
    const ndc = project(
      toWebGpuProjection(cam.projectionMatrix.elements),
      cam.matrixWorldInverse.elements,
      ahead,
    );
    expect(ndc[0]).toBeCloseTo(0, 5);
    expect(ndc[1]).toBeCloseTo(0, 5);
    expect(ndc[2]).toBeGreaterThan(0);
    expect(ndc[2]).toBeLessThan(1);
  });
});

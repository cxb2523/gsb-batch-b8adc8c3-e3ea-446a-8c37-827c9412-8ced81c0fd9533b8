import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3 } from '../../three/binds';
import { createShells } from './shells';

const flatFloor =
  (y: number, surface = 'concrete') =>
  () => ({ point: { y }, surface });
const rand = (() => {
  let s = 7;
  return () => (s = (s * 16_807) % 2_147_483_647) / 2_147_483_647;
})();
/** Where shell i is drawn and its long axis (instance matrix). */
const pose = (mesh: ReturnType<typeof createShells>['mesh'], i: number) => {
  const m = new Matrix4(),
    p = new Vector3(),
    q = new Quaternion(),
    s = new Vector3();
  mesh.getMatrixAt(i, m);
  m.decompose(p, q, s);
  return { p, axis: new Vector3(0, 1, 0).applyQuaternion(q), scale: s.x };
};
const run = (shells: ReturnType<typeof createShells>, seconds: number) => {
  for (let t = 0; t < seconds; t += 1 / 60) shells.update(1 / 60);
};

describe('shells', () => {
  it('bounces with a sound, then comes to rest lying on its side', () => {
    const bounces: string[] = [],
      shells = createShells({
        raycast: flatFloor(0),
        onBounce: (_, surface) => bounces.push(surface),
      });
    shells.eject({ x: 0, y: 1.4, z: 0 }, { x: 2, y: 1.5, z: 0.3 }, rand);
    run(shells, 3);
    const { p, axis } = pose(shells.mesh, 0);
    expect(bounces.length).toBeGreaterThan(0);
    expect(bounces[0]).toBe('concrete');
    expect(shells.count).toBe(1);
    // On side: long axis roughly horizontal, about one radius above ground
    expect(Math.abs(axis.y)).toBeLessThan(0.2);
    expect(p.y).toBeGreaterThan(0.002);
    expect(p.y).toBeLessThan(0.008);
    // Lands along the ejection direction
    expect(p.x).toBeGreaterThan(0.5);
  });

  it('stops moving once it has settled', () => {
    const shells = createShells({ raycast: flatFloor(0) });
    shells.eject({ x: 0, y: 1, z: 0 }, { x: 1.5, y: 1, z: 0 }, rand);
    run(shells, 6);
    const before = pose(shells.mesh, 0).p.clone();
    run(shells, 1);
    expect(pose(shells.mesh, 0).p.distanceTo(before)).toBeLessThan(1e-6);
  });

  it('sinks out of sight when it lands in water', () => {
    const bounces: string[] = [],
      shells = createShells({
        raycast: flatFloor(-0.5, 'water'),
        onBounce: (_, surface) => bounces.push(surface),
      });
    shells.eject({ x: 0, y: 1, z: 0 }, { x: 1, y: 0.5, z: 0 }, rand);
    run(shells, 2);
    expect(bounces).toEqual(['water']);
    expect(shells.count).toBe(0);
    expect(shells.mesh.visible).toBe(false);
  });
});

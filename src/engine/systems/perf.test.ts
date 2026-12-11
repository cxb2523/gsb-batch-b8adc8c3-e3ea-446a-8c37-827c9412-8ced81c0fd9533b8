import { describe, expect, it } from 'vitest';
import { Object3D, Mesh, BoxGeometry, MeshBasicMaterial } from 'three';

import { applyFrustumPolicy, applyFrustumPolicyToWorld, FRUSTUM_KEEP_OFF } from './perf';

const meshNamed = (name: string, culled = false): Mesh => {
  const m = new Mesh(new BoxGeometry(1, 1, 1), new MeshBasicMaterial());
  m.name = name;
  m.frustumCulled = culled;
  return m;
};

describe('frustum policy', () => {
  it('enables culling on ordinary meshes and keeps sky/viewmodel off', () => {
    const root = new Object3D();
    const crate = meshNamed('crate');
    const sky = meshNamed('sky-dome');
    const vm = meshNamed('viewmodel-gun');
    root.add(crate, sky, vm);

    const audit = applyFrustumPolicy(root);
    expect(crate.frustumCulled).toBe(true);
    expect(sky.frustumCulled).toBe(false);
    expect(vm.frustumCulled).toBe(false);
    expect(audit.enabled).toBe(1);
    expect(audit.keptOff).toBe(2);
    expect(FRUSTUM_KEEP_OFF.test('rain-sheet')).toBe(true);
  });

  it('honors userData.noCull and accumulates across roots', () => {
    const a = new Object3D();
    const b = new Object3D();
    const prop = meshNamed('barrel');
    const fx = meshNamed('spark');
    fx.userData['noCull'] = true;
    a.add(prop);
    b.add(fx);
    const audit = applyFrustumPolicyToWorld([a, b]);
    expect(prop.frustumCulled).toBe(true);
    expect(fx.frustumCulled).toBe(false);
    expect(audit.roots).toBe(2);
    expect(audit.enabled).toBe(1);
    expect(audit.keptOff).toBe(1);
  });
});

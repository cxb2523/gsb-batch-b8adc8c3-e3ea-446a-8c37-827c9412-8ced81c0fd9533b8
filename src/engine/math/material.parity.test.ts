import { describe, expect, it } from 'vitest';
import * as T from 'three-oracle';

import { MeshStandardMaterial, ShaderMaterial } from './stubs';
import { Color } from './vector';

describe('Material.clone parity with three r180', () => {
  it('a cloned ShaderMaterial owns its uniforms (per-enemy telegraph cones)', () => {
    const base = new ShaderMaterial({
      uniforms: { uColor: { value: new Color(1, 0.5, 0.2) }, uGain: { value: 0.55 } },
    });
    const ref = new T.ShaderMaterial({
      uniforms: { uColor: { value: new T.Color(1, 0.5, 0.2) }, uGain: { value: 0.55 } },
    });
    const a = base.clone();
    const ra = ref.clone();
    a.uniforms['uColor']!.value.setRGB(0, 1, 0);
    a.uniforms['uGain']!.value = 2;
    ra.uniforms['uColor'].value.setRGB(0, 1, 0);
    ra.uniforms['uGain'].value = 2;
    const rgb = (c: { r: number; g: number; b: number }): number[] => [c.r, c.g, c.b];
    expect(rgb(base.uniforms['uColor']!.value)).toEqual(rgb(ref.uniforms['uColor'].value));
    expect(base.uniforms['uGain']!.value).toBe(ref.uniforms['uGain'].value);
  });

  it('a cloned MeshStandardMaterial owns its colours and keeps its settings', () => {
    const base = new MeshStandardMaterial({
      color: 0x3366aa,
      roughness: 0.4,
      metalness: 0.7,
      transparent: true,
    });
    base.emissive.setRGB(0.2, 0.1, 0);
    const c = base.clone();
    c.color.setRGB(1, 0, 0);
    c.emissive.setRGB(0, 0, 1);
    expect(base.color.getHex()).toBe(0x3366aa);
    expect([base.emissive.r, base.emissive.g, base.emissive.b]).toEqual([0.2, 0.1, 0]);
    expect([c.roughness, c.metalness, c.transparent, c.type]).toEqual([
      0.4,
      0.7,
      true,
      'MeshStandardMaterial',
    ]);
    expect(c).toBeInstanceOf(MeshStandardMaterial);
    expect(c.uuid).not.toBe(base.uuid);
  });
});

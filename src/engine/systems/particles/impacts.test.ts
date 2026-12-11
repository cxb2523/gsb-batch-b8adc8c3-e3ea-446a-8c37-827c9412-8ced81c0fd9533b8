import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3 } from '../../three/binds';
import type { InstancedMesh } from 'three';
import { createDebris } from './debris';
import { createDecals } from './decals';
import { classify, createImpacts } from './impacts';
import { Mode, ParticleStore } from './store';

const rand = (() => {
  let s = 11;
  return () => (s = (s * 16_807) % 2_147_483_647) / 2_147_483_647;
})();
const floor = () => ({ point: { y: 0 }, surface: 'concrete' });

describe('impact classes', () => {
  it('groups the level’s surface tags by how the material breaks', () => {
    expect(classify('concrete')).toBe('mineral');
    expect(classify('')).toBe('mineral');
    expect(classify('metal')).toBe('metalThin');
    expect(classify('paint_blue')).toBe('metalThin');
    expect(classify('hull')).toBe('metalThick');
    expect(classify('wood_pallet')).toBe('wood');
    expect(classify('tarp')).toBe('fabric');
    expect(classify('tire')).toBe('soft');
    expect(classify('polymer')).toBe('plastic');
    expect(classify('glass')).toBe('glass');
    expect(classify('water')).toBe('water');
    expect(classify('dirt')).toBe('dirt');
  });
});

describe('decals', () => {
  it('keeps every hole until full, then drops one that is both far and old', () => {
    const cam = { x: 0, y: 0, z: 0 },
      decals = createDecals(() => cam),
      up = { x: 0, y: 1, z: 0 },
      pos = decals.mesh.geometry.attributes['position']!,
      centerX = (slot: number) => (pos.getX(slot * 4) + pos.getX(slot * 4 + 2)) / 2;
    for (let i = 0; i < 500; i += 1)
      decals.add({ x: i * 0.01, y: 0, z: 0 }, up, 'bullet_concrete', { rand });
    expect(decals.count).toBe(500);
    decals.add({ x: 0.5, y: 0, z: 1 }, up, 'bullet_concrete', { rand });
    expect(decals.count).toBe(500);
    // The latest ones are still there.
    expect(centerX(0)).toBeCloseTo(0, 1);
    expect(centerX(499)).toBeCloseTo(4.99, 1);
  });

  it('faces the hole out of the wall it is on', () => {
    const decals = createDecals(() => null),
      n = { x: 1, y: 0, z: 0 },
      pos = decals.mesh.geometry.attributes['position']!,
      index = decals.mesh.geometry.index!,
      corner = (k: number) => {
        const v = index.getX(k);
        return new Vector3(pos.getX(v), pos.getY(v), pos.getZ(v));
      };
    decals.add({ x: 0, y: 1, z: 0 }, n, 'bullet_metal', { rand, dir: { x: -0.6, y: -0.8, z: 0 } });
    const a = corner(0),
      face = corner(1).sub(a).cross(corner(2).sub(a)).normalize();
    // - What's the point in the face of the wall?
    expect(face.x).toBeGreaterThan(0.99);
    expect(a.x).toBeGreaterThan(0);
  });
});

describe('debris', () => {
  const pose = (mesh: InstancedMesh, i: number) => {
    const m = new Matrix4(),
      p = new Vector3(),
      q = new Quaternion(),
      s = new Vector3();
    mesh.getMatrixAt(i, m);
    m.decompose(p, q, s);
    return { p, q, s };
  };

  it('flies out, lands and stays on the floor', () => {
    const debris = createDebris(floor);
    debris.burst(
      'concrete',
      { x: 0, y: 1, z: 0 },
      { x: 0, y: 1, z: 0 },
      { count: 6, speed: [3, 6], rand },
    );
    for (let t = 0; t < 4; t += 1 / 60) debris.update(1 / 60);
    expect(debris.count).toBe(6);
    for (let i = 0; i < 6; i += 1) {
      const { p } = pose(debris.meshes[0]!, i);
      expect(p.y).toBeGreaterThanOrEqual(0);
      expect(p.y).toBeLessThan(0.02);
    }
  });

  it('lays flat shards on their wide side', () => {
    const debris = createDebris(floor);
    debris.burst(
      'composite',
      { x: 0, y: 0.5, z: 0 },
      { x: 0, y: 1, z: 0 },
      { count: 8, speed: [1, 3], rand },
    );
    for (let t = 0; t < 5; t += 1 / 60) debris.update(1 / 60);
    for (let i = 0; i < debris.count; i += 1) {
      const { q, s } = pose(debris.meshes[0]!, i),
        thin = s.x < s.z ? new Vector3(1, 0, 0) : new Vector3(0, 0, 1);
      // The thin side is almost standing.
      expect(Math.abs(thin.applyQuaternion(q).y)).toBeGreaterThan(0.9);
    }
  });

  it('sinks in water with a splash', () => {
    const splashes: number[] = [],
      debris = createDebris(
        () => ({ point: { y: 0 }, surface: 'water' }),
        (p) => splashes.push(p.y),
      );
    debris.burst(
      'concrete',
      { x: 0, y: 0.5, z: 0 },
      { x: 0, y: 1, z: 0 },
      { count: 3, speed: [1, 2], rand },
    );
    for (let t = 0; t < 2; t += 1 / 60) debris.update(1 / 60);
    expect(debris.count).toBe(0);
    expect(splashes.length).toBe(3);
  });
});

describe('impacts on enemies', () => {
  it('a weak-point hit flickers an electric arc for a while; a body hit does not', () => {
    const glow = new ParticleStore(200),
      noop = () => {},
      deps = {
        glow,
        rand,
        sparks: noop,
        dust: () => true,
        smoke: noop,
        splash: noop,
        decal: noop,
        debris: noop,
        flash: noop,
      },
      arcs = () => {
        let n = 0;
        for (let i = 0; i < glow.count; i += 1) if (glow.u.mode[i] === Mode.Segment) n += 1;
        return n;
      },
      p = { x: 0, y: 1, z: 0 },
      n = { x: 0, y: 0, z: 1 },
      dir = { x: 0, y: 0, z: -1 },
      body = createImpacts(deps);
    body.hit(p, n, 'enemy', dir, 'body');
    body.update(1 / 60);
    expect(arcs()).toBe(0);
    const weak = createImpacts(deps);
    weak.hit(p, n, 'enemy', dir, 'weak');
    let frames = 0;
    for (let t = 0; t < 0.4; t += 1 / 60) {
      weak.update(1 / 60);
      if (arcs() > 0) frames += 1;
      glow.step(1 / 60, { x: 0, y: 0, z: 0 }, t);
    }
    // Amendments: More than two frames of light than one arc (25 ms)
    expect(frames).toBeGreaterThan(3);
  });
});

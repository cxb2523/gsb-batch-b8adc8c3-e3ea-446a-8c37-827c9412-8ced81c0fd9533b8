import { describe, expect, it } from 'vitest';

import { SURFACE_FLAGS } from '../gpu/render-list';
import { collectVisibleOwners, extractScene, TELEGRAPH_SPEC, type SceneObject } from './extract';
import { createResourceTable } from './resources';

const I = { elements: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1] };
const geo = (): NonNullable<SceneObject['geometry']> =>
  ({ attributes: {}, index: null }) as NonNullable<SceneObject['geometry']>;
const mesh = (over: Partial<SceneObject> = {}): SceneObject => ({
  isMesh: true,
  matrixWorld: I,
  geometry: geo(),
  material: { type: 'MeshStandardMaterial', roughness: 0.4, metalness: 0.7 },
  ...over,
});

describe('extractScene', () => {
  it('turns a standard mesh into plain draw data', () => {
    const list = extractScene([mesh({ castShadow: true })], createResourceTable());
    expect(list.draws).toHaveLength(1);
    const d = list.draws[0]!;
    expect(d).toMatchObject({
      variant: 'static',
      shading: 'pbr',
      blend: 'opaque',
      cull: 'back',
      castShadow: true,
      viewmodel: false,
      frustumCulled: true,
      custom: null,
    });
    expect(Array.from(d.world)).toEqual(I.elements);
    expect(d.surface).toMatchObject({ roughness: 0.4, metalness: 0.7, color: [1, 1, 1, 1] });
    expect(d.surface.flags & SURFACE_FLAGS.receiveShadow).toBeTruthy();
  });

  it('skips invisible subtrees and reports what it cannot draw', () => {
    const hidden = mesh({ visible: false, children: [mesh()] });
    const points = { isPoints: true, matrixWorld: I } as SceneObject;
    const odd = mesh({ material: { type: 'ShaderMaterial', name: 'mystery' } });
    const list = extractScene([hidden, points, odd], createResourceTable());
    expect(list.draws).toHaveLength(0);
    expect(list.skipped).toEqual({ Points: 1, 'ShaderMaterial:mystery': 1 });
  });

  it('puts viewmodel-only layers on the viewmodel pass', () => {
    const list = extractScene(
      [mesh({ layers: { mask: 2 } }), mesh({ layers: { mask: 4 } })],
      createResourceTable(),
    );
    expect(list.draws.map((d) => d.viewmodel)).toEqual([true]);
  });

  it('draws one item per material group', () => {
    const g = {
      ...geo(),
      groups: [
        { start: 0, count: 6, materialIndex: 1 },
        { start: 6, count: 3 },
      ],
    };
    const list = extractScene(
      [
        mesh({
          geometry: g,
          material: [{ type: 'MeshBasicMaterial' }, { type: 'MeshStandardMaterial' }],
        }),
      ],
      createResourceTable(),
    );
    expect(list.draws.map((d) => [d.shading, d.start, d.count])).toEqual([
      ['pbr', 0, 6],
      ['unlit', 6, 3],
    ]);
  });

  it('resolves the telegraph colour and additive blending', () => {
    const material = {
      type: 'ShaderMaterial',
      userData: { gpuSpec: TELEGRAPH_SPEC },
      uniforms: { uColor: { value: { r: 1, g: 0.5, b: 0 } }, uGain: { value: 0.5 } },
    };
    const d = extractScene([mesh({ material })], createResourceTable()).draws[0]!;
    expect(d).toMatchObject({
      shading: 'telegraph',
      blend: 'additive',
      cull: 'none',
      depthWrite: false,
    });
    expect(d.surface.color).toEqual([0.5, 0.25, 0, 1]);
  });

  it('picks custom shaders by the gpuSpec tag', () => {
    const uniforms = { uTime: { value: 3 } };
    const material = { type: 'MeshBasicMaterial', userData: { gpuSpec: 'lamps' }, uniforms };
    const rain = mesh({
      material: { type: 'ShaderMaterial', transparent: true, userData: { gpuSpec: 'rain' } },
    });
    const list = extractScene([mesh({ material }), rain], createResourceTable());
    expect(list.draws.map((d) => d.custom?.spec.key)).toEqual(['lamps', 'rain']);
    // Uniforms copied to spec layout at extract time (lamps: only uTime at float 0)
    expect(list.draws[0]!.custom!.uniformData[0]).toBe(3);
    uniforms.uTime.value = 5;
    expect(list.draws[0]!.custom!.uniformData[0]).toBe(3);
    expect(list.draws[1]!.blend).toBe('alpha');
  });

  it('does not guess a custom shader from names or program keys', () => {
    const untagged = mesh({
      name: 'rain',
      material: {
        type: 'MeshBasicMaterial',
        name: 'fx_lit',
        customProgramCacheKey: () => 'lamps',
      },
    });
    expect(extractScene([untagged], createResourceTable()).draws.map((d) => d.custom)).toEqual([
      null,
    ]);
  });

  it('carries skins and instances as arrays, and updates each skeleton once', () => {
    let updates = 0;
    const skeleton = { update: () => (updates += 1), boneMatrices: new Float32Array(32) };
    const skinned = mesh({ isSkinnedMesh: true, skeleton });
    const instanced = mesh({
      isInstancedMesh: true,
      count: 2,
      instanceMatrix: { array: new Float32Array(32) },
    });
    const list = extractScene(
      [skinned, instanced, mesh({ isInstancedMesh: true, count: 0 })],
      createResourceTable(),
    );
    expect(list.draws.map((d) => d.variant)).toEqual(['skinned', 'instanced']);
    expect(list.draws[0]!.skin!.boneMatrices).toBe(skeleton.boneMatrices);
    expect(list.draws[1]!.instances).toMatchObject({ count: 2, colors: null });
    expect(updates).toBe(1);
  });

  it('collects point lights with intensity folded into colour', () => {
    const light = {
      isPointLight: true,
      matrixWorld: I,
      intensity: 2,
      color: { r: 1, g: 0.5, b: 0 },
      distance: 9,
    } as SceneObject;
    expect(extractScene([light], createResourceTable()).lights).toEqual([
      { x: 2, y: 3, z: 4, range: 9, r: 2, g: 1, b: 0, decay: 2 },
    ]);
  });

  it('collectVisibleOwners gathers visible world meshes without updating matrices or skeletons', () => {
    let matUpdates = 0;
    let skelUpdates = 0;
    const res = createResourceTable();
    const visibleWorld = mesh({
      isSkinnedMesh: true,
      updateMatrixWorld: () => {
        matUpdates += 1;
      },
      skeleton: {
        update: () => {
          skelUpdates += 1;
        },
        boneMatrices: new Float32Array(16),
      },
    });
    const hidden = mesh({ visible: false, children: [mesh()] });
    const viewOnly = mesh({ layers: { mask: 2 } });
    const emptyInst = mesh({ isInstancedMesh: true, count: 0 });
    const owners = collectVisibleOwners([visibleWorld, hidden, viewOnly, emptyInst], res);
    expect([...owners]).toEqual([res.id(visibleWorld)]);
    expect(matUpdates).toBe(0);
    expect(skelUpdates).toBe(0);
  });
});

/**
 * Bones of the enemy model (enemies AI 9d-4a): build bones, bake parts on bones, merge them into a moist geometry by chute; attachRig transforms them into
 * SkinnedMesh and a set of Bone, hand it to the animation.
 *
 * Rig.test.ts lock it with two models of geometry:
 * - Each of the parts is covered with only one bone (weight 1) and, when built, moved to the world position of that bone;
 * - Implications = colour of Decreased Parts × (SHADE BASE + SHADE LIFT × (Full Line y × 0.5 + 0.5): Upward face, with layers not attached;
 * - Only post / normal / uv (no uv plus zero) and then add color, skinIndex (Unt16), skinWeight;
 * - The parts of the same material trough are combined first with a geometry without indexing and then the troughs are combined into a geometry group of cells (groups).
 */
import type { Material } from 'three';
import { mergeGeometries } from '../../core/prelude';
import {
  Bone,
  Box3,
  BufferAttribute,
  BufferGeometry,
  Group,
  Skeleton,
  SkinnedMesh,
  Sphere,
  Vector3,
} from '../../three/binds';
import type { NamedBones, RigBone, RigBuild } from '../weapon/types';

const SHADE_BASE = 0.74;
const SHADE_LIFT = 0.26;
const KEEP = new Set(['position', 'normal', 'uv']);

/** Boil a piece: leave accepts, move to the world position of the bones, write the dots and skins. Geo was rewritten 241 hours ago.*/
const bake = (geo: BufferGeometry, bone: RigBone, tint: readonly number[], shade: boolean) => {
  if (!geo.attributes['normal']) geo.computeVertexNormals();
  for (const name of Object.keys(geo.attributes)) if (!KEEP.has(name)) geo.deleteAttribute(name);
  const count = geo.attributes['position']?.count;
  if (count === undefined) throw new Error(`rig: a part on bone ${bone.name} has no positions`);
  if (!geo.attributes['uv'])
    geo.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  geo.translate(...bone.world);
  const ny = geo.attributes['normal']!,
    rgb = [tint[0] ?? 1, tint[1] ?? 1, tint[2] ?? 1],
    color = new Float32Array(count * 3),
    skinIndex = new Uint16Array(count * 4),
    skinWeight = new Float32Array(count * 4);
  for (let v = 0; v < count; v += 1) {
    const light = shade ? SHADE_BASE + SHADE_LIFT * (ny.getY(v) * 0.5 + 0.5) : 1;
    for (let c = 0; c < 3; c += 1) color[v * 3 + c] = rgb[c]! * light;
    skinIndex[v * 4] = bone.i;
    skinWeight[v * 4] = 1;
  }
  geo.setAttribute('color', new BufferAttribute(color, 3));
  geo.setAttribute('skinIndex', new BufferAttribute(skinIndex, 4));
  geo.setAttribute('skinWeight', new BufferAttribute(skinWeight, 4));
};

/** The parts of a material cell synthesize a geometry without an index. Some are indexed, others are not.*/
const mergeSlot = (parts: readonly BufferGeometry[]): BufferGeometry => {
  const anyLoose = parts.some((p) => !p.index),
    ready = anyLoose ? parts.map((p) => (p.index ? p.toNonIndexed() : p)) : parts,
    merged = mergeGeometries([...ready], false);
  if (!merged) return new BufferGeometry();
  return merged.index ? merged.toNonIndexed() : merged;
};

/** Skeletal, Subsidies, Consolidation.*/
export class RigBuilder {
  readonly bones: RigBone[] = [];
  private readonly named = new Map<string, RigBone>();
  /** Materials slot: Map maintains the order of first use.*/
  private readonly slots = new Map<string, BufferGeometry[]>();

  private find(name: string): RigBone {
    const bone = this.named.get(name);
    if (!bone) throw new Error(`rig: no bone named ${name}`);
    return bone;
  }

  /** Add a bone: Parent is empty is a root bone; (x, y, z) is a Percentage of the father's bones.*/
  bone(name: string, parent: string, x = 0, y = 0, z = 0): RigBone {
    const base = parent ? this.find(parent).world : ([0, 0, 0] as const),
      bone: RigBone = {
        name,
        parent: parent ? this.find(parent).i : -1,
        local: [x, y, z],
        world: [base[0] + x, base[1] + y, base[2] + z],
        i: this.bones.length,
      };
    this.named.set(name, bone);
    this.bones.push(bone);
    return bone;
  }

  /** Hang the parts on the bones and put them in the slot. Tint is the colour of the parts, shadow is the light of the dim when you do not press. Geometrics will be rewritten.*/
  add(
    slot: string,
    bone: string,
    geo: BufferGeometry,
    tint: readonly number[] = [1, 1, 1],
    shade = true,
  ) {
    bake(geo, this.find(bone), tint, shade);
    const parts = this.slots.get(slot) ?? [];
    if (parts.length === 0) this.slots.set(slot, parts);
    parts.push(geo);
    return this;
  }

  /** Combine into a geometry, a set of cells for each material. Only give which slots and in what order; not or all (in the first order).*/
  build(only?: readonly string[] | null): RigBuild {
    const slots = (only ?? [...this.slots.keys()]).filter((s) => this.slots.get(s)?.length),
      geometry =
        mergeGeometries(
          slots.map((s) => mergeSlot(this.slots.get(s)!)),
          true,
        ) ?? new BufferGeometry();
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return {
      geometry,
      slots,
      bones: this.bones,
      tris: (geometry.attributes['position']?.count ?? 0) / 3,
    };
  }
}

/** Options for attachRig: no projection, no projection, around the ball (excluded, Traded to the maximum action range of the model); extratra is another set of cosmobilized grids (scan cones).*/
export interface AttachOptions {
  castShadow?: boolean;
  receiveShadow?: boolean;
  radius?: number;
  center?: readonly number[];
  extra?: { def: RigBuild; radius?: number } | null;
}

export interface AttachedRig {
  group: Group;
  mesh: SkinnedMesh;
  bones: NamedBones;
  skeleton: Skeleton;
  extraMesh: SkinnedMesh | null;
}

const meshOf = (def: RigBuild, materials: Record<string, Material>) =>
  new SkinnedMesh(
    def.geometry,
    def.slots.map((slot) => {
      const material = materials[slot];
      if (!material) throw new Error(`rig: no material for slot ${slot}`);
      return material;
    }),
  );

/** Write about the ball and the box: the bones move, and geometrically they are removed when they move.*/
const holdBounds = (mesh: SkinnedMesh, center: Vector3, radius: number) => {
  mesh.boundingSphere = new Sphere(center.clone(), radius);
  mesh.boundingBox = new Box3().setFromCenterAndSize(
    center.clone(),
    new Vector3(2 * radius, 2 * radius, 2 * radius),
  );
};

/**
 * Turn the combined bone model into a dynamic grid: a Bone tree, a grid tied to the skeleton. This is Behavioural Life, which is the most important event in the world.
 * No projection, no recording, later drawings, folded in half-transparently.
 */
export const attachRig = (
  def: RigBuild,
  materials: Record<string, Material>,
  opts: AttachOptions = {},
): AttachedRig => {
  const {
      castShadow = true,
      receiveShadow = true,
      radius = 1.5,
      center = [0, 0.5, 0],
      extra = null,
    } = opts,
    middle = new Vector3(center[0] ?? 0, center[1] ?? 0, center[2] ?? 0),
    group = new Group(),
    mesh = meshOf(def, materials),
    bones = def.bones.map(({ name, local }) => {
      const bone = new Bone();
      bone.name = name;
      bone.position.set(...local);
      return bone;
    }),
    named: Record<string, Bone> = {};
  mesh.castShadow = castShadow;
  mesh.receiveShadow = receiveShadow;
  group.add(mesh);
  def.bones.forEach(({ parent }, i) => (parent < 0 ? mesh : bones[parent]!).add(bones[i]!));
  for (const bone of bones) named[bone.name] = bone;
  const more = extra ? meshOf(extra.def, materials) : null;
  if (more) {
    more.castShadow = false;
    more.receiveShadow = false;
    more.renderOrder = 5;
    group.add(more);
  }
  // Bones are tied to the world matrix of bones: first, the whole group is updated.
  group.updateMatrixWorld(true);
  const skeleton = new Skeleton(bones);
  mesh.bind(skeleton);
  holdBounds(mesh, middle, radius);
  if (more && extra) {
    more.bind(skeleton, mesh.bindMatrix);
    holdBounds(more, middle, extra.radius || radius);
  }
  return { group, mesh, bones: named as unknown as NamedBones, skeleton, extraMesh: more };
};

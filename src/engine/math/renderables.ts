import { Color, Matrix4, Vector2 } from './vector';
import { Box3, Sphere } from './bounding';
import { BufferAttribute, BufferGeometry, InstancedBufferAttribute } from './buffer-geometry';
import { Material, MeshBasicMaterial } from './materials';
import { Object3D } from './scene-graph';
import { DataTexture } from './textures';

export class Mesh extends Object3D {
  readonly isMesh = true;
  override type = 'Mesh';
  geometry: BufferGeometry;
  /** Broad so callers can treat single materials as ShaderMaterial-like. */
  material: any;
  morphTargetInfluences?: number[];
  morphTargetDictionary?: Record<string, number>;
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  constructor(
    geometry: BufferGeometry = new BufferGeometry(),
    material: Material | Material[] = new MeshBasicMaterial(),
  ) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
  updateMorphTargets(): void {}
  raycast(_raycaster: unknown, _intersects: unknown[]): void {}
  override copy(source: Object3D, recursive = true): this {
    super.copy(source, recursive);
    const mesh = source as Mesh;
    this.geometry = mesh.geometry;
    this.material = Array.isArray(mesh.material) ? mesh.material.slice() : mesh.material;
    return this;
  }
}

export class InstancedMesh extends Mesh {
  readonly isInstancedMesh = true;
  override type = 'InstancedMesh';
  count: number;
  instanceMatrix: InstancedBufferAttribute;
  instanceColor: InstancedBufferAttribute | null = null;
  morphTexture: DataTexture | null = null;
  override boundingBox: Box3 | null = null;
  override boundingSphere: Sphere | null = null;
  /** Instance matrices per three r180: 16 floats per instance, column-major, identity initially. */
  constructor(geometry: BufferGeometry, material: Material | Material[], count: number) {
    super(geometry, material);
    this.count = count;
    this.instanceMatrix = new InstancedBufferAttribute(new Float32Array(count * 16), 16);
    const identity = new Matrix4();
    for (let i = 0; i < count; i += 1) {
      this.setMatrixAt(i, identity);
    }
  }
  setMatrixAt(index: number, matrix: Matrix4): void {
    matrix.toArray(this.instanceMatrix.array as Float32Array, index * 16);
  }
  getMatrixAt(index: number, matrix: Matrix4): void {
    matrix.fromArray(this.instanceMatrix.array as ArrayLike<number>, index * 16);
  }
  /** Lazy instanceColor on first use (3 floats per instance, sized to instanceMatrix.count, default 1), like three. */
  setColorAt(index: number, color: Color): void {
    if (this.instanceColor === null) {
      this.instanceColor = new InstancedBufferAttribute(
        new Float32Array(this.instanceMatrix.count * 3).fill(1),
        3,
      );
    }
    const arr = this.instanceColor.array as Float32Array;
    arr[index * 3] = color.r;
    arr[index * 3 + 1] = color.g;
    arr[index * 3 + 2] = color.b;
  }
  getColorAt(index: number, color: Color): void {
    const arr = (this.instanceColor as InstancedBufferAttribute).array as ArrayLike<number>;
    color.setRGB(
      arr[index * 3] as number,
      arr[index * 3 + 1] as number,
      arr[index * 3 + 2] as number,
    );
  }
  /** Local AABB: union of geometry bbox transformed by each instance matrix, first count instances only. */
  computeBoundingBox(): void {
    const geometry = this.geometry;
    if (this.boundingBox === null) {
      this.boundingBox = new Box3();
    }
    if (geometry.boundingBox === null) {
      geometry.computeBoundingBox();
    }
    this.boundingBox.makeEmpty();
    const m = new Matrix4();
    const box = new Box3();
    for (let i = 0; i < this.count; i += 1) {
      this.getMatrixAt(i, m);
      box.copy(geometry.boundingBox as Box3).applyMatrix4(m);
      this.boundingBox.union(box);
    }
  }
  computeBoundingSphere(): void {
    const geometry = this.geometry;
    if (this.boundingSphere === null) {
      this.boundingSphere = new Sphere();
    }
    if (geometry.boundingSphere === null) {
      geometry.computeBoundingSphere();
    }
    this.boundingSphere.makeEmpty();
    const m = new Matrix4();
    const sphere = new Sphere();
    for (let i = 0; i < this.count; i += 1) {
      this.getMatrixAt(i, m);
      sphere.copy(geometry.boundingSphere as Sphere).applyMatrix4(m);
      this.boundingSphere.union(sphere);
    }
  }
  override copy(source: Object3D, recursive = true): this {
    super.copy(source, recursive);
    const mesh = source as InstancedMesh;
    this.instanceMatrix.copy(mesh.instanceMatrix);
    if (mesh.morphTexture !== null) this.morphTexture = mesh.morphTexture.clone();
    if (mesh.instanceColor !== null) this.instanceColor = mesh.instanceColor.clone();
    this.count = mesh.count;
    if (mesh.boundingBox !== null) this.boundingBox = mesh.boundingBox.clone();
    if (mesh.boundingSphere !== null) this.boundingSphere = mesh.boundingSphere.clone();
    return this;
  }
  /** Object3D.clone is shallow; instance buffers must not be shared—duplicate here. */
  override clone(recursive = true): this {
    const c = super.clone(recursive);
    c.instanceMatrix = this.instanceMatrix.clone();
    c.instanceColor = this.instanceColor === null ? null : this.instanceColor.clone();
    c.boundingBox = this.boundingBox === null ? null : this.boundingBox.clone();
    c.boundingSphere = this.boundingSphere === null ? null : this.boundingSphere.clone();
    return c;
  }
  dispose(): void {
    this.dispatchEvent({ type: 'dispose' });
    if (this.morphTexture !== null) {
      this.morphTexture.dispose();
      this.morphTexture = null;
    }
  }
}

/** Skinned mesh. bind / updateMatrixWorld maintain bindMatrixInverse like three r180 ('attached' follows matrixWorld, 'detached' uses bindMatrix inverse). */
export class SkinnedMesh extends Mesh {
  readonly isSkinnedMesh = true;
  override type = 'SkinnedMesh';
  bindMode = 'attached';
  bindMatrix = new Matrix4();
  bindMatrixInverse = new Matrix4();
  skeleton: Skeleton | null = null;
  /** Without bindMatrix: update world matrix, recompute inverses from current bone poses, use own matrixWorld as bindMatrix. */
  bind(skeleton: Skeleton, bindMatrix?: Matrix4): void {
    this.skeleton = skeleton;
    let m = bindMatrix;
    if (m === undefined) {
      this.updateMatrixWorld(true);
      skeleton.calculateInverses();
      m = this.matrixWorld;
    }
    this.bindMatrix.copy(m);
    this.bindMatrixInverse.copy(m).invert();
  }
  pose(): void {
    this.skeleton?.pose();
  }
  /** Normalize skin weights to sum 1; all-zero → (1,0,0,0). */
  normalizeSkinWeights(): void {
    const skinWeight = this.geometry.attributes['skinWeight'] as BufferAttribute;
    for (let i = 0; i < skinWeight.count; i += 1) {
      let x = skinWeight.getX(i);
      let y = skinWeight.getY(i);
      let z = skinWeight.getZ(i);
      let w = skinWeight.getW(i);
      const scale = 1.0 / (Math.abs(x) + Math.abs(y) + Math.abs(z) + Math.abs(w));
      if (scale !== Infinity) {
        x *= scale;
        y *= scale;
        z *= scale;
        w *= scale;
      } else {
        x = 1;
        y = 0;
        z = 0;
        w = 0;
      }
      skinWeight.setXYZW(i, x, y, z, w);
    }
  }
  override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    if (this.bindMode === 'attached') {
      this.bindMatrixInverse.copy(this.matrixWorld).invert();
    } else if (this.bindMode === 'detached') {
      this.bindMatrixInverse.copy(this.bindMatrix).invert();
    } else {
      console.warn('THREE.SkinnedMesh: Unrecognized bindMode: ' + this.bindMode);
    }
  }
  override copy(source: Object3D, recursive = true): this {
    super.copy(source, recursive);
    const mesh = source as SkinnedMesh;
    this.bindMode = mesh.bindMode;
    this.bindMatrix.copy(mesh.bindMatrix);
    this.bindMatrixInverse.copy(mesh.bindMatrixInverse);
    this.skeleton = mesh.skeleton;
    if (mesh.boundingBox !== null) this.boundingBox = mesh.boundingBox.clone();
    if (mesh.boundingSphere !== null) this.boundingSphere = mesh.boundingSphere.clone();
    return this;
  }
  /** Object3D.clone is shallow; bind matrices must not be shared. skeleton shared like three. */
  override clone(recursive = true): this {
    const c = super.clone(recursive);
    c.bindMatrix = this.bindMatrix.clone();
    c.bindMatrixInverse = this.bindMatrixInverse.clone();
    return c;
  }
}

export class Line extends Object3D {
  readonly isLine = true;
  override type = 'Line';
  geometry: BufferGeometry;
  material: Material | Material[];
  constructor(
    geometry: BufferGeometry = new BufferGeometry(),
    material: Material | Material[] = new Material(),
  ) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
  computeLineDistances(): this {
    return this;
  }
}

export class Points extends Object3D {
  readonly isPoints = true;
  override type = 'Points';
  geometry: BufferGeometry;
  material: Material | Material[];
  constructor(
    geometry: BufferGeometry = new BufferGeometry(),
    material: Material | Material[] = new Material(),
  ) {
    super();
    this.geometry = geometry;
    this.material = material;
  }
}

export class Sprite extends Object3D {
  readonly isSprite = true;
  override type = 'Sprite';
  geometry: BufferGeometry = new BufferGeometry();
  material: Material;
  center = new Vector2(0.5, 0.5);
  constructor(material: Material = new Material()) {
    super();
    this.material = material;
  }
}

export class Bone extends Object3D {
  readonly isBone = true;
  override type = 'Bone';
}

const _skelOffset = new Matrix4();
const _skelIdentity = new Matrix4();

export class Skeleton {
  uuid = Math.random().toString(36).slice(2);
  bones: Bone[] = [];
  boneInverses: Matrix4[] = [];
  boneMatrices: Float32Array;
  boneTexture: DataTexture | null = null;
  frame = -1;
  /** Like three r180: compute boneInverses from current matrixWorld if missing; mismatch → identity inverses. */
  constructor(bones: Bone[] = [], boneInverses: Matrix4[] = []) {
    this.bones = bones.slice(0);
    this.boneInverses = boneInverses;
    this.boneMatrices = new Float32Array(this.bones.length * 16);
    if (boneInverses.length === 0) {
      this.calculateInverses();
    } else if (this.bones.length !== boneInverses.length) {
      console.warn(
        'THREE.Skeleton: Number of inverse bone matrices does not match amount of bones.',
      );
      this.boneInverses = this.bones.map(() => new Matrix4());
    }
  }
  /** Binding pose from current bone matrixWorld: boneInverses[i] = inverse of bones[i].matrixWorld. Does not update world matrices first. */
  calculateInverses(): void {
    this.boneInverses.length = 0;
    for (const bone of this.bones) {
      const inverse = new Matrix4();
      if (bone) {
        inverse.copy(bone.matrixWorld).invert();
      }
      this.boneInverses.push(inverse);
    }
  }
  /** Return to bind pose: restore matrixWorld from boneInverses, then local TRS per bone. */
  pose(): void {
    for (let i = 0; i < this.bones.length; i += 1) {
      const bone = this.bones[i];
      if (bone) {
        bone.matrixWorld.copy(this.boneInverses[i] as Matrix4).invert();
      }
    }
    for (const bone of this.bones) {
      if (!bone) continue;
      if (bone.parent && (bone.parent as Bone).isBone) {
        bone.matrix.copy(bone.parent.matrixWorld).invert();
        bone.matrix.multiply(bone.matrixWorld);
      } else {
        bone.matrix.copy(bone.matrixWorld);
      }
      bone.matrix.decompose(bone.position, bone.quaternion, bone.scale);
    }
  }
  /** Write boneMatrices[i*16..] = bones[i].matrixWorld × boneInverses[i] (column-major). Uses current matrixWorld—call updateMatrixWorld first. */
  update(): void {
    for (let i = 0; i < this.bones.length; i += 1) {
      const bone = this.bones[i];
      _skelOffset.multiplyMatrices(
        bone ? bone.matrixWorld : _skelIdentity,
        this.boneInverses[i] as Matrix4,
      );
      _skelOffset.toArray(this.boneMatrices, i * 16);
    }
    if (this.boneTexture !== null) {
      this.boneTexture.needsUpdate = true;
    }
  }
  /** Like three: share bones and boneInverses arrays. */
  clone(): Skeleton {
    return new Skeleton(this.bones, this.boneInverses);
  }
  /** Expand boneMatrices into square RGBA float texture (side multiple of 4, 4 texels per bone); boneMatrices becomes texture data. */
  computeBoneTexture(): this {
    let size = Math.sqrt(this.bones.length * 4);
    size = Math.ceil(size / 4) * 4;
    size = Math.max(size, 4);
    const boneMatrices = new Float32Array(size * size * 4);
    boneMatrices.set(this.boneMatrices);
    const boneTexture = new DataTexture(boneMatrices, size, size, 1023, 1015);
    boneTexture.needsUpdate = true;
    this.boneMatrices = boneMatrices;
    this.boneTexture = boneTexture;
    return this;
  }
  getBoneByName(name: string): Bone | undefined {
    return this.bones.find((bone) => bone.name === name);
  }
  dispose(): void {
    if (this.boneTexture !== null) {
      this.boneTexture.dispose();
      this.boneTexture = null;
    }
  }
}

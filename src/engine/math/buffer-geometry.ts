import { Matrix4, Quaternion, Vector3 } from './vector';
import { Box3, Sphere } from './bounding';
import { Object3D } from './scene-graph';
import type { TypedArrayWritable } from './stub-types';

export class BufferAttribute {
  array: TypedArrayWritable;
  itemSize: number;
  count: number;
  normalized = false;
  needsUpdate = false;
  gpuType: any = 1015;
  usage = 35044;
  name = '';
  version = 0;

  constructor(array: ArrayLike<number> | TypedArrayWritable, itemSize: number, normalized = false) {
    this.array = array as TypedArrayWritable;
    this.itemSize = itemSize;
    this.count = Math.floor((array as ArrayLike<number>).length / itemSize);
    this.normalized = normalized;
  }

  getX(index: number): number {
    return (this.array as ArrayLike<number>)[index * this.itemSize] as number;
  }
  getY(index: number): number {
    return (this.array as ArrayLike<number>)[index * this.itemSize + 1] as number;
  }
  getZ(index: number): number {
    return (this.array as ArrayLike<number>)[index * this.itemSize + 2] as number;
  }
  getW(index: number): number {
    return (this.array as ArrayLike<number>)[index * this.itemSize + 3] as number;
  }
  setX(index: number, x: number): this {
    (this.array as number[])[index * this.itemSize] = x;
    return this;
  }
  setY(index: number, y: number): this {
    (this.array as number[])[index * this.itemSize + 1] = y;
    return this;
  }
  setZ(index: number, z: number): this {
    (this.array as number[])[index * this.itemSize + 2] = z;
    return this;
  }
  setW(index: number, w: number): this {
    (this.array as number[])[index * this.itemSize + 3] = w;
    return this;
  }
  setXY(index: number, x: number, y: number): this {
    const i = index * this.itemSize;
    (this.array as number[])[i] = x;
    (this.array as number[])[i + 1] = y;
    return this;
  }
  setXYZ(index: number, x: number, y: number, z: number): this {
    const i = index * this.itemSize;
    (this.array as number[])[i] = x;
    (this.array as number[])[i + 1] = y;
    (this.array as number[])[i + 2] = z;
    return this;
  }
  setXYZW(index: number, x: number, y: number, z: number, w: number): this {
    const i = index * this.itemSize;
    (this.array as number[])[i] = x;
    (this.array as number[])[i + 1] = y;
    (this.array as number[])[i + 2] = z;
    (this.array as number[])[i + 3] = w;
    return this;
  }
  getComponent(index: number, component: number): number {
    return (this.array as ArrayLike<number>)[index * this.itemSize + component] as number;
  }
  setComponent(index: number, component: number, value: number): this {
    (this.array as number[])[index * this.itemSize + component] = value;
    return this;
  }
  setUsage(usage: number): this {
    this.usage = usage;
    return this;
  }
  clone(): BufferAttribute {
    const arr = this.array as ArrayLike<number>;
    let copy: TypedArrayWritable;
    if (ArrayBuffer.isView(arr) && !(arr instanceof DataView)) {
      const Ctor = (arr as Float32Array).constructor as new (length: number) => Float32Array;
      copy = new Ctor(arr.length);
      (copy as Float32Array).set(arr as Float32Array);
    } else {
      copy = Array.from(arr);
    }
    const out = new BufferAttribute(copy, this.itemSize, this.normalized);
    out.usage = this.usage;
    out.gpuType = this.gpuType;
    return out;
  }
  copy(source: BufferAttribute): this {
    this.array = source.array;
    this.itemSize = source.itemSize;
    this.count = source.count;
    this.normalized = source.normalized;
    this.usage = source.usage;
    this.gpuType = source.gpuType;
    return this;
  }
  copyAt(index1: number, attribute: BufferAttribute, index2: number): this {
    for (let i = 0; i < this.itemSize; i += 1) {
      this.setComponent(index1, i, attribute.getComponent(index2, i));
    }
    return this;
  }
  set(value: ArrayLike<number>, offset = 0): this {
    const arr = this.array as { set?: (v: ArrayLike<number>, o?: number) => void };
    if (typeof arr.set === 'function') {
      arr.set(value, offset);
    }
    return this;
  }
  applyMatrix4(m: Matrix4): this {
    const v = new Vector3();
    for (let i = 0; i < this.count; i += 1) {
      v.fromBufferAttribute(this, i).applyMatrix4(m);
      this.setXYZ(i, v.x, v.y, v.z);
    }
    return this;
  }
  applyNormalMatrix(_m: unknown): this {
    return this;
  }
  transformDirection(m: Matrix4): this {
    const v = new Vector3();
    for (let i = 0; i < this.count; i += 1) {
      v.fromBufferAttribute(this, i).transformDirection(m);
      this.setXYZ(i, v.x, v.y, v.z);
    }
    return this;
  }
  clearUpdateRanges(): void {}
  addUpdateRange(_start: number, _count: number): void {}
}

export class InterleavedBuffer {
  array: TypedArrayWritable;
  stride: number;
  count: number;
  needsUpdate = false;
  usage = 35044;
  constructor(array: ArrayLike<number> | TypedArrayWritable, stride: number) {
    this.array = array as TypedArrayWritable;
    this.stride = stride;
    this.count = Math.floor((array as ArrayLike<number>).length / stride);
  }
  setUsage(usage: number): this {
    this.usage = usage;
    return this;
  }
}

export class InterleavedBufferAttribute extends BufferAttribute {
  readonly isInterleavedBufferAttribute = true;
  data: InterleavedBuffer;
  offset: number;
  constructor(
    arrayOrBuffer: ArrayLike<number> | TypedArrayWritable | InterleavedBuffer,
    itemSize: number,
    offset = 0,
    normalized = false,
  ) {
    const buffer =
      arrayOrBuffer instanceof InterleavedBuffer
        ? arrayOrBuffer
        : new InterleavedBuffer(arrayOrBuffer, itemSize);
    super(buffer.array, itemSize, normalized);
    this.data = buffer;
    this.offset = offset;
  }
}

export class Float32BufferAttribute extends BufferAttribute {
  constructor(
    array: ArrayLike<number> | number[] | Float32Array,
    itemSize: number,
    normalized = false,
  ) {
    super(
      array instanceof Float32Array ? array : new Float32Array(array as ArrayLike<number>),
      itemSize,
      normalized,
    );
  }
}

export class Uint16BufferAttribute extends BufferAttribute {
  constructor(array: ArrayLike<number> | number[], itemSize: number, normalized = false) {
    super(
      array instanceof Uint16Array ? array : new Uint16Array(array as ArrayLike<number>),
      itemSize,
      normalized,
    );
  }
}

export class Uint32BufferAttribute extends BufferAttribute {
  constructor(array: ArrayLike<number> | number[], itemSize: number, normalized = false) {
    super(
      array instanceof Uint32Array ? array : new Uint32Array(array as ArrayLike<number>),
      itemSize,
      normalized,
    );
  }
}

export class InstancedBufferAttribute extends BufferAttribute {
  readonly isInstancedBufferAttribute = true;
  meshPerAttribute = 1;
  constructor(
    array: ArrayLike<number> | TypedArrayWritable,
    itemSize: number,
    normalized = false,
    meshPerAttribute = 1,
  ) {
    super(array, itemSize, normalized);
    this.meshPerAttribute = meshPerAttribute;
  }
  /** Like three: copy array contents (base copy shares refs—cannot here or clones mutate the original). */
  override copy(source: BufferAttribute): this {
    super.copy(source);
    const arr = source.array as Float32Array;
    this.array = ArrayBuffer.isView(arr)
      ? new (arr.constructor as new (a: ArrayLike<number>) => Float32Array)(arr)
      : Array.from(arr as ArrayLike<number>);
    if (source instanceof InstancedBufferAttribute) {
      this.meshPerAttribute = source.meshPerAttribute;
    }
    return this;
  }
  override clone(): InstancedBufferAttribute {
    return new InstancedBufferAttribute([], this.itemSize).copy(this);
  }
}

/** Geometry. Transform, normals, bounds, clone semantics per three r180 BufferGeometry. */
export class BufferGeometry {
  attributes: Record<string, BufferAttribute | InterleavedBufferAttribute> = {};
  index: BufferAttribute | null = null;
  morphAttributes: Record<string, BufferAttribute[] | undefined> = {};
  morphTargetsRelative = false;
  groups: Array<{ start: number; count: number; materialIndex?: number }> = [];
  boundingBox: Box3 | null = null;
  boundingSphere: Sphere | null = null;
  uuid = Math.random().toString(36).slice(2);
  name = '';
  type = 'BufferGeometry';
  drawRange = { start: 0, count: Infinity };
  userData: Record<string, any> = {};

  setAttribute(name: string, attr: BufferAttribute | InterleavedBufferAttribute): this {
    this.attributes[name] = attr;
    return this;
  }
  getAttribute(name: string): BufferAttribute | InterleavedBufferAttribute | undefined {
    return this.attributes[name];
  }
  hasAttribute(name: string): boolean {
    return this.attributes[name] !== undefined;
  }
  deleteAttribute(name: string): this {
    delete this.attributes[name];
    return this;
  }
  setIndex(index: BufferAttribute | ArrayLike<number> | number[] | null | any): this {
    if (index === null) {
      this.index = null;
    } else if (Array.isArray(index)) {
      // three arrayNeedsUint32: Uint32 only if any index ≥ 65535
      let wide = false;
      for (const v of index as number[]) {
        if (v >= 65535) {
          wide = true;
          break;
        }
      }
      this.index = new BufferAttribute(wide ? new Uint32Array(index) : new Uint16Array(index), 1);
    } else {
      this.index = index;
    }
    return this;
  }
  getIndex(): BufferAttribute | null {
    return this.index;
  }
  addGroup(start: number, count: number, materialIndex = 0): void {
    this.groups.push({ start, count, materialIndex });
  }
  clearGroups(): void {
    this.groups.length = 0;
  }
  setDrawRange(start: number, count: number): void {
    this.drawRange.start = start;
    this.drawRange.count = count;
  }
  dispose(): void {}

  /** Accumulate face normals to vertices and normalize (indexed shares vertices for smooth normals). */
  computeVertexNormals(): void {
    const pos = this.attributes['position'];
    if (pos === undefined) {
      return;
    }
    let normal = this.attributes['normal'];
    if (normal === undefined) {
      normal = new BufferAttribute(new Float32Array(pos.count * 3), 3);
      this.setAttribute('normal', normal);
    } else {
      for (let i = 0; i < normal.count; i += 1) {
        normal.setXYZ(i, 0, 0, 0);
      }
    }
    const pA = new Vector3(),
      pB = new Vector3(),
      pC = new Vector3();
    const nA = new Vector3(),
      nB = new Vector3(),
      nC = new Vector3();
    const cb = new Vector3(),
      ab = new Vector3();
    const index = this.index;
    const triCount = index ? index.count : pos.count;
    for (let i = 0; i + 2 < triCount; i += 3) {
      const vA = index ? index.getX(i) : i;
      const vB = index ? index.getX(i + 1) : i + 1;
      const vC = index ? index.getX(i + 2) : i + 2;
      pA.fromBufferAttribute(pos, vA);
      pB.fromBufferAttribute(pos, vB);
      pC.fromBufferAttribute(pos, vC);
      cb.subVectors(pC, pB);
      ab.subVectors(pA, pB);
      cb.cross(ab);
      nA.fromBufferAttribute(normal, vA).add(cb);
      nB.fromBufferAttribute(normal, vB).add(cb);
      nC.fromBufferAttribute(normal, vC).add(cb);
      normal.setXYZ(vA, nA.x, nA.y, nA.z);
      normal.setXYZ(vB, nB.x, nB.y, nB.z);
      normal.setXYZ(vC, nC.x, nC.y, nC.z);
    }
    this.normalizeNormals();
    normal.needsUpdate = true;
  }
  normalizeNormals(): void {
    const normal = this.attributes['normal'];
    if (normal === undefined) {
      return;
    }
    const v = new Vector3();
    for (let i = 0; i < normal.count; i += 1) {
      v.fromBufferAttribute(normal, i).normalize();
      normal.setXYZ(i, v.x, v.y, v.z);
    }
  }
  computeBoundingBox(): void {
    if (this.boundingBox === null) {
      this.boundingBox = new Box3();
    }
    const pos = this.attributes['position'];
    if (pos === undefined) {
      this.boundingBox.makeEmpty();
      return;
    }
    this.boundingBox.setFromBufferAttribute(pos as BufferAttribute);
  }
  computeBoundingSphere(): void {
    if (this.boundingSphere === null) {
      this.boundingSphere = new Sphere();
    }
    const pos = this.attributes['position'];
    if (pos === undefined) {
      this.boundingSphere.makeEmpty();
      return;
    }
    const center = new Box3()
      .setFromBufferAttribute(pos as BufferAttribute)
      .getCenter(new Vector3());
    const v = new Vector3();
    let maxSq = 0;
    for (let i = 0; i < pos.count; i += 1) {
      maxSq = Math.max(maxSq, center.distanceToSquared(v.fromBufferAttribute(pos, i)));
    }
    this.boundingSphere.set(center, Math.sqrt(maxSq));
  }
  /** Transform position by m; normals by inverse-transpose of m, normalize; recompute bounds if present. */
  applyMatrix4(matrix: Matrix4): this {
    const pos = this.attributes['position'];
    const v = new Vector3();
    if (pos !== undefined) {
      for (let i = 0; i < pos.count; i += 1) {
        v.fromBufferAttribute(pos, i).applyMatrix4(matrix);
        pos.setXYZ(i, v.x, v.y, v.z);
      }
      pos.needsUpdate = true;
    }
    const normal = this.attributes['normal'];
    if (normal !== undefined) {
      const nm = new Matrix4().copy(matrix).setPosition(0, 0, 0).invert().transpose();
      for (let i = 0; i < normal.count; i += 1) {
        v.fromBufferAttribute(normal, i).transformDirection(nm);
        normal.setXYZ(i, v.x, v.y, v.z);
      }
      normal.needsUpdate = true;
    }
    if (this.boundingBox !== null) {
      this.computeBoundingBox();
    }
    if (this.boundingSphere !== null) {
      this.computeBoundingSphere();
    }
    return this;
  }
  applyQuaternion(q: Quaternion): this {
    return this.applyMatrix4(new Matrix4().makeRotationFromQuaternion(q));
  }
  rotateX(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationX(angle));
  }
  rotateY(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationY(angle));
  }
  rotateZ(angle: number): this {
    return this.applyMatrix4(new Matrix4().makeRotationZ(angle));
  }
  translate(x: number, y: number, z: number): this {
    return this.applyMatrix4(new Matrix4().makeTranslation(x, y, z));
  }
  scale(x: number, y: number, z: number): this {
    return this.applyMatrix4(new Matrix4().makeScale(x, y, z));
  }
  /** Aim geometry +Z at vector (three uses a temp Object3D). */
  lookAt(vector: Vector3): this {
    const obj = new Object3D();
    obj.lookAt(vector);
    obj.updateMatrix();
    return this.applyMatrix4(obj.matrix);
  }
  center(): this {
    this.computeBoundingBox();
    const offset = (this.boundingBox as Box3).getCenter(new Vector3()).negate();
    return this.translate(offset.x, offset.y, offset.z);
  }
  setFromPoints(points: ArrayLike<{ x: number; y: number; z?: number }>): this {
    const arr: number[] = [];
    for (let i = 0; i < points.length; i += 1) {
      const p = points[i] as { x: number; y: number; z?: number };
      arr.push(p.x, p.y, p.z ?? 0);
    }
    this.setAttribute('position', new BufferAttribute(new Float32Array(arr), 3));
    return this;
  }
  /** Expand indexed geo to non-indexed; return self if already non-indexed (three). */
  toNonIndexed(): BufferGeometry {
    const index = this.index;
    if (index === null) {
      return this;
    }
    const out = new BufferGeometry();
    for (const [name, attr] of Object.entries(this.attributes)) {
      const size = attr.itemSize;
      const src = attr.array as ArrayLike<number>;
      const Ctor = (src as Float32Array).constructor as new (n: number) => Float32Array;
      const dst = ArrayBuffer.isView(src)
        ? new Ctor(index.count * size)
        : new Float32Array(index.count * size);
      for (let i = 0; i < index.count; i += 1) {
        const from = index.getX(i) * size;
        for (let k = 0; k < size; k += 1) {
          dst[i * size + k] = src[from + k] as number;
        }
      }
      out.setAttribute(name, new BufferAttribute(dst, size, attr.normalized));
    }
    for (const g of this.groups) {
      out.addGroup(g.start, g.count, g.materialIndex);
    }
    return out;
  }
  /** Preserve subclass (three: new this.constructor().copy(this)); subclass copy carries parameters. */
  clone(): this {
    return new (this.constructor as new () => this)().copy(this);
  }
  /** Deep-copy attributes, index, groups, bounds (three convention). */
  copy(source: BufferGeometry): this {
    this.index = null;
    this.attributes = {};
    this.morphAttributes = {};
    this.groups = [];
    this.boundingBox = null;
    this.boundingSphere = null;
    this.name = source.name;
    this.type = source.type;
    if (source.index !== null) {
      this.setIndex(source.index.clone());
    }
    for (const [name, attr] of Object.entries(source.attributes)) {
      this.setAttribute(name, (attr as BufferAttribute).clone());
    }
    for (const [name, list] of Object.entries(source.morphAttributes)) {
      if (list) {
        this.morphAttributes[name] = list.map((a) => a.clone());
      }
    }
    this.morphTargetsRelative = source.morphTargetsRelative;
    for (const g of source.groups) {
      this.addGroup(g.start, g.count, g.materialIndex);
    }
    if (source.boundingBox !== null) {
      this.boundingBox = source.boundingBox.clone();
    }
    if (source.boundingSphere !== null) {
      this.boundingSphere = source.boundingSphere.clone();
    }
    this.drawRange.start = source.drawRange.start;
    this.drawRange.count = source.drawRange.count;
    this.userData = JSON.parse(JSON.stringify(source.userData));
    return this;
  }
}
export class InstancedBufferGeometry extends BufferGeometry {
  readonly isInstancedBufferGeometry = true;
  override type = 'InstancedBufferGeometry';
  instanceCount = Infinity;
}

import { Matrix4, Vector2, Vector3 } from './vector';
import type {
  BufferAttribute,
  BufferGeometry,
  InterleavedBufferAttribute,
} from './buffer-geometry';
import type { Sprite } from './renderables';
import type { Object3D } from './scene-graph';

export class Ray {
  origin = new Vector3();
  direction = new Vector3(0, 0, -1);
  constructor(origin?: Vector3, direction?: Vector3) {
    if (origin) this.origin.copy(origin);
    if (direction) this.direction.copy(direction);
  }
  set(origin: Vector3, direction: Vector3): this {
    this.origin.copy(origin);
    this.direction.copy(direction);
    return this;
  }
  copy(ray: Ray): this {
    return this.set(ray.origin, ray.direction);
  }
  clone(): Ray {
    return new Ray().copy(this);
  }
  at(t: number, target: Vector3): Vector3 {
    return target.copy(this.direction).multiplyScalar(t).add(this.origin);
  }
  lookAt(v: Vector3): this {
    this.direction.copy(v).sub(this.origin).normalize();
    return this;
  }
  recast(t: number): this {
    this.origin.copy(this.at(t, new Vector3()));
    return this;
  }
  intersectSphere(_sphere: Sphere, target: Vector3): Vector3 | null {
    return target;
  }
  intersectsSphere(_sphere: Sphere): boolean {
    return false;
  }
  intersectBox(_box: Box3, target: Vector3): Vector3 | null {
    return target;
  }
  intersectsBox(_box: Box3): boolean {
    return false;
  }
  intersectTriangle(
    _a: Vector3,
    _b: Vector3,
    _c: Vector3,
    _backfaceCulling: boolean,
    target: Vector3,
  ): Vector3 | null {
    return target;
  }
  applyMatrix4(_m: Matrix4): this {
    return this;
  }
}

export class Box2 {
  min = new Vector2(+Infinity, +Infinity);
  max = new Vector2(-Infinity, -Infinity);
  constructor(min?: Vector2, max?: Vector2) {
    if (min) this.min.copy(min);
    if (max) this.max.copy(max);
  }
  set(min: Vector2, max: Vector2): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }
  setFromPoints(points: ArrayLike<Vector2>): this {
    this.makeEmpty();
    for (let i = 0; i < points.length; i += 1) {
      this.expandByPoint(points[i]!);
    }
    return this;
  }
  setFromCenterAndSize(center: Vector2, size: Vector2): this {
    const half = size.clone().multiplyScalar(0.5);
    this.min.copy(center).sub(half);
    this.max.copy(center).add(half);
    return this;
  }
  clone(): Box2 {
    return new Box2().copy(this);
  }
  copy(box: Box2): this {
    this.min.copy(box.min);
    this.max.copy(box.max);
    return this;
  }
  makeEmpty(): this {
    this.min.set(+Infinity, +Infinity);
    this.max.set(-Infinity, -Infinity);
    return this;
  }
  isEmpty(): boolean {
    return this.max.x < this.min.x || this.max.y < this.min.y;
  }
  getCenter(target: Vector2): Vector2 {
    return this.isEmpty()
      ? target.set(0, 0)
      : target.set((this.min.x + this.max.x) / 2, (this.min.y + this.max.y) / 2);
  }
  getSize(target: Vector2): Vector2 {
    return this.isEmpty()
      ? target.set(0, 0)
      : target.set(this.max.x - this.min.x, this.max.y - this.min.y);
  }
  expandByPoint(point: Vector2): this {
    this.min.min(point);
    this.max.max(point);
    return this;
  }
  expandByVector(vector: Vector2): this {
    this.min.sub(vector);
    this.max.add(vector);
    return this;
  }
  expandByScalar(scalar: number): this {
    this.min.addScalar(-scalar);
    this.max.addScalar(scalar);
    return this;
  }
  containsPoint(point: Vector2): boolean {
    return (
      point.x >= this.min.x &&
      point.x <= this.max.x &&
      point.y >= this.min.y &&
      point.y <= this.max.y
    );
  }
  containsBox(box: Box2): boolean {
    return (
      this.min.x <= box.min.x &&
      box.max.x <= this.max.x &&
      this.min.y <= box.min.y &&
      box.max.y <= this.max.y
    );
  }
  intersectsBox(box: Box2): boolean {
    return !(
      box.max.x < this.min.x ||
      box.min.x > this.max.x ||
      box.max.y < this.min.y ||
      box.min.y > this.max.y
    );
  }
  clampPoint(point: Vector2, target: Vector2): Vector2 {
    return target.copy(point).clamp(this.min, this.max);
  }
  distanceToPoint(point: Vector2): number {
    return this.clampPoint(point, new Vector2()).distanceTo(point);
  }
  intersect(box: Box2): this {
    this.min.max(box.min);
    this.max.min(box.max);
    return this;
  }
  union(box: Box2): this {
    this.min.min(box.min);
    this.max.max(box.max);
    return this;
  }
  translate(offset: Vector2): this {
    this.min.add(offset);
    this.max.add(offset);
    return this;
  }
  equals(box: Box2): boolean {
    return box.min.equals(this.min) && box.max.equals(this.max);
  }
}

export class Box3 {
  min = new Vector3(+Infinity, +Infinity, +Infinity);
  max = new Vector3(-Infinity, -Infinity, -Infinity);
  constructor(min?: Vector3, max?: Vector3) {
    if (min) this.min.copy(min);
    if (max) this.max.copy(max);
  }
  set(min: Vector3, max: Vector3): this {
    this.min.copy(min);
    this.max.copy(max);
    return this;
  }
  setFromArray(array: ArrayLike<number>): this {
    this.makeEmpty();
    const v = new Vector3();
    for (let i = 0; i + 2 < array.length; i += 3) {
      this.expandByPoint(v.set(array[i] as number, array[i + 1] as number, array[i + 2] as number));
    }
    return this;
  }
  setFromBufferAttribute(attribute: BufferAttribute | InterleavedBufferAttribute): this {
    this.makeEmpty();
    const v = new Vector3();
    for (let i = 0; i < attribute.count; i += 1) {
      this.expandByPoint(v.fromBufferAttribute(attribute, i));
    }
    return this;
  }
  setFromPoints(points: ArrayLike<Vector3>): this {
    this.makeEmpty();
    for (let i = 0; i < points.length; i += 1) {
      this.expandByPoint(points[i]!);
    }
    return this;
  }
  setFromCenterAndSize(center: Vector3, size: Vector3): this {
    const half = size.clone().multiplyScalar(0.5);
    this.min.copy(center).sub(half);
    this.max.copy(center).add(half);
    return this;
  }
  setFromObject(object: Object3D, precise = false): this {
    this.makeEmpty();
    return this.expandByObject(object, precise);
  }
  clone(): Box3 {
    return new Box3().copy(this);
  }
  copy(box: Box3): this {
    this.min.copy(box.min);
    this.max.copy(box.max);
    return this;
  }
  makeEmpty(): this {
    this.min.set(+Infinity, +Infinity, +Infinity);
    this.max.set(-Infinity, -Infinity, -Infinity);
    return this;
  }
  isEmpty(): boolean {
    return this.max.x < this.min.x || this.max.y < this.min.y || this.max.z < this.min.z;
  }
  getCenter(target: Vector3): Vector3 {
    return this.isEmpty()
      ? target.set(0, 0, 0)
      : target.set(
          (this.min.x + this.max.x) / 2,
          (this.min.y + this.max.y) / 2,
          (this.min.z + this.max.z) / 2,
        );
  }
  getSize(target: Vector3): Vector3 {
    return this.isEmpty()
      ? target.set(0, 0, 0)
      : target.set(this.max.x - this.min.x, this.max.y - this.min.y, this.max.z - this.min.z);
  }
  expandByPoint(point: Vector3): this {
    this.min.min(point);
    this.max.max(point);
    return this;
  }
  expandByVector(vector: Vector3): this {
    this.min.sub(vector);
    this.max.add(vector);
    return this;
  }
  expandByScalar(scalar: number): this {
    this.min.addScalar(-scalar);
    this.max.addScalar(scalar);
    return this;
  }
  /** Expand by geometry bbox × matrixWorld (three non-precise path), recurse children. */
  expandByObject(object: Object3D, _precise?: boolean): this {
    object.updateWorldMatrix(false, false);
    const geometry = (object as { geometry?: BufferGeometry }).geometry;
    if (geometry !== undefined) {
      if (geometry.boundingBox === null) {
        geometry.computeBoundingBox();
      }
      const box = (geometry.boundingBox as Box3).clone().applyMatrix4(object.matrixWorld);
      this.union(box);
    }
    for (const c of object.children) {
      this.expandByObject(c, _precise);
    }
    return this;
  }
  containsPoint(point: Vector3): boolean {
    return (
      point.x >= this.min.x &&
      point.x <= this.max.x &&
      point.y >= this.min.y &&
      point.y <= this.max.y &&
      point.z >= this.min.z &&
      point.z <= this.max.z
    );
  }
  containsBox(box: Box3): boolean {
    return (
      this.min.x <= box.min.x &&
      box.max.x <= this.max.x &&
      this.min.y <= box.min.y &&
      box.max.y <= this.max.y &&
      this.min.z <= box.min.z &&
      box.max.z <= this.max.z
    );
  }
  intersectsBox(box: Box3): boolean {
    return !(
      box.max.x < this.min.x ||
      box.min.x > this.max.x ||
      box.max.y < this.min.y ||
      box.min.y > this.max.y ||
      box.max.z < this.min.z ||
      box.min.z > this.max.z
    );
  }
  intersectsSphere(_sphere: Sphere): boolean {
    return false;
  }
  intersectsPlane(_plane: Plane): boolean {
    return false;
  }
  intersectsTriangle(_triangle: unknown): boolean {
    return false;
  }
  clampPoint(point: Vector3, target: Vector3): Vector3 {
    return target.copy(point).clamp(this.min, this.max);
  }
  distanceToPoint(point: Vector3): number {
    return this.clampPoint(point, new Vector3()).distanceTo(point);
  }
  getBoundingSphere(target: Sphere): Sphere {
    this.getCenter(target.center);
    target.radius = this.getSize(new Vector3()).length() * 0.5;
    return target;
  }
  intersect(box: Box3): this {
    this.min.max(box.min);
    this.max.min(box.max);
    return this;
  }
  union(box: Box3): this {
    this.min.min(box.min);
    this.max.max(box.max);
    return this;
  }
  /** Transform eight corners and refit bounding box. */
  applyMatrix4(m: Matrix4): this {
    if (this.isEmpty()) {
      return this;
    }
    const { min, max } = this;
    const pts = [
      new Vector3(min.x, min.y, min.z),
      new Vector3(min.x, min.y, max.z),
      new Vector3(min.x, max.y, min.z),
      new Vector3(min.x, max.y, max.z),
      new Vector3(max.x, min.y, min.z),
      new Vector3(max.x, min.y, max.z),
      new Vector3(max.x, max.y, min.z),
      new Vector3(max.x, max.y, max.z),
    ].map((p) => p.applyMatrix4(m));
    return this.setFromPoints(pts);
  }
  translate(offset: Vector3): this {
    this.min.add(offset);
    this.max.add(offset);
    return this;
  }
  equals(box: Box3): boolean {
    return box.min.equals(this.min) && box.max.equals(this.max);
  }
}

export class Sphere {
  center = new Vector3();
  radius = -1;
  constructor(center?: Vector3, radius = -1) {
    if (center) this.center.copy(center);
    this.radius = radius;
  }
  set(center: Vector3, radius: number): this {
    this.center.copy(center);
    this.radius = radius;
    return this;
  }
  setFromPoints(points: ArrayLike<Vector3>, optionalCenter?: Vector3): this {
    const center = optionalCenter
      ? this.center.copy(optionalCenter)
      : new Box3().setFromPoints(points).getCenter(this.center);
    let maxSq = 0;
    for (let i = 0; i < points.length; i += 1) {
      maxSq = Math.max(maxSq, center.distanceToSquared(points[i] as Vector3));
    }
    this.radius = Math.sqrt(maxSq);
    return this;
  }
  clone(): Sphere {
    return new Sphere().copy(this);
  }
  copy(sphere: Sphere): this {
    this.center.copy(sphere.center);
    this.radius = sphere.radius;
    return this;
  }
  isEmpty(): boolean {
    return this.radius < 0;
  }
  makeEmpty(): this {
    this.center.set(0, 0, 0);
    this.radius = -1;
    return this;
  }
  containsPoint(point: Vector3): boolean {
    return point.distanceToSquared(this.center) <= this.radius * this.radius;
  }
  distanceToPoint(point: Vector3): number {
    return point.distanceTo(this.center) - this.radius;
  }
  intersectsSphere(sphere: Sphere): boolean {
    const radiusSum = this.radius + sphere.radius;
    return sphere.center.distanceToSquared(this.center) <= radiusSum * radiusSum;
  }
  intersectsBox(_box: Box3): boolean {
    return false;
  }
  intersectsPlane(_plane: Plane): boolean {
    return false;
  }
  clampPoint(point: Vector3, target: Vector3): Vector3 {
    return target.copy(point);
  }
  getBoundingBox(target: Box3): Box3 {
    if (this.isEmpty()) {
      target.makeEmpty();
      return target;
    }
    target.set(this.center, this.center);
    target.expandByScalar(this.radius);
    return target;
  }
  /** Transform center by m; radius × max axis scale of m. */
  applyMatrix4(m: Matrix4): this {
    const e = m.elements;
    const maxScaleSq = Math.max(
      e[0] * e[0] + e[1] * e[1] + e[2] * e[2],
      e[4] * e[4] + e[5] * e[5] + e[6] * e[6],
      e[8] * e[8] + e[9] * e[9] + e[10] * e[10],
    );
    this.center.applyMatrix4(m);
    this.radius *= Math.sqrt(maxScaleSq);
    return this;
  }
  translate(offset: Vector3): this {
    this.center.add(offset);
    return this;
  }
  /** Minimal expansion to contain point (three r180). */
  expandByPoint(point: Vector3): this {
    if (this.isEmpty()) {
      this.center.copy(point);
      this.radius = 0;
      return this;
    }
    const delta = new Vector3().subVectors(point, this.center);
    const lengthSq = delta.lengthSq();
    if (lengthSq > this.radius * this.radius) {
      const length = Math.sqrt(lengthSq);
      const half = (length - this.radius) * 0.5;
      this.center.addScaledVector(delta, half / length);
      this.radius += half;
    }
    return this;
  }
  union(sphere: Sphere): this {
    if (sphere.isEmpty()) {
      return this;
    }
    if (this.isEmpty()) {
      return this.copy(sphere);
    }
    if (this.center.equals(sphere.center)) {
      this.radius = Math.max(this.radius, sphere.radius);
      return this;
    }
    const dir = new Vector3()
      .subVectors(sphere.center, this.center)
      .normalize()
      .multiplyScalar(sphere.radius);
    this.expandByPoint(new Vector3().copy(sphere.center).add(dir));
    this.expandByPoint(new Vector3().copy(sphere.center).sub(dir));
    return this;
  }
  equals(sphere: Sphere): boolean {
    return sphere.center.equals(this.center) && sphere.radius === this.radius;
  }
}

export class Plane {
  normal = new Vector3(1, 0, 0);
  constant = 0;
  constructor(normal?: Vector3, constant = 0) {
    if (normal) this.normal.copy(normal);
    this.constant = constant;
  }
  set(normal: Vector3, constant: number): this {
    this.normal.copy(normal);
    this.constant = constant;
    return this;
  }
  setComponents(x: number, y: number, z: number, w: number): this {
    this.normal.set(x, y, z);
    this.constant = w;
    return this;
  }
  setFromNormalAndCoplanarPoint(normal: Vector3, point: Vector3): this {
    this.normal.copy(normal);
    this.constant = -point.dot(this.normal);
    return this;
  }
  setFromCoplanarPoints(a: Vector3, b: Vector3, c: Vector3): this {
    const normal = new Vector3().subVectors(c, b).cross(new Vector3().subVectors(a, b)).normalize();
    return this.setFromNormalAndCoplanarPoint(normal, a);
  }
  clone(): Plane {
    return new Plane().copy(this);
  }
  copy(plane: Plane): this {
    this.normal.copy(plane.normal);
    this.constant = plane.constant;
    return this;
  }
  normalize(): this {
    const inverseNormalLength = 1 / this.normal.length();
    this.normal.multiplyScalar(inverseNormalLength);
    this.constant *= inverseNormalLength;
    return this;
  }
  negate(): this {
    this.constant *= -1;
    this.normal.negate();
    return this;
  }
  distanceToPoint(point: Vector3): number {
    return this.normal.dot(point) + this.constant;
  }
  distanceToSphere(sphere: Sphere): number {
    return this.distanceToPoint(sphere.center) - sphere.radius;
  }
  projectPoint(point: Vector3, target: Vector3): Vector3 {
    return target.copy(this.normal).multiplyScalar(-this.distanceToPoint(point)).add(point);
  }
  intersectLine(_line: unknown, target: Vector3): Vector3 | null {
    return target;
  }
  intersectsLine(_line: unknown): boolean {
    return false;
  }
  intersectsBox(_box: Box3): boolean {
    return false;
  }
  intersectsSphere(_sphere: Sphere): boolean {
    return false;
  }
  coplanarPoint(target: Vector3): Vector3 {
    return target.copy(this.normal).multiplyScalar(-this.constant);
  }
  /** three Plane.applyMatrix4: coplanar point by m, normal by inverse-transpose of upper 3×3 of m. */
  applyMatrix4(m: Matrix4, _optionalNormalMatrix?: unknown): this {
    const referencePoint = this.coplanarPoint(new Vector3()).applyMatrix4(m);
    const e = m.elements;
    const a = (r: number, c: number): number => e[c * 4 + r] as number;
    const c00 = a(1, 1) * a(2, 2) - a(1, 2) * a(2, 1);
    const c01 = -(a(1, 0) * a(2, 2) - a(1, 2) * a(2, 0));
    const c02 = a(1, 0) * a(2, 1) - a(1, 1) * a(2, 0);
    const c10 = -(a(0, 1) * a(2, 2) - a(0, 2) * a(2, 1));
    const c11 = a(0, 0) * a(2, 2) - a(0, 2) * a(2, 0);
    const c12 = -(a(0, 0) * a(2, 1) - a(0, 1) * a(2, 0));
    const c20 = a(0, 1) * a(1, 2) - a(0, 2) * a(1, 1);
    const c21 = -(a(0, 0) * a(1, 2) - a(0, 2) * a(1, 0));
    const c22 = a(0, 0) * a(1, 1) - a(0, 1) * a(1, 0);
    // Inverse-transpose = cofactor matrix / det; sign of det only affects length, normalized below
    const n = this.normal;
    const x = c00 * n.x + c01 * n.y + c02 * n.z;
    const y = c10 * n.x + c11 * n.y + c12 * n.z;
    const z = c20 * n.x + c21 * n.y + c22 * n.z;
    const det = a(0, 0) * c00 + a(0, 1) * c01 + a(0, 2) * c02;
    this.normal
      .set(x, y, z)
      .multiplyScalar(det < 0 ? -1 : 1)
      .normalize();
    this.constant = -referencePoint.dot(this.normal);
    return this;
  }
  translate(offset: Vector3): this {
    this.constant -= offset.dot(this.normal);
    return this;
  }
  equals(plane: Plane): boolean {
    return plane.normal.equals(this.normal) && plane.constant === this.constant;
  }
}

export class Frustum {
  planes: Plane[] = [new Plane(), new Plane(), new Plane(), new Plane(), new Plane(), new Plane()];
  set(_p0: Plane, _p1: Plane, _p2: Plane, _p3: Plane, _p4: Plane, _p5: Plane): this {
    return this;
  }
  clone(): Frustum {
    return new Frustum().copy(this);
  }
  copy(_frustum: Frustum): this {
    return this;
  }
  setFromProjectionMatrix(_m: Matrix4, _coordinateSystem?: number): this {
    return this;
  }
  intersectsObject(_object: Object3D): boolean {
    return true;
  }
  intersectsSprite(_sprite: Sprite): boolean {
    return true;
  }
  intersectsSphere(_sphere: Sphere): boolean {
    return true;
  }
  intersectsBox(_box: Box3): boolean {
    return true;
  }
  containsPoint(_point: Vector3): boolean {
    return true;
  }
}

/**
 * Three-compatible math (no Three.js runtime).
 */

export class Vector2 {
  readonly isVector2 = true;
  x: number;
  y: number;
  width = 0;
  height = 0;
  constructor(x = 0, y = 0) {
    this.x = x;
    this.y = y;
  }
  set(x: number, y: number): this {
    this.x = x;
    this.y = y;
    return this;
  }
  setX(x: number): this {
    this.x = x;
    return this;
  }
  setY(y: number): this {
    this.y = y;
    return this;
  }
  setScalar(s: number): this {
    this.x = this.y = s;
    return this;
  }
  setComponent(index: number, value: number): this {
    if (index === 0) this.x = value;
    else if (index === 1) this.y = value;
    return this;
  }
  getComponent(index: number): number {
    if (index === 0) return this.x;
    return this.y;
  }
  copy(v: { x: number; y: number }): this {
    this.x = v.x;
    this.y = v.y;
    return this;
  }
  clone(): Vector2 {
    return new Vector2(this.x, this.y);
  }
  add(v: { x: number; y: number }): this {
    this.x += v.x;
    this.y += v.y;
    return this;
  }
  addScalar(s: number): this {
    this.x += s;
    this.y += s;
    return this;
  }
  addVectors(a: Vector2, b: Vector2): this {
    this.x = a.x + b.x;
    this.y = a.y + b.y;
    return this;
  }
  addScaledVector(v: Vector2, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    return this;
  }
  sub(v: { x: number; y: number }): this {
    this.x -= v.x;
    this.y -= v.y;
    return this;
  }
  subVectors(a: Vector2, b: Vector2): this {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    return this;
  }
  multiplyScalar(s: number): this {
    this.x *= s;
    this.y *= s;
    return this;
  }
  divideScalar(s: number): this {
    return this.multiplyScalar(1 / (s || 1));
  }
  length(): number {
    return Math.hypot(this.x, this.y);
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y;
  }
  normalize(): this {
    return this.divideScalar(this.length() || 1);
  }
  distanceTo(v: Vector2): number {
    return Math.hypot(this.x - v.x, this.y - v.y);
  }
  distanceToSquared(v: Vector2): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    return dx * dx + dy * dy;
  }
  dot(v: Vector2): number {
    return this.x * v.x + this.y * v.y;
  }
  lerp(v: Vector2, t: number): this {
    this.x += (v.x - this.x) * t;
    this.y += (v.y - this.y) * t;
    return this;
  }
  lerpVectors(a: Vector2, b: Vector2, t: number): this {
    this.x = a.x + (b.x - a.x) * t;
    this.y = a.y + (b.y - a.y) * t;
    return this;
  }
  fromArray(arr: ArrayLike<number>, offset = 0): this {
    this.x = arr[offset] ?? 0;
    this.y = arr[offset + 1] ?? 0;
    return this;
  }
  toArray(out: number[] = [], offset = 0): number[] {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    return out;
  }
  equals(v: Vector2): boolean {
    return this.x === v.x && this.y === v.y;
  }
  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    return this;
  }
  min(v: Vector2): this {
    this.x = Math.min(this.x, v.x);
    this.y = Math.min(this.y, v.y);
    return this;
  }
  max(v: Vector2): this {
    this.x = Math.max(this.x, v.x);
    this.y = Math.max(this.y, v.y);
    return this;
  }
  clamp(min: Vector2, max: Vector2): this {
    this.x = Math.min(max.x, Math.max(min.x, this.x));
    this.y = Math.min(max.y, Math.max(min.y, this.y));
    return this;
  }
}

export class Vector3 {
  readonly isVector3 = true;
  x: number;
  y: number;
  z: number;
  constructor(x = 0, y = 0, z = 0) {
    this.x = x;
    this.y = y;
    this.z = z;
  }
  set(x: number, y: number, z: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    return this;
  }
  setX(x: number): this {
    this.x = x;
    return this;
  }
  setY(y: number): this {
    this.y = y;
    return this;
  }
  setZ(z: number): this {
    this.z = z;
    return this;
  }
  setScalar(s: number): this {
    this.x = this.y = this.z = s;
    return this;
  }
  setComponent(index: number, value: number): this {
    if (index === 0) this.x = value;
    else if (index === 1) this.y = value;
    else if (index === 2) this.z = value;
    return this;
  }
  getComponent(index: number): number {
    if (index === 0) return this.x;
    if (index === 1) return this.y;
    return this.z;
  }
  copy(v: { x: number; y: number; z: number }): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    return this;
  }
  clone(): Vector3 {
    return new Vector3(this.x, this.y, this.z);
  }
  add(v: { x: number; y: number; z: number }): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    return this;
  }
  addScalar(s: number): this {
    this.x += s;
    this.y += s;
    this.z += s;
    return this;
  }
  addVectors(a: Vector3, b: Vector3): this {
    this.x = a.x + b.x;
    this.y = a.y + b.y;
    this.z = a.z + b.z;
    return this;
  }
  addScaledVector(v: { x: number; y: number; z: number }, s: number): this {
    this.x += v.x * s;
    this.y += v.y * s;
    this.z += v.z * s;
    return this;
  }
  sub(v: { x: number; y: number; z: number }): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    return this;
  }
  subVectors(a: Vector3, b: Vector3): this {
    this.x = a.x - b.x;
    this.y = a.y - b.y;
    this.z = a.z - b.z;
    return this;
  }
  multiply(v: Vector3): this {
    this.x *= v.x;
    this.y *= v.y;
    this.z *= v.z;
    return this;
  }
  multiplyScalar(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    return this;
  }
  divideScalar(s: number): this {
    return this.multiplyScalar(1 / (s || 1));
  }
  length(): number {
    return Math.hypot(this.x, this.y, this.z);
  }
  lengthSq(): number {
    return this.x * this.x + this.y * this.y + this.z * this.z;
  }
  normalize(): this {
    return this.divideScalar(this.length() || 1);
  }
  distanceTo(v: { x: number; y: number; z: number }): number {
    return Math.hypot(this.x - v.x, this.y - v.y, this.z - v.z);
  }
  distanceToSquared(v: { x: number; y: number; z: number }): number {
    const dx = this.x - v.x;
    const dy = this.y - v.y;
    const dz = this.z - v.z;
    return dx * dx + dy * dy + dz * dz;
  }
  dot(v: { x: number; y: number; z: number }): number {
    return this.x * v.x + this.y * v.y + this.z * v.z;
  }
  cross(v: Vector3): this {
    return this.crossVectors(this.clone(), v);
  }
  crossVectors(a: Vector3, b: Vector3): this {
    const ax = a.x;
    const ay = a.y;
    const az = a.z;
    this.x = ay * b.z - az * b.y;
    this.y = az * b.x - ax * b.z;
    this.z = ax * b.y - ay * b.x;
    return this;
  }
  lerp(v: Vector3, t: number): this {
    this.x += (v.x - this.x) * t;
    this.y += (v.y - this.y) * t;
    this.z += (v.z - this.z) * t;
    return this;
  }
  lerpVectors(a: Vector3, b: Vector3, t: number): this {
    this.x = a.x + (b.x - a.x) * t;
    this.y = a.y + (b.y - a.y) * t;
    this.z = a.z + (b.z - a.z) * t;
    return this;
  }
  setFromMatrixPosition(m: { elements: ArrayLike<number> }): this {
    this.x = m.elements[12] as number;
    this.y = m.elements[13] as number;
    this.z = m.elements[14] as number;
    return this;
  }
  setFromMatrixColumn(m: { elements: ArrayLike<number> }, index: number): this {
    return this.fromArray(m.elements as number[], index * 4);
  }
  setFromSphericalCoords(radius: number, phi: number, theta: number): this {
    const sinPhi = Math.sin(phi);
    this.x = radius * sinPhi * Math.sin(theta);
    this.y = radius * Math.cos(phi);
    this.z = radius * sinPhi * Math.cos(theta);
    return this;
  }
  applyQuaternion(q: { x: number; y: number; z: number; w: number }): this {
    const ix = q.w * this.x + q.y * this.z - q.z * this.y;
    const iy = q.w * this.y + q.z * this.x - q.x * this.z;
    const iz = q.w * this.z + q.x * this.y - q.y * this.x;
    const iw = -q.x * this.x - q.y * this.y - q.z * this.z;
    this.x = ix * q.w + iw * -q.x + iy * -q.z - iz * -q.y;
    this.y = iy * q.w + iw * -q.y + iz * -q.x - ix * -q.z;
    this.z = iz * q.w + iw * -q.z + ix * -q.y - iy * -q.x;
    return this;
  }
  applyMatrix4(m: { elements: ArrayLike<number> }): this {
    const e = m.elements;
    const x = this.x;
    const y = this.y;
    const z = this.z;
    const w =
      1 / ((e[3] as number) * x + (e[7] as number) * y + (e[11] as number) * z + (e[15] as number));
    this.x =
      ((e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z + (e[12] as number)) * w;
    this.y =
      ((e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z + (e[13] as number)) * w;
    this.z =
      ((e[2] as number) * x + (e[6] as number) * y + (e[10] as number) * z + (e[14] as number)) * w;
    return this;
  }
  applyAxisAngle(axis: Vector3, angle: number): this {
    return this.applyQuaternion(new Quaternion().setFromAxisAngle(axis, angle));
  }
  applyEuler(euler: Euler): this {
    return this.applyQuaternion(scratchQuaternion().setFromEuler(euler));
  }
  /** World → NDC. Camera needs updateMatrixWorld / updateProjectionMatrix first (three). */
  project(camera: { matrixWorldInverse: Matrix4; projectionMatrix: Matrix4 }): this {
    return this.applyMatrix4(camera.matrixWorldInverse).applyMatrix4(camera.projectionMatrix);
  }
  /** NDC → world position. */
  unproject(camera: { projectionMatrixInverse: Matrix4; matrixWorld: Matrix4 }): this {
    return this.applyMatrix4(camera.projectionMatrixInverse).applyMatrix4(camera.matrixWorld);
  }
  transformDirection(m: { elements: ArrayLike<number> }): this {
    const e = m.elements;
    const x = this.x;
    const y = this.y;
    const z = this.z;
    this.x = (e[0] as number) * x + (e[4] as number) * y + (e[8] as number) * z;
    this.y = (e[1] as number) * x + (e[5] as number) * y + (e[9] as number) * z;
    this.z = (e[2] as number) * x + (e[6] as number) * y + (e[10] as number) * z;
    return this.normalize();
  }
  fromArray(arr: ArrayLike<number>, offset = 0): this {
    this.x = arr[offset] ?? 0;
    this.y = arr[offset + 1] ?? 0;
    this.z = arr[offset + 2] ?? 0;
    return this;
  }
  toArray(out: number[] = [], offset = 0): number[] {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    out[offset + 2] = this.z;
    return out;
  }
  fromBufferAttribute(
    attr:
      | { getX: (i: number) => number; getY: (i: number) => number; getZ: (i: number) => number }
      | null
      | undefined,
    index: number,
  ): this {
    if (!attr) {
      return this.set(0, 0, 0);
    }
    this.x = attr.getX(index);
    this.y = attr.getY(index);
    this.z = attr.getZ(index);
    return this;
  }
  setFromUnitVectors(_vFrom: Vector3, vTo: Vector3): this {
    return this.copy(vTo);
  }
  equals(v: Vector3): boolean {
    return this.x === v.x && this.y === v.y && this.z === v.z;
  }
  negate(): this {
    this.x = -this.x;
    this.y = -this.y;
    this.z = -this.z;
    return this;
  }
  min(v: Vector3): this {
    this.x = Math.min(this.x, v.x);
    this.y = Math.min(this.y, v.y);
    this.z = Math.min(this.z, v.z);
    return this;
  }
  max(v: Vector3): this {
    this.x = Math.max(this.x, v.x);
    this.y = Math.max(this.y, v.y);
    this.z = Math.max(this.z, v.z);
    return this;
  }
  clamp(min: Vector3, max: Vector3): this {
    this.x = Math.min(max.x, Math.max(min.x, this.x));
    this.y = Math.min(max.y, Math.max(min.y, this.y));
    this.z = Math.min(max.z, Math.max(min.z, this.z));
    return this;
  }
  clampLength(min: number, max: number): this {
    const len = this.length();
    return this.divideScalar(len || 1).multiplyScalar(Math.min(max, Math.max(min, len)));
  }
}

export class Vector4 {
  x: number;
  y: number;
  z: number;
  w: number;
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
  }
  set(x: number, y: number, z: number, w: number): this {
    this.x = x;
    this.y = y;
    this.z = z;
    this.w = w;
    return this;
  }
  setScalar(s: number): this {
    this.x = this.y = this.z = this.w = s;
    return this;
  }
  copy(v: Vector4): this {
    this.x = v.x;
    this.y = v.y;
    this.z = v.z;
    this.w = v.w;
    return this;
  }
  clone(): Vector4 {
    return new Vector4(this.x, this.y, this.z, this.w);
  }
  fromArray(arr: ArrayLike<number>, offset = 0): this {
    this.x = arr[offset] ?? 0;
    this.y = arr[offset + 1] ?? 0;
    this.z = arr[offset + 2] ?? 0;
    this.w = arr[offset + 3] ?? 0;
    return this;
  }
  toArray(out: number[] = [], offset = 0): number[] {
    out[offset] = this.x;
    out[offset + 1] = this.y;
    out[offset + 2] = this.z;
    out[offset + 3] = this.w;
    return out;
  }
  multiplyScalar(s: number): this {
    this.x *= s;
    this.y *= s;
    this.z *= s;
    this.w *= s;
    return this;
  }
  add(v: Vector4): this {
    this.x += v.x;
    this.y += v.y;
    this.z += v.z;
    this.w += v.w;
    return this;
  }
  sub(v: Vector4): this {
    this.x -= v.x;
    this.y -= v.y;
    this.z -= v.z;
    this.w -= v.w;
    return this;
  }
  dot(v: Vector4): number {
    return this.x * v.x + this.y * v.y + this.z * v.z + this.w * v.w;
  }
  length(): number {
    return Math.hypot(this.x, this.y, this.z, this.w);
  }
  normalize(): this {
    const len = this.length() || 1;
    return this.multiplyScalar(1 / len);
  }
}

/** sRGB ↔ linear (same formulas as three r180 ColorManagement). */
const srgbToLinear = (c: number): number =>
  c < 0.04045 ? c * 0.0773993808 : Math.pow(c * 0.9478672986 + 0.0521327014, 2.4);
const linearToSrgb = (c: number): number =>
  c < 0.0031308 ? c * 12.92 : 1.055 * Math.pow(c, 0.41666) - 0.055;

/**
 * Color stores linear components (three r180 color-management on): hex / '#rrggbb' parsed as sRGB then linearized;
 * setRGB and three-arg ctor treat inputs as linear. Renderer lights in linear space.
 */
export class Color {
  r = 1;
  g = 1;
  b = 1;
  constructor(r?: number | string | Color, g?: number, b?: number) {
    if (g === undefined && b === undefined) {
      if (r !== undefined) {
        this.set(r);
      }
    } else {
      this.setRGB(r as number, g ?? 0, b ?? 0);
    }
  }
  set(value: number | string | Color): this {
    if (value instanceof Color) {
      return this.copy(value);
    }
    if (typeof value === 'number') {
      return this.setHex(value);
    }
    const m = /^#([0-9a-f]{6}|[0-9a-f]{3})$/i.exec(value.trim());
    if (m) {
      const h = m[1] as string;
      const full = h.length === 3 ? h.replace(/./g, (ch) => ch + ch) : h;
      return this.setHex(parseInt(full, 16));
    }
    return this;
  }
  setRGB(r: number, g: number, b: number): this {
    this.r = r;
    this.g = g;
    this.b = b;
    return this;
  }
  setHex(hex: number): this {
    const h = Math.floor(hex);
    this.r = srgbToLinear(((h >> 16) & 255) / 255);
    this.g = srgbToLinear(((h >> 8) & 255) / 255);
    this.b = srgbToLinear((h & 255) / 255);
    return this;
  }
  setScalar(s: number): this {
    this.r = this.g = this.b = s;
    return this;
  }
  copy(c: Color): this {
    this.r = c.r;
    this.g = c.g;
    this.b = c.b;
    return this;
  }
  clone(): Color {
    return new Color(this.r, this.g, this.b);
  }
  multiplyScalar(s: number): this {
    this.r *= s;
    this.g *= s;
    this.b *= s;
    return this;
  }
  lerp(c: Color, t: number): this {
    this.r += (c.r - this.r) * t;
    this.g += (c.g - this.g) * t;
    this.b += (c.b - this.b) * t;
    return this;
  }
  /** 0xRRGGBB after converting back to sRGB. */
  getHex(): number {
    const to8 = (c: number): number => Math.round(Math.min(1, Math.max(0, linearToSrgb(c))) * 255);
    return (to8(this.r) << 16) ^ (to8(this.g) << 8) ^ to8(this.b);
  }
  convertSRGBToLinear(): this {
    return this.setRGB(srgbToLinear(this.r), srgbToLinear(this.g), srgbToLinear(this.b));
  }
  convertLinearToSRGB(): this {
    return this.setRGB(linearToSrgb(this.r), linearToSrgb(this.g), linearToSrgb(this.b));
  }
}

export class Euler {
  private _x: number = 0;
  private _y: number = 0;
  private _z: number = 0;
  private _order: string = 'XYZ';
  private _onChangeCallback: () => void = () => undefined;
  get x(): number {
    return this._x;
  }
  set x(value: number) {
    this._x = value;
    this._onChangeCallback();
  }
  get y(): number {
    return this._y;
  }
  set y(value: number) {
    this._y = value;
    this._onChangeCallback();
  }
  get z(): number {
    return this._z;
  }
  set z(value: number) {
    this._z = value;
    this._onChangeCallback();
  }
  get order(): string {
    return this._order;
  }
  set order(value: string) {
    this._order = value;
    this._onChangeCallback();
  }
  /** onChange callback (three): Object3D keeps rotation and quaternion in sync. */
  _onChange(callback: () => void): this {
    this._onChangeCallback = callback;
    return this;
  }
  constructor(x = 0, y = 0, z = 0, order = 'XYZ') {
    this._x = x;
    this._y = y;
    this._z = z;
    this._order = order;
  }
  set(x: number, y: number, z: number, order?: string): this {
    this._x = x;
    this._y = y;
    this._z = z;
    if (order) {
      this._order = order;
    }
    this._onChangeCallback();
    return this;
  }
  copy(e: Euler): this {
    this._x = e.x;
    this._y = e.y;
    this._z = e.z;
    this._order = e.order;
    this._onChangeCallback();
    return this;
  }
  clone(): Euler {
    return new Euler(this.x, this.y, this.z, this.order);
  }
  setFromQuaternion(q: Quaternion, order?: string): this {
    return this.setFromRotationMatrix(scratchMatrix().makeRotationFromQuaternion(q), order);
  }
  /** Pure rotation from m (no scale in m). Same as three r180 Euler.setFromRotationMatrix. */
  setFromRotationMatrix(m: Matrix4, order: string = this.order): this {
    const te = m.elements;
    const m11 = te[0],
      m12 = te[4],
      m13 = te[8];
    const m21 = te[1],
      m22 = te[5],
      m23 = te[9];
    const m31 = te[2],
      m32 = te[6],
      m33 = te[10];
    const clamp = (v: number): number => Math.min(1, Math.max(-1, v));
    // three uses 0.9999999 for gimbal lock
    const LOCK = 0.9999999;
    switch (order) {
      case 'XYZ':
        this._y = Math.asin(clamp(m13));
        if (Math.abs(m13) < LOCK) {
          this._x = Math.atan2(-m23, m33);
          this._z = Math.atan2(-m12, m11);
        } else {
          this._x = Math.atan2(m32, m22);
          this._z = 0;
        }
        break;
      case 'YXZ':
        this._x = Math.asin(-clamp(m23));
        if (Math.abs(m23) < LOCK) {
          this._y = Math.atan2(m13, m33);
          this._z = Math.atan2(m21, m22);
        } else {
          this._y = Math.atan2(-m31, m11);
          this._z = 0;
        }
        break;
      case 'ZXY':
        this._x = Math.asin(clamp(m32));
        if (Math.abs(m32) < LOCK) {
          this._y = Math.atan2(-m31, m33);
          this._z = Math.atan2(-m12, m22);
        } else {
          this._y = 0;
          this._z = Math.atan2(m21, m11);
        }
        break;
      case 'ZYX':
        this._y = Math.asin(-clamp(m31));
        if (Math.abs(m31) < LOCK) {
          this._x = Math.atan2(m32, m33);
          this._z = Math.atan2(m21, m11);
        } else {
          this._x = 0;
          this._z = Math.atan2(-m12, m22);
        }
        break;
      case 'YZX':
        this._z = Math.asin(clamp(m21));
        if (Math.abs(m21) < LOCK) {
          this._x = Math.atan2(-m23, m22);
          this._y = Math.atan2(-m31, m11);
        } else {
          this._x = 0;
          this._y = Math.atan2(m13, m33);
        }
        break;
      case 'XZY':
        this._z = Math.asin(-clamp(m12));
        if (Math.abs(m12) < LOCK) {
          this._x = Math.atan2(m32, m22);
          this._y = Math.atan2(m13, m11);
        } else {
          this._x = Math.atan2(-m23, m33);
          this._y = 0;
        }
        break;
      default:
        break;
    }
    this._order = order;
    this._onChangeCallback();
    return this;
  }
  /** Same orientation, different Euler order (three semantics; old code only changed order field). */
  reorder(order: string): this {
    return this.setFromQuaternion(new Quaternion().setFromEuler(this), order);
  }
}

export class Quaternion {
  private _x: number = 0;
  private _y: number = 0;
  private _z: number = 0;
  private _w: number = 1;
  private _onChangeCallback: () => void = () => undefined;
  constructor(x = 0, y = 0, z = 0, w = 1) {
    this._x = x;
    this._y = y;
    this._z = z;
    this._w = w;
  }
  get x(): number {
    return this._x;
  }
  set x(value: number) {
    this._x = value;
    this._onChangeCallback();
  }
  get y(): number {
    return this._y;
  }
  set y(value: number) {
    this._y = value;
    this._onChangeCallback();
  }
  get z(): number {
    return this._z;
  }
  set z(value: number) {
    this._z = value;
    this._onChangeCallback();
  }
  get w(): number {
    return this._w;
  }
  set w(value: number) {
    this._w = value;
    this._onChangeCallback();
  }
  /** onChange callback (three): Object3D keeps rotation and quaternion in sync. */
  _onChange(callback: () => void): this {
    this._onChangeCallback = callback;
    return this;
  }
  set(x: number, y: number, z: number, w: number): this {
    this._x = x;
    this._y = y;
    this._z = z;
    this._w = w;
    this._onChangeCallback();
    return this;
  }
  copy(q: Quaternion): this {
    this._x = q.x;
    this._y = q.y;
    this._z = q.z;
    this._w = q.w;
    this._onChangeCallback();
    return this;
  }
  clone(): Quaternion {
    return new Quaternion().copy(this);
  }
  /** Same as three r180 Quaternion.setFromEuler. */
  setFromEuler(e: Euler): this {
    const c1 = Math.cos(e.x / 2),
      c2 = Math.cos(e.y / 2),
      c3 = Math.cos(e.z / 2);
    const s1 = Math.sin(e.x / 2),
      s2 = Math.sin(e.y / 2),
      s3 = Math.sin(e.z / 2);
    switch (e.order) {
      case 'XYZ':
        this._x = s1 * c2 * c3 + c1 * s2 * s3;
        this._y = c1 * s2 * c3 - s1 * c2 * s3;
        this._z = c1 * c2 * s3 + s1 * s2 * c3;
        this._w = c1 * c2 * c3 - s1 * s2 * s3;
        break;
      case 'YXZ':
        this._x = s1 * c2 * c3 + c1 * s2 * s3;
        this._y = c1 * s2 * c3 - s1 * c2 * s3;
        this._z = c1 * c2 * s3 - s1 * s2 * c3;
        this._w = c1 * c2 * c3 + s1 * s2 * s3;
        break;
      case 'ZXY':
        this._x = s1 * c2 * c3 - c1 * s2 * s3;
        this._y = c1 * s2 * c3 + s1 * c2 * s3;
        this._z = c1 * c2 * s3 + s1 * s2 * c3;
        this._w = c1 * c2 * c3 - s1 * s2 * s3;
        break;
      case 'ZYX':
        this._x = s1 * c2 * c3 - c1 * s2 * s3;
        this._y = c1 * s2 * c3 + s1 * c2 * s3;
        this._z = c1 * c2 * s3 - s1 * s2 * c3;
        this._w = c1 * c2 * c3 + s1 * s2 * s3;
        break;
      case 'YZX':
        this._x = s1 * c2 * c3 + c1 * s2 * s3;
        this._y = c1 * s2 * c3 + s1 * c2 * s3;
        this._z = c1 * c2 * s3 - s1 * s2 * c3;
        this._w = c1 * c2 * c3 - s1 * s2 * s3;
        break;
      case 'XZY':
        this._x = s1 * c2 * c3 - c1 * s2 * s3;
        this._y = c1 * s2 * c3 - s1 * c2 * s3;
        this._z = c1 * c2 * s3 + s1 * s2 * c3;
        this._w = c1 * c2 * c3 + s1 * s2 * s3;
        break;
      default:
        break;
    }
    this._onChangeCallback();
    return this;
  }
  setFromAxisAngle(axis: Vector3, angle: number): this {
    const half = angle / 2;
    const s = Math.sin(half);
    this._x = axis.x * s;
    this._y = axis.y * s;
    this._z = axis.z * s;
    this._w = Math.cos(half);
    this._onChangeCallback();
    return this;
  }
  /** Upper 3×3 of m must be pure rotation. Same as three r180. */
  setFromRotationMatrix(m: Matrix4): this {
    const te = m.elements;
    const m11 = te[0],
      m12 = te[4],
      m13 = te[8];
    const m21 = te[1],
      m22 = te[5],
      m23 = te[9];
    const m31 = te[2],
      m32 = te[6],
      m33 = te[10];
    const trace = m11 + m22 + m33;
    if (trace > 0) {
      const s = 0.5 / Math.sqrt(trace + 1.0);
      this._w = 0.25 / s;
      this._x = (m32 - m23) * s;
      this._y = (m13 - m31) * s;
      this._z = (m21 - m12) * s;
    } else if (m11 > m22 && m11 > m33) {
      const s = 2.0 * Math.sqrt(1.0 + m11 - m22 - m33);
      this._w = (m32 - m23) / s;
      this._x = 0.25 * s;
      this._y = (m12 + m21) / s;
      this._z = (m13 + m31) / s;
    } else if (m22 > m33) {
      const s = 2.0 * Math.sqrt(1.0 + m22 - m11 - m33);
      this._w = (m13 - m31) / s;
      this._x = (m12 + m21) / s;
      this._y = 0.25 * s;
      this._z = (m23 + m32) / s;
    } else {
      const s = 2.0 * Math.sqrt(1.0 + m33 - m11 - m22);
      this._w = (m21 - m12) / s;
      this._x = (m13 + m31) / s;
      this._y = (m23 + m32) / s;
      this._z = 0.25 * s;
    }
    this._onChangeCallback();
    return this;
  }
  /** Shortest rotation from unit from to unit to; 180° about any perpendicular axis if opposite. Same as three r180. */
  setFromUnitVectors(from: Vector3, to: Vector3): this {
    let r = from.dot(to) + 1;
    if (r < Number.EPSILON) {
      r = 0;
      if (Math.abs(from.x) > Math.abs(from.z)) {
        this._x = -from.y;
        this._y = from.x;
        this._z = 0;
      } else {
        this._x = 0;
        this._y = -from.z;
        this._z = from.y;
      }
    } else {
      this._x = from.y * to.z - from.z * to.y;
      this._y = from.z * to.x - from.x * to.z;
      this._z = from.x * to.y - from.y * to.x;
    }
    this._w = r;
    return this.normalize();
  }
  identity(): this {
    this._x = this._y = this._z = 0;
    this._w = 1;
    this._onChangeCallback();
    return this;
  }
  invert(): this {
    this._x = -this.x;
    this._y = -this.y;
    this._z = -this.z;
    this._onChangeCallback();
    return this;
  }
  normalize(): this {
    const l = Math.hypot(this.x, this.y, this.z, this.w);
    if (l === 0) {
      return this.set(0, 0, 0, 1);
    }
    return this.set(this.x / l, this.y / l, this.z / l, this.w / l);
  }
  multiply(q: Quaternion): this {
    return this.multiplyQuaternions(this, q);
  }
  premultiply(q: Quaternion): this {
    return this.multiplyQuaternions(q, this);
  }
  dot(q: Quaternion): number {
    return this.x * q.x + this.y * q.y + this.z * q.z + this.w * q.w;
  }
  multiplyQuaternions(a: Quaternion, b: Quaternion): this {
    const qax = a.x;
    const qay = a.y;
    const qaz = a.z;
    const qaw = a.w;
    const qbx = b.x;
    const qby = b.y;
    const qbz = b.z;
    const qbw = b.w;
    this._x = qax * qbw + qaw * qbx + qay * qbz - qaz * qby;
    this._y = qay * qbw + qaw * qby + qaz * qbx - qax * qbz;
    this._z = qaz * qbw + qaw * qbz + qax * qby - qay * qbx;
    this._w = qaw * qbw - qax * qbx - qay * qby - qaz * qbz;
    this._onChangeCallback();
    return this;
  }
  /** Spherical interp along shortest arc. Same as three r180 Quaternion.slerp. */
  slerp(qb: Quaternion, t: number): this {
    if (t === 0) {
      this._onChangeCallback();
      return this;
    }
    if (t === 1) {
      return this.copy(qb);
    }
    const x = this.x,
      y = this.y,
      z = this.z,
      w = this.w;
    let cosHalfTheta = w * qb.w + x * qb.x + y * qb.y + z * qb.z;
    if (cosHalfTheta < 0) {
      this.set(-qb.x, -qb.y, -qb.z, -qb.w);
      cosHalfTheta = -cosHalfTheta;
    } else {
      this.copy(qb);
    }
    if (cosHalfTheta >= 1.0) {
      return this.set(x, y, z, w);
    }
    const sqrSinHalfTheta = 1.0 - cosHalfTheta * cosHalfTheta;
    if (sqrSinHalfTheta <= Number.EPSILON) {
      const s = 1 - t;
      return this.set(
        s * x + t * this.x,
        s * y + t * this.y,
        s * z + t * this.z,
        s * w + t * this.w,
      ).normalize();
    }
    const sinHalfTheta = Math.sqrt(sqrSinHalfTheta);
    const halfTheta = Math.atan2(sinHalfTheta, cosHalfTheta);
    const ratioA = Math.sin((1 - t) * halfTheta) / sinHalfTheta;
    const ratioB = Math.sin(t * halfTheta) / sinHalfTheta;
    return this.set(
      x * ratioA + this.x * ratioB,
      y * ratioA + this.y * ratioB,
      z * ratioA + this.z * ratioB,
      w * ratioA + this.w * ratioB,
    );
  }
  slerpQuaternions(qa: Quaternion, qb: Quaternion, t: number): this {
    return this.copy(qa).slerp(qb, t);
  }
  fromArray(arr: ArrayLike<number>, offset = 0): this {
    this._x = arr[offset] ?? 0;
    this._y = arr[offset + 1] ?? 0;
    this._z = arr[offset + 2] ?? 0;
    this._w = arr[offset + 3] ?? 1;
    this._onChangeCallback();
    return this;
  }
}

export class Matrix4 {
  /** `any` avoids noUncheckedIndexedAccess noise on indexed `.elements[i]` reads. */
  elements: any = new Float32Array(16);
  constructor() {
    this.identity();
  }
  identity(): this {
    this.elements.fill(0);
    this.elements[0] = this.elements[5] = this.elements[10] = this.elements[15] = 1;
    return this;
  }
  copy(m: Matrix4): this {
    this.elements.set(m.elements);
    return this;
  }
  clone(): Matrix4 {
    return new Matrix4().copy(this);
  }
  set(
    n11: number,
    n12: number,
    n13: number,
    n14: number,
    n21: number,
    n22: number,
    n23: number,
    n24: number,
    n31: number,
    n32: number,
    n33: number,
    n34: number,
    n41: number,
    n42: number,
    n43: number,
    n44: number,
  ): this {
    const e = this.elements;
    e[0] = n11;
    e[4] = n12;
    e[8] = n13;
    e[12] = n14;
    e[1] = n21;
    e[5] = n22;
    e[9] = n23;
    e[13] = n24;
    e[2] = n31;
    e[6] = n32;
    e[10] = n33;
    e[14] = n34;
    e[3] = n41;
    e[7] = n42;
    e[11] = n43;
    e[15] = n44;
    return this;
  }
  makeRotationFromEuler(euler: Euler): this {
    return this.makeRotationFromQuaternion(new Quaternion().setFromEuler(euler));
  }
  makeRotationFromQuaternion(q: Quaternion): this {
    return this.compose(new Vector3(0, 0, 0), q, new Vector3(1, 1, 1));
  }
  determinant(): number {
    const te = this.elements;
    const n11 = te[0],
      n12 = te[4],
      n13 = te[8],
      n14 = te[12];
    const n21 = te[1],
      n22 = te[5],
      n23 = te[9],
      n24 = te[13];
    const n31 = te[2],
      n32 = te[6],
      n33 = te[10],
      n34 = te[14];
    const n41 = te[3],
      n42 = te[7],
      n43 = te[11],
      n44 = te[15];
    return (
      n41 *
        (+n14 * n23 * n32 -
          n13 * n24 * n32 -
          n14 * n22 * n33 +
          n12 * n24 * n33 +
          n13 * n22 * n34 -
          n12 * n23 * n34) +
      n42 *
        (+n11 * n23 * n34 -
          n11 * n24 * n33 +
          n14 * n21 * n33 -
          n13 * n21 * n34 +
          n13 * n24 * n31 -
          n14 * n23 * n31) +
      n43 *
        (+n11 * n24 * n32 -
          n11 * n22 * n34 -
          n14 * n21 * n32 +
          n12 * n21 * n34 +
          n14 * n22 * n31 -
          n12 * n24 * n31) +
      n44 *
        (-n13 * n22 * n31 -
          n11 * n23 * n32 +
          n11 * n22 * n33 +
          n13 * n21 * n32 -
          n12 * n21 * n33 +
          n12 * n23 * n31)
    );
  }
  /** Non-invertible → zero matrix (three). Same as three r180 Matrix4.invert. */
  invert(): this {
    const te = this.elements;
    const n11 = te[0],
      n21 = te[1],
      n31 = te[2],
      n41 = te[3];
    const n12 = te[4],
      n22 = te[5],
      n32 = te[6],
      n42 = te[7];
    const n13 = te[8],
      n23 = te[9],
      n33 = te[10],
      n43 = te[11];
    const n14 = te[12],
      n24 = te[13],
      n34 = te[14],
      n44 = te[15];
    const t11 =
      n23 * n34 * n42 -
      n24 * n33 * n42 +
      n24 * n32 * n43 -
      n22 * n34 * n43 -
      n23 * n32 * n44 +
      n22 * n33 * n44;
    const t12 =
      n14 * n33 * n42 -
      n13 * n34 * n42 -
      n14 * n32 * n43 +
      n12 * n34 * n43 +
      n13 * n32 * n44 -
      n12 * n33 * n44;
    const t13 =
      n13 * n24 * n42 -
      n14 * n23 * n42 +
      n14 * n22 * n43 -
      n12 * n24 * n43 -
      n13 * n22 * n44 +
      n12 * n23 * n44;
    const t14 =
      n14 * n23 * n32 -
      n13 * n24 * n32 -
      n14 * n22 * n33 +
      n12 * n24 * n33 +
      n13 * n22 * n34 -
      n12 * n23 * n34;
    const det = n11 * t11 + n21 * t12 + n31 * t13 + n41 * t14;
    if (det === 0) {
      this.elements.fill(0);
      return this;
    }
    const d = 1 / det;
    te[0] = t11 * d;
    te[1] =
      (n24 * n33 * n41 -
        n23 * n34 * n41 -
        n24 * n31 * n43 +
        n21 * n34 * n43 +
        n23 * n31 * n44 -
        n21 * n33 * n44) *
      d;
    te[2] =
      (n22 * n34 * n41 -
        n24 * n32 * n41 +
        n24 * n31 * n42 -
        n21 * n34 * n42 -
        n22 * n31 * n44 +
        n21 * n32 * n44) *
      d;
    te[3] =
      (n23 * n32 * n41 -
        n22 * n33 * n41 -
        n23 * n31 * n42 +
        n21 * n33 * n42 +
        n22 * n31 * n43 -
        n21 * n32 * n43) *
      d;
    te[4] = t12 * d;
    te[5] =
      (n13 * n34 * n41 -
        n14 * n33 * n41 +
        n14 * n31 * n43 -
        n11 * n34 * n43 -
        n13 * n31 * n44 +
        n11 * n33 * n44) *
      d;
    te[6] =
      (n14 * n32 * n41 -
        n12 * n34 * n41 -
        n14 * n31 * n42 +
        n11 * n34 * n42 +
        n12 * n31 * n44 -
        n11 * n32 * n44) *
      d;
    te[7] =
      (n12 * n33 * n41 -
        n13 * n32 * n41 +
        n13 * n31 * n42 -
        n11 * n33 * n42 -
        n12 * n31 * n43 +
        n11 * n32 * n43) *
      d;
    te[8] = t13 * d;
    te[9] =
      (n14 * n23 * n41 -
        n13 * n24 * n41 -
        n14 * n21 * n43 +
        n11 * n24 * n43 +
        n13 * n21 * n44 -
        n11 * n23 * n44) *
      d;
    te[10] =
      (n12 * n24 * n41 -
        n14 * n22 * n41 +
        n14 * n21 * n42 -
        n11 * n24 * n42 -
        n12 * n21 * n44 +
        n11 * n22 * n44) *
      d;
    te[11] =
      (n13 * n22 * n41 -
        n12 * n23 * n41 -
        n13 * n21 * n42 +
        n11 * n23 * n42 +
        n12 * n21 * n43 -
        n11 * n22 * n43) *
      d;
    te[12] = t14 * d;
    te[13] =
      (n13 * n24 * n31 -
        n14 * n23 * n31 +
        n14 * n21 * n33 -
        n11 * n24 * n33 -
        n13 * n21 * n34 +
        n11 * n23 * n34) *
      d;
    te[14] =
      (n14 * n22 * n31 -
        n12 * n24 * n31 -
        n14 * n21 * n32 +
        n11 * n24 * n32 +
        n12 * n21 * n34 -
        n11 * n22 * n34) *
      d;
    te[15] =
      (n12 * n23 * n31 -
        n13 * n22 * n31 +
        n13 * n21 * n32 -
        n11 * n23 * n32 -
        n12 * n21 * n33 +
        n11 * n22 * n33) *
      d;
    return this;
  }
  transpose(): this {
    const te = this.elements;
    const swap = (a: number, b: number): void => {
      const t = te[a];
      te[a] = te[b];
      te[b] = t;
    };
    swap(1, 4);
    swap(2, 8);
    swap(6, 9);
    swap(3, 12);
    swap(7, 13);
    swap(11, 14);
    return this;
  }
  multiply(m: Matrix4): this {
    return this.multiplyMatrices(this, m);
  }
  premultiply(m: Matrix4): this {
    return this.multiplyMatrices(m, this);
  }
  /** this = a × b (column-major). Read a,b fully before write; safe if a or b is this. */
  multiplyMatrices(a: Matrix4, b: Matrix4): this {
    const ae = a.elements,
      be = b.elements,
      te = this.elements;
    const a11 = ae[0],
      a12 = ae[4],
      a13 = ae[8],
      a14 = ae[12];
    const a21 = ae[1],
      a22 = ae[5],
      a23 = ae[9],
      a24 = ae[13];
    const a31 = ae[2],
      a32 = ae[6],
      a33 = ae[10],
      a34 = ae[14];
    const a41 = ae[3],
      a42 = ae[7],
      a43 = ae[11],
      a44 = ae[15];
    const b11 = be[0],
      b12 = be[4],
      b13 = be[8],
      b14 = be[12];
    const b21 = be[1],
      b22 = be[5],
      b23 = be[9],
      b24 = be[13];
    const b31 = be[2],
      b32 = be[6],
      b33 = be[10],
      b34 = be[14];
    const b41 = be[3],
      b42 = be[7],
      b43 = be[11],
      b44 = be[15];
    te[0] = a11 * b11 + a12 * b21 + a13 * b31 + a14 * b41;
    te[4] = a11 * b12 + a12 * b22 + a13 * b32 + a14 * b42;
    te[8] = a11 * b13 + a12 * b23 + a13 * b33 + a14 * b43;
    te[12] = a11 * b14 + a12 * b24 + a13 * b34 + a14 * b44;
    te[1] = a21 * b11 + a22 * b21 + a23 * b31 + a24 * b41;
    te[5] = a21 * b12 + a22 * b22 + a23 * b32 + a24 * b42;
    te[9] = a21 * b13 + a22 * b23 + a23 * b33 + a24 * b43;
    te[13] = a21 * b14 + a22 * b24 + a23 * b34 + a24 * b44;
    te[2] = a31 * b11 + a32 * b21 + a33 * b31 + a34 * b41;
    te[6] = a31 * b12 + a32 * b22 + a33 * b32 + a34 * b42;
    te[10] = a31 * b13 + a32 * b23 + a33 * b33 + a34 * b43;
    te[14] = a31 * b14 + a32 * b24 + a33 * b34 + a34 * b44;
    te[3] = a41 * b11 + a42 * b21 + a43 * b31 + a44 * b41;
    te[7] = a41 * b12 + a42 * b22 + a43 * b32 + a44 * b42;
    te[11] = a41 * b13 + a42 * b23 + a43 * b33 + a44 * b43;
    te[15] = a41 * b14 + a42 * b24 + a43 * b34 + a44 * b44;
    return this;
  }
  multiplyScalar(s: number): this {
    for (let i = 0; i < 16; i += 1) {
      this.elements[i]! *= s;
    }
    return this;
  }
  makeTranslation(x: number, y: number, z: number): this {
    this.identity();
    this.elements[12] = x;
    this.elements[13] = y;
    this.elements[14] = z;
    return this;
  }
  makeRotationX(theta: number): this {
    this.identity();
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    this.elements[5] = c;
    this.elements[6] = s;
    this.elements[9] = -s;
    this.elements[10] = c;
    return this;
  }
  makeRotationY(theta: number): this {
    this.identity();
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    this.elements[0] = c;
    this.elements[2] = -s;
    this.elements[8] = s;
    this.elements[10] = c;
    return this;
  }
  makeRotationZ(theta: number): this {
    this.identity();
    const c = Math.cos(theta);
    const s = Math.sin(theta);
    this.elements[0] = c;
    this.elements[1] = s;
    this.elements[4] = -s;
    this.elements[5] = c;
    return this;
  }
  makeScale(x: number, y: number, z: number): this {
    this.identity();
    this.elements[0] = x;
    this.elements[5] = y;
    this.elements[10] = z;
    return this;
  }
  makeBasis(x: Vector3, y: Vector3, z: Vector3): this {
    return this.set(x.x, y.x, z.x, 0, x.y, y.y, z.y, 0, x.z, y.z, z.z, 0, 0, 0, 0, 1);
  }
  /** Write rotation only, not translation (three); same nudges when eye≈target or collinear with up. */
  lookAt(eye: Vector3, target: Vector3, up: Vector3): this {
    const te = this.elements;
    const z = new Vector3().subVectors(eye, target);
    if (z.lengthSq() === 0) {
      z.z = 1;
    }
    z.normalize();
    const x = new Vector3().crossVectors(up, z);
    if (x.lengthSq() === 0) {
      if (Math.abs(up.z) === 1) {
        z.x += 0.0001;
      } else {
        z.z += 0.0001;
      }
      z.normalize();
      x.crossVectors(up, z);
    }
    x.normalize();
    const y = new Vector3().crossVectors(z, x);
    te[0] = x.x;
    te[4] = y.x;
    te[8] = z.x;
    te[1] = x.y;
    te[5] = y.y;
    te[9] = z.y;
    te[2] = x.z;
    te[6] = y.z;
    te[10] = z.z;
    return this;
  }
  /** WebGL clip-space perspective matrix (three r180 makePerspective default handedness). */
  makePerspective(
    left: number,
    right: number,
    top: number,
    bottom: number,
    near: number,
    far: number,
  ): this {
    const x = (2 * near) / (right - left);
    const y = (2 * near) / (top - bottom);
    const a = (right + left) / (right - left);
    const b = (top + bottom) / (top - bottom);
    const c = -(far + near) / (far - near);
    const d = (-2 * far * near) / (far - near);
    return this.set(x, 0, a, 0, 0, y, b, 0, 0, 0, c, d, 0, 0, -1, 0);
  }
  makeOrthographic(
    left: number,
    right: number,
    top: number,
    bottom: number,
    near: number,
    far: number,
  ): this {
    const w = 1 / (right - left);
    const h = 1 / (top - bottom);
    const p = 1 / (far - near);
    return this.set(
      2 * w,
      0,
      0,
      -(right + left) * w,
      0,
      2 * h,
      0,
      -(top + bottom) * h,
      0,
      0,
      -2 * p,
      -(far + near) * p,
      0,
      0,
      0,
      1,
    );
  }
  compose(position: Vector3, q: Quaternion, scale: Vector3): this {
    const te = this.elements;
    const x = q.x,
      y = q.y,
      z = q.z,
      w = q.w;
    const x2 = x + x,
      y2 = y + y,
      z2 = z + z;
    const xx = x * x2,
      xy = x * y2,
      xz = x * z2;
    const yy = y * y2,
      yz = y * z2,
      zz = z * z2;
    const wx = w * x2,
      wy = w * y2,
      wz = w * z2;
    const sx = scale.x,
      sy = scale.y,
      sz = scale.z;
    te[0] = (1 - (yy + zz)) * sx;
    te[1] = (xy + wz) * sx;
    te[2] = (xz - wy) * sx;
    te[3] = 0;
    te[4] = (xy - wz) * sy;
    te[5] = (1 - (xx + zz)) * sy;
    te[6] = (yz + wx) * sy;
    te[7] = 0;
    te[8] = (xz + wy) * sz;
    te[9] = (yz - wx) * sz;
    te[10] = (1 - (xx + yy)) * sz;
    te[11] = 0;
    te[12] = position.x;
    te[13] = position.y;
    te[14] = position.z;
    te[15] = 1;
    return this;
  }
  /** Decompose to T/R/S; negative det puts reflection in x scale (three). */
  decompose(position: Vector3, quaternion: Quaternion, scale: Vector3): this {
    const te = this.elements;
    let sx = Math.hypot(te[0], te[1], te[2]);
    const sy = Math.hypot(te[4], te[5], te[6]);
    const sz = Math.hypot(te[8], te[9], te[10]);
    if (this.determinant() < 0) {
      sx = -sx;
    }
    position.set(te[12], te[13], te[14]);
    const rot = new Matrix4().copy(this);
    const re = rot.elements;
    for (const [col, s] of [
      [0, sx],
      [4, sy],
      [8, sz],
    ] as const) {
      const inv = 1 / s;
      re[col] *= inv;
      re[col + 1] *= inv;
      re[col + 2] *= inv;
    }
    quaternion.setFromRotationMatrix(rot);
    scale.set(sx, sy, sz);
    return this;
  }
  setPosition(x: number | Vector3, y?: number, z?: number): this {
    if (typeof x === 'object') {
      this.elements[12] = x.x;
      this.elements[13] = x.y;
      this.elements[14] = x.z;
    } else {
      this.elements[12] = x;
      this.elements[13] = y ?? 0;
      this.elements[14] = z ?? 0;
    }
    return this;
  }
  /** Rotation part of m (strip scale and translation). */
  extractRotation(m: Matrix4): this {
    const te = this.elements,
      me = m.elements;
    const sx = 1 / Math.hypot(me[0], me[1], me[2]);
    const sy = 1 / Math.hypot(me[4], me[5], me[6]);
    const sz = 1 / Math.hypot(me[8], me[9], me[10]);
    te[0] = me[0] * sx;
    te[1] = me[1] * sx;
    te[2] = me[2] * sx;
    te[3] = 0;
    te[4] = me[4] * sy;
    te[5] = me[5] * sy;
    te[6] = me[6] * sy;
    te[7] = 0;
    te[8] = me[8] * sz;
    te[9] = me[9] * sz;
    te[10] = me[10] * sz;
    te[11] = 0;
    te[12] = 0;
    te[13] = 0;
    te[14] = 0;
    te[15] = 1;
    return this;
  }
  fromArray(arr: ArrayLike<number>, offset = 0): this {
    for (let i = 0; i < 16; i += 1) {
      this.elements[i] = arr[offset + i] ?? 0;
    }
    return this;
  }
  toArray(out: number[] | Float32Array = [], offset = 0): number[] | Float32Array {
    for (let i = 0; i < 16; i += 1) {
      out[offset + i] = this.elements[i]!;
    }
    return out;
  }
}

export const MathUtils = {
  clamp: (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v)),
  lerp: (a: number, b: number, t: number): number => a + (b - a) * t,
  smoothstep: (x: number, min: number, max: number): number => {
    if (x <= min) {
      return 0;
    }
    if (x >= max) {
      return 1;
    }
    x = (x - min) / (max - min);
    return x * x * (3 - 2 * x);
  },
  degToRad: (d: number): number => (d * Math.PI) / 180,
  radToDeg: (r: number): number => (r * 180) / Math.PI,
  euclideanModulo: (n: number, m: number): number => ((n % m) + m) % m,
  seededRandom: (s: number): number => {
    const x = Math.sin(s * 12.9898) * 43758.5453;
    return x - Math.floor(x);
  },
  randFloat: (low: number, high: number): number => low + Math.random() * (high - low),
  randFloatSpread: (range: number): number => range * (0.5 - Math.random()),
  isPowerOfTwo: (v: number): boolean => (v & (v - 1)) === 0 && v !== 0,
  ceilPowerOfTwo: (v: number): number => 2 ** Math.ceil(Math.log2(v)),
  floorPowerOfTwo: (v: number): number => 2 ** Math.floor(Math.log2(v)),
};

// Per-frame hot path scratch (rotation ↔ quaternion, player.forward); three uses module-level scratch too.
// Functional accessors: classes defined later; instantiate after module load.
let sharedMatrix: Matrix4 | null = null;
let sharedQuaternion: Quaternion | null = null;
function scratchMatrix(): Matrix4 {
  sharedMatrix ??= new Matrix4();
  return sharedMatrix;
}
function scratchQuaternion(): Quaternion {
  sharedQuaternion ??= new Quaternion();
  return sharedQuaternion;
}

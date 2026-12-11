/**
 * Curves, paths, shapes, triangulation: ported from three r180 extras/core, extras/curves, ShapeUtils, Earcut (MIT).
 * Legacy code depends on point/triangle order—run curves.parity.test.ts before edits.
 */
import { Color, Vector2, Vector3 } from './vector';

/** Minimal vector interface for curve points (Vector2 / Vector3). */
export interface CurveVector<V> {
  x: number;
  y: number;
  set(...args: number[]): V;
  clone(): V;
  copy(v: V): V;
  sub(v: V): V;
  add(v: V): V;
  multiplyScalar(s: number): V;
  subVectors(a: V, b: V): V;
  normalize(): V;
  distanceTo(v: V): number;
  equals(v: V): boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Column-major 4×4 float64; shim Matrix4 uses Float32Array, Frenet frames ~1e-8 off three. */
type Mat4 = { elements: number[] };

/** Like three Matrix4.makeRotationAxis (missing on shim Matrix4, insufficient precision). */
function makeRotationAxis(m: Mat4, axis: Vector3, angle: number): Mat4 {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const t = 1 - c;
  const { x, y, z } = axis;
  const tx = t * x;
  const ty = t * y;
  const e = m.elements;
  e[0] = tx * x + c;
  e[4] = tx * y - s * z;
  e[8] = tx * z + s * y;
  e[12] = 0;
  e[1] = tx * y + s * z;
  e[5] = ty * y + c;
  e[9] = ty * z - s * x;
  e[13] = 0;
  e[2] = tx * z - s * y;
  e[6] = ty * z + s * x;
  e[10] = t * z * z + c;
  e[14] = 0;
  e[3] = 0;
  e[7] = 0;
  e[11] = 0;
  e[15] = 1;
  return m;
}

/** Like three MathUtils.generateUUID format (no crypto; works in non-secure contexts). */
function generateUUID(): string {
  const hex = (n: number): string =>
    Array.from({ length: n }, () => Math.floor(Math.random() * 16).toString(16)).join('');
  return `${hex(8)}-${hex(4)}-4${hex(3)}-${((Math.random() * 4) | 8).toString(16)}${hex(3)}-${hex(12)}`;
}

// ---------- Interpolations ----------

function catmullRom(t: number, p0: number, p1: number, p2: number, p3: number): number {
  const v0 = (p2 - p0) * 0.5;
  const v1 = (p3 - p1) * 0.5;
  const t2 = t * t;
  const t3 = t * t2;
  return (2 * p1 - 2 * p2 + v0 + v1) * t3 + (-3 * p1 + 3 * p2 - 2 * v0 - v1) * t2 + v0 * t + p1;
}

function quadraticBezier(t: number, p0: number, p1: number, p2: number): number {
  const k = 1 - t;
  return k * k * p0 + 2 * (1 - t) * t * p1 + t * t * p2;
}

function cubicBezier(t: number, p0: number, p1: number, p2: number, p3: number): number {
  const k = 1 - t;
  return k * k * k * p0 + 3 * k * k * t * p1 + 3 * (1 - t) * t * t * p2 + t * t * t * p3;
}

// ---------- Curve ----------

export interface FrenetFrames {
  tangents: Vector3[];
  normals: Vector3[];
  binormals: Vector3[];
}

/** Curve base class; subclasses implement getPoint(t). */
export class Curve<T extends CurveVector<T> = Vector3> {
  type = 'Curve';
  arcLengthDivisions = 200;
  needsUpdate = false;
  cacheArcLengths: number[] | null = null;

  /** Subclasses must override; base logs warning like three. */
  getPoint(_t: number, _optionalTarget?: T): T {
    console.warn('THREE.Curve: .getPoint() not implemented.');
    return undefined as unknown as T;
  }

  getPointAt(u: number, optionalTarget?: T): T {
    const t = this.getUtoTmapping(u);
    return this.getPoint(t, optionalTarget);
  }

  getPoints(divisions = 5): T[] {
    const points: T[] = [];
    for (let d = 0; d <= divisions; d++) {
      points.push(this.getPoint(d / divisions));
    }
    return points;
  }

  getSpacedPoints(divisions = 5): T[] {
    const points: T[] = [];
    for (let d = 0; d <= divisions; d++) {
      points.push(this.getPointAt(d / divisions));
    }
    return points;
  }

  getLength(): number {
    const lengths = this.getLengths();
    return lengths[lengths.length - 1]!;
  }

  getLengths(divisions = this.arcLengthDivisions): number[] {
    if (
      this.cacheArcLengths &&
      this.cacheArcLengths.length === divisions + 1 &&
      !this.needsUpdate
    ) {
      return this.cacheArcLengths;
    }
    this.needsUpdate = false;
    const cache: number[] = [];
    let current: T;
    let last = this.getPoint(0);
    let sum = 0;
    cache.push(0);
    for (let p = 1; p <= divisions; p++) {
      current = this.getPoint(p / divisions);
      sum += current.distanceTo(last);
      cache.push(sum);
      last = current;
    }
    this.cacheArcLengths = cache;
    return cache;
  }

  updateArcLengths(): void {
    this.needsUpdate = true;
    this.getLengths();
  }

  /** Arc-length u (0..1) → curve t; with distance uses absolute arc length. */
  getUtoTmapping(u: number, distance: number | null = null): number {
    const arcLengths = this.getLengths();
    let i = 0;
    const il = arcLengths.length;
    const targetArcLength = distance ? distance : u * arcLengths[il - 1]!;
    let low = 0;
    let high = il - 1;
    let comparison: number;
    while (low <= high) {
      i = Math.floor(low + (high - low) / 2);
      comparison = arcLengths[i]! - targetArcLength;
      if (comparison < 0) {
        low = i + 1;
      } else if (comparison > 0) {
        high = i - 1;
      } else {
        high = i;
        break;
      }
    }
    i = high;
    if (arcLengths[i] === targetArcLength) {
      return i / (il - 1);
    }
    const lengthBefore = arcLengths[i]!;
    const lengthAfter = arcLengths[i + 1]!;
    const segmentLength = lengthAfter - lengthBefore;
    const segmentFraction = (targetArcLength - lengthBefore) / segmentLength;
    return (i + segmentFraction) / (il - 1);
  }

  getTangent(t: number, optionalTarget?: T): T {
    const delta = 0.0001;
    let t1 = t - delta;
    let t2 = t + delta;
    if (t1 < 0) t1 = 0;
    if (t2 > 1) t2 = 1;
    const pt1 = this.getPoint(t1);
    const pt2 = this.getPoint(t2);
    const tangent =
      optionalTarget || ((pt1 instanceof Vector2 ? new Vector2() : new Vector3()) as unknown as T);
    tangent.copy(pt2).sub(pt1).normalize();
    return tangent;
  }

  getTangentAt(u: number, optionalTarget?: T): T {
    const t = this.getUtoTmapping(u);
    return this.getTangent(t, optionalTarget);
  }

  /** Parallel transport frame (TubeGeometry, ExtrudeGeometry extrudePath); 3D curves only. */
  computeFrenetFrames(segments: number, closed = false): FrenetFrames {
    const normal = new Vector3();
    const tangents: Vector3[] = [];
    const normals: Vector3[] = [];
    const binormals: Vector3[] = [];
    const vec = new Vector3();
    const mat: Mat4 = { elements: new Array<number>(16).fill(0) };
    const self = this as unknown as Curve<Vector3>;

    for (let i = 0; i <= segments; i++) {
      const u = i / segments;
      tangents[i] = self.getTangentAt(u, new Vector3());
    }

    normals[0] = new Vector3();
    binormals[0] = new Vector3();
    let min = Number.MAX_VALUE;
    const t0 = tangents[0]!;
    const tx = Math.abs(t0.x);
    const ty = Math.abs(t0.y);
    const tz = Math.abs(t0.z);
    if (tx <= min) {
      min = tx;
      normal.set(1, 0, 0);
    }
    if (ty <= min) {
      min = ty;
      normal.set(0, 1, 0);
    }
    if (tz <= min) {
      normal.set(0, 0, 1);
    }
    vec.crossVectors(t0, normal).normalize();
    normals[0].crossVectors(t0, vec);
    binormals[0].crossVectors(t0, normals[0]);

    for (let i = 1; i <= segments; i++) {
      normals[i] = normals[i - 1]!.clone();
      binormals[i] = binormals[i - 1]!.clone();
      vec.crossVectors(tangents[i - 1]!, tangents[i]!);
      if (vec.length() > Number.EPSILON) {
        vec.normalize();
        const theta = Math.acos(clamp(tangents[i - 1]!.dot(tangents[i]!), -1, 1));
        normals[i]!.applyMatrix4(makeRotationAxis(mat, vec, theta));
      }
      binormals[i]!.crossVectors(tangents[i]!, normals[i]!);
    }

    if (closed === true) {
      let theta = Math.acos(clamp(normals[0].dot(normals[segments]!), -1, 1));
      theta /= segments;
      if (t0.dot(vec.crossVectors(normals[0], normals[segments]!)) > 0) {
        theta = -theta;
      }
      for (let i = 1; i <= segments; i++) {
        normals[i]!.applyMatrix4(makeRotationAxis(mat, tangents[i]!, theta * i));
        binormals[i]!.crossVectors(tangents[i]!, normals[i]!);
      }
    }

    return { tangents, normals, binormals };
  }

  clone(): this {
    return new (this.constructor as new () => this)().copy(this);
  }

  copy(source: Curve<T>): this {
    this.arcLengthDivisions = source.arcLengthDivisions;
    return this;
  }
}

// ---------- 2D / 3D curves ----------

export class EllipseCurve extends Curve<Vector2> {
  readonly isEllipseCurve = true;
  override type = 'EllipseCurve';
  aX: number;
  aY: number;
  xRadius: number;
  yRadius: number;
  aStartAngle: number;
  aEndAngle: number;
  aClockwise: boolean;
  aRotation: number;

  constructor(
    aX = 0,
    aY = 0,
    xRadius = 1,
    yRadius = 1,
    aStartAngle = 0,
    aEndAngle = Math.PI * 2,
    aClockwise = false,
    aRotation = 0,
  ) {
    super();
    this.aX = aX;
    this.aY = aY;
    this.xRadius = xRadius;
    this.yRadius = yRadius;
    this.aStartAngle = aStartAngle;
    this.aEndAngle = aEndAngle;
    this.aClockwise = aClockwise;
    this.aRotation = aRotation;
  }

  override getPoint(t: number, optionalTarget = new Vector2()): Vector2 {
    const point = optionalTarget;
    const twoPi = Math.PI * 2;
    let deltaAngle = this.aEndAngle - this.aStartAngle;
    const samePoints = Math.abs(deltaAngle) < Number.EPSILON;
    while (deltaAngle < 0) deltaAngle += twoPi;
    while (deltaAngle > twoPi) deltaAngle -= twoPi;
    if (deltaAngle < Number.EPSILON) {
      deltaAngle = samePoints ? 0 : twoPi;
    }
    if (this.aClockwise === true && !samePoints) {
      deltaAngle = deltaAngle === twoPi ? -twoPi : deltaAngle - twoPi;
    }
    const angle = this.aStartAngle + t * deltaAngle;
    let x = this.aX + this.xRadius * Math.cos(angle);
    let y = this.aY + this.yRadius * Math.sin(angle);
    if (this.aRotation !== 0) {
      const cos = Math.cos(this.aRotation);
      const sin = Math.sin(this.aRotation);
      const tx = x - this.aX;
      const ty = y - this.aY;
      x = tx * cos - ty * sin + this.aX;
      y = tx * sin + ty * cos + this.aY;
    }
    return point.set(x, y);
  }

  override copy(source: EllipseCurve): this {
    super.copy(source);
    this.aX = source.aX;
    this.aY = source.aY;
    this.xRadius = source.xRadius;
    this.yRadius = source.yRadius;
    this.aStartAngle = source.aStartAngle;
    this.aEndAngle = source.aEndAngle;
    this.aClockwise = source.aClockwise;
    this.aRotation = source.aRotation;
    return this;
  }
}

export class ArcCurve extends EllipseCurve {
  readonly isArcCurve = true;
  override type = 'ArcCurve';
  constructor(
    aX?: number,
    aY?: number,
    aRadius?: number,
    aStartAngle?: number,
    aEndAngle?: number,
    aClockwise?: boolean,
  ) {
    super(aX, aY, aRadius, aRadius, aStartAngle, aEndAngle, aClockwise);
  }
}

export class LineCurve extends Curve<Vector2> {
  readonly isLineCurve = true;
  override type = 'LineCurve';
  v1: Vector2;
  v2: Vector2;
  constructor(v1 = new Vector2(), v2 = new Vector2()) {
    super();
    this.v1 = v1;
    this.v2 = v2;
  }
  override getPoint(t: number, optionalTarget = new Vector2()): Vector2 {
    const point = optionalTarget;
    if (t === 1) {
      point.copy(this.v2);
    } else {
      point.copy(this.v2).sub(this.v1);
      point.multiplyScalar(t).add(this.v1);
    }
    return point;
  }
  override getPointAt(u: number, optionalTarget?: Vector2): Vector2 {
    return this.getPoint(u, optionalTarget);
  }
  override getTangent(_t: number, optionalTarget = new Vector2()): Vector2 {
    return optionalTarget.subVectors(this.v2, this.v1).normalize();
  }
  override getTangentAt(u: number, optionalTarget?: Vector2): Vector2 {
    return this.getTangent(u, optionalTarget);
  }
  override copy(source: LineCurve): this {
    super.copy(source);
    this.v1.copy(source.v1);
    this.v2.copy(source.v2);
    return this;
  }
}

export class LineCurve3 extends Curve<Vector3> {
  readonly isLineCurve3 = true;
  override type = 'LineCurve3';
  v1: Vector3;
  v2: Vector3;
  constructor(v1 = new Vector3(), v2 = new Vector3()) {
    super();
    this.v1 = v1;
    this.v2 = v2;
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const point = optionalTarget;
    if (t === 1) {
      point.copy(this.v2);
    } else {
      point.copy(this.v2).sub(this.v1);
      point.multiplyScalar(t).add(this.v1);
    }
    return point;
  }
  override getPointAt(u: number, optionalTarget?: Vector3): Vector3 {
    return this.getPoint(u, optionalTarget);
  }
  override getTangent(_t: number, optionalTarget = new Vector3()): Vector3 {
    return optionalTarget.subVectors(this.v2, this.v1).normalize();
  }
  override getTangentAt(u: number, optionalTarget?: Vector3): Vector3 {
    return this.getTangent(u, optionalTarget);
  }
  override copy(source: LineCurve3): this {
    super.copy(source);
    this.v1.copy(source.v1);
    this.v2.copy(source.v2);
    return this;
  }
}

export class QuadraticBezierCurve extends Curve<Vector2> {
  readonly isQuadraticBezierCurve = true;
  override type = 'QuadraticBezierCurve';
  v0: Vector2;
  v1: Vector2;
  v2: Vector2;
  constructor(v0 = new Vector2(), v1 = new Vector2(), v2 = new Vector2()) {
    super();
    this.v0 = v0;
    this.v1 = v1;
    this.v2 = v2;
  }
  override getPoint(t: number, optionalTarget = new Vector2()): Vector2 {
    const { v0, v1, v2 } = this;
    return optionalTarget.set(
      quadraticBezier(t, v0.x, v1.x, v2.x),
      quadraticBezier(t, v0.y, v1.y, v2.y),
    );
  }
  override copy(source: QuadraticBezierCurve): this {
    super.copy(source);
    this.v0.copy(source.v0);
    this.v1.copy(source.v1);
    this.v2.copy(source.v2);
    return this;
  }
}

export class QuadraticBezierCurve3 extends Curve<Vector3> {
  readonly isQuadraticBezierCurve3 = true;
  override type = 'QuadraticBezierCurve3';
  v0: Vector3;
  v1: Vector3;
  v2: Vector3;
  constructor(v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3()) {
    super();
    this.v0 = v0;
    this.v1 = v1;
    this.v2 = v2;
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const { v0, v1, v2 } = this;
    return optionalTarget.set(
      quadraticBezier(t, v0.x, v1.x, v2.x),
      quadraticBezier(t, v0.y, v1.y, v2.y),
      quadraticBezier(t, v0.z, v1.z, v2.z),
    );
  }
  override copy(source: QuadraticBezierCurve3): this {
    super.copy(source);
    this.v0.copy(source.v0);
    this.v1.copy(source.v1);
    this.v2.copy(source.v2);
    return this;
  }
}

export class CubicBezierCurve extends Curve<Vector2> {
  readonly isCubicBezierCurve = true;
  override type = 'CubicBezierCurve';
  v0: Vector2;
  v1: Vector2;
  v2: Vector2;
  v3: Vector2;
  constructor(v0 = new Vector2(), v1 = new Vector2(), v2 = new Vector2(), v3 = new Vector2()) {
    super();
    this.v0 = v0;
    this.v1 = v1;
    this.v2 = v2;
    this.v3 = v3;
  }
  override getPoint(t: number, optionalTarget = new Vector2()): Vector2 {
    const { v0, v1, v2, v3 } = this;
    return optionalTarget.set(
      cubicBezier(t, v0.x, v1.x, v2.x, v3.x),
      cubicBezier(t, v0.y, v1.y, v2.y, v3.y),
    );
  }
  override copy(source: CubicBezierCurve): this {
    super.copy(source);
    this.v0.copy(source.v0);
    this.v1.copy(source.v1);
    this.v2.copy(source.v2);
    this.v3.copy(source.v3);
    return this;
  }
}

export class CubicBezierCurve3 extends Curve<Vector3> {
  readonly isCubicBezierCurve3 = true;
  override type = 'CubicBezierCurve3';
  v0: Vector3;
  v1: Vector3;
  v2: Vector3;
  v3: Vector3;
  constructor(v0 = new Vector3(), v1 = new Vector3(), v2 = new Vector3(), v3 = new Vector3()) {
    super();
    this.v0 = v0;
    this.v1 = v1;
    this.v2 = v2;
    this.v3 = v3;
  }
  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const { v0, v1, v2, v3 } = this;
    return optionalTarget.set(
      cubicBezier(t, v0.x, v1.x, v2.x, v3.x),
      cubicBezier(t, v0.y, v1.y, v2.y, v3.y),
      cubicBezier(t, v0.z, v1.z, v2.z, v3.z),
    );
  }
  override copy(source: CubicBezierCurve3): this {
    super.copy(source);
    this.v0.copy(source.v0);
    this.v1.copy(source.v1);
    this.v2.copy(source.v2);
    this.v3.copy(source.v3);
    return this;
  }
}

export class SplineCurve extends Curve<Vector2> {
  readonly isSplineCurve = true;
  override type = 'SplineCurve';
  points: Vector2[];
  constructor(points: Vector2[] = []) {
    super();
    this.points = points;
  }
  override getPoint(t: number, optionalTarget = new Vector2()): Vector2 {
    const points = this.points;
    const p = (points.length - 1) * t;
    const intPoint = Math.floor(p);
    const weight = p - intPoint;
    const p0 = points[intPoint === 0 ? intPoint : intPoint - 1]!;
    const p1 = points[intPoint]!;
    const p2 = points[intPoint > points.length - 2 ? points.length - 1 : intPoint + 1]!;
    const p3 = points[intPoint > points.length - 3 ? points.length - 1 : intPoint + 2]!;
    return optionalTarget.set(
      catmullRom(weight, p0.x, p1.x, p2.x, p3.x),
      catmullRom(weight, p0.y, p1.y, p2.y, p3.y),
    );
  }
  override copy(source: SplineCurve): this {
    super.copy(source);
    this.points = source.points.map((p) => p.clone());
    return this;
  }
}

/** Cubic poly coeffs, one per CatmullRomCurve3 component (module scratch, like three). */
class CubicPoly {
  private c0 = 0;
  private c1 = 0;
  private c2 = 0;
  private c3 = 0;
  private init(x0: number, x1: number, t0: number, t1: number): void {
    this.c0 = x0;
    this.c1 = t0;
    this.c2 = -3 * x0 + 3 * x1 - 2 * t0 - t1;
    this.c3 = 2 * x0 - 2 * x1 + t0 + t1;
  }
  initCatmullRom(x0: number, x1: number, x2: number, x3: number, tension: number): void {
    this.init(x1, x2, tension * (x2 - x0), tension * (x3 - x1));
  }
  initNonuniformCatmullRom(
    x0: number,
    x1: number,
    x2: number,
    x3: number,
    dt0: number,
    dt1: number,
    dt2: number,
  ): void {
    let t1 = (x1 - x0) / dt0 - (x2 - x0) / (dt0 + dt1) + (x2 - x1) / dt1;
    let t2 = (x2 - x1) / dt1 - (x3 - x1) / (dt1 + dt2) + (x3 - x2) / dt2;
    t1 *= dt1;
    t2 *= dt1;
    this.init(x1, x2, t1, t2);
  }
  calc(t: number): number {
    const t2 = t * t;
    const t3 = t2 * t;
    return this.c0 + this.c1 * t + this.c2 * t2 + this.c3 * t3;
  }
}

const crTmp = new Vector3();
const crPx = new CubicPoly();
const crPy = new CubicPoly();
const crPz = new CubicPoly();

export type CatmullRomCurveType = 'centripetal' | 'chordal' | 'catmullrom';

export class CatmullRomCurve3 extends Curve<Vector3> {
  readonly isCatmullRomCurve3 = true;
  override type = 'CatmullRomCurve3';
  points: Vector3[];
  closed: boolean;
  curveType: CatmullRomCurveType | string;
  tension: number;

  constructor(
    points: Vector3[] = [],
    closed = false,
    curveType: CatmullRomCurveType | string = 'centripetal',
    tension = 0.5,
  ) {
    super();
    this.points = points;
    this.closed = closed;
    this.curveType = curveType;
    this.tension = tension;
  }

  override getPoint(t: number, optionalTarget = new Vector3()): Vector3 {
    const point = optionalTarget;
    const points = this.points;
    const l = points.length;
    const p = (l - (this.closed ? 0 : 1)) * t;
    let intPoint = Math.floor(p);
    let weight = p - intPoint;
    if (this.closed) {
      intPoint += intPoint > 0 ? 0 : (Math.floor(Math.abs(intPoint) / l) + 1) * l;
    } else if (weight === 0 && intPoint === l - 1) {
      intPoint = l - 2;
      weight = 1;
    }

    let p0: Vector3;
    let p3: Vector3;
    if (this.closed || intPoint > 0) {
      p0 = points[(intPoint - 1) % l]!;
    } else {
      crTmp.subVectors(points[0]!, points[1]!).add(points[0]!);
      p0 = crTmp;
    }
    const p1 = points[intPoint % l]!;
    const p2 = points[(intPoint + 1) % l]!;
    if (this.closed || intPoint + 2 < l) {
      p3 = points[(intPoint + 2) % l]!;
    } else {
      crTmp.subVectors(points[l - 1]!, points[l - 2]!).add(points[l - 1]!);
      p3 = crTmp;
    }

    if (this.curveType === 'centripetal' || this.curveType === 'chordal') {
      const pow = this.curveType === 'chordal' ? 0.5 : 0.25;
      let dt0 = Math.pow(p0.distanceToSquared(p1), pow);
      let dt1 = Math.pow(p1.distanceToSquared(p2), pow);
      let dt2 = Math.pow(p2.distanceToSquared(p3), pow);
      if (dt1 < 1e-4) dt1 = 1.0;
      if (dt0 < 1e-4) dt0 = dt1;
      if (dt2 < 1e-4) dt2 = dt1;
      crPx.initNonuniformCatmullRom(p0.x, p1.x, p2.x, p3.x, dt0, dt1, dt2);
      crPy.initNonuniformCatmullRom(p0.y, p1.y, p2.y, p3.y, dt0, dt1, dt2);
      crPz.initNonuniformCatmullRom(p0.z, p1.z, p2.z, p3.z, dt0, dt1, dt2);
    } else if (this.curveType === 'catmullrom') {
      crPx.initCatmullRom(p0.x, p1.x, p2.x, p3.x, this.tension);
      crPy.initCatmullRom(p0.y, p1.y, p2.y, p3.y, this.tension);
      crPz.initCatmullRom(p0.z, p1.z, p2.z, p3.z, this.tension);
    }

    point.set(crPx.calc(weight), crPy.calc(weight), crPz.calc(weight));
    return point;
  }

  override copy(source: CatmullRomCurve3): this {
    super.copy(source);
    this.points = source.points.map((p) => p.clone());
    this.closed = source.closed;
    this.curveType = source.curveType;
    this.tension = source.tension;
    return this;
  }
}

// ---------- CurvePath / Path / Shape ----------

type CurveFlags = {
  isEllipseCurve?: boolean;
  isLineCurve?: boolean;
  isLineCurve3?: boolean;
  isSplineCurve?: boolean;
  points?: unknown[];
};

/** Closed sequence of curves. */
export class CurvePath<T extends CurveVector<T> = Vector3> extends Curve<T> {
  override type = 'CurvePath';
  curves: Curve<T>[] = [];
  autoClose = false;
  cacheLengths: number[] | null = null;

  add(curve: Curve<T>): void {
    this.curves.push(curve);
  }

  /** Append straight segment if ends do not meet. */
  closePath(): this {
    const startPoint = this.curves[0]!.getPoint(0);
    const endPoint = this.curves[this.curves.length - 1]!.getPoint(1);
    if (!startPoint.equals(endPoint)) {
      const line =
        startPoint instanceof Vector2
          ? new LineCurve(endPoint as unknown as Vector2, startPoint)
          : new LineCurve3(endPoint as unknown as Vector3, startPoint as unknown as Vector3);
      this.curves.push(line as unknown as Curve<T>);
    }
    return this;
  }

  /** Return null when t out of range or no curves, like three. */
  override getPoint(t: number, optionalTarget?: T): T {
    const d = t * this.getLength();
    const curveLengths = this.getCurveLengths();
    let i = 0;
    while (i < curveLengths.length) {
      if (curveLengths[i]! >= d) {
        const diff = curveLengths[i]! - d;
        const curve = this.curves[i]!;
        const segmentLength = curve.getLength();
        const u = segmentLength === 0 ? 0 : 1 - diff / segmentLength;
        return curve.getPointAt(u, optionalTarget);
      }
      i++;
    }
    return null as unknown as T;
  }

  override getLength(): number {
    const lens = this.getCurveLengths();
    return lens[lens.length - 1]!;
  }

  override updateArcLengths(): void {
    this.needsUpdate = true;
    this.cacheLengths = null;
    this.getCurveLengths();
  }

  getCurveLengths(): number[] {
    if (this.cacheLengths && this.cacheLengths.length === this.curves.length) {
      return this.cacheLengths;
    }
    const lengths: number[] = [];
    let sums = 0;
    for (let i = 0, l = this.curves.length; i < l; i++) {
      sums += this.curves[i]!.getLength();
      lengths.push(sums);
    }
    this.cacheLengths = lengths;
    return lengths;
  }

  override getSpacedPoints(divisions = 40): T[] {
    const points: T[] = [];
    for (let i = 0; i <= divisions; i++) {
      points.push(this.getPoint(i / divisions));
    }
    if (this.autoClose) {
      points.push(points[0]!);
    }
    return points;
  }

  override getPoints(divisions = 12): T[] {
    const points: T[] = [];
    let last: T | undefined;
    for (let i = 0, curves = this.curves; i < curves.length; i++) {
      const curve = curves[i]!;
      const flags = curve as unknown as CurveFlags;
      const resolution = flags.isEllipseCurve
        ? divisions * 2
        : flags.isLineCurve || flags.isLineCurve3
          ? 1
          : flags.isSplineCurve
            ? divisions * flags.points!.length
            : divisions;
      const pts = curve.getPoints(resolution);
      for (let j = 0; j < pts.length; j++) {
        const point = pts[j]!;
        if (last && last.equals(point)) continue;
        points.push(point);
        last = point;
      }
    }
    if (this.autoClose && points.length > 1 && !points[points.length - 1]!.equals(points[0]!)) {
      points.push(points[0]!);
    }
    return points;
  }

  override copy(source: CurvePath<T>): this {
    super.copy(source);
    this.curves = source.curves.map((c) => c.clone());
    this.autoClose = source.autoClose;
    return this;
  }
}

/** 2D path with canvas-like moveTo / lineTo / arc… */
export class Path extends CurvePath<Vector2> {
  override type = 'Path';
  currentPoint = new Vector2();

  constructor(points?: Vector2[]) {
    super();
    if (points) {
      this.setFromPoints(points);
    }
  }

  setFromPoints(points: Vector2[]): this {
    this.moveTo(points[0]!.x, points[0]!.y);
    for (let i = 1, l = points.length; i < l; i++) {
      this.lineTo(points[i]!.x, points[i]!.y);
    }
    return this;
  }

  moveTo(x: number, y: number): this {
    this.currentPoint.set(x, y);
    return this;
  }

  lineTo(x: number, y: number): this {
    this.curves.push(new LineCurve(this.currentPoint.clone(), new Vector2(x, y)));
    this.currentPoint.set(x, y);
    return this;
  }

  quadraticCurveTo(aCPx: number, aCPy: number, aX: number, aY: number): this {
    this.curves.push(
      new QuadraticBezierCurve(
        this.currentPoint.clone(),
        new Vector2(aCPx, aCPy),
        new Vector2(aX, aY),
      ),
    );
    this.currentPoint.set(aX, aY);
    return this;
  }

  bezierCurveTo(
    aCP1x: number,
    aCP1y: number,
    aCP2x: number,
    aCP2y: number,
    aX: number,
    aY: number,
  ): this {
    this.curves.push(
      new CubicBezierCurve(
        this.currentPoint.clone(),
        new Vector2(aCP1x, aCP1y),
        new Vector2(aCP2x, aCP2y),
        new Vector2(aX, aY),
      ),
    );
    this.currentPoint.set(aX, aY);
    return this;
  }

  splineThru(pts: Vector2[]): this {
    const npts = [this.currentPoint.clone()].concat(pts);
    this.curves.push(new SplineCurve(npts));
    this.currentPoint.copy(pts[pts.length - 1]!);
    return this;
  }

  arc(
    aX: number,
    aY: number,
    aRadius: number,
    aStartAngle: number,
    aEndAngle: number,
    aClockwise?: boolean,
  ): this {
    const x0 = this.currentPoint.x;
    const y0 = this.currentPoint.y;
    this.absarc(aX + x0, aY + y0, aRadius, aStartAngle, aEndAngle, aClockwise);
    return this;
  }

  absarc(
    aX: number,
    aY: number,
    aRadius: number,
    aStartAngle: number,
    aEndAngle: number,
    aClockwise?: boolean,
  ): this {
    this.absellipse(aX, aY, aRadius, aRadius, aStartAngle, aEndAngle, aClockwise);
    return this;
  }

  ellipse(
    aX: number,
    aY: number,
    xRadius: number,
    yRadius: number,
    aStartAngle: number,
    aEndAngle: number,
    aClockwise?: boolean,
    aRotation?: number,
  ): this {
    const x0 = this.currentPoint.x;
    const y0 = this.currentPoint.y;
    this.absellipse(
      aX + x0,
      aY + y0,
      xRadius,
      yRadius,
      aStartAngle,
      aEndAngle,
      aClockwise,
      aRotation,
    );
    return this;
  }

  /** Existing curve and ellipse start not at current point: add line first, like three. */
  absellipse(
    aX: number,
    aY: number,
    xRadius: number,
    yRadius: number,
    aStartAngle: number,
    aEndAngle: number,
    aClockwise?: boolean,
    aRotation?: number,
  ): this {
    const curve = new EllipseCurve(
      aX,
      aY,
      xRadius,
      yRadius,
      aStartAngle,
      aEndAngle,
      aClockwise,
      aRotation,
    );
    if (this.curves.length > 0) {
      const firstPoint = curve.getPoint(0);
      if (!firstPoint.equals(this.currentPoint)) {
        this.lineTo(firstPoint.x, firstPoint.y);
      }
    }
    this.curves.push(curve);
    const lastPoint = curve.getPoint(1);
    this.currentPoint.copy(lastPoint);
    return this;
  }

  override copy(source: Path): this {
    super.copy(source);
    this.currentPoint.copy(source.currentPoint);
    return this;
  }
}

/** Planar shape with holes. */
export class Shape extends Path {
  override type = 'Shape';
  uuid: string = generateUUID();
  holes: Path[] = [];

  constructor(points?: Vector2[]) {
    super(points);
  }

  getPointsHoles(divisions: number): Vector2[][] {
    const holesPts: Vector2[][] = [];
    for (let i = 0, l = this.holes.length; i < l; i++) {
      holesPts[i] = this.holes[i]!.getPoints(divisions);
    }
    return holesPts;
  }

  extractPoints(divisions: number): { shape: Vector2[]; holes: Vector2[][] } {
    return {
      shape: this.getPoints(divisions),
      holes: this.getPointsHoles(divisions),
    };
  }

  override copy(source: Shape): this {
    super.copy(source);
    this.holes = source.holes.map((h) => h.clone());
    return this;
  }
}

// ---------- ShapeUtils / Earcut ----------

type Point2 = { x: number; y: number };

/** Planar polygon utils: area, winding, triangulation with holes. */
export class ShapeUtils {
  /** Signed area; clockwise negative. */
  static area(contour: ArrayLike<Point2>): number {
    const n = contour.length;
    let a = 0.0;
    for (let p = n - 1, q = 0; q < n; p = q++) {
      a += contour[p]!.x * contour[q]!.y - contour[q]!.x * contour[p]!.y;
    }
    return a * 0.5;
  }

  static isClockWise(pts: ArrayLike<Point2>): boolean {
    return ShapeUtils.area(pts) < 0;
  }

  /** Like three: drop duplicate contour/hole endpoints in place. Returns triangle indices; holes indexed after outer. */
  static triangulateShape(contour: Point2[], holes: Point2[][]): number[][] {
    const vertices: number[] = [];
    const holeIndices: number[] = [];
    const faces: number[][] = [];
    removeDupEndPts(contour);
    addContour(vertices, contour);
    let holeIndex = contour.length;
    holes.forEach(removeDupEndPts);
    for (let i = 0; i < holes.length; i++) {
      holeIndices.push(holeIndex);
      holeIndex += holes[i]!.length;
      addContour(vertices, holes[i]!);
    }
    const triangles = Earcut.triangulate(vertices, holeIndices);
    for (let i = 0; i < triangles.length; i += 3) {
      faces.push(triangles.slice(i, i + 3));
    }
    return faces;
  }
}

function removeDupEndPts(points: Point2[]): void {
  const l = points.length;
  const last = points[l - 1];
  const first = points[0];
  if (l > 2 && last && first && last.x === first.x && last.y === first.y) {
    points.pop();
  }
}

function addContour(vertices: number[], contour: ArrayLike<Point2>): void {
  for (let i = 0; i < contour.length; i++) {
    vertices.push(contour[i]!.x, contour[i]!.y);
  }
}

/** earcut 3.x port (three r180 built-in); nodes in a circular doubly-linked list. */
export class Earcut {
  static triangulate(
    data: ArrayLike<number>,
    holeIndices?: ArrayLike<number> | null,
    dim = 2,
  ): number[] {
    return earcut(data, holeIndices, dim);
  }
}

interface ENode {
  i: number;
  x: number;
  y: number;
  prev: ENode;
  next: ENode;
  z: number;
  prevZ: ENode | null;
  nextZ: ENode | null;
  steiner: boolean;
}

function earcut(
  data: ArrayLike<number>,
  holeIndices: ArrayLike<number> | null | undefined,
  dim: number,
): number[] {
  const hasHoles = !!holeIndices && holeIndices.length > 0;
  const outerLen = hasHoles ? holeIndices[0]! * dim : data.length;
  let outerNode = linkedList(data, 0, outerLen, dim, true);
  const triangles: number[] = [];
  if (!outerNode || outerNode.next === outerNode.prev) return triangles;

  let minX = 0;
  let minY = 0;
  let invSize = 0;
  if (hasHoles) outerNode = eliminateHoles(data, holeIndices, outerNode, dim);

  // Many points: z-order hash accelerates ear finding
  if (data.length > 80 * dim) {
    minX = Infinity;
    minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (let i = dim; i < outerLen; i += dim) {
      const x = data[i]!;
      const y = data[i + 1]!;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
    invSize = Math.max(maxX - minX, maxY - minY);
    invSize = invSize !== 0 ? 32767 / invSize : 0;
  }

  earcutLinked(outerNode, triangles, dim, minX, minY, invSize, 0);
  return triangles;
}

function linkedList(
  data: ArrayLike<number>,
  start: number,
  end: number,
  dim: number,
  clockwise: boolean,
): ENode | undefined {
  let last: ENode | undefined;
  if (clockwise === signedArea(data, start, end, dim) > 0) {
    for (let i = start; i < end; i += dim)
      last = insertNode((i / dim) | 0, data[i]!, data[i + 1]!, last);
  } else {
    for (let i = end - dim; i >= start; i -= dim)
      last = insertNode((i / dim) | 0, data[i]!, data[i + 1]!, last);
  }
  if (last && equals(last, last.next)) {
    removeNode(last);
    last = last.next;
  }
  return last;
}

function filterPoints(start: ENode, end?: ENode): ENode {
  if (!start) return start;
  if (!end) end = start;
  let p = start;
  let again: boolean;
  do {
    again = false;
    if (!p.steiner && (equals(p, p.next) || area(p.prev, p, p.next) === 0)) {
      removeNode(p);
      p = end = p.prev;
      if (p === p.next) break;
      again = true;
    } else {
      p = p.next;
    }
  } while (again || p !== end);
  return end;
}

function earcutLinked(
  ear: ENode | undefined,
  triangles: number[],
  dim: number,
  minX: number,
  minY: number,
  invSize: number,
  pass: number,
): void {
  if (!ear) return;
  if (!pass && invSize) indexCurve(ear, minX, minY, invSize);
  let stop = ear;
  while (ear.prev !== ear.next) {
    const prev = ear.prev;
    const next: ENode = ear.next;
    if (invSize ? isEarHashed(ear, minX, minY, invSize) : isEar(ear)) {
      triangles.push(prev.i, ear.i, next.i);
      removeNode(ear);
      ear = next.next;
      stop = next.next;
      continue;
    }
    ear = next;
    if (ear === stop) {
      if (!pass) {
        earcutLinked(filterPoints(ear), triangles, dim, minX, minY, invSize, 1);
      } else if (pass === 1) {
        ear = cureLocalIntersections(filterPoints(ear), triangles);
        earcutLinked(ear, triangles, dim, minX, minY, invSize, 2);
      } else if (pass === 2) {
        splitEarcut(ear, triangles, dim, minX, minY, invSize);
      }
      break;
    }
  }
}

function isEar(ear: ENode): boolean {
  const a = ear.prev;
  const b = ear;
  const c = ear.next;
  if (area(a, b, c) >= 0) return false;
  const ax = a.x,
    bx = b.x,
    cx = c.x,
    ay = a.y,
    by = b.y,
    cy = c.y;
  const x0 = Math.min(ax, bx, cx);
  const y0 = Math.min(ay, by, cy);
  const x1 = Math.max(ax, bx, cx);
  const y1 = Math.max(ay, by, cy);
  let p = c.next;
  while (p !== a) {
    if (
      p.x >= x0 &&
      p.x <= x1 &&
      p.y >= y0 &&
      p.y <= y1 &&
      pointInTriangleExceptFirst(ax, ay, bx, by, cx, cy, p.x, p.y) &&
      area(p.prev, p, p.next) >= 0
    ) {
      return false;
    }
    p = p.next;
  }
  return true;
}

function isEarHashed(ear: ENode, minX: number, minY: number, invSize: number): boolean {
  const a = ear.prev;
  const b = ear;
  const c = ear.next;
  if (area(a, b, c) >= 0) return false;
  const ax = a.x,
    bx = b.x,
    cx = c.x,
    ay = a.y,
    by = b.y,
    cy = c.y;
  const x0 = Math.min(ax, bx, cx);
  const y0 = Math.min(ay, by, cy);
  const x1 = Math.max(ax, bx, cx);
  const y1 = Math.max(ay, by, cy);
  const minZ = zOrder(x0, y0, minX, minY, invSize);
  const maxZ = zOrder(x1, y1, minX, minY, invSize);
  let p = ear.prevZ;
  let n = ear.nextZ;
  const blocks = (q: ENode): boolean =>
    q.x >= x0 &&
    q.x <= x1 &&
    q.y >= y0 &&
    q.y <= y1 &&
    q !== a &&
    q !== c &&
    pointInTriangleExceptFirst(ax, ay, bx, by, cx, cy, q.x, q.y) &&
    area(q.prev, q, q.next) >= 0;
  while (p && p.z >= minZ && n && n.z <= maxZ) {
    if (blocks(p)) return false;
    p = p.prevZ;
    if (blocks(n)) return false;
    n = n.nextZ;
  }
  while (p && p.z >= minZ) {
    if (blocks(p)) return false;
    p = p.prevZ;
  }
  while (n && n.z <= maxZ) {
    if (blocks(n)) return false;
    n = n.nextZ;
  }
  return true;
}

function cureLocalIntersections(start: ENode, triangles: number[]): ENode {
  let p = start;
  do {
    const a = p.prev;
    const b = p.next.next;
    if (
      !equals(a, b) &&
      intersects(a, p, p.next, b) &&
      locallyInside(a, b) &&
      locallyInside(b, a)
    ) {
      triangles.push(a.i, p.i, b.i);
      removeNode(p);
      removeNode(p.next);
      p = start = b;
    }
    p = p.next;
  } while (p !== start);
  return filterPoints(p);
}

function splitEarcut(
  start: ENode,
  triangles: number[],
  dim: number,
  minX: number,
  minY: number,
  invSize: number,
): void {
  let a = start;
  do {
    let b = a.next.next;
    while (b !== a.prev) {
      if (a.i !== b.i && isValidDiagonal(a, b)) {
        let c = splitPolygon(a, b);
        a = filterPoints(a, a.next);
        c = filterPoints(c, c.next);
        earcutLinked(a, triangles, dim, minX, minY, invSize, 0);
        earcutLinked(c, triangles, dim, minX, minY, invSize, 0);
        return;
      }
      b = b.next;
    }
    a = a.next;
  } while (a !== start);
}

function eliminateHoles(
  data: ArrayLike<number>,
  holeIndices: ArrayLike<number>,
  outerNode: ENode,
  dim: number,
): ENode {
  const queue: ENode[] = [];
  for (let i = 0, len = holeIndices.length; i < len; i++) {
    const start = holeIndices[i]! * dim;
    const end = i < len - 1 ? holeIndices[i + 1]! * dim : data.length;
    const list = linkedList(data, start, end, dim, false)!;
    if (list === list.next) list.steiner = true;
    queue.push(getLeftmost(list));
  }
  queue.sort(compareXYSlope);
  for (let i = 0; i < queue.length; i++) {
    outerNode = eliminateHole(queue[i]!, outerNode);
  }
  return outerNode;
}

function compareXYSlope(a: ENode, b: ENode): number {
  let result = a.x - b.x;
  if (result === 0) {
    result = a.y - b.y;
    if (result === 0) {
      const aSlope = (a.next.y - a.y) / (a.next.x - a.x);
      const bSlope = (b.next.y - b.y) / (b.next.x - b.x);
      result = aSlope - bSlope;
    }
  }
  return result;
}

function eliminateHole(hole: ENode, outerNode: ENode): ENode {
  const bridge = findHoleBridge(hole, outerNode);
  if (!bridge) {
    return outerNode;
  }
  const bridgeReverse = splitPolygon(bridge, hole);
  filterPoints(bridgeReverse, bridgeReverse.next);
  return filterPoints(bridge, bridge.next);
}

function findHoleBridge(hole: ENode, outerNode: ENode): ENode | null {
  let p = outerNode;
  const hx = hole.x;
  const hy = hole.y;
  let qx = -Infinity;
  let m: ENode | undefined;
  if (equals(hole, p)) return p;
  do {
    if (equals(hole, p.next)) return p.next;
    else if (hy <= p.y && hy >= p.next.y && p.next.y !== p.y) {
      const x = p.x + ((hy - p.y) * (p.next.x - p.x)) / (p.next.y - p.y);
      if (x <= hx && x > qx) {
        qx = x;
        m = p.x < p.next.x ? p : p.next;
        if (x === hx) return m;
      }
    }
    p = p.next;
  } while (p !== outerNode);
  if (!m) return null;

  const stop = m;
  const mx = m.x;
  const my = m.y;
  let tanMin = Infinity;
  p = m;
  do {
    if (
      hx >= p.x &&
      p.x >= mx &&
      hx !== p.x &&
      pointInTriangle(hy < my ? hx : qx, hy, mx, my, hy < my ? qx : hx, hy, p.x, p.y)
    ) {
      const tan = Math.abs(hy - p.y) / (hx - p.x);
      if (
        locallyInside(p, hole) &&
        (tan < tanMin ||
          (tan === tanMin && (p.x > m.x || (p.x === m.x && sectorContainsSector(m, p)))))
      ) {
        m = p;
        tanMin = tan;
      }
    }
    p = p.next;
  } while (p !== stop);
  return m;
}

function sectorContainsSector(m: ENode, p: ENode): boolean {
  return area(m.prev, m, p.prev) < 0 && area(p.next, m, m.next) < 0;
}

function indexCurve(start: ENode, minX: number, minY: number, invSize: number): void {
  let p = start;
  do {
    if (p.z === 0) p.z = zOrder(p.x, p.y, minX, minY, invSize);
    p.prevZ = p.prev;
    p.nextZ = p.next;
    p = p.next;
  } while (p !== start);
  p.prevZ!.nextZ = null;
  p.prevZ = null;
  sortLinked(p);
}

/** Merge sort on z-order chain (Simon Tatham linked-list merge). */
function sortLinked(head: ENode): ENode | null {
  let list: ENode | null = head;
  let numMerges: number;
  let inSize = 1;
  do {
    let p: ENode | null = list;
    let e: ENode;
    list = null;
    let tail: ENode | null = null;
    numMerges = 0;
    while (p) {
      numMerges++;
      let q: ENode | null = p;
      let pSize = 0;
      for (let i = 0; i < inSize; i++) {
        pSize++;
        q = q.nextZ;
        if (!q) break;
      }
      let qSize = inSize;
      while (pSize > 0 || (qSize > 0 && q)) {
        if (pSize !== 0 && (qSize === 0 || !q || p!.z <= q.z)) {
          e = p!;
          p = p!.nextZ;
          pSize--;
        } else {
          e = q!;
          q = q!.nextZ;
          qSize--;
        }
        if (tail) tail.nextZ = e;
        else list = e;
        e.prevZ = tail;
        tail = e;
      }
      p = q;
    }
    tail!.nextZ = null;
    inSize *= 2;
  } while (numMerges > 1);
  return list;
}

function zOrder(x0: number, y0: number, minX: number, minY: number, invSize: number): number {
  let x = ((x0 - minX) * invSize) | 0;
  let y = ((y0 - minY) * invSize) | 0;
  x = (x | (x << 8)) & 0x00ff00ff;
  x = (x | (x << 4)) & 0x0f0f0f0f;
  x = (x | (x << 2)) & 0x33333333;
  x = (x | (x << 1)) & 0x55555555;
  y = (y | (y << 8)) & 0x00ff00ff;
  y = (y | (y << 4)) & 0x0f0f0f0f;
  y = (y | (y << 2)) & 0x33333333;
  y = (y | (y << 1)) & 0x55555555;
  return x | (y << 1);
}

function getLeftmost(start: ENode): ENode {
  let p = start;
  let leftmost = start;
  do {
    if (p.x < leftmost.x || (p.x === leftmost.x && p.y < leftmost.y)) leftmost = p;
    p = p.next;
  } while (p !== start);
  return leftmost;
}

function pointInTriangle(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  px: number,
  py: number,
): boolean {
  return (
    (cx - px) * (ay - py) >= (ax - px) * (cy - py) &&
    (ax - px) * (by - py) >= (bx - px) * (ay - py) &&
    (bx - px) * (cy - py) >= (cx - px) * (by - py)
  );
}

function pointInTriangleExceptFirst(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  px: number,
  py: number,
): boolean {
  return !(ax === px && ay === py) && pointInTriangle(ax, ay, bx, by, cx, cy, px, py);
}

function isValidDiagonal(a: ENode, b: ENode): boolean {
  return (
    a.next.i !== b.i &&
    a.prev.i !== b.i &&
    !intersectsPolygon(a, b) &&
    ((locallyInside(a, b) &&
      locallyInside(b, a) &&
      middleInside(a, b) &&
      !!(area(a.prev, a, b.prev) || area(a, b.prev, b))) ||
      (equals(a, b) && area(a.prev, a, a.next) > 0 && area(b.prev, b, b.next) > 0))
  );
}

function area(p: ENode, q: ENode, r: ENode): number {
  return (q.y - p.y) * (r.x - q.x) - (q.x - p.x) * (r.y - q.y);
}

function equals(p1: ENode, p2: ENode): boolean {
  return p1.x === p2.x && p1.y === p2.y;
}

function intersects(p1: ENode, q1: ENode, p2: ENode, q2: ENode): boolean {
  const o1 = sign(area(p1, q1, p2));
  const o2 = sign(area(p1, q1, q2));
  const o3 = sign(area(p2, q2, p1));
  const o4 = sign(area(p2, q2, q1));
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(p1, p2, q1)) return true;
  if (o2 === 0 && onSegment(p1, q2, q1)) return true;
  if (o3 === 0 && onSegment(p2, p1, q2)) return true;
  if (o4 === 0 && onSegment(p2, q1, q2)) return true;
  return false;
}

function onSegment(p: ENode, q: ENode, r: ENode): boolean {
  return (
    q.x <= Math.max(p.x, r.x) &&
    q.x >= Math.min(p.x, r.x) &&
    q.y <= Math.max(p.y, r.y) &&
    q.y >= Math.min(p.y, r.y)
  );
}

function sign(num: number): number {
  return num > 0 ? 1 : num < 0 ? -1 : 0;
}

function intersectsPolygon(a: ENode, b: ENode): boolean {
  let p = a;
  do {
    if (
      p.i !== a.i &&
      p.next.i !== a.i &&
      p.i !== b.i &&
      p.next.i !== b.i &&
      intersects(p, p.next, a, b)
    ) {
      return true;
    }
    p = p.next;
  } while (p !== a);
  return false;
}

function locallyInside(a: ENode, b: ENode): boolean {
  return area(a.prev, a, a.next) < 0
    ? area(a, b, a.next) >= 0 && area(a, a.prev, b) >= 0
    : area(a, b, a.prev) < 0 || area(a, a.next, b) < 0;
}

function middleInside(a: ENode, b: ENode): boolean {
  let p = a;
  let inside = false;
  const px = (a.x + b.x) / 2;
  const py = (a.y + b.y) / 2;
  do {
    if (
      p.y > py !== p.next.y > py &&
      p.next.y !== p.y &&
      px < ((p.next.x - p.x) * (py - p.y)) / (p.next.y - p.y) + p.x
    ) {
      inside = !inside;
    }
    p = p.next;
  } while (p !== a);
  return inside;
}

function splitPolygon(a: ENode, b: ENode): ENode {
  const a2 = createNode(a.i, a.x, a.y);
  const b2 = createNode(b.i, b.x, b.y);
  const an = a.next;
  const bp = b.prev;
  a.next = b;
  b.prev = a;
  a2.next = an;
  an.prev = a2;
  b2.next = a2;
  a2.prev = b2;
  bp.next = b2;
  b2.prev = bp;
  return b2;
}

function insertNode(i: number, x: number, y: number, last: ENode | undefined): ENode {
  const p = createNode(i, x, y);
  if (!last) {
    p.prev = p;
    p.next = p;
  } else {
    p.next = last.next;
    p.prev = last;
    last.next.prev = p;
    last.next = p;
  }
  return p;
}

function removeNode(p: ENode): void {
  p.next.prev = p.prev;
  p.prev.next = p.next;
  if (p.prevZ) p.prevZ.nextZ = p.nextZ;
  if (p.nextZ) p.nextZ.prevZ = p.prevZ;
}

/** prev/next wired by caller; self placeholders until then. */
function createNode(i: number, x: number, y: number): ENode {
  const node = { i, x, y, z: 0, prevZ: null, nextZ: null, steiner: false } as unknown as ENode;
  node.prev = node;
  node.next = node;
  return node;
}

function signedArea(data: ArrayLike<number>, start: number, end: number, dim: number): number {
  let sum = 0;
  for (let i = start, j = end - dim; i < end; i += dim) {
    sum += (data[j]! - data[i]!) * (data[i + 1]! + data[j + 1]!);
    j = i;
  }
  return sum;
}

// ---------- ShapePath ----------

/** SVG-like multi-subpath; toShapes splits solids vs holes by winding. */
export class ShapePath {
  type = 'ShapePath';
  color = new Color();
  subPaths: Path[] = [];
  currentPath: Path | null = null;

  moveTo(x: number, y: number): this {
    this.currentPath = new Path();
    this.subPaths.push(this.currentPath);
    this.currentPath.moveTo(x, y);
    return this;
  }

  lineTo(x: number, y: number): this {
    this.currentPath!.lineTo(x, y);
    return this;
  }

  quadraticCurveTo(aCPx: number, aCPy: number, aX: number, aY: number): this {
    this.currentPath!.quadraticCurveTo(aCPx, aCPy, aX, aY);
    return this;
  }

  bezierCurveTo(
    aCP1x: number,
    aCP1y: number,
    aCP2x: number,
    aCP2y: number,
    aX: number,
    aY: number,
  ): this {
    this.currentPath!.bezierCurveTo(aCP1x, aCP1y, aCP2x, aCP2y, aX, aY);
    return this;
  }

  splineThru(pts: Vector2[]): this {
    this.currentPath!.splineThru(pts);
    return this;
  }

  toShapes(isCCW?: boolean): Shape[] {
    const toShapesNoHoles = (inSubpaths: Path[]): Shape[] =>
      inSubpaths.map((tmpPath) => {
        const tmpShape = new Shape();
        tmpShape.curves = tmpPath.curves;
        return tmpShape;
      });

    const isPointInsidePolygon = (inPt: Point2, inPolygon: Point2[]): boolean => {
      const polyLen = inPolygon.length;
      let inside = false;
      for (let p = polyLen - 1, q = 0; q < polyLen; p = q++) {
        let edgeLowPt = inPolygon[p]!;
        let edgeHighPt = inPolygon[q]!;
        let edgeDx = edgeHighPt.x - edgeLowPt.x;
        let edgeDy = edgeHighPt.y - edgeLowPt.y;
        if (Math.abs(edgeDy) > Number.EPSILON) {
          if (edgeDy < 0) {
            edgeLowPt = inPolygon[q]!;
            edgeDx = -edgeDx;
            edgeHighPt = inPolygon[p]!;
            edgeDy = -edgeDy;
          }
          if (inPt.y < edgeLowPt.y || inPt.y > edgeHighPt.y) continue;
          if (inPt.y === edgeLowPt.y) {
            if (inPt.x === edgeLowPt.x) return true;
          } else {
            const perpEdge = edgeDy * (inPt.x - edgeLowPt.x) - edgeDx * (inPt.y - edgeLowPt.y);
            if (perpEdge === 0) return true;
            if (perpEdge < 0) continue;
            inside = !inside;
          }
        } else {
          if (inPt.y !== edgeLowPt.y) continue;
          if (
            (edgeHighPt.x <= inPt.x && inPt.x <= edgeLowPt.x) ||
            (edgeLowPt.x <= inPt.x && inPt.x <= edgeHighPt.x)
          ) {
            return true;
          }
        }
      }
      return inside;
    };

    const isClockWise = ShapeUtils.isClockWise;
    const subPaths = this.subPaths;
    if (subPaths.length === 0) return [];

    const shapes: Shape[] = [];
    if (subPaths.length === 1) {
      const tmpShape = new Shape();
      tmpShape.curves = subPaths[0]!.curves;
      shapes.push(tmpShape);
      return shapes;
    }

    let holesFirst = !isClockWise(subPaths[0]!.getPoints());
    holesFirst = isCCW ? !holesFirst : holesFirst;

    type Hole = { h: Path; p: Vector2 };
    const betterShapeHoles: Hole[][] = [];
    const newShapes: Array<{ s: Shape; p: Vector2[] } | undefined> = [];
    let newShapeHoles: Hole[][] = [];
    let mainIdx = 0;
    newShapes[mainIdx] = undefined;
    newShapeHoles[mainIdx] = [];

    for (let i = 0, l = subPaths.length; i < l; i++) {
      const tmpPath = subPaths[i]!;
      const tmpPoints = tmpPath.getPoints();
      let solid = isClockWise(tmpPoints);
      solid = isCCW ? !solid : solid;
      if (solid) {
        if (!holesFirst && newShapes[mainIdx]) mainIdx++;
        const entry = { s: new Shape(), p: tmpPoints };
        entry.s.curves = tmpPath.curves;
        newShapes[mainIdx] = entry;
        if (holesFirst) mainIdx++;
        newShapeHoles[mainIdx] = [];
      } else {
        newShapeHoles[mainIdx]!.push({ h: tmpPath, p: tmpPoints[0]! });
      }
    }

    if (!newShapes[0]) return toShapesNoHoles(subPaths);

    if (newShapes.length > 1) {
      let ambiguous = false;
      let toChange = 0;
      for (let sIdx = 0, sLen = newShapes.length; sIdx < sLen; sIdx++) {
        betterShapeHoles[sIdx] = [];
      }
      for (let sIdx = 0, sLen = newShapes.length; sIdx < sLen; sIdx++) {
        const sho = newShapeHoles[sIdx]!;
        for (let hIdx = 0; hIdx < sho.length; hIdx++) {
          const ho = sho[hIdx]!;
          let holeUnassigned = true;
          for (let s2Idx = 0; s2Idx < newShapes.length; s2Idx++) {
            if (isPointInsidePolygon(ho.p, newShapes[s2Idx]!.p)) {
              if (sIdx !== s2Idx) toChange++;
              if (holeUnassigned) {
                holeUnassigned = false;
                betterShapeHoles[s2Idx]!.push(ho);
              } else {
                ambiguous = true;
              }
            }
          }
          if (holeUnassigned) {
            betterShapeHoles[sIdx]!.push(ho);
          }
        }
      }
      if (toChange > 0 && ambiguous === false) {
        newShapeHoles = betterShapeHoles;
      }
    }

    for (let i = 0, il = newShapes.length; i < il; i++) {
      const tmpShape = newShapes[i]!.s;
      shapes.push(tmpShape);
      const tmpHoles = newShapeHoles[i]!;
      for (let j = 0, jl = tmpHoles.length; j < jl; j++) {
        tmpShape.holes.push(tmpHoles[j]!.h);
      }
    }
    return shapes;
  }
}

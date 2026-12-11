import { Euler, Matrix4, Quaternion, Vector3 } from './vector';

export class EventDispatcher {
  addEventListener(_type: string, _fn: (...args: any[]) => void): void {}
  removeEventListener(_type: string, _fn: (...args: any[]) => void): void {}
  dispatchEvent(_event: unknown): void {}
}

/** 32-bit layer mask. Bit ops per three r180 Layers (enableAll → -1, set → unsigned, both preserved). */
export class Layers {
  mask = 1 | 0;
  set(layer: number): void {
    this.mask = ((1 << layer) | 0) >>> 0;
  }
  enable(layer: number): void {
    this.mask |= (1 << layer) | 0;
  }
  disable(layer: number): void {
    this.mask &= ~((1 << layer) | 0);
  }
  enableAll(): void {
    this.mask = 0xffffffff | 0;
  }
  disableAll(): void {
    this.mask = 0;
  }
  test(layers: Layers): boolean {
    return (this.mask & layers.mask) !== 0;
  }
  isEnabled(layer: number): boolean {
    return (this.mask & ((1 << layer) | 0)) !== 0;
  }
  toggle(layer: number): void {
    this.mask ^= (1 << layer) | 0;
  }
}

const X_AXIS = new Vector3(1, 0, 0);
const Y_AXIS = new Vector3(0, 1, 0);
const Z_AXIS = new Vector3(0, 0, 1);

/** Scene node. Transform semantics like three r180 Object3D: rotation ↔ quaternion sync; matrix from position / quaternion / scale. */
export class Object3D extends EventDispatcher {
  name = '';
  uuid = Math.random().toString(36).slice(2);
  type = 'Object3D';
  visible = true;
  frustumCulled = true;
  castShadow = false;
  receiveShadow = false;
  matrixAutoUpdate = true;
  matrixWorldAutoUpdate = true;
  matrixWorldNeedsUpdate = false;
  renderOrder = 0;
  position = new Vector3();
  rotation = new Euler();
  quaternion = new Quaternion();
  scale = new Vector3(1, 1, 1);
  up = new Vector3(0, 1, 0);
  children: Object3D[] = [];
  parent: Object3D | null = null;
  userData: Record<string, any> = {};
  layers = new Layers();
  matrix = new Matrix4();
  matrixWorld = new Matrix4();
  matrixWorldInverse = new Matrix4();
  modelViewMatrix = new Matrix4();
  normalMatrix = new Matrix4();
  onBeforeRender?: (...args: any[]) => void;
  onAfterRender?: (...args: any[]) => void;

  constructor() {
    super();
    this.bindRotationSync();
  }

  /** rotation ↔ quaternion sync; syncing prevents callback loops. Rebind after clone. */
  private bindRotationSync(): void {
    let syncing = false;
    this.rotation._onChange(() => {
      if (syncing) {
        return;
      }
      syncing = true;
      this.quaternion.setFromEuler(this.rotation);
      syncing = false;
    });
    this.quaternion._onChange(() => {
      if (syncing) {
        return;
      }
      syncing = true;
      this.rotation.setFromQuaternion(this.quaternion, this.rotation.order);
      syncing = false;
    });
  }

  add(...objs: Object3D[]): this {
    for (const o of objs) {
      if (o === this) {
        continue;
      }
      o.removeFromParent();
      o.parent = this;
      this.children.push(o);
    }
    return this;
  }
  remove(...objs: Object3D[]): this {
    for (const o of objs) {
      const i = this.children.indexOf(o);
      if (i >= 0) {
        this.children.splice(i, 1);
        o.parent = null;
      }
    }
    return this;
  }
  clear(): this {
    for (const c of this.children) {
      c.parent = null;
    }
    this.children.length = 0;
    return this;
  }
  /** Reparent under this while preserving world transform. */
  attach(obj: Object3D): this {
    this.updateWorldMatrix(true, false);
    const m = new Matrix4().copy(this.matrixWorld).invert();
    if (obj.parent) {
      obj.parent.updateWorldMatrix(true, false);
      m.multiply(obj.parent.matrixWorld);
    }
    obj.applyMatrix4(m);
    obj.removeFromParent();
    obj.parent = this;
    this.children.push(obj);
    obj.updateWorldMatrix(false, true);
    return this;
  }
  traverse(fn: (obj: Object3D) => void): void {
    fn(this);
    for (const c of this.children) {
      c.traverse(fn);
    }
  }
  traverseVisible(fn: (obj: Object3D) => void): void {
    if (!this.visible) {
      return;
    }
    fn(this);
    for (const c of this.children) {
      c.traverseVisible(fn);
    }
  }
  traverseAncestors(fn: (obj: Object3D) => void): void {
    let p = this.parent;
    while (p) {
      fn(p);
      p = p.parent;
    }
  }
  updateMatrix(): void {
    this.matrix.compose(this.position, this.quaternion, this.scale);
    this.matrixWorldNeedsUpdate = true;
  }
  updateMatrixWorld(force = false): void {
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    if (this.matrixWorldNeedsUpdate || force) {
      if (this.matrixWorldAutoUpdate) {
        if (this.parent === null) {
          this.matrixWorld.copy(this.matrix);
        } else {
          this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
        }
      }
      this.matrixWorldNeedsUpdate = false;
      force = true;
    }
    for (const c of this.children) {
      if (c.matrixWorldAutoUpdate || force) {
        c.updateMatrixWorld(force);
      }
    }
  }
  updateWorldMatrix(updateParents = false, updateChildren = false): void {
    if (updateParents && this.parent) {
      this.parent.updateWorldMatrix(true, false);
    }
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    if (this.matrixWorldAutoUpdate) {
      if (this.parent === null) {
        this.matrixWorld.copy(this.matrix);
      } else {
        this.matrixWorld.multiplyMatrices(this.parent.matrixWorld, this.matrix);
      }
    }
    if (updateChildren) {
      for (const c of this.children) {
        c.updateWorldMatrix(false, true);
      }
    }
  }
  /** Object +Z looks at target; cameras/lights use -Z (three). */
  lookAt(x: number | Vector3, y?: number, z?: number): void {
    const target = typeof x === 'object' ? x.clone() : new Vector3(x, y ?? 0, z ?? 0);
    this.updateWorldMatrix(true, false);
    const position = new Vector3().setFromMatrixPosition(this.matrixWorld);
    const m = new Matrix4();
    const self = this as unknown as { isCamera?: boolean; isLight?: boolean };
    if (self.isCamera || self.isLight) {
      m.lookAt(position, target, this.up);
    } else {
      m.lookAt(target, position, this.up);
    }
    this.quaternion.setFromRotationMatrix(m);
    if (this.parent) {
      m.extractRotation(this.parent.matrixWorld);
      const q = new Quaternion().setFromRotationMatrix(m);
      this.quaternion.premultiply(q.invert());
    }
  }
  rotateOnAxis(axis: Vector3, angle: number): this {
    this.quaternion.multiply(new Quaternion().setFromAxisAngle(axis, angle));
    return this;
  }
  rotateOnWorldAxis(axis: Vector3, angle: number): this {
    this.quaternion.premultiply(new Quaternion().setFromAxisAngle(axis, angle));
    return this;
  }
  rotateX(angle: number): this {
    return this.rotateOnAxis(X_AXIS, angle);
  }
  rotateY(angle: number): this {
    return this.rotateOnAxis(Y_AXIS, angle);
  }
  rotateZ(angle: number): this {
    return this.rotateOnAxis(Z_AXIS, angle);
  }
  translateOnAxis(axis: Vector3, distance: number): this {
    this.position.add(axis.clone().applyQuaternion(this.quaternion).multiplyScalar(distance));
    return this;
  }
  translateX(distance: number): this {
    return this.translateOnAxis(X_AXIS, distance);
  }
  translateY(distance: number): this {
    return this.translateOnAxis(Y_AXIS, distance);
  }
  translateZ(distance: number): this {
    return this.translateOnAxis(Z_AXIS, distance);
  }
  applyMatrix4(m: Matrix4): this {
    if (this.matrixAutoUpdate) {
      this.updateMatrix();
    }
    this.matrix.premultiply(m);
    this.matrix.decompose(this.position, this.quaternion, this.scale);
    return this;
  }
  applyQuaternion(q: Quaternion): this {
    this.quaternion.premultiply(q);
    return this;
  }
  setRotationFromEuler(e: Euler): this {
    this.quaternion.setFromEuler(e);
    return this;
  }
  setRotationFromQuaternion(q: Quaternion): this {
    this.quaternion.copy(q);
    return this;
  }
  getWorldPosition(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return target.setFromMatrixPosition(this.matrixWorld);
  }
  getWorldQuaternion(target: Quaternion): Quaternion {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(new Vector3(), target, new Vector3());
    return target;
  }
  getWorldScale(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    this.matrixWorld.decompose(new Vector3(), new Quaternion(), target);
    return target;
  }
  /** World +Z axis (cameras override to -Z). */
  getWorldDirection(target: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    const e = this.matrixWorld.elements;
    return target.set(e[8], e[9], e[10]).normalize();
  }
  localToWorld(v: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return v.applyMatrix4(this.matrixWorld);
  }
  worldToLocal(v: Vector3): Vector3 {
    this.updateWorldMatrix(true, false);
    return v.applyMatrix4(new Matrix4().copy(this.matrixWorld).invert());
  }
  getObjectByName(name: string): Object3D | undefined {
    return this.getObjectByProperty('name', name);
  }
  getObjectByProperty(name: string, value: unknown): Object3D | undefined {
    if ((this as unknown as Record<string, unknown>)[name] === value) {
      return this;
    }
    for (const c of this.children) {
      const found = c.getObjectByProperty(name, value);
      if (found) {
        return found;
      }
    }
    return undefined;
  }
  /**
   * Skips subclass ctor (InstancedMesh etc. require args): copy fields, fresh transform objects,
   * shared geometry/material refs like three.
   */
  clone(recursive = true): this {
    const c = Object.assign(Object.create(Object.getPrototypeOf(this)), this) as this;
    c.uuid = Math.random().toString(36).slice(2);
    c.position = this.position.clone();
    c.rotation = new Euler();
    c.quaternion = new Quaternion();
    c.scale = this.scale.clone();
    c.up = this.up.clone();
    c.matrix = this.matrix.clone();
    c.matrixWorld = this.matrixWorld.clone();
    c.matrixWorldInverse = this.matrixWorldInverse.clone();
    c.modelViewMatrix = this.modelViewMatrix.clone();
    c.normalMatrix = this.normalMatrix.clone();
    c.layers = new Layers();
    c.layers.mask = this.layers.mask;
    c.userData = JSON.parse(JSON.stringify(this.userData));
    c.children = [];
    c.parent = null;
    c.bindRotationSync();
    c.rotation.order = this.rotation.order;
    c.quaternion.copy(this.quaternion);
    if (recursive) {
      for (const child of this.children) {
        c.add(child.clone(true));
      }
    }
    return c;
  }
  copy(source: Object3D, recursive = true): this {
    this.name = source.name;
    this.up.copy(source.up);
    this.position.copy(source.position);
    this.rotation.order = source.rotation.order;
    this.quaternion.copy(source.quaternion);
    this.scale.copy(source.scale);
    this.matrix.copy(source.matrix);
    this.matrixWorld.copy(source.matrixWorld);
    this.matrixAutoUpdate = source.matrixAutoUpdate;
    this.matrixWorldAutoUpdate = source.matrixWorldAutoUpdate;
    this.matrixWorldNeedsUpdate = source.matrixWorldNeedsUpdate;
    this.layers.mask = source.layers.mask;
    this.visible = source.visible;
    this.castShadow = source.castShadow;
    this.receiveShadow = source.receiveShadow;
    this.frustumCulled = source.frustumCulled;
    this.renderOrder = source.renderOrder;
    this.userData = JSON.parse(JSON.stringify(source.userData));
    if (recursive) {
      for (const child of source.children) {
        this.add(child.clone(true));
      }
    }
    return this;
  }
  removeFromParent(): this {
    if (this.parent) {
      this.parent.remove(this);
    }
    return this;
  }
}

export class Group extends Object3D {
  readonly isGroup = true;
  override type = 'Group';
}

export class Scene extends Object3D {
  readonly isScene = true;
  override type = 'Scene';
  background: any = null;
  environment: any = null;
  environmentIntensity = 1;
  fog: any = null;
  overrideBackground: any = null;
}

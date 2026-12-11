import { Color, Matrix4, Vector2, Vector3 } from './vector';
import { Object3D } from './scene-graph';
import type { WebGLRenderTarget } from './textures';

export class PerspectiveCamera extends Object3D {
  readonly isCamera = true;
  readonly isPerspectiveCamera = true;
  override type = 'PerspectiveCamera';
  fov: number;
  aspect: number;
  near: number;
  far: number;
  zoom = 1;
  focus = 10;
  filmGauge = 35;
  filmOffset = 0;
  /** Present so shadow.camera unions can read ortho-style frustum fields. */
  left = 0;
  right = 0;
  top = 0;
  bottom = 0;
  view: {
    enabled: boolean;
    fullWidth: number;
    fullHeight: number;
    offsetX: number;
    offsetY: number;
    width: number;
    height: number;
  } | null = null;
  projectionMatrix = new Matrix4();
  projectionMatrixInverse = new Matrix4();
  override matrixWorldInverse = new Matrix4();
  constructor(fov = 50, aspect = 1, near = 0.1, far = 2000) {
    super();
    this.fov = fov;
    this.aspect = aspect;
    this.near = near;
    this.far = far;
    this.updateProjectionMatrix();
  }
  /** Same as three r180 PerspectiveCamera.updateProjectionMatrix (zoom / view / filmOffset). */
  updateProjectionMatrix(): void {
    const near = this.near;
    let top = (near * Math.tan((Math.PI / 180) * 0.5 * this.fov)) / this.zoom;
    let height = 2 * top;
    let width = this.aspect * height;
    let left = -0.5 * width;
    const view = this.view;
    if (view !== null && view.enabled) {
      const fullWidth = view.fullWidth;
      const fullHeight = view.fullHeight;
      left += (view.offsetX * width) / fullWidth;
      top -= (view.offsetY * height) / fullHeight;
      width *= view.width / fullWidth;
      height *= view.height / fullHeight;
    }
    if (this.filmOffset !== 0) {
      left += (near * this.filmOffset) / this.getFilmWidth();
    }
    this.projectionMatrix.makePerspective(left, left + width, top, top - height, near, this.far);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
  /** Camera looks down -Z (three). */
  override getWorldDirection(target: Vector3): Vector3 {
    return super.getWorldDirection(target).negate();
  }
  override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }
  override updateWorldMatrix(updateParents = false, updateChildren = false): void {
    super.updateWorldMatrix(updateParents, updateChildren);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }
  setFocalLength(_focalLength: number): void {}
  getFocalLength(): number {
    return 0;
  }
  getEffectiveFOV(): number {
    return this.fov;
  }
  getFilmWidth(): number {
    return this.filmGauge;
  }
  getFilmHeight(): number {
    return this.filmGauge;
  }
  setViewOffset(
    _fullWidth: number,
    _fullHeight: number,
    _x: number,
    _y: number,
    _width: number,
    _height: number,
  ): void {}
  clearViewOffset(): void {}
  getViewBounds(_distance: number, _minTarget: Vector2, _maxTarget: Vector2): void {}
  override clone(recursive?: boolean): this {
    return super.clone(recursive);
  }
}

export class OrthographicCamera extends Object3D {
  readonly isCamera = true;
  readonly isOrthographicCamera = true;
  override type = 'OrthographicCamera';
  left: number;
  right: number;
  top: number;
  bottom: number;
  near: number;
  far: number;
  zoom = 1;
  view: PerspectiveCamera['view'] = null;
  projectionMatrix = new Matrix4();
  projectionMatrixInverse = new Matrix4();
  override matrixWorldInverse = new Matrix4();
  constructor(left = -1, right = 1, top = 1, bottom = -1, near = 0.1, far = 2000) {
    super();
    this.left = left;
    this.right = right;
    this.top = top;
    this.bottom = bottom;
    this.near = near;
    this.far = far;
    this.updateProjectionMatrix();
  }
  /** Same as three r180 OrthographicCamera.updateProjectionMatrix (no view offset). */
  updateProjectionMatrix(): void {
    const dx = (this.right - this.left) / (2 * this.zoom);
    const dy = (this.top - this.bottom) / (2 * this.zoom);
    const cx = (this.right + this.left) / 2;
    const cy = (this.top + this.bottom) / 2;
    this.projectionMatrix.makeOrthographic(cx - dx, cx + dx, cy + dy, cy - dy, this.near, this.far);
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
  /** Camera looks down -Z (three). */
  override getWorldDirection(target: Vector3): Vector3 {
    return super.getWorldDirection(target).negate();
  }
  override updateMatrixWorld(force = false): void {
    super.updateMatrixWorld(force);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }
  override updateWorldMatrix(updateParents = false, updateChildren = false): void {
    super.updateWorldMatrix(updateParents, updateChildren);
    this.matrixWorldInverse.copy(this.matrixWorld).invert();
  }
  setViewOffset(
    _fullWidth: number,
    _fullHeight: number,
    _x: number,
    _y: number,
    _width: number,
    _height: number,
  ): void {}
  clearViewOffset(): void {}
}

export type Camera = PerspectiveCamera | OrthographicCamera;

export class StereoCamera {
  type = 'StereoCamera';
  aspect = 1;
  eyeSep = 0.064;
  cameraL = new PerspectiveCamera();
  cameraR = new PerspectiveCamera();
  update(_c: PerspectiveCamera): void {}
}

export class LightShadow {
  camera: Camera;
  bias = 0;
  normalBias = 0;
  radius = 1;
  blurSamples = 8;
  mapSize = new Vector2(512, 512);
  map: WebGLRenderTarget | null = null;
  mapPass: WebGLRenderTarget | null = null;
  matrix = new Matrix4();
  autoUpdate = true;
  needsUpdate = false;
  constructor(camera: Camera = new OrthographicCamera()) {
    this.camera = camera;
  }
  getViewportCount(): number {
    return 1;
  }
  getFrameExtents(): Vector2 {
    return new Vector2(1, 1);
  }
  dispose(): void {}
  copy(_source: LightShadow): this {
    return this;
  }
  clone(): LightShadow {
    return new LightShadow();
  }
}

export class Light extends Object3D {
  readonly isLight = true;
  override type = 'Light';
  color = new Color(0xffffff);
  intensity = 1;
  shadow = new LightShadow();
  constructor(color: number | string | Color = 0xffffff, intensity = 1) {
    super();
    if (color instanceof Color) {
      this.color = color;
    } else {
      this.color = new Color(color as number);
    }
    this.intensity = intensity;
  }
  dispose(): void {}
}

export class PointLight extends Light {
  readonly isPointLight = true;
  override type = 'PointLight';
  distance = 0;
  decay = 2;
  override shadow = new LightShadow(new PerspectiveCamera(90, 1, 0.5, 500));
  constructor(color: number | string | Color = 0xffffff, intensity = 1, distance = 0, decay = 2) {
    super(color, intensity);
    this.distance = distance;
    this.decay = decay;
  }
  get power(): number {
    return this.intensity;
  }
  set power(v: number) {
    this.intensity = v;
  }
}

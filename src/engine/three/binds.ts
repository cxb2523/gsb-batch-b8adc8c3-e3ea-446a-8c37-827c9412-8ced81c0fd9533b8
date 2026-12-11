/**
 * Local Three-compatible surface — no `three` package at runtime.
 * Game systems keep familiar imports; GPU owns the canvas.
 */

export {
  Vector2,
  Vector3,
  Vector4,
  Color,
  Euler,
  Quaternion,
  Matrix4,
  MathUtils,
} from '../math/vector';

export {
  Object3D,
  Group,
  Scene,
  BufferAttribute,
  InterleavedBufferAttribute,
  Float32BufferAttribute,
  InstancedBufferAttribute,
  BufferGeometry,
  InstancedBufferGeometry,
  Material,
  MeshBasicMaterial,
  MeshStandardMaterial,
  MeshLambertMaterial,
  MeshPhongMaterial,
  MeshPhysicalMaterial,
  ShaderMaterial,
  Mesh,
  InstancedMesh,
  SkinnedMesh,
  Line,
  Points,
  Sprite,
  Bone,
  Skeleton,
  PerspectiveCamera,
  OrthographicCamera,
  PointLight,
  Texture,
  CanvasTexture,
  DataTexture,
  Source,
  WebGLRenderTarget,
  Timer,
  Box3,
  Sphere,
  Plane,
  AudioContext,
} from '../math/stubs';

export {
  BoxGeometry,
  PlaneGeometry,
  SphereGeometry,
  CylinderGeometry,
  ConeGeometry,
  RingGeometry,
  TorusGeometry,
  CapsuleGeometry,
  LatheGeometry,
  OctahedronGeometry,
} from '../math/geometries';

export { Shape, Path, ShapeUtils, CatmullRomCurve3 } from '../math/curves';

export { ExtrudeGeometry, ShapeGeometry, TubeGeometry } from '../math/shape-geometries';

export type { Camera, AttributeGPUType, EulerOrder, Side } from '../math/stubs';

export * from './constants';

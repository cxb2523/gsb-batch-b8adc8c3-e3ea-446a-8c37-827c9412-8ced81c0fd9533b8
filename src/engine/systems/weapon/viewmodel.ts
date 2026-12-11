import type { EulerOrder } from 'three';
import {
  Euler,
  Quaternion,
  MeshStandardMaterial,
  Vector3,
  BufferGeometry,
} from '../../three/binds';
import { saturate } from '../../core/prelude';
import { TR4_RIG_SPEC } from './rig-spec';

const viewmodelTriangleCount = (geo: BufferGeometry): number => {
  const indexed = geo.index ? geo.index.count : geo.attributes['position']?.count;
  return (indexed ?? 0) / 3;
};
const viewmodelRainAmountUniform = { value: 1 };
const rifleDetail = function rifleDetail(material: MeshStandardMaterial, kind: number) {
  return (
    // WebGPU renderer reads these (rifle detail in gpu/scene-draw.ts)
    (material.userData['rifleDetail'] = { kind, rain: viewmodelRainAmountUniform }), material
  );
};
const ViewmodelTmpVecB = Vector3,
  ViewmodelTmpQuat = Quaternion,
  viewmodelIdlePose = TR4_RIG_SPEC.idle,
  viewmodelSightPose = TR4_RIG_SPEC.ads,
  viewmodelAimPose = TR4_RIG_SPEC.sprint,
  viewmodelSmootherstep = (t: number): number => (
    (t = saturate(t)),
    t * t * t * (t * (6 * t - 15) + 10)
  ),
  viewmodelSpring = (stiffness: number, damping: number) => ({
    x: 0,
    v: 0,
    k: stiffness,
    c: damping,
  });
interface ViewmodelSpring {
  x: number;
  v: number;
  k: number;
  c: number;
}
const viewmodelSplitSegment = function viewmodelSplitSegment(
  spring: ViewmodelSpring,
  target: number,
  dt: number,
): number {
  const steps = dt > 0.012 ? Math.ceil(dt / 0.008) : 1,
    stepDt = dt / steps;
  for (let i = 0; i < steps; i += 1) {
    spring.v += ((target - spring.x) * spring.k - spring.v * spring.c) * stepDt;
    spring.x += spring.v * stepDt;
  }
  return spring.x;
};
const viewmodelEulerToQuat = (
  x: number,
  y: number,
  z: number,
  order: EulerOrder = 'XYZ',
): Quaternion => new ViewmodelTmpQuat().setFromEuler(new Euler(x, y, z, order));
export {
  rifleDetail,
  viewmodelAimPose,
  viewmodelEulerToQuat,
  viewmodelIdlePose,
  viewmodelRainAmountUniform,
  viewmodelSightPose,
  viewmodelSmootherstep,
  viewmodelSplitSegment,
  viewmodelSpring,
  ViewmodelTmpQuat,
  ViewmodelTmpVecB,
  viewmodelTriangleCount,
};

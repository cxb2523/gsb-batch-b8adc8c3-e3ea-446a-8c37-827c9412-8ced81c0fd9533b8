/**
 * Seagulls: Draw all the birds in a grid, and the flight is calculated in the shader (gpu/wgsl/custom/seabirds.wgsl).
 * A bird has the body shape of a herring gull: wingspan 1.5 m, body length 0.6 m, wings divided into two sections: inner wing and outer wing (the outer wing tips are swept back).
 */
import { createRng } from '../core/prelude';
import {
  SEABIRD_ELBOW as ELBOW,
  SEABIRD_PATH_SHAPE as PATH_SHAPE,
  SEABIRD_ROOT as ROOT,
  SEABIRD_WGSL,
} from '../core/seabird-spec';
import {
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  Mesh,
  MeshBasicMaterial,
} from '../three/binds';

/** 一只鸟的三角形（局部 x 朝前、y 朝上、z 沿翼展），左右翼对称。 */
const half: ReadonlyArray<readonly [number, number, number]> = [
  // Inner wing: wing root to elbow
  [0.08, 0, ROOT],
  [-0.09, 0, ROOT],
  [0.05, 0.01, ELBOW],
  [-0.09, 0, ROOT],
  [-0.11, 0.01, ELBOW],
  [0.05, 0.01, ELBOW],
  // Outer wing: elbow to wingtip, wingtip swept back
  [0.05, 0.01, ELBOW],
  [-0.11, 0.01, ELBOW],
  [-0.2, 0, 0.76],
];
const body: ReadonlyArray<readonly [number, number, number]> = [
  // Body: diamond-shaped from head to tail, with a small piece of tail
  [0.3, 0.02, 0],
  [0, 0.04, 0.05],
  [0, 0.04, -0.05],
  [0, 0.04, 0.05],
  [-0.24, 0.02, 0],
  [0, 0.04, -0.05],
  [-0.2, 0.02, 0],
  [-0.32, 0.02, 0.07],
  [-0.32, 0.02, -0.07],
];
const BIRD = [...body, ...half, ...half.map(([x, y, z]) => [x, y, -z] as const)];

export { PATH_SHAPE, SEABIRD_WGSL };

/**
 * Three flocks of birds: the range of the route center [x0, x1, y0, y1, z0, z1], the radius range, and how many birds. The range allows for course swing and half a wingspan,
 * To prevent birds from touching the freighter (shipEnvelope of world/cargo-ship-berth.ts) and two cranes (craneEnvelope of world/quay-crane.ts), seabirds.test.ts checks:
 * One group was flying low over the water to the north of the crane, one group was flying over the open water to the east of the freighter, and one group was circling over the pier above the top of the crane.
 */
export const FLOCKS: ReadonlyArray<{
  box: readonly number[];
  radius: readonly [number, number];
  count: number;
}> = [
  { box: [50, 72, 8, 14, 16, 40], radius: [6, 10], count: 4 },
  { box: [67, 81, 10, 18, -40, -18], radius: [8, 14], count: 4 },
  { box: [5, 30, 40, 46, 12, 25], radius: [12, 20], count: 4 },
];

/** Build a seagull grid; uTime is a shared time (the same as the light batch). */
export const buildSeabirds = (uTime: { value: number }): Mesh => {
  const rand = createRng(7_303),
    pos: number[] = [],
    path: number[] = [],
    flight: number[] = [],
    between = (a: number, b: number) => a + (b - a) * rand();
  for (const { box, radius, count } of FLOCKS) {
    for (let i = 0; i < count; i += 1) {
      const r = between(...radius),
        // The angular velocity is converted to the average speed of 7–10 m/s (the speed at which seagulls cruise); the circumference of an ellipse is approximately 2π × 0.8 r
        omega = (between(7, 10) / (0.8 * r)) * (rand() < 0.5 ? -1 : 1),
        bird = [between(box[0]!, box[1]!), between(box[2]!, box[3]!), between(box[4]!, box[5]!), r],
        wings = [omega, rand() * Math.PI * 2, between(10, 14), between(0.18, 0.32)];
      for (const [x, y, z] of BIRD) {
        pos.push(x, y, z);
        path.push(...bird);
        flight.push(...wings);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new Float32BufferAttribute(pos, 3));
  geo.setAttribute('aPath', new Float32BufferAttribute(path, 4));
  geo.setAttribute('aFlight', new Float32BufferAttribute(flight, 4));
  const mat = new MeshBasicMaterial({
    color: new Color(0.25, 0.26, 0.27),
    side: DoubleSide,
    fog: false,
  });
  mat.userData['gpuSpec'] = 'seabirds';
  mat.userData['shaderUniforms'] = { uTime };
  const mesh = new Mesh(geo, mat);
  // The position is calculated in the shader, and the bounding box is inaccurate: no frustum culling is performed (systems/perf.ts recognizes noCull)
  mesh.frustumCulled = false;
  mesh.userData['noCull'] = true;
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.name = 'seabirds';
  return mesh;
};

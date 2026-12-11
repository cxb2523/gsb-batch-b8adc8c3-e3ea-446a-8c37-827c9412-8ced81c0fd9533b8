/**
 * Two mooring cables for the tender.
 * Each cable starts from a bitt on the ship, passes over the buoy, over the edge of the pier, and is looped to a bitt on the shore. The boat heaves and sways with the waves,
 * The points on the ship are recalculated according to the attitude of the ship every frame, and the mesh of the cable is changed accordingly (the geometry is not reconstructed, only the vertices are changed; the surrounding sphere will be recalculated every time the renderer retransmits).
 */
import type { Material, Object3D } from '../three/binds';
import { BufferAttribute, BufferGeometry, Mesh, Vector3 } from '../three/binds';
import { BOLLARD_ROPE } from '../props/structures/barriers';
import { QUAY } from './quay';
import { ROPE_R } from './rescue-boat';

type P3 = readonly [number, number, number];
/** A cable: points on the ship (several points starting from the bollard, crossing the buoy, local coordinates of the hull), two points on the shore (edge of the pier, bollards, world coordinates). */
export interface MooringLine {
  boat: readonly P3[];
  edge: P3;
  bollard: P3;
}

/** A cable is placed at two points on the shore: the edge of the dock (the cable is passed from the angle steel on the water edge) and the place where the cable is placed on the mooring pile (used for cables on tender boats and cargo ships). */
export const quayEnds = (
  last: Vector3,
  bollardZ: number,
): Pick<MooringLine, 'edge' | 'bollard'> => {
  const bx = QUAY.bollardX,
    clear = QUAY.angle + 0.016,
    ex = QUAY.x + clear,
    ez = bollardZ + (last.z - bollardZ) * ((ex - bx) / (last.x - bx)),
    len = Math.hypot(ex - bx, ez - bollardZ),
    r = BOLLARD_ROPE.r;
  return {
    edge: [ex, QUAY.top + clear, ez],
    bollard: [bx + ((ex - bx) / len) * r, BOLLARD_ROPE.y, bollardZ + ((ez - bollardZ) / len) * r],
  };
};

const RING = 6;
const RING_COS = Array.from({ length: RING }, (_, k) => Math.cos((k / RING) * Math.PI * 2));
const RING_SIN = Array.from({ length: RING }, (_, k) => Math.sin((k / RING) * Math.PI * 2));
/** 船上最后一点到码头边沿那一段分几节、垂多少（按长度的比例，缆是带一点松的）。 */
const SPAN = { steps: 12, sag: 0.035 };
/** Number of points for each cable: on the ship, in the middle of the hanging section, on the edge of the dock and on the bitts. */
const points = (line: MooringLine) => line.boat.length + SPAN.steps + 1;

/**
 * The point at scale t on the drooping section (the last point on the ship to the edge of the pier) and the direction of the cable are the same vertical line as the drawn cable.
 * Points on the ship are calculated according to world coordinates (used when the ship is not moving, such as a freighter).
 */
export const spanPoint = (line: MooringLine, t: number) => {
  const last = new Vector3(...line.boat.at(-1)!),
    edge = new Vector3(...line.edge),
    len = last.distanceTo(edge),
    p = last
      .clone()
      .lerp(edge, t)
      .add(new Vector3(0, -SPAN.sag * len * 4 * t * (1 - t), 0)),
    dir = edge
      .clone()
      .sub(last)
      .add(new Vector3(0, -SPAN.sag * len * 4 * (1 - 2 * t), 0))
      .normalize();
  return { p, dir };
};

const _up = new Vector3(0, 1, 0);
const _alt = new Vector3(1, 0, 0);
const _dir = new Vector3();
const _side = new Vector3();
const _lift = new Vector3();

/** 把一根缆的中心线原地写入 pts（船上的点已在 pts[0..boatCount-1]）。 */
const fillCentreLine = (pts: Vector3[], boatCount: number, edge: P3, bollard: P3): void => {
  const last = pts[boatCount - 1]!;
  const ex = edge[0],
    ey = edge[1],
    ez = edge[2];
  const len = Math.hypot(ex - last.x, ey - last.y, ez - last.z);
  for (let i = 1; i < SPAN.steps; i += 1) {
    const t = i / SPAN.steps;
    const dst = pts[boatCount - 1 + i]!;
    dst.set(
      last.x + (ex - last.x) * t,
      last.y + (ey - last.y) * t - SPAN.sag * len * 4 * t * (1 - t),
      last.z + (ez - last.z) * t,
    );
  }
  pts[boatCount - 1 + SPAN.steps]!.set(ex, ey, ez);
  pts[boatCount + SPAN.steps]!.set(bollard[0], bollard[1], bollard[2]);
};

/** Sweep the circular tube along the centerline: each point circles RING vertices, and the cross section is perpendicular to the direction of two adjacent points. */
const writeTube = (
  pts: Vector3[],
  pos: Float32Array,
  nrm: Float32Array,
  at: number,
  radius: number,
) => {
  const lastIdx = pts.length - 1;
  for (let i = 0; i <= lastIdx; i += 1) {
    const p = pts[i]!;
    const next = pts[i < lastIdx ? i + 1 : lastIdx]!;
    const prev = pts[i > 0 ? i - 1 : 0]!;
    _dir.subVectors(next, prev).normalize();
    _side.crossVectors(_dir, Math.abs(_dir.y) > 0.95 ? _alt : _up).normalize();
    _lift.crossVectors(_side, _dir);
    for (let k = 0; k < RING; k += 1) {
      const c = RING_COS[k]!;
      const s = RING_SIN[k]!;
      const nx = _side.x * c + _lift.x * s;
      const ny = _side.y * c + _lift.y * s;
      const nz = _side.z * c + _lift.z * s;
      const o = (at + i * RING + k) * 3;
      pos[o] = p.x + nx * radius;
      pos[o + 1] = p.y + ny * radius;
      pos[o + 2] = p.z + nz * radius;
      nrm[o] = nx;
      nrm[o + 1] = ny;
      nrm[o + 2] = nz;
    }
  }
};

/** The triangle of each cable: two adjacent turns are connected to form a quadrilateral. */
const tubeIndex = (lines: readonly MooringLine[], starts: readonly number[]) => {
  const index: number[] = [];
  lines.forEach((line, l) => {
    for (let i = 0; i < points(line) - 1; i += 1) {
      for (let k = 0; k < RING; k += 1) {
        const a = (starts[l]! + i) * RING + k,
          b = (starts[l]! + i) * RING + ((k + 1) % RING);
        index.push(a, a + RING, b, b, a + RING, b + RING);
      }
    }
  });
  return index;
};

/** Build the cable grid (world coordinates, the layer hanging in the scene that does not move with the ship); update transfers the hull layer and calls it every frame. radius is the cable radius. */
export const createMooring = (lines: readonly MooringLine[], mat: Material, radius = ROPE_R) => {
  const starts = lines.map((_, l) => lines.slice(0, l).reduce((n, line) => n + points(line), 0)),
    verts = lines.reduce((n, line) => n + points(line), 0) * RING,
    pos = new Float32Array(verts * 3),
    nrm = new Float32Array(verts * 3),
    geo = new BufferGeometry(),
    posAttr = new BufferAttribute(pos, 3),
    nrmAttr = new BufferAttribute(nrm, 3),
    linePts = lines.map((line) => Array.from({ length: points(line) }, () => new Vector3()));
  geo.setAttribute('position', posAttr);
  geo.setAttribute('normal', nrmAttr);
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(verts * 2), 2));
  geo.setIndex(tubeIndex(lines, starts));
  const mesh = new Mesh(geo, mat);
  mesh.name = 'mooring';
  mesh.castShadow = false;
  const update = (hull: Object3D) => {
    // The frame of the parent layer (the root of the ship) has just been moved: even the parent layer is updated together so that the points on the ship are not one frame behind.
    hull.updateWorldMatrix(true, false);
    for (let l = 0; l < lines.length; l += 1) {
      const line = lines[l]!;
      const pts = linePts[l]!;
      const boat = line.boat;
      for (let i = 0; i < boat.length; i += 1) {
        const bp = boat[i]!;
        pts[i]!.set(bp[0], bp[1], bp[2]).applyMatrix4(hull.matrixWorld);
      }
      fillCentreLine(pts, boat.length, line.edge, line.bollard);
      writeTube(pts, pos, nrm, starts[l]! * RING, radius);
    }
    posAttr.needsUpdate = true;
    nrmAttr.needsUpdate = true;
  };
  return { mesh, update };
};

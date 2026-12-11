/**
 * Shots fired by spotter: visible slow-speed energy bomb, flying forward at each frame Contemporary, Rate of impact on the wall, and slashing the player's blood.
 *
 * LIFE, BODY, LOOK, 6 sides of the bat, EPS. Appearance is reset with Registries when 9c Competencies are redone.
 *
 * The nearest distance between the frame and the player ' s body (a vertical section from the waist to Claimants, thick HIT RADIUS) is less than the thickness of the body, if any.
 * It is painted as a stretching light bar (an example grid) with a length of up to MAX LEN as it just Transjects.
 */
import {
  CylinderGeometry,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from '../../three/binds';
import type { Material } from 'three';
import { POOLS } from './tuning';

interface Bolt {
  active: boolean;
  life: number;
  len: number;
  pos: Vector3;
  dir: Vector3;
  from: Vector3;
}
interface Player {
  alive?: boolean;
  pos: Vector3;
  crouching?: boolean;
  damage(amount: number, from: Vector3): void;
}
interface WallHit {
  dist: number;
  point: Vector3;
  normal: Vector3;
  surface?: string;
}

/** How long does a single bullet last (s, far away) fly?*/
const LIFE = 1.3;
/** Player body: From feet up to height (m, standing, crouching) and thick (m, radius).*/
const BODY = { from: 0.35, stand: 1.5, crouch: 1, radius: 0.36 } as const;
/** Thickness (m, end, 249 m), maximum (m), minimum (in Consciousness of 1 m ratio, does not shrink to a point when loaded).*/
const LOOK = { tail: 0.016, head: 0.03, maxLen: 1.5, minScale: 0.2 } as const;

const EPS = 1e-9;

/**
 * squared the nearest distance between p0-p1, q0-q1. § 5.1.9 of Ericson's Real-Time Collision Protection
 * ClosestPtSegmentSegment; EPS is the threshold for determination of the "degraded segment to point / parallel line".
 */
export const segmentGap2 = (p0: Vector3, p1: Vector3, q0: Vector3, q1: Vector3) => {
  const ux = p1.x - p0.x,
    uy = p1.y - p0.y,
    uz = p1.z - p0.z,
    vx = q1.x - q0.x,
    vy = q1.y - q0.y,
    vz = q1.z - q0.z,
    wx = p0.x - q0.x,
    wy = p0.y - q0.y,
    wz = p0.z - q0.z,
    a = ux * ux + uy * uy + uz * uz,
    b = ux * vx + uy * vy + uz * vz,
    c = vx * vx + vy * vy + vz * vz,
    d = ux * wx + uy * wy + uz * wz,
    e = vx * wx + vy * wy + vz * wz,
    clamp = (x: number) => Math.min(1, Math.max(0, x));
  let s = 0,
    t = 0;
  if (a <= EPS && c <= EPS) {
    s = t = 0;
  } else if (a <= EPS) {
    t = clamp(e / c);
  } else if (c <= EPS) {
    s = clamp(-d / a);
  } else {
    const den = a * c - b * b;
    // First take the parameters on p (take 0 when the two lines are parallel Moratorium) and then ask for q, and then recalculate Meetings on p when exceeding the end point
    s = den > EPS ? clamp((b * e - c * d) / den) : 0;
    t = (b * s + e) / c;
    if (t < 0) {
      t = 0;
      s = clamp(-d / a);
    } else if (t > 1) {
      t = 1;
      s = clamp((b - d) / a);
    }
  }
  const gx = wx + ux * s - vx * t,
    gy = wy + uy * s - vy * t,
    gz = wz + uz * s - vz * t;
  return gx * gx + gy * gy + gz * gz;
};

export const createBolts = (deps: {
  material: Material;
  speed: number;
  damage: number;
  player: () => Player | null;
  raycast: (origin: Vector3, dir: Vector3, dist: number) => WallHit | null;
  /** On the wall, on the floor.*/
  impact: (hit: WallHit, dir: Vector3) => void;
}) => {
  const bolts: Bolt[] = Array.from({ length: POOLS.bolts }, () => ({
      active: false,
      life: 0,
      len: 0,
      pos: new Vector3(),
      dir: new Vector3(),
      from: new Vector3(),
    })),
    geo = new CylinderGeometry(LOOK.tail, LOOK.head, 1, 6, 1),
    end = new Vector3(),
    hipAt = new Vector3(),
    headAt = new Vector3(),
    spin = new Quaternion(),
    stretch = new Vector3(),
    matrix = new Matrix4(),
    alongZ = new Vector3(0, 0, 1);
  // Light rod follows -z long from origin (head on in bullet position, in back)
  geo.rotateX(Math.PI / 2);
  geo.translate(0, 0, -0.5);
  const mesh = new InstancedMesh(geo, deps.material, POOLS.bolts);
  mesh.frustumCulled = false;
  mesh.castShadow = mesh.receiveShadow = false;
  mesh.count = 0;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);

  /** This frame bomb flew from b.pos to end, wiped it off the player.*/
  const grazes = (b: Bolt, p: Player) => {
    hipAt.set(p.pos.x, p.pos.y + BODY.from, p.pos.z);
    headAt.set(p.pos.x, p.pos.y + (p.crouching ? BODY.crouch : BODY.stand), p.pos.z);
    return segmentGap2(b.pos, end, hipAt, headAt) < BODY.radius * BODY.radius;
  };

  return {
    mesh,
    bolts,
    fire(origin: Vector3, dir: Vector3) {
      const b = bolts.find((x) => !x.active);
      if (!b) return;
      b.active = true;
      b.life = LIFE;
      b.len = 0;
      b.pos.copy(origin);
      b.from.copy(origin);
      b.dir.copy(dir);
    },
    update(dt: number) {
      const p = deps.player();
      let n = 0;
      for (const b of bolts) {
        if (!b.active) continue;
        const step = deps.speed * dt,
          wall = deps.raycast(b.pos, b.dir, step),
          travel = wall ? wall.dist : step;
        b.life -= dt;
        end.copy(b.pos).addScaledVector(b.dir, travel);
        if (p && p.alive !== false && grazes(b, p)) {
          p.damage(deps.damage, b.from);
          b.active = false;
          continue;
        }
        if (wall) {
          deps.impact(wall, b.dir);
          b.active = false;
          continue;
        }
        if (b.life <= 0) {
          b.active = false;
          continue;
        }
        b.pos.copy(end);
        b.len = Math.min(LOOK.maxLen, b.len + step);
        spin.setFromUnitVectors(alongZ, b.dir);
        stretch.set(1, 1, Math.max(LOOK.minScale, b.len));
        matrix.compose(b.pos, spin, stretch);
        mesh.setMatrixAt(n, matrix);
        n += 1;
      }
      if (n || mesh.count) {
        mesh.count = n;
        mesh.instanceMatrix.needsUpdate = true;
      }
    },
    clear() {
      for (const b of bolts) b.active = false;
      mesh.count = 0;
    },
  };
};

/**
 * The carvings: casing, pieces of debris, a few millimeters to a few centimetres, Manufacturing Unlike the sky to UNCLOS.
 *
 * - Coll Contribution: Each object is used as a capsule along its long axis (local y) with one ball each (with a different radius) and each ball is applied at the point of Plans:
 *   It bounces back by the recovery coefficient and cuts back to the colog 963-3693 (not exceeding the μm multiplier) and changes both the speed and the angle speed.
 *   So when you land, you roll over, you roll along a long axle; the two are different, and you roll up with an arc;
 * - Rotation inertial is symmetrical (two values of long axis, round axis). The pieces are not really symmetrical, and take their approximation here and only Altogether affect the details of the roll;
 * - Stop: not counting Translated to a certain degree, slowly; flatted things turned to flat lay (blank down); remained on the ground and disappeared after a while;
 * - Only touch the ground at the bottom of the foot (the physical world is a pile of squares, the height of which is taken from a downward ray). The ground under his feet was suddenly higher (in front of the box) and the ground was suddenly higher.
 *   As the side of the box hit: horizontal velocity bounces back by the recovery coefficient and does Debate not jump on top of the box.
 * Living objects line up in front, and the grid draws so many examples.
 */
import {
  Color,
  DynamicDrawUsage,
  InstancedMesh,
  Matrix4,
  Quaternion,
  Vector3,
} from '../../three/binds';
import type { BufferGeometry, Material } from 'three';

type Vec = { x: number; y: number; z: number };
interface Hit {
  point: { y: number };
  surface?: string;
}
export type Raycast = ((origin: Vector3, dir: Vector3, dist: number) => Hit | null) | undefined;

const G = 9.81;
/** When you hit it slow enough (under Undoubtedly Centimeters per second), you don't play it any more.*/
const NO_BOUNCE_V = 0.4;
/**
 * A few steps at each frame close to the ground (a few metres per second, a few millimeters per second, a collision is short enough); one step away is enough.
 * (Only gravity, and turning as fast as possible.)
 */
const SUBSTEPS = 6;
/** Counted as stopping: attached, less velocity than this (m/s), less velocity than this (rad/s), for so long.*/
const REST_V = 0.05;
const REST_W = 8;
const REST_S = 0.3;
/** How long does it take to sink (s); after this long flight (s) has not stopped, it just falls out of the Services.*/
const SINK_S = 0.4;
const LOST_S = 15;
/**
 * Ground rays: Start from above (m) and from below (m). When you move across the ground, you requantize it.
 * Only the RECAST FAR hours were moved in the air (a distance from the ground and a little less than the ground height; every frame of light in the flight was saved).
 */
const CAST_LIFT = 0.15;
const CAST_REACH = 50;
const RECAST_NEAR = 0.1;
const RECAST_FAR = 2;
const UP = new Vector3(0, 1, 0);
/** The shape of the slot that hasn't been put on.*/
const EMPTY: BodyShape = {
  ends: [],
  inertiaAxis: 1,
  inertiaCross: 1,
  scale: { x: 1, y: 1, z: 1 },
  restitution: 0,
  friction: 0,
  rollDamp: 0,
  keep: 0,
  sink: 0,
};

/** The longest cut of the object (to be calculated when it is more close to the ground and to the extent that the ground is higher is to hit the side).*/
const reach = (s: BodyShape) => {
  let r = 0;
  for (const e of s.ends) r = Math.max(r, Math.abs(e.y) + e.r);
  return r;
};

/** The shape of an object and the materials it produces are given.*/
export interface BodyShape {
  /** Balls with two head of capsules: the position of the heart on the local y, radius (m).*/
  ends: readonly { y: number; r: number }[];
  /** Rotation inertial / Mass: Round axis, Round axis (m2).*/
  inertiaAxis: number;
  inertiaCross: number;
  /** Zooms when painting (geometrics are used in large units).*/
  scale: Vec;
  /** Recovery factor, friction factor, rolling resistance (proportion of decay per second at point speed and angle).*/
  restitution: number;
  friction: number;
  rollDamp: number;
  /** How long do you stay? How deep do you sink?*/
  keep: number;
  sink: number;
}

export interface Body {
  p: Vector3;
  v: Vector3;
  /** Angular speed (world coordinates, Rad/s).*/
  w: Vector3;
  q: Quaternion;
  age: number;
  /** How long has it been slowing down, how long has it been?*/
  slow: number;
  settled: number;
  moving: boolean;
  groundY: number;
  ground: string;
  /** Position of the last ground count.*/
  castX: number;
  castZ: number;
  /** The number of calls to be made (a few times).*/
  marks: number;
  shape: BodyShape;
  color: Color;
}

export interface RigidHooks {
  /** The most heavy drops in the frame (the velocity of impact m/s, no call). Returns false means that the object should disappear (fall into water).*/
  land?: (b: Body, speed: number) => boolean;
  /** An object in motion is called every frame ( Pages of heat, etc.).*/
  fly?: (b: Body, dt: number) => void;
}

/**
 * A set of small homogenes ( Between example grids) of the same geometry, the same material. Filled with the first one.
 */
export const createRigid = (opts: {
  name: string;
  geometry: BufferGeometry;
  material: Material;
  cap: number;
  raycast: Raycast;
  hooks?: RigidHooks;
  /** Each example has its own colour ( Leaders by materials).*/
  colored?: boolean;
}) => {
  const { cap, hooks } = opts,
    mesh = new InstancedMesh(opts.geometry, opts.material, cap),
    bodies: Body[] = Array.from({ length: cap }, () => ({
      p: new Vector3(),
      v: new Vector3(),
      w: new Vector3(),
      q: new Quaternion(),
      age: 0,
      slow: 0,
      settled: 0,
      moving: true,
      groundY: 0,
      ground: 'concrete',
      castX: 0,
      castZ: 0,
      marks: 0,
      shape: EMPTY,
      color: new Color(1, 1, 1),
    })),
    down = new Vector3(0, -1, 0),
    origin = new Vector3(),
    axis = new Vector3(),
    arm = new Vector3(),
    tmp = new Vector3(),
    center = new Vector3(),
    vc = new Vector3(),
    tang = new Vector3(),
    scale = new Vector3(),
    spin = new Quaternion(),
    matrix = new Matrix4();
  mesh.name = opts.name;
  mesh.instanceMatrix.setUsage(DynamicDrawUsage);
  mesh.frustumCulled = false;
  mesh.count = 0;
  if (opts.colored) for (let i = 0; i < cap; i += 1) mesh.setColorAt(i, bodies[0]!.color);
  let count = 0,
    // The most heavy impact rate in this frame.
    hardest = 0;

  /**
   * The vector of the coordinates of the world x times the reversible kinetic inertia, writing back x: the horizontal weight divided by the cross-axis inertia,
   * Along-axis component (axis = body long axis this step) divides by axial inertia.
   */
  const invInertia = (s: BodyShape, x: Vector3) => {
    const along = x.dot(axis);
    return x
      .multiplyScalar(1 / s.inertiaCross)
      .addScaledVector(axis, along * (1 / s.inertiaAxis - 1 / s.inertiaCross));
  };
  /** A flash j along dir at arm.*/
  const kick = (b: Body, dir: Vector3, j: number) => {
    b.v.addScaledVector(dir, j);
    b.w.add(invInertia(b.shape, tmp.copy(arm).cross(dir)).multiplyScalar(j));
  };
  /** The point of contact changes the dir speed of 1 to the bottom of the pressure Subsequent to the effective mass.*/
  const resistance = (b: Body, dir: Vector3) =>
    1 + dir.dot(invInertia(b.shape, tmp.copy(arm).cross(dir)).cross(arm));

  /** Take the floor below your feet. moving: When the moving object is re-masked, the ground suddenly rises above it as if it had hit the side.*/
  const castGround = (b: Body, moving: boolean) => {
    origin.set(b.p.x, b.p.y + CAST_LIFT, b.p.z);
    const hit = opts.raycast?.(origin, down, CAST_REACH) ?? null,
      y = hit ? hit.point.y : -Infinity;
    if (moving && y > b.groundY + reach(b.shape)) {
      // Collapse the side of the box: Fall back, horizontal velocity reverse multiplier
      b.p.x = b.castX;
      b.p.z = b.castZ;
      b.v.x *= -b.shape.restitution;
      b.v.z *= -b.shape.restitution;
      return;
    }
    b.castX = b.p.x;
    b.castZ = b.p.z;
    b.groundY = y;
    b.ground = hit?.surface ?? 'concrete';
  };

  /** One ball hits the ground: pushes the ground, bounces back and rubs at the pressure; and notes the impact speed. Go back to Modifications.*/
  const contact = (b: Body, end: { y: number; r: number }) => {
    const c = center.set(0, end.y, 0).applyQuaternion(b.q).add(b.p),
      depth = b.groundY + end.r - c.y;
    if (depth < 0) return depth > -1e-4;
    // The point of contact (lowest point of the ball) is the relative quality, counting before the surface is pushed out.
    arm.set(c.x - b.p.x, c.y - end.r - b.p.y, c.z - b.p.z);
    b.p.y += depth;
    vc.copy(b.w).cross(arm).add(b.v);
    const vn = vc.y;
    if (vn >= 0) return true;
    const e = -vn > NO_BOUNCE_V ? b.shape.restitution : 0,
      jn = (-(1 + e) * vn) / resistance(b, UP);
    kick(b, UP, jn);
    hardest = Math.max(hardest, -vn);
    // Motion: Reduce the velocity of the point of SCOX, up to the μ-breath
    vc.copy(b.w).cross(arm).add(b.v);
    tang.set(vc.x, 0, vc.z);
    const vt = tang.length();
    if (vt > 1e-6) {
      tang.multiplyScalar(1 / vt);
      kick(b, tang, -Math.min(vt / resistance(b, tang), b.shape.friction * jn));
    }
    return true;
  };

  /** It's a Opinion Step, back is 2008/09.*/
  const step = (b: Body, h: number) => {
    b.v.y -= G * h;
    b.p.addScaledVector(b.v, h);
    // Turn: dq = 1⁄2 q dt, again
    const o = b.w,
      q = b.q,
      { x, y, z, w } = q;
    q.set(
      x + 0.5 * h * (o.x * w + o.y * z - o.z * y),
      y + 0.5 * h * (o.y * w + o.z * x - o.x * z),
      z + 0.5 * h * (o.z * w + o.x * y - o.y * x),
      w - 0.5 * h * (o.x * x + o.y * y + o.z * z),
    ).normalize();
    axis.set(0, 1, 0).applyQuaternion(q);
    let touching = false;
    for (const end of b.shape.ends) touching = contact(b, end) || touching;
    if (touching) {
      const k = Math.exp(-b.shape.rollDamp * h);
      b.w.multiplyScalar(k);
      b.v.x *= k;
      b.v.z *= k;
    }
    return touching;
  };

  /**
   * Stop: No more speed. The flat things go around the side CWC and lie flat on the ground.
   * (The capsules are symmetrical in length, and there's no physical way down, and when it stops, it's in real shape).
   */
  const settle = (b: Body) => {
    b.moving = false;
    b.v.set(0, 0, 0);
    b.w.set(0, 0, 0);
    const { x: sx, z: sz } = b.shape.scale;
    if (Math.abs(sx - sz) < 1e-6) return;
    axis.set(0, 1, 0).applyQuaternion(b.q);
    // Straight away from the long axis: the thin side to it.
    const up = tang.set(0, 1, 0).addScaledVector(axis, -axis.y);
    if (up.lengthSq() < 1e-4) return;
    up.normalize();
    const thin = vc.set(sx < sz ? 1 : 0, 0, sx < sz ? 0 : 1).applyQuaternion(b.q);
    let turn = Math.atan2(axis.dot(center.copy(thin).cross(up)), thin.dot(up));
    // It's all the same up and down.
    if (turn > Math.PI / 2) turn -= Math.PI;
    else if (turn < -Math.PI / 2) turn += Math.PI;
    b.q.premultiply(spin.setFromAxisAngle(axis, turn));
    b.p.y = b.groundY + Math.min(sx, sz) / 2;
  };

  /** In a moving dt dt second. Returning false is the time to disappear.*/
  const fly = (b: Body, dt: number) => {
    hardest = 0;
    // This frame may touch the ground: less than the length of the object and the distance from which the frame falls.
    const near = b.p.y - b.groundY < reach(b.shape) + Math.max(0, -b.v.y) * dt + G * dt * dt,
      moved = Math.hypot(b.p.x - b.castX, b.p.z - b.castZ);
    if (moved > (near ? RECAST_NEAR : RECAST_FAR)) castGround(b, true);
    const steps = near ? SUBSTEPS : 1;
    let touching = false;
    for (let k = 0; k < steps; k += 1) touching = step(b, dt / steps) || touching;
    if (hardest > 0 && hooks?.land && !hooks.land(b, hardest)) return false;
    b.slow = touching && b.v.length() < REST_V && b.w.length() < REST_W ? b.slow + dt : 0;
    if (b.slow > REST_S) settle(b);
    hooks?.fly?.(b, dt);
    return b.age < LOST_S;
  };

  let dirty = false;

  const update = (dt: number) => {
    for (let i = count - 1; i >= 0; i -= 1) {
      const b = bodies[i]!;
      b.age += dt;
      let alive: boolean;
      if (b.moving) {
        dirty = true;
        alive = fly(b, dt);
      } else {
        b.settled += dt;
        if (b.settled > b.shape.keep) dirty = true;
        alive = b.settled < b.shape.keep + SINK_S;
      }
      if (!alive) {
        bodies[i] = bodies[--count]!;
        bodies[count] = b;
        dirty = true;
      }
    }
    mesh.count = count;
    mesh.visible = count > 0;
    if (!dirty) return;
    dirty = false;
    for (let i = 0; i < count; i += 1) {
      const b = bodies[i]!,
        // Enough to sink to the ground.
        sink = Math.max(0, b.settled - b.shape.keep) / SINK_S;
      tmp.copy(b.p);
      tmp.y -= sink * b.shape.sink;
      matrix.compose(tmp, b.q, scale.set(b.shape.scale.x, b.shape.scale.y, b.shape.scale.z));
      mesh.setMatrixAt(i, matrix);
      if (opts.colored) mesh.setColorAt(i, b.color);
    }
    if (count > 0) {
      mesh.instanceMatrix.needsUpdate = true;
      if (opts.colored && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  };

  return {
    mesh,
    /**
     * One: the position, speed, direction to the object (p, v, w, q) which is then written back by the caller; and the shape and material of the shape.
     * Filled with the first one.
     */
    spawn(pos: Vec, vel: Vec, shape: BodyShape): Body {
      let b: Body;
      if (count < cap) b = bodies[count++]!;
      else {
        let oldest = 0;
        for (let k = 1; k < count; k += 1) if (bodies[k]!.age > bodies[oldest]!.age) oldest = k;
        b = bodies[oldest]!;
      }
      b.p.set(pos.x, pos.y, pos.z);
      b.v.set(vel.x, vel.y, vel.z);
      b.w.set(0, 0, 0);
      b.q.identity();
      b.age = b.slow = b.settled = 0;
      b.marks = 0;
      b.moving = true;
      b.shape = shape;
      b.color.setRGB(1, 1, 1);
      castGround(b, false);
      dirty = true;
      return b;
    },
    update,
    clear() {
      count = 0;
      dirty = true;
      update(0);
    },
    get count() {
      return count;
    },
  };
};

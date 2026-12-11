/**
 * Procedural first-person reload animation engine: support hand, magazine, rifle counter-motion,
 * left-hand pose blend weights, and directional camera impulses.
 *
 * Supports both C1 Catmull-Rom Hermite segments (default) and per-segment snappy / overshoot /
 * anticipation easing profiles so reloads read with AAA weight and rhythm rather than uniform sliding.
 */
import { Quaternion, Vector3 } from '../../three/binds';

export type EaseKind = 'hermite' | 'snappy' | 'outBack' | 'inOut' | 'anticipation';

/** A key frame: time (seconds), value vector, optional zero-tangent hold, optional segment easing into this key. */
export interface Key {
  t: number;
  v: readonly number[];
  hold?: boolean;
  ease?: EaseKind;
}

/** Magazine ownership at a given time: seated in the gun, carried by support hand, or free-falling. */
export type MagState = 'gun' | 'hand' | 'drop';

/** Empty magazine free-fall kinematics (rifle local coordinates). */
export interface MagDrop {
  t: number;
  v: readonly [number, number, number];
  g: readonly [number, number, number];
  spin: readonly [number, number, number];
}

/** Directional camera velocity impulse cue triggered at time `t` (pitch, yaw, roll in rad/s). */
export interface CameraCue {
  id: string;
  t: number;
  pitch: number;
  yaw: number;
  roll: number;
}

/** Complete reload choreography for one reload style (tactical or dry/empty). */
export interface ReloadPlan {
  /** Total duration (seconds). */
  T: number;
  /** Support hand track (6D: pos xyz + rotation vector relative to rest). */
  hand: readonly Key[];
  /** Rifle counter-motion track (6D: pos offset xyz + YXZ Euler offset). */
  rifle: readonly Key[];
  /** Left-hand pose weight track (3D: [wMag, wSlap, wRack]; residual is handguard rest grip). */
  handPose: readonly Key[];
  /** Magazine ownership switch points: [time, state]. */
  mag: readonly (readonly [number, MagState])[];
  /** Gameplay/audio cue timestamps. */
  cues: { magout: number; magin: number; tap: number; bolt?: number };
  /** Linear impact speeds for weapon spring kick scaling. */
  speeds: { magout: number; magin: number; tap: number };
  /** Directional camera impulses synced to reload beats. */
  camCues: readonly CameraCue[];
  /** Timestamp when fresh top round becomes visible (hand at pouch). */
  fresh: number;
  /** Optional empty-magazine drop kinematics. */
  drop?: MagDrop;
  /** Optional charging-handle pull window & handle travel endpoints. */
  rack?: { grab: number; pulled: number; release: number; z0: number; z1: number };
}

/** Evaluate shaped segment interpolation factor in [0..1] (may briefly dip/overshoot for anticipation/outBack). */
function shapeFactor(kind: EaseKind, s: number): number {
  switch (kind) {
    case 'snappy':
      // Fast launch, crisp settle (derivative ≤ 2.6 at s=0, 0 at s=1).
      return 1 - (1 - s) ** 2.6;
    case 'outBack': {
      // Crisp arrive with subtle ~4% settle overshoot.
      const c1 = 0.65;
      const c3 = c1 + 1;
      const u = s - 1;
      return 1 + c3 * u * u * u + c1 * u * u;
    }
    case 'inOut':
      return s * s * s * (s * (6 * s - 15) + 10);
    case 'anticipation': {
      // Subtle -3.5% wind-up in first 18%, then snappy launch into target.
      if (s < 0.18) {
        const u = s / 0.18;
        return -0.035 * Math.sin(u * Math.PI);
      }
      const u = (s - 0.18) / 0.82;
      return 1 - (1 - u) ** 2.4;
    }
    default:
      return s;
  }
}

/**
 * Sample a keyframe track at time `t` into `out`.
 * Uses Catmull-Rom Hermite by default (`ease` omitted or `'hermite'`), or per-segment shaped easing
 * when the destination key specifies `ease`. Always passes through every key exactly at `k.t`.
 */
export function sampleKeys(keys: readonly Key[], t: number, out: number[]): number[] {
  const n = keys.length,
    dim = keys[0]!.v.length;
  if (t <= keys[0]!.t) {
    return copyInto(keys[0]!.v, out, dim);
  }
  if (t >= keys[n - 1]!.t) {
    return copyInto(keys[n - 1]!.v, out, dim);
  }
  let i = 0;
  while (i < n - 2 && keys[i + 1]!.t <= t) {
    i += 1;
  }
  const a = keys[i]!,
    b = keys[i + 1]!,
    h = b.t - a.t;
  if (h <= 1e-9) {
    return copyInto(b.v, out, dim);
  }
  const s = (t - a.t) / h;
  if (b.ease && b.ease !== 'hermite') {
    const f = shapeFactor(b.ease, s);
    for (let d = 0; d < dim; d += 1) {
      const av = a.v[d]!;
      out[d] = av + (b.v[d]! - av) * f;
    }
    return out;
  }
  const s2 = s * s,
    s3 = s2 * s,
    h00 = 2 * s3 - 3 * s2 + 1,
    h10 = s3 - 2 * s2 + s,
    h01 = -2 * s3 + 3 * s2,
    h11 = s3 - s2;
  for (let d = 0; d < dim; d += 1) {
    const ma = tangent(keys, i, d) * h,
      mb = tangent(keys, i + 1, d) * h;
    out[d] = h00 * a.v[d]! + h10 * ma + h01 * b.v[d]! + h11 * mb;
  }
  return out;
}

function tangent(keys: readonly Key[], i: number, d: number): number {
  const k = keys[i]!;
  if (k.hold || i === 0 || i === keys.length - 1) {
    return 0;
  }
  const p = keys[i - 1]!,
    q = keys[i + 1]!;
  return (q.v[d]! - p.v[d]!) / (q.t - p.t);
}

function copyInto(v: readonly number[], out: number[], dim: number): number[] {
  for (let d = 0; d < dim; d += 1) {
    out[d] = v[d]!;
  }
  return out;
}

/** Magazine ownership at time `t`. */
export function magStateAt(plan: ReloadPlan, t: number): MagState {
  let state: MagState = 'gun';
  for (const [at, s] of plan.mag) {
    if (t >= at) {
      state = s;
    }
  }
  return state;
}

const tmpAxis = new Vector3();

/** Rotation vector (axis × angle) of `rest^-1 * q`. */
export function rotationVector(rest: Quaternion, q: Quaternion): [number, number, number] {
  const rel = rest.clone().invert().multiply(q);
  if (rel.w < 0) {
    rel.set(-rel.x, -rel.y, -rel.z, -rel.w);
  }
  const s = Math.hypot(rel.x, rel.y, rel.z);
  if (s < 1e-9) {
    return [0, 0, 0];
  }
  const angle = 2 * Math.atan2(s, rel.w);
  return [(rel.x / s) * angle, (rel.y / s) * angle, (rel.z / s) * angle];
}

/** Reconstruct quaternion `rest * exp(r)` into `out`. */
export function fromRotationVector(
  rest: Quaternion,
  r: readonly number[],
  out: Quaternion,
): Quaternion {
  const angle = Math.hypot(r[0]!, r[1]!, r[2]!);
  if (angle < 1e-9) {
    return out.copy(rest);
  }
  tmpAxis.set(r[0]! / angle, r[1]! / angle, r[2]! / angle);
  return out.setFromAxisAngle(tmpAxis, angle).premultiply(rest);
}

/** Hand position and orientation in weapon-local space. */
export interface HandPose {
  p: Vector3;
  q: Quaternion;
}

function poseVector(rest: Quaternion, pose: HandPose): number[] {
  return [pose.p.x, pose.p.y, pose.p.z, ...rotationVector(rest, pose.q)];
}

/** Rotate `pose` around `origin` by `angle` along `axis`. */
function pivot(pose: HandPose, origin: Vector3, axis: Vector3, angle: number): HandPose {
  const turn = new Quaternion().setFromAxisAngle(axis, angle);
  return {
    p: pose.p.clone().sub(origin).applyQuaternion(turn).add(origin),
    q: turn.multiply(pose.q),
  };
}

function shift(pose: HandPose, ...moves: [Vector3, number][]): HandPose {
  const p = pose.p.clone();
  for (const [dir, d] of moves) {
    p.addScaledVector(dir, d);
  }
  return { p, q: pose.q.clone() };
}

/** Add a 6D counter-motion delta onto a base rifle offset. */
function add6(
  base: readonly number[],
  dx: number,
  dy: number,
  dz: number,
  rx: number,
  ry: number,
  rz: number,
): readonly number[] {
  return [base[0]! + dx, base[1]! + dy, base[2]! + dz, base[3]! + rx, base[4]! + ry, base[5]! + rz];
}

/**
 * Hand linear speeds (m/s), angular rate (rad/s), and beat staging duration (seconds).
 * Tuned for brisk, deliberate tactical reloads: fast transit with readable locks and impacts.
 */
const SPEED = { reach: 1.0, carry: 1.35, fine: 0.48, slap: 1.55, flick: 1.35 } as const;
const TURN_RATE = 5.4;
const MIN_SEGMENT = 0.04;
const BEAT = 0.075;

interface Step {
  to: HandPose;
  speed: number;
  hold?: number;
  tag?: string;
  ease?: EaseKind;
}

/** Convert an action list into timed keyframes; duration = max(dist/speed, angle/TURN_RATE, MIN_SEGMENT). */
function lay(rest: Quaternion, start: HandPose, steps: readonly Step[]) {
  const keys: Key[] = [{ t: 0, v: poseVector(rest, start), hold: true }],
    at: Record<string, number> = {},
    mean: Record<string, number> = {};
  let t = 0,
    from = start;
  for (const step of steps) {
    const dist = from.p.distanceTo(step.to.p),
      angle = 2 * Math.acos(Math.min(1, Math.abs(from.q.dot(step.to.q)))),
      dur = Math.max(dist / step.speed, angle / TURN_RATE, MIN_SEGMENT);
    t += dur;
    const key: Key = { t, v: poseVector(rest, step.to), hold: step.hold !== undefined };
    if (step.ease) key.ease = step.ease;
    keys.push(key);
    if (step.tag) {
      at[step.tag] = t;
      mean[step.tag] = dist / dur;
    }
    if (step.hold !== undefined) {
      t += step.hold;
      keys.push({ t, v: poseVector(rest, step.to), hold: true });
    }
    if (step.tag) {
      at[`${step.tag}>`] = t;
    }
    from = step.to;
  }
  const time = (tag: string): number => {
    const v = at[tag];
    if (v === undefined) {
      throw new Error(`[reload] no step '${tag}'`);
    }
    return v;
  };
  return { keys, time, speed: (tag: string) => mean[tag] ?? 0, end: t };
}

/** Weapon-local anchors supplied by any weapon class to compile tactical & empty reload plans. */
export interface ReloadRig {
  rest: HandPose;
  grip: HandPose;
  handle: HandPose;
  well: Vector3;
  magAxis: Vector3;
  magPull: number;
  magRake: number;
  left: Vector3;
  /** Side the charging handle sits on (hand approaches and flicks off that way); default `left`. */
  rackOut?: Vector3;
  pouch: Vector3;
  rackTravel: number;
  showWell: readonly number[];
  showLeft: readonly number[];
  down: Vector3;
}

const ZERO = [0, 0, 0, 0, 0, 0] as const;
const POSE_REST = [0, 0, 0] as const;
const POSE_MAG = [1, 0, 0] as const;
const POSE_SLAP = [0, 1, 0] as const;
const POSE_RACK = [0, 0, 1] as const;
const POUCH_TURN = 0.9;
const RELEASE_SHARE = 0.45;

/** Compile tactical (partial-mag) and empty (dry) reload plans with full counter-motion & camera cues. */
export function buildReloadPlans(rig: ReloadRig): { tactical: ReloadPlan; empty: ReloadPlan } {
  const { rest, grip, magAxis: down, left, well } = rig,
    xAxis = new Vector3(1, 0, 0),
    back = new Vector3(0, 0, 1),
    approach = shift(grip, [down, rig.magPull * 0.8], [left, 0.03]),
    out = shift(grip, [down, rig.magPull]),
    pouch: HandPose = {
      p: rig.pouch.clone(),
      q: new Quaternion().setFromAxisAngle(xAxis, POUCH_TURN).multiply(out.q),
    },
    tip = pivot(shift(grip, [down, rig.magPull * 0.65]), well, xAxis, rig.magRake * 1.5),
    rock = pivot(shift(grip, [down, rig.magPull * 0.2]), well, xAxis, rig.magRake * 0.5),
    // Open palm drops slightly under floorplate then punches straight up.
    heel: HandPose = {
      p: shift(grip, [down, 0.058]).p,
      q: new Quaternion().setFromAxisAngle(xAxis, 0.32).multiply(grip.q),
    },
    slapHit: HandPose = {
      p: shift(grip, [down, 0.012]).p,
      q: new Quaternion().setFromAxisAngle(xAxis, 0.24).multiply(grip.q),
    },
    clear = shift(grip, [left, 0.055], [down, 0.02]);

  const insert: Step[] = [
    { to: tip, speed: SPEED.carry, ease: 'snappy', tag: 'tip' },
    { to: rock, speed: SPEED.fine, ease: 'inOut' },
    { to: grip, speed: SPEED.fine * 1.15, hold: BEAT * 0.55, tag: 'seat', ease: 'snappy' },
    { to: heel, speed: SPEED.reach * 1.1, tag: 'heel', ease: 'snappy' },
    { to: slapHit, speed: SPEED.slap, hold: BEAT * 0.55, tag: 'slap', ease: 'snappy' },
  ];

  // --- Tactical reload (mag pulled out, swapped at pouch, seated, slapped, return) ---
  const tl = lay(rest.q, rest, [
    { to: approach, speed: SPEED.reach, ease: 'snappy' },
    { to: grip, speed: SPEED.fine * 1.1, hold: BEAT * 0.85, tag: 'grip', ease: 'snappy' },
    { to: out, speed: SPEED.fine * 1.25, hold: BEAT * 0.45, tag: 'out', ease: 'anticipation' },
    { to: pouch, speed: SPEED.carry, hold: BEAT * 2.6, tag: 'pouch', ease: 'inOut' },
    ...insert,
    { to: clear, speed: SPEED.reach * 1.1, ease: 'snappy' },
    { to: rest, speed: SPEED.reach * 1.05, tag: 'rest', ease: 'outBack' },
  ]);

  const tacticalRifle: Key[] = [
    { t: 0, v: ZERO, hold: true },
    // Support hand detaches: right hand catches the dip before presenting the mag well
    {
      t: tl.time('grip') * 0.45,
      v: add6(ZERO, 0.004, -0.009, 0.004, -0.045, 0.02, -0.08),
      ease: 'snappy',
    },
    { t: tl.time('grip'), v: rig.showWell, ease: 'outBack' },
    // Tiny upward anticipation right before downward pull
    {
      t: tl.time('grip>'),
      v: add6(rig.showWell, 0, 0.004, 0, 0.022, 0, 0.02),
      ease: 'inOut',
    },
    // Downward-left tug as magazine slides free
    {
      t: tl.time('out'),
      v: add6(rig.showWell, -0.007, -0.015, 0.005, -0.06, -0.02, -0.075),
      ease: 'snappy',
    },
    // Unload relief pop when mag clears well
    {
      t: tl.time('out>'),
      v: add6(rig.showWell, 0.005, 0.008, -0.002, 0.042, 0.02, 0.05),
      ease: 'outBack',
    },
    // Live expectant lean during pouch swap (never frozen)
    {
      t: tl.time('pouch'),
      v: add6(rig.showWell, -0.009, -0.008, 0.006, -0.032, 0.048, -0.05),
      ease: 'inOut',
    },
    {
      t: tl.time('pouch>'),
      v: add6(rig.showWell, -0.004, -0.003, 0.002, -0.014, 0.02, -0.02),
      ease: 'inOut',
    },
    // Subtle downward meet as fresh mag tips into well
    {
      t: tl.time('tip'),
      v: add6(rig.showWell, -0.002, -0.005, 0.002, -0.02, 0.01, -0.02),
      ease: 'snappy',
    },
    // Crisp upward/rightward lock jolt on magazine seat
    {
      t: tl.time('seat'),
      v: add6(rig.showWell, 0.007, 0.015, -0.004, 0.075, -0.015, 0.095),
      ease: 'snappy',
    },
    {
      t: tl.time('seat>'),
      v: add6(rig.showWell, 0.001, 0.002, 0, 0.015, 0, 0.015),
      ease: 'snappy',
    },
    // Punchy upward kick from open-palm floorplate slap
    {
      t: tl.time('slap'),
      v: add6(rig.showWell, 0.005, 0.019, -0.005, 0.092, 0.012, 0.078),
      ease: 'snappy',
    },
    {
      t: tl.time('slap>'),
      v: add6(rig.showWell, 0.001, 0.003, 0, 0.02, 0, 0.012),
      ease: 'snappy',
    },
    { t: tl.end, v: ZERO, ease: 'outBack' },
  ];

  const tacticalHandPose: Key[] = [
    { t: 0, v: POSE_REST, hold: true },
    { t: tl.time('grip') * 0.55, v: POSE_REST, ease: 'inOut' },
    { t: tl.time('grip'), v: POSE_MAG, ease: 'snappy' },
    { t: tl.time('seat>'), v: POSE_MAG, hold: true },
    { t: tl.time('heel'), v: POSE_SLAP, ease: 'snappy' },
    { t: tl.time('slap>'), v: POSE_SLAP, hold: true },
    { t: tl.end, v: POSE_REST, ease: 'snappy' },
  ];

  const tactical: ReloadPlan = {
    T: tl.end,
    hand: tl.keys,
    rifle: tacticalRifle,
    handPose: tacticalHandPose,
    mag: [
      [tl.time('grip>'), 'hand'],
      [tl.time('seat'), 'gun'],
    ],
    cues: { magout: tl.time('grip>'), magin: tl.time('seat'), tap: tl.time('slap') },
    speeds: { magout: -tl.speed('out'), magin: tl.speed('seat'), tap: tl.speed('slap') },
    camCues: [
      { id: 'magout', t: tl.time('grip>'), pitch: -0.14, yaw: -0.07, roll: -0.22 },
      { id: 'magin', t: tl.time('seat'), pitch: 0.17, yaw: 0.07, roll: 0.24 },
      { id: 'tap', t: tl.time('slap'), pitch: 0.22, yaw: 0.04, roll: 0.18 },
      { id: 'return', t: tl.end - 0.06, pitch: -0.07, yaw: 0, roll: -0.09 },
    ],
    fresh: tl.time('pouch'),
  };

  // --- Empty (dry) reload (mag release drop → pouch → seat → slap → charging handle rack → return) ---
  const out6 = rig.rackOut ?? left;
  const hook = shift(rig.handle, [out6, 0.045], [down, 0.018]),
    pulled = shift(rig.handle, [back, rig.rackTravel]),
    flick = shift(pulled, [out6, 0.055]);
  const te = lay(rest.q, rest, [
    { to: pouch, speed: SPEED.carry, hold: BEAT * 2.5, tag: 'pouch', ease: 'snappy' },
    ...insert,
    { to: hook, speed: SPEED.reach * 1.1, tag: 'hook', ease: 'snappy' },
    { to: rig.handle, speed: SPEED.fine * 1.15, hold: BEAT * 0.85, tag: 'handle', ease: 'snappy' },
    { to: pulled, speed: SPEED.reach * 1.05, hold: BEAT * 0.55, tag: 'pulled', ease: 'snappy' },
    { to: flick, speed: SPEED.flick, tag: 'flick', ease: 'snappy' },
    { to: rest, speed: SPEED.reach * 1.05, tag: 'rest', ease: 'outBack' },
  ]);
  const gravity = 9.8,
    releaseAt = te.time('pouch') * RELEASE_SHARE;

  const emptyRifle: Key[] = [
    { t: 0, v: ZERO, hold: true },
    // Crisp release flick to shake the empty magazine free
    {
      t: releaseAt,
      v: add6(rig.showWell, -0.006, 0.009, 0.004, 0.05, 0.03, -0.105),
      ease: 'snappy',
    },
    {
      t: te.time('pouch'),
      v: add6(rig.showWell, -0.009, -0.008, 0.006, -0.035, 0.048, -0.045),
      ease: 'inOut',
    },
    {
      t: te.time('pouch>'),
      v: add6(rig.showWell, -0.003, -0.003, 0.002, -0.012, 0.018, -0.015),
      ease: 'inOut',
    },
    {
      t: te.time('tip'),
      v: add6(rig.showWell, -0.002, -0.005, 0.002, -0.02, 0.01, -0.02),
      ease: 'snappy',
    },
    {
      t: te.time('seat'),
      v: add6(rig.showWell, 0.007, 0.015, -0.004, 0.075, -0.015, 0.095),
      ease: 'snappy',
    },
    {
      t: te.time('seat>'),
      v: add6(rig.showWell, 0.001, 0.002, 0, 0.015, 0, 0.015),
      ease: 'snappy',
    },
    {
      t: te.time('slap'),
      v: add6(rig.showWell, 0.005, 0.019, -0.005, 0.092, 0.012, 0.078),
      ease: 'snappy',
    },
    {
      t: te.time('slap>'),
      v: add6(rig.showWell, 0.001, 0.003, 0, 0.02, 0, 0.012),
      ease: 'snappy',
    },
    // Rotate left receiver face cleanly toward eye for charging handle rack
    { t: te.time('handle'), v: rig.showLeft, ease: 'outBack' },
    { t: te.time('handle>'), v: rig.showLeft, hold: true },
    // Rearward/leftward drag while pulling against recoil spring
    {
      t: te.time('pulled'),
      v: add6(rig.showLeft, -0.011, -0.006, 0.022, 0.048, -0.055, -0.068),
      ease: 'snappy',
    },
    // Sharp forward/downward battery slam when bolt carrier snaps home
    {
      t: te.time('pulled>'),
      v: add6(rig.showLeft, 0.006, -0.008, -0.014, -0.072, 0.032, 0.082),
      ease: 'snappy',
    },
    { t: te.end, v: ZERO, ease: 'outBack' },
  ];

  const emptyHandPose: Key[] = [
    { t: 0, v: POSE_REST, hold: true },
    { t: te.time('pouch') * 0.6, v: POSE_MAG, ease: 'snappy' },
    { t: te.time('seat>'), v: POSE_MAG, hold: true },
    { t: te.time('heel'), v: POSE_SLAP, ease: 'snappy' },
    { t: te.time('slap>'), v: POSE_SLAP, hold: true },
    { t: te.time('hook'), v: POSE_RACK, ease: 'snappy' },
    { t: te.time('flick'), v: POSE_RACK, hold: true },
    { t: te.end, v: POSE_REST, ease: 'snappy' },
  ];

  const empty: ReloadPlan = {
    T: te.end,
    hand: te.keys,
    rifle: emptyRifle,
    handPose: emptyHandPose,
    mag: [
      [releaseAt, 'drop'],
      [te.time('pouch>'), 'hand'],
      [te.time('seat'), 'gun'],
    ],
    cues: {
      magout: releaseAt,
      magin: te.time('seat'),
      tap: te.time('slap'),
      bolt: te.time('pulled>'),
    },
    speeds: { magout: 0, magin: te.speed('seat'), tap: te.speed('slap') },
    camCues: [
      { id: 'magdrop', t: releaseAt, pitch: 0.09, yaw: 0.05, roll: -0.2 },
      { id: 'magin', t: te.time('seat'), pitch: 0.17, yaw: 0.07, roll: 0.24 },
      { id: 'tap', t: te.time('slap'), pitch: 0.22, yaw: 0.04, roll: 0.18 },
      { id: 'rackpull', t: te.time('pulled'), pitch: -0.09, yaw: -0.12, roll: -0.18 },
      { id: 'boltslam', t: te.time('pulled>'), pitch: -0.18, yaw: 0.09, roll: 0.26 },
      { id: 'return', t: te.end - 0.06, pitch: -0.07, yaw: 0, roll: -0.09 },
    ],
    fresh: te.time('pouch>'),
    drop: {
      t: releaseAt,
      v: [down.x * 0.34, down.y * 0.34, down.z * 0.34],
      g: [rig.down.x * gravity, rig.down.y * gravity, rig.down.z * gravity],
      spin: [3.2, 0.4, 0],
    },
    rack: {
      grab: te.time('handle>'),
      pulled: te.time('pulled'),
      release: te.time('pulled>'),
      z0: rig.handle.p.z,
      z1: pulled.p.z,
    },
  };
  return { tactical, empty };
}

/** Rifle counter-motion keys from (time, offset, ease) beats; always starts and ends at rest. */
function track(T: number, beats: readonly [number, readonly number[], EaseKind?][]): Key[] {
  const keys: Key[] = [{ t: 0, v: ZERO, hold: true }];
  for (const [t, v, ease] of beats) {
    const key: Key = { t, v };
    if (ease) key.ease = ease;
    keys.push(key);
  }
  keys.push({ t: T, v: ZERO, ease: 'outBack' });
  return keys;
}

/** Scale a 6D offset (position and rotation alike). */
const scale6 = (v: readonly number[], k: number): readonly number[] => v.map((x) => x * k);

/**
 * Pistol: the thumb drops the magazine at once (tactical too — a speed reload), the gun rolls in toward the face
 * while the support hand fetches a fresh one, the palm drives it home; on empty the thumb snaps the slide stop.
 * Faster, tighter beats than the rifle and no charging-handle trip.
 */
export function buildPistolReloadPlans(rig: ReloadRig): {
  tactical: ReloadPlan;
  empty: ReloadPlan;
} {
  const { rest, grip, magAxis: down, left, well } = rig,
    xAxis = new Vector3(1, 0, 0),
    out = shift(grip, [down, rig.magPull]),
    pouch: HandPose = {
      p: rig.pouch.clone(),
      q: new Quaternion().setFromAxisAngle(xAxis, POUCH_TURN * 0.8).multiply(out.q),
    },
    tip = pivot(shift(grip, [down, rig.magPull * 0.7]), well, xAxis, rig.magRake * 1.3),
    // Palm heel under the base pad, then a short drive up
    heel: HandPose = {
      p: shift(grip, [down, 0.05]).p,
      q: new Quaternion().setFromAxisAngle(xAxis, 0.28).multiply(grip.q),
    },
    seatHit: HandPose = {
      p: shift(grip, [down, 0.006]).p,
      q: new Quaternion().setFromAxisAngle(xAxis, 0.22).multiply(grip.q),
    },
    clear = shift(grip, [left, 0.045], [down, 0.03]);
  // Gun rolled in toward the eye: a little less than the full magwell presentation, so it stays in frame
  const show = scale6(rig.showWell, 0.8);

  const build = (empty: boolean): ReloadPlan => {
    const fast = { reach: SPEED.reach * 1.25, carry: SPEED.carry * 1.3, fine: SPEED.fine * 1.25 };
    const l = lay(rest.q, rest, [
      { to: pouch, speed: fast.carry, hold: BEAT * 1.3, tag: 'pouch', ease: 'snappy' },
      { to: tip, speed: fast.carry, ease: 'snappy', tag: 'tip' },
      { to: heel, speed: fast.fine, ease: 'inOut', tag: 'heel' },
      // Empty: a beat longer on the seat while the thumb finds the slide stop
      {
        to: seatHit,
        speed: SPEED.slap * 1.1,
        hold: BEAT * (empty ? 1.4 : 0.5),
        tag: 'seat',
        ease: 'snappy',
      },
      { to: clear, speed: fast.reach, ease: 'snappy', tag: 'clear' },
      { to: rest, speed: fast.reach, tag: 'rest', ease: 'outBack' },
    ]);
    const releaseAt = Math.min(0.06, l.time('pouch') * 0.2);
    const boltAt = l.time('seat>') + 0.05;
    const rifle = track(l.end, [
      // Thumb on the release: small drop and roll as the magazine falls
      [releaseAt, add6(show, -0.004, 0.006, 0.003, 0.04, 0.02, -0.12), 'snappy'],
      [l.time('pouch'), add6(show, -0.006, -0.004, 0.004, -0.02, 0.04, -0.04), 'inOut'],
      [l.time('tip'), add6(show, -0.002, -0.006, 0.002, -0.03, 0.01, -0.03), 'snappy'],
      // Palm drive: sharp upward jolt
      [l.time('seat'), add6(show, 0.004, 0.016, -0.004, 0.09, -0.01, 0.08), 'snappy'],
      ...(empty
        ? ([
            [l.time('seat>'), add6(show, 0, 0.004, 0, 0.02, 0, 0.02), 'snappy'],
            // Slide stop: the slide slams forward, the gun dips and rolls back
            [
              boltAt + 0.03,
              add6(scale6(show, 0.6), 0.003, -0.01, -0.012, -0.09, 0.02, 0.06),
              'snappy',
            ],
          ] as [number, readonly number[], EaseKind][])
        : []),
    ]);
    const handPose: Key[] = [
      { t: 0, v: POSE_REST, hold: true },
      { t: l.time('pouch') * 0.6, v: POSE_MAG, ease: 'snappy' },
      { t: l.time('heel'), v: POSE_MAG, hold: true },
      { t: l.time('seat'), v: POSE_SLAP, ease: 'snappy' },
      { t: l.time('seat>'), v: POSE_SLAP, hold: true },
      { t: l.end, v: POSE_REST, ease: 'snappy' },
    ];
    const gravity = 9.8;
    return {
      T: l.end,
      hand: l.keys,
      rifle,
      handPose,
      mag: [
        [releaseAt, 'drop'],
        [l.time('pouch>'), 'hand'],
        [l.time('seat'), 'gun'],
      ],
      cues: {
        magout: releaseAt,
        magin: l.time('seat'),
        tap: l.time('seat') + 0.01,
        ...(empty ? { bolt: boltAt } : {}),
      },
      speeds: { magout: 0, magin: l.speed('seat'), tap: l.speed('seat') * 0.5 },
      camCues: [
        { id: 'magdrop', t: releaseAt, pitch: 0.07, yaw: 0.04, roll: -0.16 },
        { id: 'magin', t: l.time('seat'), pitch: 0.2, yaw: 0.05, roll: 0.2 },
        ...(empty ? [{ id: 'slide', t: boltAt, pitch: -0.16, yaw: 0.06, roll: 0.2 }] : []),
        { id: 'return', t: l.end - 0.05, pitch: -0.06, yaw: 0, roll: -0.07 },
      ],
      fresh: l.time('pouch>'),
      drop: {
        t: releaseAt,
        v: [down.x * 0.2, down.y * 0.2, down.z * 0.2],
        g: [rig.down.x * gravity, rig.down.y * gravity, rig.down.z * gravity],
        spin: [2.4, 0.6, 0],
      },
    };
  };
  return { tactical: build(false), empty: build(true) };
}

/**
 * SMG: the rifle's magazine swap at a quicker tempo, and on empty the support hand slaps the forward charging handle:
 * grab, pull back, then strike it down out of its notch — the bolt releases on the strike, not on a let-go.
 */
export function buildSmgReloadPlans(rig: ReloadRig): { tactical: ReloadPlan; empty: ReloadPlan } {
  const base = buildReloadPlans(rig);
  const { rest, grip, magAxis: down, left, well } = rig,
    xAxis = new Vector3(1, 0, 0),
    back = new Vector3(0, 0, 1),
    out = shift(grip, [down, rig.magPull]),
    pouch: HandPose = {
      p: rig.pouch.clone(),
      q: new Quaternion().setFromAxisAngle(xAxis, POUCH_TURN).multiply(out.q),
    },
    tip = pivot(shift(grip, [down, rig.magPull * 0.65]), well, xAxis, rig.magRake * 1.5),
    heel: HandPose = {
      p: shift(grip, [down, 0.05]).p,
      q: new Quaternion().setFromAxisAngle(xAxis, 0.32).multiply(grip.q),
    },
    slapHit: HandPose = {
      p: shift(grip, [down, 0.01]).p,
      q: new Quaternion().setFromAxisAngle(xAxis, 0.24).multiply(grip.q),
    },
    hook = shift(rig.handle, [left, 0.04], [down, 0.012]),
    pulled = shift(rig.handle, [back, rig.rackTravel]),
    // Strike: the palm drives the handle down and out of the notch
    strike = shift(pulled, [down, 0.05], [left, 0.02]);
  // Empty takes about as long as tactical: the mag drops free, but the charging-handle slap adds a beat
  const quick = 0.95;
  const te = lay(rest.q, rest, [
    { to: pouch, speed: SPEED.carry * quick, hold: BEAT * 1.8, tag: 'pouch', ease: 'snappy' },
    { to: tip, speed: SPEED.carry * quick, ease: 'snappy', tag: 'tip' },
    { to: grip, speed: SPEED.fine * 1.3, hold: BEAT * 0.4, tag: 'seat', ease: 'snappy' },
    { to: heel, speed: SPEED.reach * 1.2, tag: 'heel', ease: 'snappy' },
    { to: slapHit, speed: SPEED.slap * 1.1, hold: BEAT * 0.4, tag: 'slap', ease: 'snappy' },
    { to: hook, speed: SPEED.reach * 1.25, tag: 'hook', ease: 'snappy' },
    { to: rig.handle, speed: SPEED.fine * 1.3, hold: BEAT * 0.5, tag: 'handle', ease: 'snappy' },
    {
      to: pulled,
      speed: SPEED.reach * 1.2,
      hold: BEAT * 0.35,
      tag: 'pulled',
      ease: 'anticipation',
    },
    { to: strike, speed: SPEED.slap * 1.35, tag: 'strike', ease: 'snappy' },
    { to: rest, speed: SPEED.reach * 1.1, tag: 'rest', ease: 'outBack' },
  ]);
  const gravity = 9.8,
    releaseAt = te.time('pouch') * RELEASE_SHARE;
  const rifle = track(te.end, [
    [releaseAt, add6(rig.showWell, -0.006, 0.009, 0.004, 0.05, 0.03, -0.1), 'snappy'],
    [te.time('pouch'), add6(rig.showWell, -0.008, -0.007, 0.005, -0.03, 0.045, -0.04), 'inOut'],
    [te.time('tip'), add6(rig.showWell, -0.002, -0.005, 0.002, -0.02, 0.01, -0.02), 'snappy'],
    [te.time('seat'), add6(rig.showWell, 0.006, 0.014, -0.004, 0.07, -0.015, 0.09), 'snappy'],
    [te.time('slap'), add6(rig.showWell, 0.005, 0.018, -0.005, 0.09, 0.012, 0.075), 'snappy'],
    [te.time('handle'), rig.showLeft, 'outBack'],
    [te.time('pulled'), add6(rig.showLeft, -0.01, -0.005, 0.02, 0.045, -0.05, -0.06), 'snappy'],
    // Strike: hard downward-forward jolt as the bolt slams home
    [te.time('strike'), add6(rig.showLeft, 0.006, -0.014, -0.016, -0.1, 0.035, 0.1), 'snappy'],
  ]);
  const handPose: Key[] = [
    { t: 0, v: POSE_REST, hold: true },
    { t: te.time('pouch') * 0.6, v: POSE_MAG, ease: 'snappy' },
    { t: te.time('seat>'), v: POSE_MAG, hold: true },
    { t: te.time('heel'), v: POSE_SLAP, ease: 'snappy' },
    { t: te.time('slap>'), v: POSE_SLAP, hold: true },
    { t: te.time('hook'), v: POSE_RACK, ease: 'snappy' },
    { t: te.time('pulled>'), v: POSE_RACK, hold: true },
    { t: te.time('strike'), v: POSE_SLAP, ease: 'snappy' },
    { t: te.end, v: POSE_REST, ease: 'snappy' },
  ];
  const empty: ReloadPlan = {
    T: te.end,
    hand: te.keys,
    rifle,
    handPose,
    mag: [
      [releaseAt, 'drop'],
      [te.time('pouch>'), 'hand'],
      [te.time('seat'), 'gun'],
    ],
    cues: {
      magout: releaseAt,
      magin: te.time('seat'),
      tap: te.time('slap'),
      bolt: te.time('strike'),
    },
    speeds: { magout: 0, magin: te.speed('seat'), tap: te.speed('slap') },
    camCues: [
      { id: 'magdrop', t: releaseAt, pitch: 0.08, yaw: 0.05, roll: -0.18 },
      { id: 'magin', t: te.time('seat'), pitch: 0.15, yaw: 0.06, roll: 0.2 },
      { id: 'tap', t: te.time('slap'), pitch: 0.18, yaw: 0.04, roll: 0.15 },
      { id: 'rackpull', t: te.time('pulled'), pitch: -0.08, yaw: -0.1, roll: -0.15 },
      { id: 'strike', t: te.time('strike'), pitch: -0.2, yaw: 0.1, roll: 0.28 },
      { id: 'return', t: te.end - 0.06, pitch: -0.06, yaw: 0, roll: -0.08 },
    ],
    fresh: te.time('pouch>'),
    drop: {
      t: releaseAt,
      v: [down.x * 0.34, down.y * 0.34, down.z * 0.34],
      g: [rig.down.x * gravity, rig.down.y * gravity, rig.down.z * gravity],
      spin: [3.4, 0.5, 0],
    },
    rack: {
      grab: te.time('handle>'),
      pulled: te.time('pulled'),
      release: te.time('strike'),
      z0: rig.handle.p.z,
      z1: pulled.p.z,
    },
  };
  // Tactical keeps the rifle's choreography at the SMG's quicker tempo (catalog reloadSpeed)
  return { tactical: base.tactical, empty };
}

/**
 * Bolt action: a box-magazine swap; the bolt is worked after every shot (create.ts post-shot cycle), so an empty
 * reload is the same swap — no charging-handle rack.
 */
export function buildBoltActionReloadPlans(rig: ReloadRig): {
  tactical: ReloadPlan;
  empty: ReloadPlan;
} {
  const { tactical } = buildReloadPlans(rig);
  return { tactical, empty: tactical };
}

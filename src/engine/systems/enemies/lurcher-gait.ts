/**
 * Irk (enemy AI 9d-1).
 *
 * Step: A phase clock runs diagonally with four legs (front left and back right, front right and back left, half-cycle).
 * - Every leg starts with a chuty, then swings 1-duty. Long walk, four legs on the ground for Pensioners; Also running down to half.
 * - Step speed and step length delegate. Turning around is speed: Otherwise turning in the same direction.
 * - Step-by-step with Raibert: take that moment's neutral position and put half a length x speed Besides. It's right under the hip.
 *   70% of the front of the swing, the drop point follows the speed and turn of the body and keeps it up, turning and Norming.
 * - The swinging horizontal trajectory uses a minimum acceleration curve (10s3 - 15s4 + 6s5, both velocity and acceleration 0), and the height is 16s2 (1 - s)2 drum pack.
 * - After the stop, the foot was slowly 159 feet before returning to neutral position; the clock stopped when it was in place and on the right four legs.
 *
 * Body posture: A plane (minimum 2 times) is designed at four foot heights in the coordinates of the fuselage, and the slope of the plane is a tip and roll, following the terrain.
 *
 * Legs IK: hip outreach (back and forth) thighs, thighs, three joints, decomposition, extrapolation in Solveleg.
 * Keep a soft limit until it's as straight as possible, and the knee won't snap in a straight flash.
 */

interface Vec {
  x: number;
  y: number;
  z: number;
}

/** The size of the leg (LURCHER DIMS, the shape of the leg).*/
export interface LegDims {
  hipX: number;
  hipY: number;
  hipZ: number;
  l0: number;
  thighLen: number;
  shinLen: number;
  footX: number;
  footZ: readonly number[];
  side: readonly number[];
  fore: readonly number[];
  footR: number;
}

export interface LegAngles {
  abd: number;
  hip: number;
  knee: number;
  /** The distance between the hips and feet is the proportion of the sum of the legs (too straight).*/
  reach: number;
}

/** Soft limit: Reached above SOFT REACH, slowly reaching the longest by index, and never reaching full straightness.*/
const SOFT_REACH = 0.94,
  FULL_REACH = 0.999;

/**
 * Three joint leg resolution IK. (tx, ty, tz) is the position of the leg relative to the outreach joint (coordinate: x to side, positive, y up, z forward),
 * Side is ±1, l0 is the horizontal distance between the outreach joint and the leg root 172/lower is two leg lengths.
 *
 * Propulsion (bones transformation: outreach around z spin abd, then horizontally along x Measures l0, thighs around x turn hip, calve at end of thigh x turn knee):
 * - The rotation around the x does not change the x-weight, so the x-size must be exactly the side-l-0 after the z-abd turn around. Set target in xy plane
 *   The length is r, and the angle is y, so r cos (φ  introduces − abd) = side l0, abd Industry = side ± acos (side AND l0 / r); the one that takes the leg down (after turning y negative),
 *   abd = φ acos (side l0/r), then y = √ (r2-l02).
 * - The remaining yz plane is full of two bars (y, z): d, the cos (knee) = (d2 - upper2 - lower2) / (2upper lower),
 *   The angle to which the knee bends back; the angle of the thigh is "the angle of the target in yz" minus/47 "the angle of the thigh + the calve below knee".
 */
export const solveLeg = (
  out: LegAngles,
  tx: number,
  ty: number,
  tz: number,
  side: number,
  l0: number,
  upper: number,
  lower: number,
): LegAngles => {
  const r = Math.max(Math.hypot(tx, ty), l0 + 1e-4),
    abd = Math.atan2(ty, tx) + Math.acos((side * l0) / r),
    y = -Math.sqrt(Math.max(r * r - l0 * l0, 1e-8)),
    z = tz,
    full = upper + lower,
    rawD = Math.hypot(y, z),
    soft = SOFT_REACH * full,
    top = FULL_REACH * full,
    d = Math.max(
      Math.abs(upper - lower) + 0.02,
      rawD <= soft ? rawD : soft + (top - soft) * (1 - Math.exp(-(rawD - soft) / (top - soft))),
    ),
    cosKnee = Math.min(
      1,
      Math.max(-1, (d * d - upper * upper - lower * lower) / (2 * upper * lower)),
    ),
    knee = -Math.acos(cosKnee),
    // Vector in yz (-upper - lower cos k,-lower - sin k)
    chainY = -upper - lower * Math.cos(knee),
    chainZ = -lower * Math.sin(knee),
    hip = Math.atan2(z, y) - Math.atan2(chainZ, chainY);
  out.abd = Math.atan2(Math.sin(abd), Math.cos(abd));
  out.hip = Math.atan2(Math.sin(hip), Math.cos(hip));
  out.knee = knee;
  out.reach = rawD / full;
  return out;
};

/** Habitology: Three angles are given, where are the relative outreach joints (coordinates). Inverse of SolveLeg, test.*/
export const legFoot = (
  angles: LegAngles,
  side: number,
  l0: number,
  upper: number,
  lower: number,
): Vec => {
  // The end of the leg is in the thigh coordinates, then the outreach coordinates, then the fuselage coordinates.
  const kc = Math.cos(angles.knee),
    ks = Math.sin(angles.knee),
    ly = -upper - lower * kc,
    lz = -lower * ks,
    hc = Math.cos(angles.hip),
    hs = Math.sin(angles.hip),
    y = ly * hc - lz * hs,
    z = ly * hs + lz * hc,
    x = side * l0,
    ac = Math.cos(angles.abd),
    as = Math.sin(angles.abd);
  return { x: x * ac - y * as, y: x * as + y * ac, z };
};

/** The number of Concerned steps. Time is seconds Concerned length is rice*/
export const GAIT = {
  /** Diverse diagonal dichotomy (FL, FR, RL, RR): two pairs of diagonals, two half-cycles.*/
  offsets: [0, 0.5, 0.5, 0],
  /**
   * Slow, speed to pastAt above. #Fast less Every little run with empty legs #
   * The foot is not as fast as half a metre (approximately 0.24 m at 4.5 m/s steady run).
   */
  duty: { slow: 0.7, fast: 0.4, fastAt: 4 },
  /** length of step: base + perspeed x speed, maximum max.*/
  stride: { base: 0.35, perSpeed: 0.13, max: 0.95 },
  /** The upper and lower limits of step Utilities (number of cycles per second). Short legs (0.7 m) running to 4.5 m/s requires close to 5 Hz to keep up.*/
  freq: { min: 1.3, max: 6 },
  /** The in situ turn is converted to speed by the large radius.*/
  turnRadius: 0.5,
  /** Lift height: base + perspeed x speed, maximum max.*/
  lift: { base: 0.05, perSpeed: 0.022, max: 0.14 },
  /** When you stop, your feet are close to neutral positions.*/
  settle: 0.03,
  /** Less than this rate of conversion stops.*/
  still: 0.1,
  /** The swing skipped up to the new drop point; the drop point moved up to a maximum of retargetSpeed rice per second (half feet do not jump at speed OCHA).*/
  retarget: 0.7,
  retargetSpeed: 8,
  /** How many times do you have to go up and down every retains?*/
  bob: 0.012,
  /** Run down the body (m/s, max at most): Keep your knees bent and look like you're running hard, not stepping high.*/
  crouch: { perSpeed: 0.016, max: 0.07 },
  /** Raibert put up that line as long as he could: he kept his feet out of his leg when he was big.*/
  maxLead: 0.22,
} as const;

/** The airframe is a worldwide movement.*/
export interface BodyMotion {
  x: number;
  y: number;
  z: number;
  yaw: number;
  velX: number;
  velZ: number;
  yawRate: number;
}

export interface GaitFoot {
  /** The foot is now in the world.*/
  p: Vec;
  from: Vec;
  to: Vec;
}

export interface GaitState {
  phase: number;
  swinging: boolean[];
  /** How many feet (0.1 in swing, how long does it take to move? (s, at the moment when the foot is lifted, the speed will be done with it).*/
  swingS: number[];
  swingDur: number[];
}

export const createGait = (): GaitState => ({
  phase: 0,
  swinging: [false, false, false, false],
  swingS: [0, 0, 0, 0],
  swingDur: [0.2, 0.2, 0.2, 0.2],
});

/** The neutral foot point of the leg: the body is (x, z), the foot of the station is (almost horizontal) when heading towards yaw.*/
export const neutralFoot = (
  out: Vec,
  leg: number,
  dims: LegDims,
  x: number,
  z: number,
  yaw: number,
): Vec => {
  const side = (dims.side[leg] ?? 1) * dims.footX,
    fore = dims.footZ[leg] ?? 0,
    c = Math.cos(yaw),
    s = Math.sin(yaw);
  out.x = x + side * c + fore * s;
  out.z = z - side * s + fore * c;
  return out;
};

const minimumJerk = (s: number) => s * s * s * (10 + s * (-15 + 6 * s));
const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const scratch: Vec = { x: 0, y: 0, z: 0 };

/** The rate of conversion, the ratio of support and the pace of the moment (per frame, in the same object).*/
const pace = { eff: 0, duty: 0, freq: 0 };
const cadence = (speed: number, yawRate: number) => {
  const eff = speed + Math.abs(yawRate) * GAIT.turnRadius,
    stride = Math.min(GAIT.stride.max, GAIT.stride.base + GAIT.stride.perSpeed * speed);
  pace.eff = eff;
  pace.duty = GAIT.duty.slow + (GAIT.duty.fast - GAIT.duty.slow) * clamp01(eff / GAIT.duty.fastAt);
  pace.freq = Math.min(GAIT.freq.max, Math.max(GAIT.freq.min, eff / stride));
  return pace;
};

/** Has the phase crossed mark as it moves from to to.*/
const crossed = (from: number, to: number, mark: number) =>
  to >= from ? from < mark && to >= mark : from < mark || to >= mark;

/**
 * (b) Propulsion of a frame of step: moving the moving feet, lifting the feet, falling when the feet are lifted. Ground (x, z, reference height) to ground height.
 * returns the leg of this frame (i position is i leg).
 */
export const stepGait = (
  gait: GaitState,
  feet: readonly GaitFoot[],
  body: BodyMotion,
  dims: LegDims,
  ground: (x: number, z: number, hint: number) => number,
  dt: number,
): number => {
  const speed = Math.hypot(body.velX, body.velZ),
    { eff, duty, freq } = cadence(speed, body.yawRate);
  let anySwing = false;
  for (let leg = 0; leg < 4; leg += 1) anySwing ||= gait.swinging[leg]!;
  if (eff < GAIT.still && !anySwing) {
    let settled = true,
      allStance = true;
    for (let leg = 0; leg < 4 && settled; leg += 1) {
      const foot = feet[leg]!;
      neutralFoot(scratch, leg, dims, body.x, body.z, body.yaw);
      settled = Math.hypot(foot.p.x - scratch.x, foot.p.z - scratch.z) < GAIT.settle;
      allStance &&= (gait.phase + GAIT.offsets[leg]!) % 1 < duty;
    }
    // The one where you stand and you have four legs on the ground: no more.
    if (settled && allStance) return 0;
  }
  const before = gait.phase;
  gait.phase = (gait.phase + freq * dt) % 1;
  const stanceTime = duty / freq,
    lift = Math.min(GAIT.lift.max, GAIT.lift.base + GAIT.lift.perSpeed * speed);
  let landed = 0;
  for (let leg = 0; leg < 4; leg += 1) {
    const foot = feet[leg]!,
      offset = GAIT.offsets[leg]!;
    // The phase just passed the stretch of the stretch enacts; how long does this step AUTHORATE, and then it ends, and the mutation of the speed doesn't allow the foot to move.
    if (!gait.swinging[leg] && crossed((before + offset) % 1, (gait.phase + offset) % 1, duty)) {
      gait.swinging[leg] = true;
      gait.swingS[leg] = 0;
      gait.swingDur[leg] = (1 - duty) / freq;
      foot.from.x = foot.p.x;
      foot.from.y = foot.p.y;
      foot.from.z = foot.p.z;
    }
    const fresh = gait.swinging[leg] && gait.swingS[leg] === 0;
    if (!gait.swinging[leg]) continue;
    const s = Math.min(1, gait.swingS[leg]! + dt / gait.swingDur[leg]!);
    gait.swingS[leg] = s;
    if (s <= GAIT.retarget) {
      const left = (1 - s) * gait.swingDur[leg]!,
        ahead = stanceTime / 2;
      neutralFoot(
        scratch,
        leg,
        dims,
        body.x + body.velX * left,
        body.z + body.velZ * left,
        body.yaw + body.yawRate * left,
      );
      const leadX = body.velX * ahead,
        leadZ = body.velZ * ahead,
        lead = Math.hypot(leadX, leadZ),
        cap = lead > GAIT.maxLead ? GAIT.maxLead / lead : 1,
        wantX = scratch.x + leadX * cap,
        wantZ = scratch.z + leadZ * cap,
        moveX = wantX - foot.to.x,
        moveZ = wantZ - foot.to.z,
        move = Math.hypot(moveX, moveZ),
        step = GAIT.retargetSpeed * dt,
        // The frame on which the foot is lifted establishes a direct landing point (the foot is still at the starting point and does not jump); later changes are limited in speed
        k = fresh || move <= step ? 1 : step / move;
      foot.to.x += moveX * k;
      foot.to.z += moveZ * k;
      foot.to.y = ground(foot.to.x, foot.to.z, body.y + 0.6);
    }
    if (s >= 1) {
      gait.swinging[leg] = false;
      foot.p.x = foot.to.x;
      foot.p.y = foot.to.y;
      foot.p.z = foot.to.z;
      landed |= 1 << leg;
      continue;
    }
    const e = minimumJerk(s);
    foot.p.x = foot.from.x + (foot.to.x - foot.from.x) * e;
    foot.p.z = foot.from.z + (foot.to.z - foot.from.z) * e;
    foot.p.y = foot.from.y + (foot.to.y - foot.from.y) * e + lift * 16 * s * s * (1 - s) * (1 - s);
  }
  return landed;
};

/**
 * The position of the fuselage: the four-legged height is proposed to be in the fuselage coordinates (horizontal side, fore) h = a + bs.side + bf fore (minimal two times)
 * Up ahead high heads (overside negative), up left highs and down to the right; height is the height of the plane at the centre.
 * A maximum of maxSlope radians. Write out (almost change per frame, no new object).
 */
export interface Attitude {
  pitch: number;
  roll: number;
  height: number;
}
export const supportAttitude = (
  out: Attitude,
  feet: readonly GaitFoot[],
  x: number,
  z: number,
  yaw: number,
  maxSlope = 0.3,
): Attitude => {
  const c = Math.cos(yaw),
    s = Math.sin(yaw);
  // French equation: th [1 u v] T[1 u v] [a bs bf] = th
  let n = 0,
    su = 0,
    sv = 0,
    suu = 0,
    svv = 0,
    suv = 0,
    sh = 0,
    suh = 0,
    svh = 0;
  for (const foot of feet) {
    const dx = foot.p.x - x,
      dz = foot.p.z - z,
      u = dx * c - dz * s,
      v = dx * s + dz * c,
      h = foot.p.y;
    n += 1;
    su += u;
    sv += v;
    suu += u * u;
    svv += v * v;
    suv += u * v;
    sh += h;
    suh += u * h;
    svh += v * h;
  }
  // Remove average Policies 2x2
  const mu = su / n,
    mv = sv / n,
    mh = sh / n,
    cuu = suu / n - mu * mu,
    cvv = svv / n - mv * mv,
    cuv = suv / n - mu * mv,
    cuh = suh / n - mu * mh,
    cvh = svh / n - mv * mh,
    det = cuu * cvv - cuv * cuv;
  let bs = 0,
    bf = 0;
  if (Math.abs(det) > 1e-8) {
    bs = (cuh * cvv - cvh * cuv) / det;
    bf = (cvh * cuu - cuh * cuv) / det;
  }
  out.pitch = Math.max(-maxSlope, Math.min(maxSlope, -Math.atan(bf)));
  out.roll = Math.max(-maxSlope, Math.min(maxSlope, Math.atan(bs)));
  out.height = mh - bs * mu - bf * mv;
  return out;
};

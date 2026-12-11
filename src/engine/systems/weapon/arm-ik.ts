/**
 * Analytic 2-bone first-person arm IK solver (camera space).
 *
 * Keeps upper-arm and forearm sleeves anchored to fixed anatomical shoulders with outward/downward
 * elbow pole vectors regardless of how sharply the wrist rotates during reloads, bolt racking,
 * sprinting, or weapon inspection. Shared across all weapon classes (rifle, SMG, shotgun, pistol).
 */
import { Matrix4, Quaternion, Vector3 } from '../../three/binds';

export interface ArmIkConfig {
  /** Camera-space shoulder anchor (meters). */
  shoulder: readonly [number, number, number];
  /** Camera-space elbow pole target biasing elbow bend outward and downward. */
  pole: readonly [number, number, number];
  /** Upper-arm bone length (shoulder → elbow, meters). */
  upperLen: number;
  /** Forearm bone length (elbow → wrist cuff, meters). */
  lowerLen: number;
  /** Fraction of wrist roll blended into forearm twist (0..1). */
  twistWeight?: number;
}

export interface ArmIkOutput {
  shoulder: Vector3;
  elbow: Vector3;
  wrist: Vector3;
  upperQuat: Quaternion;
  /** Forearm orientation aligned with the elbow bend plane (0% wrist twist). */
  forearmUntwistedQuat: Quaternion;
  /** Forearm orientation blended toward wrist pronation/supination hint. */
  lowerQuat: Quaternion;
  upperScaleY: number;
  lowerScaleY: number;
}

export const createArmIkOutput = (): ArmIkOutput => ({
  shoulder: new Vector3(),
  elbow: new Vector3(),
  wrist: new Vector3(),
  upperQuat: new Quaternion(),
  forearmUntwistedQuat: new Quaternion(),
  lowerQuat: new Quaternion(),
  upperScaleY: 1,
  lowerScaleY: 1,
});

/** Default camera-space first-person shoulder & elbow geometry (meters). */
export const DEFAULT_ARM_IK: Record<'left' | 'right', ArmIkConfig> = {
  left: {
    shoulder: [-0.23, -0.27, 0.08],
    pole: [-0.46, -0.62, -0.06],
    upperLen: 0.28,
    lowerLen: 0.26,
    twistWeight: 0.55,
  },
  right: {
    shoulder: [0.23, -0.27, 0.08],
    pole: [0.46, -0.62, -0.06],
    upperLen: 0.28,
    lowerLen: 0.26,
    twistWeight: 0.45,
  },
};

// Module-level scratch objects (zero per-frame allocations).
const _dir = new Vector3();
const _poleVec = new Vector3();
const _bendDir = new Vector3();
const _yAxis = new Vector3();
const _xAxis = new Vector3();
const _zAxis = new Vector3();
const _wristHint = new Vector3();
const _mat = new Matrix4();
const _fallbackUp = new Vector3(0, 1, 0);
const _fallbackSide = new Vector3(1, 0, 0);

/** Build an orthonormal basis quaternion whose local +Y points along unit `dir` and +X leans toward `hint`. */
function orientSegmentY(dir: Vector3, hint: Vector3, out: Quaternion): void {
  _yAxis.copy(dir);
  _xAxis.copy(hint).addScaledVector(_yAxis, -hint.dot(_yAxis));
  if (_xAxis.lengthSq() < 1e-8) {
    const alt = Math.abs(_yAxis.y) > 0.9 ? _fallbackSide : _fallbackUp;
    _xAxis.copy(alt).addScaledVector(_yAxis, -alt.dot(_yAxis));
  }
  _xAxis.normalize();
  _zAxis.crossVectors(_xAxis, _yAxis).normalize();
  _xAxis.crossVectors(_yAxis, _zAxis).normalize();
  _mat.makeBasis(_xAxis, _yAxis, _zAxis);
  out.setFromRotationMatrix(_mat);
}

/**
 * Solve 2-bone IK from `cfg.shoulder` to `wristTarget` (both in camera space).
 * Optional `wristUpHint` (unit vector in camera space perpendicular to the forearm, e.g., back of palm)
 * blends forearm pronation/supination twist smoothly between elbow plane and wrist roll.
 */
export function solveArmIk(
  cfg: ArmIkConfig,
  wristTarget: Vector3,
  out: ArmIkOutput,
  wristUpHint?: Vector3,
): ArmIkOutput {
  const s = out.shoulder.set(cfg.shoulder[0], cfg.shoulder[1], cfg.shoulder[2]);
  const w = out.wrist.copy(wristTarget);
  const L1 = cfg.upperLen;
  const L2 = cfg.lowerLen;

  _dir.subVectors(w, s);
  const rawDist = _dir.length();
  const minDist = Math.abs(L1 - L2) + 0.008;
  const maxDist = L1 + L2 - 0.004;
  if (rawDist < 1e-6) {
    _dir.set(0, 0, -1);
  } else {
    _dir.multiplyScalar(1 / rawDist);
  }
  const d = Math.max(minDist, Math.min(maxDist, rawDist));

  // Law of cosines for shoulder angle in the (shoulder, elbow, wrist) triangle.
  const cosA = Math.max(-1, Math.min(1, (L1 * L1 + d * d - L2 * L2) / (2 * L1 * d)));
  const sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));

  // Orthogonalize pole direction against shoulder->wrist axis to define elbow bend plane.
  _poleVec.set(cfg.pole[0] - s.x, cfg.pole[1] - s.y, cfg.pole[2] - s.z);
  _bendDir.copy(_poleVec).addScaledVector(_dir, -_poleVec.dot(_dir));
  if (_bendDir.lengthSq() < 1e-8) {
    _bendDir.set(cfg.shoulder[0] < 0 ? -1 : 1, -1, 0);
    _bendDir.addScaledVector(_dir, -_bendDir.dot(_dir));
  }
  _bendDir.normalize();

  out.elbow
    .copy(s)
    .addScaledVector(_dir, L1 * cosA)
    .addScaledVector(_bendDir, L1 * sinA);

  // Upper arm: shoulder -> elbow
  _yAxis.subVectors(out.elbow, s);
  const actualUpper = _yAxis.length();
  if (actualUpper > 1e-6) {
    _yAxis.multiplyScalar(1 / actualUpper);
  } else {
    _yAxis.copy(_dir);
  }
  orientSegmentY(_yAxis, _bendDir, out.upperQuat);
  out.upperScaleY = actualUpper / L1;

  // Forearm: elbow -> wrist (actual target, stretching slightly only if wrist exceeds max reach)
  _yAxis.subVectors(w, out.elbow);
  const actualLower = _yAxis.length();
  if (actualLower > 1e-6) {
    _yAxis.multiplyScalar(1 / actualLower);
  } else {
    _yAxis.copy(_dir);
  }
  orientSegmentY(_yAxis, _bendDir, out.forearmUntwistedQuat);
  const tw = cfg.twistWeight ?? 0.5;
  if (wristUpHint && tw > 0) {
    _wristHint
      .copy(_bendDir)
      .multiplyScalar(1 - tw)
      .addScaledVector(wristUpHint, tw);
    orientSegmentY(_yAxis, _wristHint, out.lowerQuat);
  } else {
    out.lowerQuat.copy(out.forearmUntwistedQuat);
  }
  out.lowerScaleY = actualLower / L2;

  return out;
}

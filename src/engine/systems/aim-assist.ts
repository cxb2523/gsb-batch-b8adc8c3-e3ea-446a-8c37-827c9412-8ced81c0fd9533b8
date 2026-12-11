/**
 * Aim assist (Settings, default off): a little slowdown while the crosshair is on a target and a gentle pull toward
 * it while the player is already turning or moving. View only — shots are never bent. The same for every input device.
 */

/** Cone half-angle around the crosshair where the assist acts (rad, ≈5°); ×1.35 while aiming down sights. */
const CONE = 0.09;
const ADS_CONE_SCALE = 1.35;
/** Strongest slowdown at the target's centre: look input × (1 − FRICTION). Fades to 0 at the cone edge. */
const FRICTION = 0.5;
/** Strongest pull toward the target's centre (rad/s, ≈7°/s), only while the player turns or moves. The first tuning
 * (0.055, with 35 % friction in a 4° cone) was not noticeable with a mouse in playtest. */
const PULL_RATE = 0.12;
/** Look speed above this (rad/s) is a deliberate flick: no assist at all, so it never feels sticky. As a rate, not per
 * frame, so it means the same at 30 and 144 Hz (≈1200 px/s of mouse at sensitivity 1). */
const FLICK_RATE = 2.5;
/** Look speed below this (rad/s) is jitter, not turning: it does not start the pull. */
const TURNING_RATE = 0.02;
/** Targets farther than this are ignored (m). */
const RANGE = 45;

export interface AimView {
  yaw: number;
  pitch: number;
  eye: { x: number; y: number; z: number };
}

export interface AimCandidate {
  x: number;
  y: number;
  z: number;
}

export interface AimAssistInput {
  /** Look input this frame in radians (already sensitivity-scaled), as `input.look`. */
  dx: number;
  dy: number;
  /** 0..1 aim-down-sights blend. */
  ads: number;
  /** True while the player moves (strafing counts). */
  moving: boolean;
  dt: number;
  /** Scope magnification (default view / aimed view, 1 without a scope): cone and pull shrink by it. */
  zoom?: number;
}

export interface AimAssistResult {
  dx: number;
  dy: number;
  /** Extra yaw / pitch to add after the look input (pull), in radians. */
  yaw: number;
  pitch: number;
}

const wrapAngle = (a: number): number => {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
};

/** Yaw / pitch errors from the view to `p`; yaw as player.ts (forward = (−sin yaw, ·, −cos yaw)), pitch up positive. */
const errorsTo = (view: AimView, p: AimCandidate): { yaw: number; pitch: number; dist: number } => {
  const dx = p.x - view.eye.x;
  const dy = p.y - view.eye.y;
  const dz = p.z - view.eye.z;
  const flat = Math.hypot(dx, dz);
  return {
    yaw: wrapAngle(Math.atan2(-dx, -dz) - view.yaw),
    pitch: Math.atan2(dy, flat) - view.pitch,
    dist: Math.hypot(flat, dy),
  };
};

/**
 * Adjusts this frame's look input. `visible` is asked only for the single best candidate (one raycast per frame).
 * Returns the input unchanged when no target qualifies.
 */
export const assistLook = (
  view: AimView,
  input: AimAssistInput,
  candidates: Iterable<AimCandidate>,
  visible: (p: AimCandidate) => boolean,
): AimAssistResult => {
  const out = { dx: input.dx, dy: input.dy, yaw: 0, pitch: 0 };
  const lookRate = input.dt > 0 ? Math.hypot(input.dx, input.dy) / input.dt : 0;
  if (lookRate > FLICK_RATE) return out;
  const zoom = Math.max(1, input.zoom ?? 1);
  const cone = (CONE * (1 + (ADS_CONE_SCALE - 1) * input.ads)) / zoom;
  let best: AimCandidate | null = null;
  let bestAngle = cone;
  let bestYaw = 0;
  let bestPitch = 0;
  for (const p of candidates) {
    const e = errorsTo(view, p);
    if (e.dist > RANGE || e.dist < 0.5) continue;
    const angle = Math.hypot(e.yaw * Math.cos(view.pitch), e.pitch);
    if (angle < bestAngle) {
      best = p;
      bestAngle = angle;
      bestYaw = e.yaw;
      bestPitch = e.pitch;
    }
  }
  if (!best || !visible(best)) return out;
  // 1 at the centre, 0 at the cone edge, smooth both ways
  const t = 1 - bestAngle / cone;
  const w = t * t * (3 - 2 * t);
  // Friction fades out over the top 40 % below the flick cut-off, so speeding up never jumps from ×0.5 to ×1
  const f = Math.min(1, Math.max(0, (FLICK_RATE - lookRate) / (FLICK_RATE * 0.4)));
  out.dx *= 1 - FRICTION * w * f;
  out.dy *= 1 - FRICTION * w * f;
  if (input.moving || lookRate > TURNING_RATE) {
    const step = Math.min(bestAngle, (PULL_RATE / zoom) * w * input.dt);
    if (bestAngle > 1e-6) {
      out.yaw = (bestYaw / bestAngle) * step;
      out.pitch = (bestPitch / bestAngle) * step;
    }
  }
  return out;
};

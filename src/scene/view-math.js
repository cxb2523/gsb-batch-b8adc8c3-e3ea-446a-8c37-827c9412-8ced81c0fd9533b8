// Pure helpers for the view, kept apart from three.js so they test without a GPU.

// The canvas backing store in device pixels; the ratio is capped at 2 to bound fill cost.
// `scale` is the share of that to draw at, each way, when a look is too heavy for all of it.
export function canvasSize(clientWidth, clientHeight, devicePixelRatio, scale = 1) {
  const ratio = Math.min(devicePixelRatio || 1, 2) * scale;
  return {
    width: Math.max(1, Math.round(clientWidth * ratio)),
    height: Math.max(1, Math.round(clientHeight * ratio)),
    ratio,
  };
}

// Open layouts are framed for a landscape screen. On a fixed size taller than that, the
// camera stands back by this much so most of a row's width stays in the picture, while
// the ridge still fills more of the height than a whole-width fit would give it.
const FRAMED_FOR = 16 / 10;
const TALL_FIT = 0.7;
export function tallBy(size) {
  if (!size) return 1;
  const aspect = size.width / size.height;
  return aspect >= FRAMED_FOR ? 1 : (FRAMED_FOR / aspect) ** TALL_FIT;
}

// A shape that fills the picture is drawn for a 16:9 one. On a fixed size taller than that
// it is made narrower by `wide` and taller by `tall`: the same area in the picture's own
// proportions, so its lines and peaks keep their size on screen.
const DRAWN_FOR = 16 / 9;
export function fitTo(size) {
  const aspect = size ? size.width / size.height : DRAWN_FOR;
  if (aspect >= DRAWN_FOR) return { wide: 1, tall: 1 };
  const wide = Math.sqrt(aspect / DRAWN_FOR);
  return { wide, tall: 1 / wide };
}

// The lens that shows `tall` times as much of the scene's height as one of `fovDegrees`
// does from the same place. A shape made taller to fill a tall picture is seen through
// it, so the camera stands where it did and the shape keeps its depth.
export function fovFor(fovDegrees, tall) {
  return (2 * Math.atan(Math.tan(rad(fovDegrees) / 2) * tall) * 180) / Math.PI;
}

// How far a view's target may stray from the opening target, per axis.
export const TARGET_MARGIN = 6;

const isPoint = (value) => Array.isArray(value) && value.length === 3 && value.every((n) => Number.isFinite(n));

// A view that is safe to apply: `opening` when `view` is malformed or degenerate,
// otherwise `view` with its target kept near the opening target.
export function safeView(view, opening) {
  if (!view || typeof view !== 'object' || !isPoint(view.position) || !isPoint(view.target)) return opening;
  if (view.position.every((n, i) => n === view.target[i])) return opening;
  const target = view.target.map((n, i) =>
    Math.min(opening.target[i] + TARGET_MARGIN, Math.max(opening.target[i] - TARGET_MARGIN, n)),
  );
  return { position: [...view.position], target };
}

const rad = (degrees) => (degrees * Math.PI) / 180;

// Width in CSS pixels of the poster: the square the ridge fills when seen from the front,
// leaving room for a line of large type above and below it.
export function posterWidth(width, height) {
  return Math.max(1, Math.min(width * 0.8, height * 0.62));
}

// A pose says where the camera stands without fixing its lens: `azimuth` and `polar` are
// its direction from the target in radians (azimuth 0 is straight in front, polar 0 is
// overhead) and `framing` is the height of the scene visible at the target. The distance
// follows from the field of view, so a pose keeps its framing while the lens changes.
export function distanceFor(framing, fovDegrees) {
  return framing / (2 * Math.tan(rad(fovDegrees) / 2));
}

export function poseToPosition(pose, target, fovDegrees) {
  const d = distanceFor(pose.framing, fovDegrees);
  const flat = d * Math.sin(pose.polar);
  return [
    target[0] + flat * Math.sin(pose.azimuth),
    target[1] + d * Math.cos(pose.polar),
    target[2] + flat * Math.cos(pose.azimuth),
  ];
}

export function positionToPose(position, target, fovDegrees) {
  const [x, y, z] = position.map((n, i) => n - target[i]);
  const d = Math.hypot(x, y, z) || 1e-6;
  return {
    azimuth: Math.atan2(x, z),
    polar: Math.acos(Math.min(1, Math.max(-1, y / d))),
    framing: 2 * d * Math.tan(rad(fovDegrees) / 2),
  };
}

// The pose `home` turned to one side and brought in or out. `turn` is the share of the way
// round to the sideways limit on that side, below zero for the one side and above for the
// other, where a limit of infinity counts as half a turn; `zoom` multiplies the framing.
// `limits` holds the least and most `azimuth` and `framing` the camera may have.
export function roamedPose(home, { turn = 0, zoom = 1 }, limits) {
  const [least, most] = limits.azimuth;
  const reach = turn < 0 ? home.azimuth - least : most - home.azimuth;
  const [nearest, furthest] = limits.framing;
  return {
    azimuth: home.azimuth + turn * (Number.isFinite(reach) ? reach : Math.PI),
    polar: home.polar,
    framing: Math.min(furthest, Math.max(nearest, home.framing * zoom)),
  };
}

// A pose blended between `a` and `b`; `t` is clamped to 0…1 and eased with smoothstep.
export function mixPose(a, b, t) {
  const c = Math.min(1, Math.max(0, t));
  const k = c * c * (3 - 2 * c);
  const mix = (name) => a[name] + (b[name] - a[name]) * k;
  return { azimuth: mix('azimuth'), polar: mix('polar'), framing: mix('framing') };
}

// A slight, slow wander around `home`, `seconds` after it began: it starts at `home`,
// sways a few degrees to either side, rises and dips, and leans in a touch. The three
// periods share no factor, so the path takes a long time to repeat.
export function driftPose(home, seconds) {
  const turn = (period) => (2 * Math.PI * seconds) / period;
  return {
    azimuth: home.azimuth + rad(6) * Math.sin(turn(47)),
    polar: home.polar + rad(2.5) * Math.sin(turn(31)),
    framing: home.framing * (0.985 + 0.015 * Math.cos(turn(61))),
  };
}

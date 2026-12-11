/**
 * Bounding sphere for each enemy type: ray broad-phase (create.ts) and showcase framing (showcase.ts).
 * Derived from hit volumes (SPOTTER_HIT, LURCHER_HIT, LURCHER_DIMS, lurcher bone layout in weapon/enemy-models.ts).
 */
import { LURCHER_DIMS } from '../weapon';
import { LURCHER_HIT, SPOTTER_HIT } from '../weapon/enemy-models';

/** Distance from lurcher body bone to head bone (m): neck at body (0, −0.04, 0.46), head 0.1 ahead of neck (enemy-models.ts rig.bone). */
const HEAD_FROM_BODY = Math.hypot(0.46 + 0.1, -0.04);
/**
 * Slack for max body offset from stand pose (m): crouch up to 0.16 (actors.ts crouchTarget), plus vertical/lateral spring
 * (sY, sL — cm wobble on hit/land). Springs are unbounded; use a generous cap.
 */
const BODY_SLACK = 0.4;

/** Spotter: hit ellipsoid center at yOffset below origin; longest half-axis is horizontal radius (ellipsoid does not tilt with body). */
const spotter = { lift: -SPOTTER_HIT.yOffset, reach: SPOTTER_HIT.radius } as const;

/** Lurcher: sphere center at stand body height; farthest point is max distance among the three hit volumes. */
const lurcher = (() => {
  const H = LURCHER_HIT,
    upper = Math.hypot(H.back, H.upperY) + H.upperR,
    // Lower capsule at lowerAt on body height, below sphere center by stand × (1 − lowerAt)
    lower = Math.hypot(H.back, LURCHER_DIMS.stand * (1 - H.lowerAt)) + H.lowerR,
    head = HEAD_FROM_BODY + H.weakRadius;
  return { lift: LURCHER_DIMS.stand, reach: Math.max(upper, lower, head) + BODY_SLACK };
})();

export const ENEMY_REACH: Record<string, { lift: number; reach: number }> = { spotter, lurcher };

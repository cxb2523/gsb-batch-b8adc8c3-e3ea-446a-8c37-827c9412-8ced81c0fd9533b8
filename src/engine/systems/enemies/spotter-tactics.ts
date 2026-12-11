/**
 * Spotter's tactics (enemy AI 9c): report to Lucer, flash to the star, hide where he can't see the player, and see if there's a wall on the road before flying to the target.
 * 。
 *
 * Just make decisions, don't change the enemy's state: weapon/actors.ts spotters make ideas here. The bullet's injuries, speed of firing, warning, firing range are not here:
 * 9c Only change where it goes, when it hides, without fire ( 207 by seed pair for difficulty).
 */

interface Point {
  x: number;
  y: number;
  z: number;
}

/**
 * Point: Players can be seen in the fighting spotters, reporting the player ' s location to the radius Minnee on patrol or search urcher every inteval second to let them check.
 * The non-renewals (renewal of their time) that have already been examined are known to the fighting; only once in the second is the same station urcher again (the patrol will not be called off immediately).
 * Radius is 18 m bigger than when he was found: Spotter is higher, far away.
 */
export const REPORT = { interval: 1.5, radius: 25, again: 20 } as const;

/**
 * Avoiding the stars: the called stars of the player move the target to the side of the disqualifyer for Languages, and then move the target to the side for a second.
 * Move time seconds; two flashes at least between coolown seconds. The move Program is not a location: the shift to the upper limit of gain and acceleration actually moves only about one third across (presumably about 2 m).
 * The warning was bright, it wasn't flashing. It stopped at half the time: the player saw the warning, and it was the round.
 * Cone 3°:15 m external spotter body (approximately 0.6 m width) Zhanging around 2.3°, leaving a little bit of handshake.
 */
export const DODGE = {
  cone: (3 * Math.PI) / 180,
  after: 0.35,
  dist: 6,
  time: 0.6,
  cooldown: 2.5,
} as const;

/** Whether the player's acoustic star is covered by a target: from eye along forward (unit vector), the angle is smaller than cone.*/
export const inCrosshair = (eye: Point, forward: Point, target: Point, cone: number): boolean => {
  const dx = target.x - eye.x,
    dy = target.y - eye.y,
    dz = target.z - eye.z,
    dist = Math.hypot(dx, dy, dz);
  if (dist < 1e-3) return false;
  const cos = (dx * forward.x + dy * forward.y + dz * forward.z) / dist;
  return cos > Math.cos(cone);
};

/** Dodge lateral unit vector: perpendicular to player→self in XZ; side is ±1. */
export const dodgeDir = (player: Point, self: Point, side: 1 | -1): { x: number; z: number } => {
  const dx = self.x - player.x,
    dz = self.z - player.z,
    len = Math.hypot(dx, dz) || 1;
  return { x: (-dz / len) * side, z: (dx / len) * side };
};

/**
 * Stay away from Entities: less than half the blood mass (the same threshold as the original "scrambling"); no shooting, no firing, and no more than leave Cool, looking for an invisible player on the circle Treasury.
 * The angles fly over, the cooling's almost over and the flying's out. Search every recheck sec; candidate is for the current angles with oxidities offsets radians.
 * Can't see the player accumulates into maxBlind seconds: for as long as it takes, the perception (ENGAGE.loseSight 4 s) will give up fighting and go "search."
 */
export const BREAK_LOS = {
  leaveCool: 0.4,
  maxBlind: 2,
  recheck: 1,
  offsets: [0.6, 1.2, 1.8] as const,
} as const;

/** Quitting the current from the angle of the candidate, the recent, the hidden is true; can't go back to the Null.*/
export const pickHideAngle = (
  current: number,
  hidden: (angle: number) => boolean,
): number | null => {
  for (const offset of BREAK_LOS.offsets) {
    for (const side of [1, -1]) {
      const angle = current + offset * side;
      if (hidden(angle)) return angle;
    }
  }
  return null;
};

/**
 * Look at the way: the horizontal line that flies to the target point has a wall in the millimeter, pushes it by the wall's legal line (push times how close to the wall), lifts it up a little bit.
 * (b) To bypass before Administering, rather than to be pushed back by the touch in the direction of speed, with the wall on top of it.
 */
export const LOOKAHEAD = { min: 3, max: 10, push: 14, lift: 4 } as const;

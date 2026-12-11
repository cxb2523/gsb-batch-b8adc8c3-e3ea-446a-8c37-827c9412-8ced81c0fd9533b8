/**
 * urcher's tactics (enemy AI 9b): Where to fight, where to hide after several shots, where to search 10-14.
 * Follow the existing values and note them next.
 *
 * Just make a decision, don't change the enemy's (13%) state: lurcher of the webon/actors.ts has to turn Publications here, get points or "want."
 * Wounds, speeds of fire, openings are not here: 9b only moves and timings, not firepower (DCPs/ai-eva Ways of difficulty compared to seeds).
 */

interface Point {
  x: number;
  y: number;
  z: number;
}

/** From one point to another, the player: can't see by standing (height of gun-point), can't see by crouching (the height of the fuselage).*/
export interface SpotView {
  standing: boolean;
  low: boolean;
}

/**
 * The score of the shooting position (the smaller the better).
 * - Roadway: 0.9 cents per metre (/90 points per metre) (using the weight of Religion: how far the change of position determines the rhythm of the exchange of fire);
 * - Dispersed: the other fights with lurcher have a less open angle than the players in SPREAD.angle, with points, too close.
 * - Packing: the player is giving extra points to PROBLEM (within FLANK Legal) rather than to the side;
 * - Vision: no player on the stand plus 22 cents.
 *   "The Half-Face", minus: Discover Due to detection, retreat;
 * - A little random, a few urchers wouldn't pick the same spot.
 */
export const FIRE_SPOT = {
  travel: 0.9,
  noLos: 22,
  peekCover: -5,
  jitter: 3,
} as const;

/** Dispersion: Angle is less than angle (radians) pro rata, up to penalty; two positions are less than near metres plus Crowd.*/
export const SPREAD = { angle: (35 * Math.PI) / 180, penalty: 14, near: 3, crowd: 16 } as const;

/** Compression: Player points pro rata to each angle (radians), maximum penalty.*/
export const FLANK = { angle: (25 * Math.PI) / 180, penalty: 6 } as const;

export interface FireSpotInput<P extends Point = Point> {
  spot: P;
  self: Point;
  player: Point;
  /** Player level Parliamentarian.yaw: (-sin yaw,-cos yaw) (player.ts forward is (0,0,-1) turn yaw).*/
  playerYaw: number;
  /** Other battles Lucer are going or standing in position.*/
  allies: readonly Point[];
  /** A little discount (negative number) is given to the level marked bunkers.*/
  bias: number;
  /** [0, 1] Individual random number.*/
  noise: number;
  /** Zero, Zero, Zer, Zer, Zer, Zer, Zer, Zer, Zer,  Zer, Zer, Z robbed Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer,  1-3, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer,  162, Zer, Zer, Zer, Zer, Zer, Measure Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Zer, Z.*/
  view: (spot: P) => SpotView;
}

/** Two horizontal angles (0.Opium).*/
const flatAngle = (ax: number, az: number, bx: number, bz: number): number => {
  const la = Math.hypot(ax, az),
    lb = Math.hypot(bx, bz);
  if (la < 1e-4 || lb < 1e-4) return 0;
  const cos = (ax * bx + az * bz) / (la * lb);
  return Math.acos(Math.min(1, Math.max(-1, cos)));
};

/** Picking the shot slot: returns the score, which is less (or not in range) than distorts the range. The point outside the range should be filtered before it is called.*/
export const scoreFireSpot = <P extends Point>(input: FireSpotInput<P>, best: number): number => {
  const { spot, self, player } = input,
    toSpotX = spot.x - player.x,
    toSpotZ = spot.z - player.z;
  let score = Math.hypot(spot.x - self.x, spot.z - self.z) * FIRE_SPOT.travel + input.bias;
  score += input.noise * FIRE_SPOT.jitter;
  for (const ally of input.allies) {
    const angle = flatAngle(toSpotX, toSpotZ, ally.x - player.x, ally.z - player.z);
    if (angle < SPREAD.angle) score += SPREAD.penalty * (1 - angle / SPREAD.angle);
    if (Math.hypot(spot.x - ally.x, spot.z - ally.z) < SPREAD.near) score += SPREAD.crowd;
  }
  const facing = flatAngle(
    -Math.sin(input.playerYaw),
    -Math.cos(input.playerYaw),
    toSpotX,
    toSpotZ,
  );
  if (facing < FLANK.angle) score += FLANK.penalty * (1 - facing / FLANK.angle);
  // At most, the FIRE SPOT.peekCover preferences: plus it's no better than the best than the laser.
  if (score + FIRE_SPOT.peekCover >= best) return Infinity;
  const view = input.view(spot);
  if (!view.standing) score += FIRE_SPOT.noLos;
  else if (!view.low) score += FIRE_SPOT.peekCover;
  return score < best ? score : Infinity;
};

/**
 * After being beaten, avoid: recently, the damage Replaced by an exponential decline in the seconds of BREK.Window reached the maximum blood mass of the sshare, and went back from the firing position to the one that 53/1ed the sight.
 * Place hides the Hide seconds and repicks the shooting slots to find out. At least two seconds between hideouts before you stay away.
 * It's only the three parts of walking, targeting, cooling: the one where the warning's bright is done (the player sees the warning, it's the wheel) and the bite can't be taken back if it jumps.
 * Share 0.3 is 42 HP: two shots to body (26 per gun) arrive, one shot is not enough.
 */
export const BREAK = {
  share: 0.3,
  window: 1.5,
  cooldown: 7,
  hide: [1.2, 2.2] as const,
  /** The location is as far Chairmanship as a few metres and at least a few metres from the player.*/
  reach: 12,
  keepAway: 5,
} as const;

/** The hiding phase: not yet started.*/
const CAN_BREAK = new Set(['move', 'aim', 'cool']);

/** The most recent injuries62 (additioned directly when beaten) have passed Programmes Dt seconds, Against which the cumulative amount of injuries remains.*/
export const hurtDecay = (recent: number, dt: number): number =>
  recent * Math.exp(-dt / BREAK.window);

/** Should we hide: hurt enough, cooled Available.*/
export const shouldBreakOff = (
  recent: number,
  maxHp: number,
  phase: string,
  cooldownLeft: number,
): boolean => cooldownLeft <= 0 && CAN_BREAK.has(phase) && recent >= BREAK.share * maxHp;

export interface HideSpotInput<P extends Point = Point> {
  spot: P;
  self: Point;
  player: Point;
  noise: number;
  view: (spot: P) => SpotView;
}

/** Scores of places to hide (as small as possible): stand up and be as close as you can to yourself; do not return to Infinity.*/
export const scoreHideSpot = <P extends Point>(input: HideSpotInput<P>, best: number): number => {
  const { spot, self, player } = input,
    away = Math.hypot(spot.x - self.x, spot.z - self.z);
  if (away > BREAK.reach) return Infinity;
  if (Math.hypot(spot.x - player.x, spot.z - player.z) < BREAK.keepAway) return Infinity;
  const score = away + input.noise * 2;
  if (score >= best) return Infinity;
  return input.view(spot).standing ? Infinity : score;
};

/**
 * When you lose it, you search it: when you get to the last place you know, you don't see anyone, you just walk around the area, and you stop looking.
 * Not in circles. The last known position was to move more than milved rice (again moving and a new location for the companions).
 */
export const SEARCH = { points: 2, radius: 6, moved: 2 } as const;

/**
 * Equivalent: you can see players, you can cool them, but you can't get more shots than a second, you can switch to a firing position (to the side) instead of standing in place.
 * No more fire: the slots are still there, just waiting to move.
 */
export const TOKEN_WAIT = { wait: 2.5 } as const;

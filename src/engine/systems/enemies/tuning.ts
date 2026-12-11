/**
 * Enemies share the following: perception (see, hear, communicate), number of Amendments, size of target pool.
 *
 * The baseline is measured; then (9b-9d) every step of behavioural change is compared with the observatory and the indicator remains within the baseline range.
 * Each enemy 'DES Extraordinary Number (blood mass, injury, speed of firing, speed) is in its own module.
 */

/** See: How far can you see (m), how wide can you see (m), how wide can you see (m, with a face on half each side), how close you are without looking towards (m).*/
export const SIGHT = {
  range: 45,
  coneDeg: 200,
  near: 3.5,
  /** How often do you read it (s, range random: a group of enemies Employing different frames staggered)?*/
  interval: [0.11, 0.19] as const,
} as const;

/**
 * Recognize the player: how long did he see before he entered the war (s, from each enemy himself). explains why he's already suspicious. Multi 125
 * ALERTED REACTION; can't see the "time of seeing" coming back at SEE DECAY double the speed. Creating a new environment
 */
export const ALERTED_REACTION = 0.45;
export const SEE_DECAY = 0.6;

/**
 * Combat: As soon as Diversification (s) is Effected; How long is Search (s, range random); How much is Visibility (the longer a player is seen, the better it is to hit) and how much is dropped per second.
 */
export const ENGAGE = {
  loseSight: 4,
  searchTime: [8, 11] as const,
  exposureUp: 0.1,
  exposureDown: 0.45,
} as const;

/**
 * Countries
 * - How far can the gun be heard (m), how far can the silencer be? How far can it be? How far can it be? How long will it be?
 * - How far has the player been found (m) and how far has the beating taken;
 * - How long to be called Extend (s, range 113); how long to be beaten (s).
 */
export const HEARING = {
  gunshot: 45,
  suppressed: 8,
  explosion: 30,
  cooldown: 0.3,
  rally: 18,
  provoke: 20,
  investigate: [9, 13] as const,
  provokeInvestigate: 10,
  /** Other systems (gate scripts, props) report a movement, without saying how far an enemy will come Streamlining (m).*/
  alertRadius: 40,
} as const;

/**
 * Number of firing places: at the same time, of up to a few enemy players (one/112 in excess of CrowdAbove on the field) and at least for how long (s);
 * The two enemies take turns 214 times: one interacts with the other MechanismsWindow and wants the other in seconds, and gives theDES the other when it last fails to elapse from the other.
 */
export const TOKENS = {
  max: 2,
  crowdMax: 3,
  crowdAbove: 5,
  gap: 1.25,
  alternateWindow: 0.5,
  alternateSpan: 2.2,
} as const;

/** Object pools: max spotters, lurchers, wrecks, airborne bolts. */
export const POOLS = { spotters: 10, lurchers: 8, wrecks: 5, bolts: 32 } as const;

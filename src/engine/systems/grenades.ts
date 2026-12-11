/**
 * Howitzer mounted below: Fly SPECA, hit a wall, ground or enemy. If you don't fly 3 m, it's a dud UNMIBH.
 * StepGrenade is a pure function that is devoteable to single detection; models, collision queries and explosions are at gam.ts (launchGrenade/updateGrenades).
 */

export const GRENADE = {
  /** Reload speed, millisecond.*/
  speed: 28,
  gravity: 9.8,
  /** How far to load, rice.*/
  armDist: 3,
  /** How long will it last?*/
  fuse: 4,
  radius: 6,
  // A normal canine machine (140 blood) can be killed: the explosion dropped at the distance below the enemy's feet, leaving about 80 retrieves.
  damage: 180,
  /** A few rounds per round.*/
  rounds: 3,
} as const;

export type Vec3 = { x: number; y: number; z: number };
export type GrenadeState = { pos: Vec3; vel: Vec3; travelled: number; age: number };

/** Where this frame goes: it counts only ballistics (gravity), and collisions are checked by the caller.*/
export const stepGrenade = (
  g: GrenadeState,
  dt: number,
): { next: GrenadeState; from: Vec3; to: Vec3 } => {
  const vel = { x: g.vel.x, y: g.vel.y - GRENADE.gravity * dt, z: g.vel.z };
  const to = { x: g.pos.x + vel.x * dt, y: g.pos.y + vel.y * dt, z: g.pos.z + vel.z * dt };
  const travelled = g.travelled + Math.hypot(to.x - g.pos.x, to.y - g.pos.y, to.z - g.pos.z);
  return { next: { pos: to, vel, travelled, age: g.age + dt }, from: g.pos, to };
};

/** EMP: Throw out, touch something or 2.5 s and discharge. It works mechanically and does not hurt a player, so it does not have to load distance.*/
export const EMP = {
  /** The speed of the throw (lower than the grenade), plus a little more up, and the parabolic line is higher.*/
  speed: 16,
  lift: 4,
  fuse: 2.5,
  radius: 9,
  /** The canine machine is fixed for how long XIX seconds.*/
  stunSec: 3,
  /** A few per game.*/
  count: 2,
} as const;

/** When you touch something, you blow it up and it's duds if you don't.*/
export const onContact = (g: GrenadeState): 'explode' | 'dud' =>
  g.travelled >= GRENADE.armDist ? 'explode' : 'dud';

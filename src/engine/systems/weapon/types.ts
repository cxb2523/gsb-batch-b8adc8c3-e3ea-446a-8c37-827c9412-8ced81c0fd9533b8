import { readDefined } from '../../core/prelude';
import type { EliteAffix } from '../elites';
import type { GaitState } from '../enemies/lurcher-gait';
/**
 * Shared weapon / enemy-actor types and tiny helpers.
 * Kept free of viewmodel / intent so actors and createWeapon can both import it.
 */
import { Bone, BufferGeometry, Color, Group, Vector3 } from '../../three/binds';
import type { EventBus, Rng } from '../../context';
import type { Material, PerspectiveCamera, Scene } from 'three';

export { readDefined };

export const callDefined = (
  host: object | null | undefined,
  key: string,
  ...args: unknown[]
): unknown => {
  const target = readDefined(host) as Record<string, unknown>;
  const fn = target[key];
  if (typeof fn !== 'function') {
    throw new Error('Expected a defined value');
  }
  return (fn as (...params: unknown[]) => unknown).apply(target, args);
};
export interface AudioHandle {
  stop(): void;
  setPos(pos: Vector3): void;
  setPitch(pitch: number): void;
  setGain(gain: number): void;
}
export interface ReloadFlags {
  magout?: number | undefined;
  fresh?: number | undefined;
  magin?: number | undefined;
  tap?: number | undefined;
  bolt?: number | undefined;
  [key: string]: number | undefined;
}
export interface ReloadAnim {
  t: number;
  T: number;
  empty: boolean;
  f: ReloadFlags;
}
export interface WeaponDebug {
  freeze: boolean;
  reloadT: number | null;
  empty: boolean;
  flash: boolean;
  noFire: boolean;
  weaponId?: string | null;
}
export interface WeaponPlayer {
  alive: boolean;
  sprinting: boolean;
  crouching: boolean;
  onGround: boolean;
  speed: number;
  vel: Vector3;
  pos: Vector3;
  eye?: Vector3 | undefined;
  /** The direction of the sight (unit vector, including overturning); Spatterddrone does not cover it. */
  forward?: Vector3;
  /** Horizontally (radians, sin/cos gives x/z); Lurcher drone avoids the sector that the player is right on. */
  yaw?: number;
  addRecoil?(pitch: number, yaw: number): void;
  addShake?(amount: number): void;
  addCameraImpulse?(pitch: number, yaw: number, roll: number): void;
  damage(amount: number, pos: Vector3): void;
}
export interface WeaponInput {
  ads: boolean;
  fire: boolean;
  pressed(code: string): boolean;
  look: { dx: number; dy: number };
  move?: { x: number; y: number };
}
export interface ShotResult {
  point?: Vector3;
}
export interface WeaponFx {
  tracer?(from: Vector3, to: Vector3, opts?: object): void;
  shell?(pos: Vector3, vel: Vector3): void;
  smoke?(pos: Vector3, opts?: object): void;
  sparks?(pos: Vector3, dir: Vector3, count?: number): void;
  debris?(pos: Vector3, opts?: object): void;
  explosion?(pos: Vector3, size?: number): void;
  muzzleFlash?(pos: Vector3, dir: Vector3, opts?: object): void;
  dust?(pos: Vector3, dir: Vector3): void;
}
export interface WeaponPhysics {
  raycast(
    origin: Vector3,
    dir: Vector3,
    dist: number,
  ): {
    dist: number;
    point: Vector3;
    normal: Vector3;
  } | null;
  groundHeight(x: number, z: number, maxY: number): number;
  lineOfSight(from: Vector3, to: Vector3): boolean;
  nav: {
    findPath(from: Vector3, to: Vector3): Vector3[] | null;
    isWalkable?(x: number, z: number): boolean;
    randomPoint(origin: Vector3, radius: number): Vector3 | null;
  };
}
export interface WeaponWorld {
  mats: {
    get(name: string, opts?: object): Material;
    label(text: string, opts?: object): { material: Material; aspect: number };
  };
  camera: PerspectiveCamera;
  viewCamera: PerspectiveCamera;
  scene: Scene;
  rng: Rng;
  events: EventBus;
  input: WeaponInput;
  player: WeaponPlayer;
  combat: {
    playerShot(
      origin: Vector3,
      dir: Vector3,
      opts: { damage: number; range: number },
    ): ShotResult | null;
    enemyShot(
      origin: Vector3,
      dir: Vector3,
      opts: {
        damage: number;
        range: number;
        worldHit?: { dist: number; point: Vector3; normal: Vector3; surface?: string } | null;
      },
    ): unknown;
    explode?(point: Vector3, radius: number, damage: number, from?: string): void;
    playerMelee?(eye: Vector3, forward: Vector3): Vector3 | null;
  };
  fx: WeaponFx;
  render?: {
    lightPool?: {
      flash(
        pos: Vector3,
        color: number,
        intensity: number,
        distance: number,
        duration: number,
      ): void;
    };
  };
  physics: WeaponPhysics;
  audio?: { loop(name: string, opts: { pos: Vector3; gain: number }): AudioHandle };
  level?: { coverPoints?: Vector3[] };
  params: Record<string, string | undefined>;
  weapon?: unknown;
}
export interface RigBone {
  name: string;
  parent: number;
  local: [number, number, number];
  world: [number, number, number];
  i: number;
}
export interface RigBuild {
  geometry: BufferGeometry;
  slots: string[];
  bones: RigBone[];
  tris: number;
  extra?: RigBuild;
}
export interface NamedBones {
  body: Bone;
  ball: Bone;
  gimbalYaw: Bone;
  gun: Bone;
  lamp: Bone;
  rotor0: Bone;
  rotor1: Bone;
  rotor2: Bone;
  rotor3: Bone;
  strobeG: Bone;
  strobeR: Bone;
  strobeW: Bone;
  neck: Bone;
  head: Bone;
  turret: Bone;
  antenna: Bone;
  beacon: Bone;
  [name: string]: Bone;
}
export interface SegmentHit {
  dist: number;
  part: string;
  enemy: unknown;
  point: Vector3;
  normal: Vector3;
}
export interface Spring1 {
  x: number;
  v: number;
}
export interface EnemyHost {
  G: WeaponWorld;
  rng: Rng;
  t: number;
  playerSpeed: number;
  list: {
    alive: boolean;
    pos: Vector3;
    passive?: boolean;
    active?: boolean;
    type?: string;
    mode?: string;
    lurcherPhase?: string;
    /** It's only Lucer Drone. */
    firePos?: Vector3;
  }[];
  provoke(enemy: object): void;
  /** Poster: Radius Mine type, enemy on patrol or in search, goes to target, Provision only once in the same morning seconds (report for enemies/perption.ts). */
  report(enemy: object, radius: number, target: Vector3, type: string, again: number): void;
  releaseToken(enemy: object): void;
  requestToken(enemy: object): boolean;
  retire(enemy: object): void;
  think(enemy: object, dt: number, weight: number): void;
  fireBolt(origin: Vector3, dir: Vector3, enemy: object): void;
  addWreck(enemy: object): void;
  mergeSimple(geos: BufferGeometry[]): BufferGeometry;
}
export interface EnemyMaterials {
  shell: Material;
  metal: Material;
  glow: Material;
  lensBase: Material & { color: Color; clone(): Material & { color: Color } };
  disc: Material;
  cone: Material;
}
export interface SpawnOpts {
  passive?: boolean;
  yaw?: number;
  state?: string;
  target?: Vector3;
  hover?: number;
  patrolRadius?: number;
  patrolLine?: Vector3[] | null;
}
/** Lurcher Drone is one foot: where it is, where it is carried, where it falls (enemies/lurcher-gait.ts), the speed of the slip of death. */
export interface FootPose {
  p: Vector3;
  from: Vector3;
  to: Vector3;
  slide: Vector3;
}
export interface SpotterState {
  id: number;
  type: string;
  /** Eliteaffix (systems/lites.ts); normal is nud. */
  elite: EliteAffix | null;
  /** Move speed multiple (affix "quick"). */
  speedMul: number;
  pos: Vector3;
  alive: boolean;
  active: boolean;
  rig: { group: Group; bones: NamedBones };
  lens: Material & { color: Color };
  vel: Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  home: Vector3;
  lastKnown: Vector3;
  sensor: Vector3;
  fwd: Vector3;
  muzzle: Vector3;
  mode: string;
  los: boolean;
  seeT: number;
  noSeeT: number;
  senseT: number;
  exposure: number;
  modeT: number;
  passive: boolean;
  hasToken: boolean;
  orbitA: number;
  orbitDir: number;
  orbitR: number;
  alt: number;
  hoverY: number;
  hoverFixed: boolean;
  phase: number;
  ceil: number;
  ceilT: number;
  flipT: number;
  avoid: Vector3;
  /** 9c spotter tactics timers: report, crosshair exposure, dodge, hide angle (null = not hiding), lookout check. */
  reportT: number;
  aimedT: number;
  dodgeCd: number;
  dodgeT: number;
  dodge: Vector3;
  hideA: number | null;
  hideCheckT: number;
  atk: string;
  atkT: number;
  cool: number;
  shots: number;
  smokeT: number;
  feeler: number;
  strobeT: number;
  flare: number;
  lensC: number[];
  dieT: number;
  spin: number;
  lostRotor: number;
  gy: number;
  /** Top angle of clouds (lights, guns). */
  gimbalPitch: number;
  loop: AudioHandle | null;
  sweep: number;
  thr: number;
  hp: number;
  patrolR: number;
  lead: number;
  damage(amount: number, point: Vector3, dir: Vector3 | null, part: string): boolean;
  _activate(pos: Vector3, opts?: SpawnOpts): void;
  _deactivate(): void;
  _raycast(origin: Vector3, dir: Vector3, maxDist: number, hit: SegmentHit): boolean;
  _update(dt: number): void;
}
export interface LurcherState {
  id: number;
  type: string;
  /** How long is it left to be held by EMP, seconds; hold on to the rest of the Matter. */
  stunT: number;
  /** Eliteaffix (systems/ites.ts); normal is nul. */
  elite: EliteAffix | null;
  /** Move speed multiple (affix "quick"). */
  speedMul: number;
  pos: Vector3;
  alive: boolean;
  active: boolean;
  rig: { group: Group; bones: NamedBones };
  lens: Material & { color: Color };
  feet: FootPose[];
  yaw: number;
  speed: number;
  yawRate: number;
  home: Vector3;
  lastKnown: Vector3;
  goal: Vector3;
  firePos: Vector3;
  firePlayer: Vector3;
  sensor: Vector3;
  fwd: Vector3;
  muzzle: Vector3;
  headPos: Vector3;
  push: Vector3;
  mode: string;
  modeSeen: string;
  los: boolean;
  seeT: number;
  noSeeT: number;
  senseT: number;
  exposure: number;
  modeT: number;
  passive: boolean;
  hasToken: boolean;
  lurcherPhase: string;
  esT: number;
  cool: number;
  /** 9b: recent damage accumulator (decays over lurcher-tactics BREAK.window). */
  hurt: number;
  breakCd: number;
  /** 9b: The number of points to be searched after losing them, by which "last known position". */
  searchLeft: number;
  searchAt: Vector3;
  /** 9b: How long has it taken to see a player without a place (s)? */
  tokenWaitT: number;
  shots: number;
  bursts: number;
  lungeCd: number;
  path: Vector3[] | null;
  pathIdx: number;
  planT: number;
  hasGoal: boolean;
  waitT: number;
  moveT: number;
  stuckT: number;
  /** Step-by-step clocks and legs (enemies/lurcher-gait.ts). */
  gait: GaitState;
  sY: Spring1;
  sP: Spring1;
  sR: Spring1;
  sL: Spring1;
  sA: Spring1;
  sA2: Spring1;
  crouch: number;
  tyaw: number;
  tpitch: number;
  hyaw: number;
  hpitch: number;
  flare: number;
  lensC: number[];
  smokeT: number;
  phase: number;
  scan: number;
  dieT: number;
  vy: number;
  dieRoll: number;
  diePitch: number;
  wreck: boolean;
  sink: number;
  loop: AudioHandle | null;
  prevSpeed: number;
  maxSpeed: number;
  hp: number;
  patrolR: number;
  patrolLine: Vector3[] | null;
  patrolI: number;
  feelT: number;
  blocked: boolean;
  wantYaw: number;
  damage(
    amount: number,
    point: Vector3,
    dir: { x: number; z: number } | null,
    part: string,
  ): boolean;
  _activate(pos: Vector3, opts?: SpawnOpts): void;
  _deactivate(): void;
  _raycast(origin: Vector3, dir: Vector3, maxDist: number, hit: SegmentHit): boolean;
  _update(dt: number): void;
}

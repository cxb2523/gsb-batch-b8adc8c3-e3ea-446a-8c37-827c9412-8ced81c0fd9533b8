import type { Object3D } from 'three';
import type { Vector3 } from '../../three/binds';
import type { LevelMissionDef } from '../../world/levels';
import type { createMastFight, MastLevel } from '../finale';
import type { MutationId } from '../mutations';

/** The point of birth exceeded this distance by the point of deduction: both the enemy ' s vision distance and the distance from which the shots were heard were 45 m (systems/enemes/turning.ts SIGHT.range, HEA 30.gunshot).*/
export const SPAWN_MAX_DIST = 45;

export interface GamePost {
  saturation?: number;
  fade?: number;
  flash?: number;
}
export interface RelayObj {
  id?: string;
  label?: string;
  pos: Vector3;
  object?: { userData?: { setState?: (state: string) => void } };
}
export interface CineNode {
  pos: number[];
  look: number[];
}
export interface GameSpawn {
  type: string;
  pos: Vector3;
}
export interface GamePlayer {
  pos: Vector3;
  eye: Vector3;
  forward: Vector3;
  enabled: boolean;
  alive: boolean;
  health: number;
  maxHealth: number;
  invulnerable: boolean;
  reset(start: { pos: Vector3 } | null | undefined): void;
  addShake(amount: number): void;
}
export interface GameLevel {
  id?: string;
  objectives?: RelayObj[];
  cinematicPath?: CineNode[];
  playerStart?: { pos: Vector3 } | null;
  extraction?: { pos: Vector3; radius?: number } | null;
  /** After all the interactive points have been completed, the pre-evacuation guard (LevelDef.hold); the gate is full of power.*/
  hold?: {
    pos: Vector3;
    radius: number;
    seconds: number;
    gate: { userData: { setState?: (state: string) => void; charge?: number } };
  } | null;
  /** Last-end signal mast (LevelDef.mast): Hit the core after all the interactive points have been completed and remove the late exit time limit.*/
  mast?: MastLevel | null;
  enemySpawns?: GameSpawn[];
  mission?: LevelMissionDef | null;
}
export interface Marker {
  id: string;
  short: string;
  label: string;
  pos: Vector3;
  kind: string;
}
export interface GameHud {
  root?: { classList: { contains(name: string): boolean } };
  reset?: () => void;
  setRelays?: (cut: number, total: number, labelKey?: string) => void;
  setTimer?: (seconds: number | null) => void;
  setMarkers?: (markers: Marker[]) => void;
  show(on: boolean): void;
  setObjective(text: string, silent?: boolean): void;
  message(text: string, seconds: number): void;
  setPrompt?: (text: string | null, progress?: number) => void;
  setZone?: (label: string | null, share?: number, outside?: string | null) => void;
  warn?: (text: string, seconds: number) => void;
  radio?: (
    line: string | undefined,
    seconds: number,
    opts?: {
      ifIdle?: boolean;
      fallbackText?: string;
      mood?: 'briefing' | 'tactical' | 'urgent' | 'fatal';
    },
  ) => void;
  clearRadio?: () => void;
}
export interface GameInput {
  requestLock(): void;
  exitLock(): void;
  setGameplay?: (on: boolean) => void;
  describeMode(): string;
  onModeChange?: (fn: () => void) => void;
  down(action: string): boolean;
  pressed(action: string): boolean;
  mode: string;
  locked: boolean;
  touch: boolean;
}
export interface GameEnemy {
  alive: boolean;
  mode?: string;
  pos?: Vector3;
}
export interface GameEnemies {
  stub?: boolean;
  list: GameEnemy[];
  spawn(type: string, pos: Vector3, opts: object): unknown;
  aliveCount?: () => number;
}
export interface GrenadeHost {
  scene?: { add(o: Object3D): void; remove(o: Object3D): void };
  mats?: { get(name: string, opts?: object): unknown };
  fx?: { explosion?: (pos: Vector3, size?: number) => void };
  combat?: { explode?: (pos: Vector3, radius: number, damage: number, from?: string) => void };
  physics: { raycast(origin: Vector3, dir: Vector3, range: number): { dist: number } | null };
  enemies: { raycast(origin: Vector3, dir: Vector3, range: number): { dist: number } | null };
}
export interface GameHost {
  render?: { post?: GamePost };
  player: GamePlayer;
  level: GameLevel;
  hud: GameHud;
  input: GameInput;
  events: {
    on(event: string, handler: (payload?: unknown) => void): void;
    emit(event: string, payload?: unknown): void;
  };
  camera: {
    position: Vector3;
    lookAt(target: Vector3): void;
    rotation: { z: number };
    fov: number;
    updateProjectionMatrix(): void;
  };
  time: { t: number };
  params: {
    fov?: string;
    shot?: string;
    autostart?: string;
    mutations?: string;
    daily?: string;
    /** Evaluation stations: The director is reinforced by scripts (scripts/ai-eval.mjs).*/
    aieval?: string;
    /** I'll be able to write a spotter.*/
    aifocus?: string;
  };
  rng: () => number;
  physics: {
    terrain: { min: readonly [number, number]; max: readonly [number, number]; quayX: number };
    lineOfSight(from: Vector3, to: Vector3): boolean;
    nav: { isWalkable(x: number, z: number): boolean };
  };
  enemies: GameEnemies;
  audio?: object;
  fx?: object;
  combat?: { stats?: { shots: number; hits: number; kills: number } };
  pickups?: { reset?: () => void };
  weapon?: { reserve?: number; fireMode?: string };
  ground?: { rainLevel?: number };
  /** This game's picups double.*/
  mutations?: { ids: readonly MutationId[] };
  /** The rifles of this station are modified and the remaining grenades ( Currently scheduled for deployment).*/
  loadout?: { suppressor: boolean; ap: boolean; launcher: boolean; grenades: number; emps: number };
  /** Director's current state, debugging and probe reading.*/
  director?: { tension: number; phase: string };
  /** Target of the level of the bullet (core of the final mast), commbat.ts reading.*/
  targets?: { raycast: ReturnType<typeof createMastFight>['raycast'] } | null;
}
export interface RunRelay {
  o: RelayObj;
  id: string;
  short: string;
  t: number;
  cut: boolean;
  cutting: boolean;
}

/** For the value of the variable card, see docs/design-notes.md.*/
export const GLASS_HEALTH = 60,
  GLASS_DAMAGE = 1.4,
  SWARM_SPOTTER_HP = 0.6,
  PATROL_ELITES = 2,
  DOWNPOUR_STEP_GAIN = 0.35;
/** How close is the enemy of war to the director's tension, rice.*/
export const DIRECTOR_NEAR_M = 15;
/** The value Diseases of the equipment that Nutritions to Unlock.*/
export const EXTRA_MAG_ROUNDS = 30,
  MED_POUCH_HEALTH = 20,
  GRIP_SPREAD = 0.85;

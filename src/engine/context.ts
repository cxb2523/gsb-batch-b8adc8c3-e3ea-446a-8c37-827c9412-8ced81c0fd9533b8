/**
 * Game runtime context (`G`).
 *
 * Boot builds this object and attaches domain modules. Factories receive it
 * and return a module API; the frame loop calls `update` on those modules.
 * Fields that are missing during early boot are optional.
 */
import type { Material, PerspectiveCamera, Scene, Vector3 } from 'three';

export interface CanvasRenderer {
  domElement: HTMLCanvasElement;
  getDrawingBufferSize: <T extends { set: (w: number, h: number) => T }>(out: T) => T;
  setAnimationLoop: (callback: ((time: number) => void) | null) => void;
}

export interface EventBus {
  on(event: string, handler: (payload?: unknown) => void): () => void;
  off(event: string, handler: (payload?: unknown) => void): void;
  emit(event: string, payload?: unknown): void;
}

export interface Rng {
  (): number;
  range(min: number, max: number): number;
  int(min: number, max: number): number;
  pick<T>(items: readonly T[]): T;
  sign(): -1 | 1;
  fork(): Rng;
}

export interface QualityPreset {
  name: string;
  scale: number;
  msaa: number;
  shadow: number;
  tex: number;
  volSteps: number;
  fxRng: boolean;
  planar: number;
  bloom: boolean;
  motionBlur: boolean;
  rain: number;
}

export interface DecalResult {
  material: Material;
  aspect: number;
}

export interface MaterialsApi {
  stub?: boolean;
  get(name: string, opts?: object): Material;
  emissive?(color?: number, intensity?: number): Material;
  label?(text: string, opts?: object): DecalResult;
  decal?(...args: unknown[]): DecalResult;
  names?: string[];
  uniforms?: { wet: { value: number } };
  update?(dt?: number): void;
  /** Rebake for a new quality preset's texture size (materials/index.ts). */
  setTexSize?(size: number): number;
}

export interface PhysicsHit {
  point: Vector3;
  surface?: string;
}

export interface PhysicsApi {
  boxes?: ReadonlyArray<{ min: Vector3; max: Vector3 }>;
  build?: () => void;
  raycast?: (origin: Vector3, dir: Vector3, dist: number) => PhysicsHit | null;
  lineOfSight?: (
    from: Vector3 | [number, number, number],
    to: Vector3 | [number, number, number],
  ) => boolean;
}

/** Loose module bag used while engine modules are still being typed. */
export type EngineModule = Record<string, unknown>;

/** Typed edge for input — grows as call sites stop casting Host bags. */
export interface InputApi extends EngineModule {
  fire?: boolean;
  ads?: boolean;
  sprint?: boolean;
  crouch?: boolean;
  locked?: boolean;
  touch?: boolean;
  mode?: string;
  look?: { dx: number; dy: number };
  move?: { x: number; y: number };
  pressed?: (action: string) => boolean;
  down?: (action: string) => boolean;
  setGameplay?: (on: boolean) => void;
  requestLock?: () => void;
  exitLock?: () => void;
  clearAllInputs?: () => void;
  update?: (dt?: number) => void;
  endFrame?: () => void;
}

/** Typed edge for player locomotion / vitals. */
export interface PlayerApi extends EngineModule {
  alive?: boolean;
  enabled?: boolean;
  sprinting?: boolean;
  crouching?: boolean;
  onGround?: boolean;
  health?: number;
  maxHealth?: number;
  speed?: number;
  ads?: number;
  yaw?: number;
  pitch?: number;
  pos?: Vector3;
  vel?: Vector3;
  eye?: Vector3;
  forward?: Vector3;
  update?: (dt?: number) => void;
  reset?: (start?: unknown) => void;
  damage?: (amount: number, from?: unknown) => void;
}

/** Typed edge for the equipped viewmodel weapon. */
export interface WeaponApi extends EngineModule {
  id?: string;
  slot?: number;
  weaponClass?: string;
  reloadStyle?: string;
  ammo?: number;
  magSize?: number;
  reserve?: number;
  maxReserve?: number;
  state?: string;
  ads?: number;
  spread?: number;
  root?: unknown;
  slots?: readonly {
    id: string;
    slot: number;
    shortName: string;
    ammo: number;
    reserve: number;
    active: boolean;
  }[];
  selectWeapon?: (idOrSlot: string | number, instant?: boolean) => boolean;
  update?: (dt?: number) => void;
  reset?: () => void;
  setVisible?: (visible: boolean) => void;
  setWetness?: (amount: number) => void;
  reloadNow?: () => void;
  addAmmo?: (amount: number) => void;
}

export interface GameContext {
  scene?: Scene;
  camera?: PerspectiveCamera;
  viewCamera?: PerspectiveCamera;
  renderer?: CanvasRenderer;
  mats?: MaterialsApi;
  physics?: PhysicsApi;
  events?: EventBus;
  rng?: Rng;
  time?: { t: number; dt: number; frame: number; real: number };
  quality?: QualityPreset;
  params?: Record<string, string>;
  showcase?: string | null;
  showcaseInfo?: EngineModule;
  render?: EngineModule;
  level?: EngineModule;
  backdrop?: EngineModule;
  ground?: EngineModule;
  fx?: EngineModule;
  weapon?: WeaponApi;
  enemies?: EngineModule;
  props?: EngineModule;
  audio?: EngineModule;
  hud?: EngineModule;
  player?: PlayerApi;
  combat?: EngineModule;
  pickups?: EngineModule;
  chatter?: EngineModule;
  /** Mutation cards for this run (set in game.ts). */
  mutations?: { ids: readonly string[] };
  input?: InputApi;
  game?: EngineModule;
  bench?: EngineModule;
}

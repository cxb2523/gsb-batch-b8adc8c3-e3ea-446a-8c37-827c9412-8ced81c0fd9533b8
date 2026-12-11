import { BufferAttribute, Group, Mesh, Quaternion, Vector3 } from '../../three/binds';
import type { BufferGeometry } from 'three';
import type { FireMode } from './intent';
import { RIFLE } from './rifle-model';
import type { WeaponDef, WeaponId } from './catalog';
import type { HandPose, ReloadPlan } from './reload-anim';
import type { ReloadCheckpoint } from './reload-stage';

/** Selector rotation per fire mode (rifle-model.ts RIFLE.selector: the AK's right-side lever). */
export const SELECTOR_ANGLE: Record<'auto' | 'semi', number> = {
  auto: RIFLE.selector.angle.auto,
  semi: RIFLE.selector.angle.semi,
};
export const SEMI_QUEUE_SEC = 0.25;
export const FIRE_MODE_KEY = 'cordon.fireMode';
export const readFireMode = (): FireMode => {
  try {
    return localStorage.getItem(FIRE_MODE_KEY) === 'semi' ? 'semi' : 'auto';
  } catch {
    return 'auto';
  }
};
export const MELEE_CONTACT_SEC = 0.1;
export const MELEE_TOTAL_SEC = 0.42;
export const recoilSprings = [
  'kZ',
  'kP',
  'kY',
  'kR',
  'swY',
  'swP',
  'jY',
  'jP',
  'bump',
  'mvX',
  'mvY',
] as const;

export const geomAttr = (geo: BufferGeometry, name: string): BufferAttribute => {
  const attr = geo.attributes[name];
  if (!(attr instanceof BufferAttribute)) {
    throw new Error(`missing ${name}`);
  }
  return attr;
};

export const FOREARM_HANG = new Vector3(-0.3, -0.95, -0.1);
export const WRIST_LIFT = 0.35;
export const MASS = { mag: 0.48, hand: 0.4, rifle: 3.4, carrier: 0.32 } as const;
export const RECOIL_FEEL = 6;
export const HOLD_TRANSFER = 0.3;
export const RACK_SPRING = { omega: 90, zeta: 0.35 } as const;
export const TRACER_EVERY = 4;

export interface WeaponSlotSummary {
  id: WeaponId;
  slot: number;
  shortName: string;
  ammo: number;
  reserve: number;
  active: boolean;
}

export interface BuiltWeapon {
  readonly def: WeaponDef;
  readonly group: Group;
  readonly boltMesh: Mesh;
  readonly handleMesh: Mesh;
  readonly magGroup: Group;
  readonly magPos: Vector3;
  readonly roundMesh: Mesh;
  readonly selectorLever: Group | null;
  readonly triggerHandPos: Vector3;
  readonly triggerHandQuat: Quaternion;
  readonly supportRestPose: HandPose;
  readonly magInHandPos: Vector3;
  readonly magInHandQuat: Quaternion;
  readonly pouchRifle: Vector3;
  readonly reloadPlans: { tactical: ReloadPlan; empty: ReloadPlan } | null;
  readonly tris: number;
  ammo: number;
  reserve: number;
  fireMode: FireMode;
  boltLocked: boolean;
  checkpoint: ReloadCheckpoint;
}

export interface EquipAnim {
  phase: 'holster' | 'draw';
  t: number;
  dur: number;
  targetIndex: number;
}

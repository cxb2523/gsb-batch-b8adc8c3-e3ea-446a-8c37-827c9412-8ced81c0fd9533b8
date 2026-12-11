/**
 * Multi-weapon roster & data-driven weapon definitions (`WeaponDef`).
 *
 * All 4 firearms (carbine, SMG, pump shotgun, sidearm) share one viewmodel controller,
 * continuous GPU-skinned 3-bone arm IK rig, dual-pivot framing, and staged/tube reload engine.
 */
import type { FireMode } from './intent';
import { buildPistolModel, PISTOL } from './pistol-model';
import { buildRifleModel, MAG, RIFLE, type RifleGeometries } from './rifle-model';
import { TR4_RIG_SPEC, type Vec3Tuple, type WeaponRigSpec } from './rig-spec';
import { buildShotgunModel, SHOTGUN } from './shotgun-model';
import { buildSmgModel, SMG } from './smg-model';
import { buildSniperModel, SNIPER } from './sniper-model';

export type WeaponId = 'tr4' | 'vx9' | 'm87' | 'p12' | 'awm';
export type WeaponClass = 'rifle' | 'smg' | 'shotgun' | 'pistol' | 'sniper';
export type ReloadStyle = 'box' | 'tube' | 'pistol';

export interface WeaponBallistics {
  damage: number;
  range: number;
  rpm: number;
  /** Number of hitscan rays per shot (1 for rifle/SMG/pistol, 8 for pump shotgun). */
  pellets: number;
  /** Extra per-pellet cone spread (radians) for multi-pellet weapons. */
  pelletSpread: number;
  magSize: number;
  reserve: number;
  spreadHip: number;
  spreadAds: number;
  adsBlendSec: number;
  /** Multipliers applied on top of `handfeel.weapon` recoil & spring kicks. */
  recoilScale: number;
  springScale: number;
  /** Time to holster (drop down) and draw (raise up) in seconds. */
  holsterSec: number;
  drawSec: number;
  /** Post-shot pump animation window for pump-action weapons (0 = none). */
  pumpCycleSec: number;
}

export interface WeaponAudioProfile {
  /** Trim on the weapon's own gunshot sound (audio.ts picks the sound by weapon id); 1 = as synthesized. */
  shotPitch: number;
  /** Gain multiplier applied to procedural gunshot synth. */
  shotGain: number;
  /** Pitch multiplier for reload mechanical cues. */
  reloadPitch: number;
}

export interface WeaponModelConfig {
  build: () => RifleGeometries;
  eject: Vec3Tuple;
  sightY: number;
  boltTravel: number;
  magPos: Vec3Tuple;
  magLen: number;
  magUpper: number;
  magHalf: number;
  magRake: number;
  /** Optional reflex lens window polygon + depth Z (omitted for iron-sight weapons). */
  reflex?: {
    window: readonly (readonly [number, number])[];
    lensZ: number;
  };
  /** Charging handle is fixed to the bolt carrier and reciprocates with it on every shot (AK). */
  handleRides?: boolean;
  /** Whether the weapon has the slot-1 rifle's receiver markings and fire-mode selector lever. */
  hasRifleMarkings?: boolean;
  /** Magazine polymer tint color [r, g, b] linear. */
  magColor: Vec3Tuple;
  /** Finish of the furniture ('poly' channel: stock, grip, handguards). Defaults to polymer. */
  furniture?: 'polymer' | 'wood' | 'cerakote';
  /** Tempo multiplier for the weapon's reload choreography (each class has its own plan; 1.0 = as authored). */
  reloadSpeed: number;
}

export interface WeaponDef {
  readonly id: WeaponId;
  readonly slot: 1 | 2 | 3 | 4 | 5;
  readonly name: string;
  readonly shortName: string;
  readonly weaponClass: WeaponClass;
  readonly reloadStyle: ReloadStyle;
  readonly fireModes: readonly FireMode[];
  readonly defaultFireMode: FireMode;
  readonly rig: WeaponRigSpec;
  readonly ballistics: WeaponBallistics;
  readonly audio: WeaponAudioProfile;
  readonly model: WeaponModelConfig;
  /** Loaded weight (kg): sets how heavily the viewmodel lags, sways and settles (create.ts `applyHandling`). */
  readonly mass: number;
  /** Aimed world field of view (degrees) for a magnified scope; omitted = the player's default ADS view. */
  readonly adsFov?: number;
  /** Bolt action: after each shot the bolt handle lifts about the bore axis (height boreY), cycles and locks down. */
  readonly boltAction?: { readonly boreY: number; readonly lift: number };
}

export const VX9_RIG_SPEC: WeaponRigSpec = {
  id: 'vx9-kestrel',
  pivot: [0, -0.056, 0.032],
  idle: {
    p: [0.115, -0.122, -0.275],
    r: [0.022, 0.118, -0.048],
  },
  ads: {
    p: [0, -SMG.sightY, -0.185],
    r: [0, 0, 0],
  },
  sprint: {
    p: [-0.046, -0.02, 0.016],
    r: [-0.15, 0.72, 0.36],
  },
  viewFovHip: 58,
  viewFovAds: 48,
  sockets: {
    grip: SMG.grip,
    foregrip: SMG.foregrip,
    magWell: SMG.magPos,
    chargingHandle: SMG.handlePos,
    muzzle: SMG.muzzle,
  },
};

export const M87_RIG_SPEC: WeaponRigSpec = {
  id: 'm87-breacher',
  pivot: [0, -0.064, 0.04],
  idle: {
    p: [0.128, -0.132, -0.31],
    r: [0.028, 0.105, -0.038],
  },
  ads: {
    p: [0, -SHOTGUN.sightY, -0.215],
    r: [0, 0, 0],
  },
  sprint: {
    p: [-0.04, -0.025, 0.02],
    r: [-0.13, 0.64, 0.32],
  },
  viewFovHip: 55,
  viewFovAds: 46,
  sockets: {
    grip: SHOTGUN.grip,
    foregrip: SHOTGUN.foregrip,
    magWell: SHOTGUN.magPos,
    chargingHandle: SHOTGUN.handlePos,
    muzzle: SHOTGUN.muzzle,
  },
};

export const P12_RIG_SPEC: WeaponRigSpec = {
  id: 'p12-sidearm',
  pivot: [0, -0.068, 0.028],
  idle: {
    p: [0.105, -0.118, -0.285],
    r: [0.018, 0.088, -0.032],
  },
  ads: {
    p: [0, -PISTOL.sightY, -0.22],
    r: [0, 0, 0],
  },
  sprint: {
    p: [-0.035, -0.028, 0.014],
    r: [-0.22, 0.52, 0.28],
  },
  viewFovHip: 58,
  viewFovAds: 50,
  sockets: {
    grip: PISTOL.grip,
    foregrip: PISTOL.foregrip,
    magWell: PISTOL.magPos,
    chargingHandle: PISTOL.handlePos,
    muzzle: PISTOL.muzzle,
  },
};

/** AWM-pattern bolt-action rifle: long and heavy, held lower and further out; ADS brings the eyepiece to the eye. */
export const AWM_RIG_SPEC: WeaponRigSpec = {
  id: 'awm-warden',
  pivot: [0, -0.07, 0.03],
  idle: {
    p: [0.13, -0.15, -0.3],
    r: [0.03, 0.1, -0.05],
  },
  // The stock runs back to z 0.165: ADS sits far enough forward that the butt stays in front of VIEW_NEAR (the scope
  // overlay takes over once aimed, so the eyepiece distance is not seen)
  ads: {
    p: [0, -SNIPER.sightY, -0.18],
    r: [0, 0, 0],
  },
  sprint: {
    p: [-0.05, -0.05, 0.02],
    r: [-0.3, 0.72, 0.4],
  },
  viewFovHip: 56,
  viewFovAds: 40,
  sockets: {
    grip: SNIPER.grip,
    foregrip: SNIPER.foregrip,
    magWell: SNIPER.magPos,
    chargingHandle: SNIPER.handlePos,
    muzzle: SNIPER.muzzle,
  },
};

export const WEAPON_CATALOG: readonly WeaponDef[] = [
  {
    id: 'tr4',
    slot: 1,
    name: RIFLE.name,
    shortName: 'TR-4',
    weaponClass: 'rifle',
    reloadStyle: 'box',
    fireModes: ['auto', 'semi'],
    defaultFireMode: 'auto',
    rig: TR4_RIG_SPEC,
    ballistics: {
      damage: 26,
      range: 300,
      rpm: 720,
      pellets: 1,
      pelletSpread: 0,
      magSize: 30,
      reserve: 150,
      spreadHip: 0.0125,
      spreadAds: 0.0012,
      adsBlendSec: 0.16,
      recoilScale: 1,
      springScale: 1,
      holsterSec: 0.18,
      drawSec: 0.28,
      pumpCycleSec: 0,
    },
    mass: 3.4,
    audio: { shotPitch: 1, shotGain: 1, reloadPitch: 1 },
    model: {
      build: buildRifleModel,
      eject: RIFLE.eject,
      sightY: RIFLE.sightY,
      boltTravel: RIFLE.boltTravel,
      magPos: RIFLE.magPos,
      magLen: MAG.len,
      magUpper: MAG.upper,
      magHalf: MAG.half,
      magRake: MAG.rake,
      hasRifleMarkings: true,
      // Stamped steel magazine (AK), and the charging handle rides the bolt carrier on every shot
      magColor: [0.05, 0.05, 0.055],
      handleRides: true,
      furniture: 'wood',
      reloadSpeed: 1,
    },
  },
  {
    id: 'vx9',
    slot: 2,
    name: SMG.name,
    shortName: 'VX-9',
    weaponClass: 'smg',
    reloadStyle: 'box',
    fireModes: ['auto', 'semi'],
    defaultFireMode: 'auto',
    rig: VX9_RIG_SPEC,
    ballistics: {
      damage: 19,
      range: 160,
      rpm: 960,
      pellets: 1,
      pelletSpread: 0,
      magSize: 32,
      reserve: 192,
      spreadHip: 0.0095,
      spreadAds: 0.002,
      adsBlendSec: 0.12,
      recoilScale: 0.76,
      springScale: 0.82,
      holsterSec: 0.14,
      drawSec: 0.22,
      pumpCycleSec: 0,
    },
    mass: 2.3,
    audio: { shotPitch: 1, shotGain: 1, reloadPitch: 1.15 },
    model: {
      build: buildSmgModel,
      eject: SMG.eject,
      sightY: SMG.sightY,
      boltTravel: SMG.boltTravel,
      magPos: SMG.magPos,
      magLen: SMG.magLen,
      magUpper: SMG.magUpper,
      magHalf: SMG.magHalf,
      magRake: SMG.magRake,
      magColor: [0.055, 0.058, 0.064],
      reloadSpeed: 1.12,
    },
  },
  {
    id: 'm87',
    slot: 3,
    name: SHOTGUN.name,
    shortName: 'M87',
    weaponClass: 'shotgun',
    reloadStyle: 'tube',
    fireModes: ['semi'],
    defaultFireMode: 'semi',
    rig: M87_RIG_SPEC,
    ballistics: {
      damage: 14,
      range: 70,
      rpm: 78,
      pellets: 8,
      pelletSpread: 0.044,
      magSize: 6,
      reserve: 36,
      spreadHip: 0.032,
      spreadAds: 0.018,
      adsBlendSec: 0.19,
      recoilScale: 2.05,
      springScale: 1.75,
      holsterSec: 0.2,
      drawSec: 0.32,
      pumpCycleSec: 0.44,
    },
    mass: 3.9,
    audio: { shotPitch: 1, shotGain: 1, reloadPitch: 0.82 },
    model: {
      build: buildShotgunModel,
      eject: SHOTGUN.eject,
      sightY: SHOTGUN.sightY,
      boltTravel: SHOTGUN.boltTravel,
      magPos: SHOTGUN.magPos,
      magLen: 0.06,
      magUpper: 0.03,
      magHalf: 0.01,
      magRake: 0,
      magColor: [0.35, 0.06, 0.05],
      reloadSpeed: 1,
    },
  },
  {
    id: 'p12',
    slot: 4,
    name: PISTOL.name,
    shortName: 'P12',
    weaponClass: 'pistol',
    reloadStyle: 'pistol',
    fireModes: ['semi'],
    defaultFireMode: 'semi',
    rig: P12_RIG_SPEC,
    ballistics: {
      damage: 22,
      range: 110,
      rpm: 420,
      pellets: 1,
      pelletSpread: 0,
      magSize: 15,
      reserve: 75,
      spreadHip: 0.0085,
      spreadAds: 0.0014,
      adsBlendSec: 0.11,
      recoilScale: 0.72,
      springScale: 0.88,
      holsterSec: 0.12,
      drawSec: 0.2,
      pumpCycleSec: 0,
    },
    mass: 0.95,
    audio: { shotPitch: 1, shotGain: 1, reloadPitch: 1.32 },
    model: {
      build: buildPistolModel,
      eject: PISTOL.eject,
      sightY: PISTOL.sightY,
      boltTravel: PISTOL.boltTravel,
      magPos: PISTOL.magPos,
      magLen: PISTOL.magLen,
      magUpper: PISTOL.magUpper,
      magHalf: PISTOL.magHalf,
      magRake: PISTOL.magRake,
      magColor: [0.06, 0.062, 0.068],
      // Pistol choreography is already short (buildPistolReloadPlans): slow it to a readable ~1.3 s
      reloadSpeed: 0.65,
    },
  },
  {
    id: 'awm',
    slot: 5,
    name: SNIPER.name,
    shortName: 'KR-338',
    weaponClass: 'sniper',
    reloadStyle: 'box',
    fireModes: ['semi'],
    defaultFireMode: 'semi',
    rig: AWM_RIG_SPEC,
    ballistics: {
      // One body shot drops a lurcher (140 hp) or a spotter (45 hp)
      damage: 150,
      range: 400,
      rpm: 45,
      pellets: 1,
      pelletSpread: 0,
      magSize: 5,
      reserve: 25,
      spreadHip: 0.06,
      spreadAds: 0.0002,
      adsBlendSec: 0.32,
      recoilScale: 2.4,
      springScale: 1.6,
      holsterSec: 0.3,
      drawSec: 0.45,
      // Bolt cycle after each shot (create.ts, timed to fx-synth bolt_cycle)
      pumpCycleSec: 0.9,
    },
    mass: 6.5,
    adsFov: 12,
    boltAction: { boreY: 0, lift: 1.05 },
    // reloadPitch 1: the bolt_cycle sound's clicks are timed to the bolt animation (create.ts)
    audio: { shotPitch: 1, shotGain: 1, reloadPitch: 1 },
    model: {
      build: buildSniperModel,
      eject: SNIPER.eject,
      sightY: SNIPER.sightY,
      boltTravel: SNIPER.boltTravel,
      magPos: SNIPER.magPos,
      magLen: SNIPER.magLen,
      magUpper: SNIPER.magUpper,
      magHalf: SNIPER.magHalf,
      magRake: SNIPER.magRake,
      magColor: [0.05, 0.05, 0.052],
      furniture: 'cerakote',
      reloadSpeed: 0.9,
    },
  },
] as const;

export const getWeaponDef = (id: string): WeaponDef =>
  WEAPON_CATALOG.find((w) => w.id === id) ?? WEAPON_CATALOG[0]!;

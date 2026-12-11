/**
 * Multi-weapon viewmodel rig & framing contract.
 *
 * Every weapon class (rifle, SMG, shotgun, sidearm) supplies a WeaponRigSpec declaring its
 * camera-space framing poses, viewmodel FOV range, rotational fulcrum (shoulder/grip pivot),
 * and standardized hand/attachment sockets so the procedural feel, reload engine, and 2-bone
 * arm IK solver work across weapons without per-weapon animation boilerplate.
 */
import { RIFLE } from './rifle-model';

export type Vec3Tuple = readonly [number, number, number];

export interface WeaponPoseSpec {
  /** Camera-space translation [x, y, z] in meters. */
  p: Vec3Tuple;
  /** YXZ Euler rotation [pitch, yaw, roll] in radians. */
  r: Vec3Tuple;
}

export interface WeaponRigSpec {
  id: string;
  /** Rotational fulcrum in weapon-local coordinates (stock/grip pivot for rifles, grip for sidearms). */
  pivot: Vec3Tuple;
  /** Hip-fire idle framing. */
  idle: WeaponPoseSpec;
  /** Aim-down-sights framing (sight aligned on camera optical axis). */
  ads: WeaponPoseSpec;
  /** Additive sprint offset & tilt applied on top of idle. */
  sprint: WeaponPoseSpec;
  /** Viewmodel vertical FOV (degrees) at hip-fire vs full ADS. */
  viewFovHip: number;
  viewFovAds: number;
  /** Standardized hand and weapon sockets (weapon-local coordinates). */
  sockets: {
    grip: Vec3Tuple;
    foregrip: Vec3Tuple;
    magWell: Vec3Tuple;
    chargingHandle: Vec3Tuple;
    muzzle: Vec3Tuple;
  };
}

/** Default rig spec for the slot-1 rifle (Kalashnikov-pattern model in rifle-model.ts). */
export const TR4_RIG_SPEC: WeaponRigSpec = {
  id: 'tr4-linesman',
  // Fulcrum just ahead of the pistol grip, under the receiver: recoil, sway, ADS cant and reload tilts feel shouldered.
  pivot: [0, -0.062, -0.073],
  idle: {
    // Lower-right third with inward perspective; the receiver sits ~0.11 m further forward than the old carbine's,
    // so the pose is pulled in by the same amount. Butt plate stays > 0.03 m in front of VIEW_NEAR.
    p: [0.124, -0.128, -0.215],
    r: [0.026, 0.112, -0.042],
  },
  ads: {
    // Rear notch and front post on the camera axis; the eye sits ~0.39 m behind the notch.
    p: [0, -RIFLE.sightY, -0.185],
    r: [0, 0, 0],
  },
  sprint: {
    // Low-across-chest tactical sprint cant.
    p: [-0.042, -0.022, 0.018],
    r: [-0.14, 0.68, 0.34],
  },
  viewFovHip: 56,
  viewFovAds: 44,
  sockets: {
    grip: RIFLE.grip,
    foregrip: RIFLE.foregrip,
    magWell: RIFLE.magPos,
    chargingHandle: RIFLE.handlePos,
    muzzle: RIFLE.muzzle,
  },
};

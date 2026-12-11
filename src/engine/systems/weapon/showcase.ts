/**
 * Weapon showcase mode (?show=weapon).
 */
import { createWeapon } from './create';
import type { GameContext } from '../../context';
import { ViewmodelTmpVecB } from './viewmodel';
import type { WeaponWorld } from './types';
import type { Object3D } from 'three';
import { qualityFrame, qualityScale } from '../../core/prelude';

export const showcaseWeapon = async function showcaseWeapon(raw: GameContext) {
  const ctx = raw as unknown as WeaponWorld;
  const weapon = await createWeapon(raw);
  ctx.weapon = weapon;
  const weaponRoot = weapon.root,
    defaultCamPos = new ViewmodelTmpVecB(0, 1.68, 4),
    lookDirs: Record<string, readonly [number, number, number]> = {
      south: [0.28, -0.01, 1],
      east: [1, 0, 0.25],
      north: [-0.2, -0.01, -1],
      west: [-1, 0, 0.1],
      nw: [-0.75, -0.01, -0.65],
    },
    inspectPoses: Record<string, readonly [number, readonly number[], readonly number[], number]> =
      {
        side: [Math.PI, [1.12, 1.3, 0.11], [0, 1.235, 0.11], 30],
        right: [0, [1.12, 1.3, -0.11], [0, 1.235, -0.11], 30],
        top: [Math.PI * 0.86, [0.62, 1.8, -0.42], [0, 1.24, 0.12], 32],
        hands: [Math.PI, [0.4, 1.4, 0.02], [0.02, 1.215, 0.25], 30],
        rhand: [0, [0.36, 1.22, 0.27], [0.03, 1.16, 0.09], 30],
        muzzle: [Math.PI, [0.26, 1.37, 0.98], [0, 1.262, 0.44], 30],
        optic: [Math.PI, [0.2, 1.4, -0.26], [0, 1.31, 0.02], 30],
        lower: [Math.PI, [0.34, 1.26, 0.04], [0, 1.2, 0.03], 30],
      },
    prevSetShot = window.__setShot;
  let currentPose: string | null = null;
  const equipWeapon = function equipWeapon(id: string, opts: Record<string, unknown> = {}) {
    currentPose = id;
    const inspectPose = inspectPoses[id],
      input = ctx.input,
      player = ctx.player;
    input.ads = false;
    input.fire = false;
    player.sprinting = false;
    player.speed = 0;
    weapon.debug.reloadT = null;
    weapon.debug.flash = false;
    weapon.debug.empty = false;
    weapon.debug.freeze = !inspectPose;
    const gunOpt = opts['wgun'];
    weapon.debug.weaponId = typeof gunOpt === 'string' && gunOpt ? gunOpt : null;
    weapon.reset();
    let camPos: readonly number[] = [defaultCamPos.x, defaultCamPos.y, defaultCamPos.z],
      camTarget: readonly number[] = camPos,
      camFov = 74;
    if (inspectPose) {
      ctx.scene.add(weaponRoot);
      weaponRoot.position.set(0, 1.25, 0);
      weaponRoot.rotation.set(0, inspectPose[0], 0, 'YXZ');
      weaponRoot.traverse((node: Object3D): void => {
        node.layers.set(qualityFrame);
      });
      camPos = inspectPose[1];
      camTarget = inspectPose[2];
      camFov = inspectPose[3];
      if (opts['Group'] !== null) {
        weapon.debug.reloadT = Number(opts['Group']);
        weapon.debug.empty = !opts['wempty'];
      }
    } else {
      ctx.camera.add(weaponRoot);
      weaponRoot.traverse((node: Object3D): void => {
        node.layers.set(qualityScale);
      });
      const lookName = opts['wlook'];
      const lookDir =
        (() => {
          if (typeof lookName === 'string') {
            return lookDirs[lookName];
          }
          return undefined;
        })() ??
        lookDirs['south'] ??
        ([0, 0, 0] as const);
      camPos = [defaultCamPos.x, defaultCamPos.y, defaultCamPos.z];
      camTarget = [
        defaultCamPos.x + lookDir[0] * 50,
        defaultCamPos.y + lookDir[1] * 50,
        defaultCamPos.z + lookDir[2] * 50,
      ];
      camFov = 74;
      if (id === 'ads') {
        input.ads = true;
        camFov = 52;
      }
      if (id === 'sprint') {
        player.sprinting = true;
        player.speed = 6;
      }
      if (id === 'fire') {
        weapon.debug.flash = true;
        if (opts['wads']) {
          input.ads = true;
          camFov = 52;
        }
      }
      if (id === 'reload' || id === 'empty') {
        weapon.debug.reloadT = opts['Group'] !== null ? Number(opts['Group']) : 0.62;
        weapon.debug.empty = id === 'empty';
      }
      if (id === 'empty') {
        weapon.ammo = 0;
      }
    }
    const cam = opts['cam'];
    return (
      weapon.snap(),
      weapon.update(0.016),
      weapon.snap(),
      prevSetShot &&
        prevSetShot({
          cam: typeof cam === 'string' ? cam : [...camPos, ...camTarget].join(','),
          fov: opts['fov'] ?? camFov,
          exposure: opts['exposure'],
        }),
      { cam: camPos, target: camTarget }
    );
  };
  window.__setShot = (shotOpts): void => {
    const pose = shotOpts?.['wpose'];
    if (typeof pose === 'string') {
      equipWeapon(pose, shotOpts ?? {});
    } else if (prevSetShot) {
      prevSetShot(shotOpts ?? {});
    }
  };
  const initialShot = equipWeapon(ctx.params['wpose'] || 'hip', ctx.params);
  return {
    cam: initialShot.cam,
    target: initialShot.target,
    update(dt: number): void {
      weapon.update(dt);
      if (currentPose === 'fire') {
        weapon.debug.flash = true;
      }
    },
  };
};

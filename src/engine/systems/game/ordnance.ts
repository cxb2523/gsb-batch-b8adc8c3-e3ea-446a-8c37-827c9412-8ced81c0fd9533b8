import { Mesh, Vector3 } from '../../three/binds';
import type { Object3D } from 'three';
import { makeBoxGeometry } from '../../core/prelude';
import { GameEvents } from '../../core/events';
import { log } from '../../core/log';
import { EMP, GRENADE, onContact, stepGrenade, type GrenadeState } from '../grenades';
import type { GameEnemy, GameHost, GamePlayer, GrenadeHost } from './types';

export interface OrdnanceController {
  launchGrenade: () => void;
  updateGrenades: (dt: number) => void;
  throwEmp: () => void;
  clearGrenades: () => void;
}

export function createOrdnanceController(ctx: GameHost, player: GamePlayer): OrdnanceController {
  const flying: { g: GrenadeState; mesh: Object3D | null; kind: 'he' | 'emp' }[] = [];
  const grenadeFrom = new Vector3();
  const grenadeDir = new Vector3();
  const grenadeTo = new Vector3();

  /** Howitzer 107*/
  function launchGrenade(): void {
    const loadout = ctx.loadout;
    if (!loadout?.launcher || loadout.grenades <= 0 || !player.alive) {
      return;
    }
    loadout.grenades -= 1;
    const dir = player.forward;
    // Fire against the wall: there's a wall between the/90 and the loading point, this is a dud.
    if ((ctx as unknown as GrenadeHost).physics.raycast(player.eye, dir, 0.7)) {
      ctx.events.emit(GameEvents.WeaponLaunch, { pos: player.eye });
      return;
    }
    const g: GrenadeState = {
      pos: {
        x: player.eye.x + dir.x * 0.6,
        y: player.eye.y + dir.y * 0.6 - 0.1,
        z: player.eye.z + dir.z * 0.6,
      },
      // Loading in the direction of the star and then falling only by gravity (12 m at approximately 0.9 m)
      vel: { x: dir.x * GRENADE.speed, y: dir.y * GRENADE.speed, z: dir.z * GRENADE.speed },
      travelled: 0,
      age: 0,
    };
    let mesh: Object3D | null = null;
    try {
      const host = ctx as unknown as GrenadeHost;
      mesh = new Mesh(makeBoxGeometry(0.05, 0.05, 0.09), host.mats?.get('steel_dark') as never);
      mesh.position.set(g.pos.x, g.pos.y, g.pos.z);
      host.scene?.add(mesh);
    } catch (error: unknown) {
      log.error('[game] grenade mesh failed', error);
    }
    flying.push({ g, mesh, kind: 'he' });
    ctx.events.emit(GameEvents.WeaponLaunch, { pos: player.eye });
  }
  function updateGrenades(dt: number): void {
    const host = ctx as unknown as GrenadeHost;
    for (let i = flying.length - 1; i >= 0; i -= 1) {
      const shot = flying[i];
      if (!shot) {
        continue;
      }
      const step = stepGrenade(shot.g, dt);
      grenadeFrom.set(step.from.x, step.from.y, step.from.z);
      grenadeDir.set(step.to.x - step.from.x, step.to.y - step.from.y, step.to.z - step.from.z);
      const len = grenadeDir.length();
      grenadeDir.divideScalar(Math.max(len, 1e-6));
      const wall = host.physics.raycast(grenadeFrom, grenadeDir, len),
        foe = host.enemies.raycast(grenadeFrom, grenadeDir, wall ? wall.dist : len),
        hit = foe ?? wall;
      const fuse = shot.kind === 'emp' ? EMP.fuse : GRENADE.fuse;
      if (shot.kind === 'emp' && (hit || step.next.age >= fuse)) {
        empBlast(
          hit
            ? grenadeFrom.clone().addScaledVector(grenadeDir, hit.dist)
            : grenadeTo.set(step.to.x, step.to.y, step.to.z).clone(),
        );
        removeGrenadeMesh(shot.mesh);
        flying.splice(i, 1);
        continue;
      }
      if (hit || step.next.age >= fuse) {
        const at = hit
          ? grenadeFrom.clone().addScaledVector(grenadeDir, hit.dist)
          : grenadeTo.set(step.to.x, step.to.y, step.to.z).clone();
        if (!hit || onContact(step.next) === 'explode') {
          host.fx?.explosion?.(at, 1.4);
          host.combat?.explode?.(at, GRENADE.radius, GRENADE.damage, 'player');
        }
        removeGrenadeMesh(shot.mesh);
        flying.splice(i, 1);
        continue;
      }
      shot.g = step.next;
      shot.mesh?.position.set(step.to.x, step.to.y, step.to.z);
    }
  }
  /** Throws an EMP: Slower than a grenade, throws high, hits something or discharges at the time.*/
  function throwEmp(): void {
    const loadout = ctx.loadout;
    if (!loadout || loadout.emps <= 0 || !player.alive) {
      return;
    }
    loadout.emps -= 1;
    // Throw it against the wall: There's a wall before the hand, and this EMP, it's a direct light on the hand, it's not going through the wall.
    if ((ctx as unknown as GrenadeHost).physics.raycast(player.eye, player.forward, 0.5)) {
      empBlast(player.eye.clone());
      return;
    }
    const dir = player.forward,
      g: GrenadeState = {
        pos: {
          x: player.eye.x + dir.x * 0.4,
          y: player.eye.y - 0.2,
          z: player.eye.z + dir.z * 0.4,
        },
        vel: { x: dir.x * EMP.speed, y: dir.y * EMP.speed + EMP.lift, z: dir.z * EMP.speed },
        travelled: 0,
        age: 0,
      };
    let mesh: Object3D | null = null;
    try {
      const host = ctx as unknown as GrenadeHost;
      mesh = new Mesh(makeBoxGeometry(0.09, 0.05, 0.09), host.mats?.get('paint_blue') as never);
      mesh.position.set(g.pos.x, g.pos.y, g.pos.z);
      host.scene?.add(mesh);
    } catch (error: unknown) {
      log.error('[game] emp mesh failed', error);
    }
    flying.push({ g, mesh, kind: 'emp' });
  }
  /** EMP power discharge: a range of girdles are out of power and canine sets for a few seconds; no harm to the player.*/
  function empBlast(at: Vector3): void {
    let spotters = 0,
      lurchers = 0;
    for (const enemy of ctx.enemies.list) {
      if (!enemy.alive || !enemy.pos || enemy.pos.distanceTo(at) > EMP.radius) {
        continue;
      }
      // No impact across the wall (with commbat.explode, in the middle of the enemy)
      if (!ctx.physics.lineOfSight(at, grenadeTo.copy(enemy.pos).setY(enemy.pos.y + 0.5))) {
        continue;
      }
      const machine = enemy as GameEnemy & {
        type?: string;
        stunT?: number;
        damage?: (amount: number, point: Vector3, dir: Vector3 | null, part: string) => boolean;
      };
      if (machine.type === 'spotter') {
        machine.damage?.(9999, machine.pos ?? at, null, 'body');
        spotters += 1;
      } else if (machine.type === 'lurcher') {
        machine.stunT = EMP.stunSec;
        lurchers += 1;
      }
    }
    const host = ctx as unknown as GrenadeHost & {
      fx?: { sparks?: (pos: Vector3, normal: Vector3 | null, count?: number) => void };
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
    };
    host.fx?.sparks?.(at, null, 60);
    // A blue light
    host.render?.lightPool?.flash(at, 0x66aaff, 90, EMP.radius * 1.6, 0.35);
    ctx.events.emit(GameEvents.EmpBlast, { pos: at, spotters, lurchers });
  }
  function clearGrenades(): void {
    for (const shot of flying) {
      removeGrenadeMesh(shot.mesh);
    }
    flying.length = 0;
  }
  function removeGrenadeMesh(mesh: Object3D | null): void {
    if (!mesh) {
      return;
    }
    (ctx as unknown as GrenadeHost).scene?.remove(mesh);
    (mesh as Object3D & { geometry?: { dispose?: () => void } }).geometry?.dispose?.();
  }

  return {
    launchGrenade,
    updateGrenades,
    throwEmp,
    clearGrenades,
  };
}

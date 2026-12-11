// js/wingman.js: the Wingman power-up. A friendly plane flies with you for a while and shoots at the enemies.
// Kept simple on purpose: it can't be shot down (enemies never aim at it), and when no enemy is near it holds
// formation off your right wing. Its bullets are normal cannon bullets marked `ally` (weapons.js): its kills count as
// yours, but they never enter your accuracy numbers. Solo only (co-op leaves it out of the drop table: guests' shots
// are decided on the host, and a second friendly plane there would need syncing for little gain).

import * as THREE from 'three';
import { CFG } from './config.js';
import { heightAt } from './terrain.js';
import { buildBlueprintMesh } from './partMesh.js';
import { DEFAULT_BLUEPRINT } from './blueprint.js';

const FWD = new THREE.Vector3(0, 0, -1);    // a plane mesh's nose points along -z
const _v = new THREE.Vector3(), _w = new THREE.Vector3();

export class Wingman {
  constructor(scene) {
    this.scene = scene;
    this.t = 0;
    this.mesh = null;
    this.pos = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, -1);
    this.speed = 0;
    this.gunCd = 0;
    this.target = null;
  }
  get active() { return this.t > 0; }
  // shown like a teammate: a green name tag and a green triangle on the radar (hud.js drawMates / drawRadar)
  get alive() { return this.t > 0; }
  get name() { return 'WINGMAN'; }

  build() {
    if (this.mesh) return;
    const { group } = buildBlueprintMesh(DEFAULT_BLUEPRINT.parts);
    // tinted toward the friendly green, so it never looks like an enemy (materials are cloned: parts share them)
    const tint = new THREE.Color(0x66ffcc);
    if (group.traverse) group.traverse(o => {
      if (o.isMesh && o.material && o.material.color) { o.material = o.material.clone(); o.material.color.lerp(tint, 0.45); }
    });
    group.scale.setScalar(0.9);
    this.mesh = group;
  }

  // comes in from behind your right wing
  spawn(plane, time = CFG.power.wingmanTime) {
    this.build();
    const W = CFG.power.wingman;
    this.t = time;
    const fwd = plane.forward(), right = plane.right();
    this.dir.copy(fwd);
    this.pos.copy(plane.pos).addScaledVector(right, W.slot[0]).addScaledVector(fwd, -W.slot[1] - 120);
    this.speed = Math.max(W.minSpeed, plane.speed);
    this.gunCd = 0.5;
    if (!this.mesh.parent) this.scene.add(this.mesh);
    this.mesh.visible = true;
  }

  update(dt, plane, enemies, weapons) {
    if (this.t <= 0) return;
    this.t -= dt;
    if (this.t <= 0 || !plane.alive) { this.clear(); return; }
    const W = CFG.power.wingman;
    const fwd = plane.forward(), right = plane.right();

    // target: the nearest live enemy within reach of you (it stays your wingman, it doesn't chase across the map)
    let best = null, bd = W.range * W.range;
    for (const e of enemies) {
      if (!e.alive) continue;
      const d = e.pos.distanceToSquared(plane.pos);
      if (d < bd) { bd = d; best = e; }
    }
    this.target = best;

    let goal, speed;
    if (best) {
      // lead the target a little, like a player would
      const lead = best.vel ? _w.copy(best.vel).multiplyScalar(this.pos.distanceTo(best.pos) / CFG.gun.speed) : _w.set(0, 0, 0);
      goal = _v.copy(best.pos).add(lead).sub(this.pos);
      speed = W.fightSpeed;
    } else {
      // formation: off your right wing, a little behind
      const slot = _w.copy(plane.pos).addScaledVector(right, W.slot[0]).addScaledVector(fwd, -W.slot[1]);
      goal = _v.copy(slot).addScaledVector(fwd, 80).sub(this.pos);
      const far = slot.distanceTo(this.pos);
      speed = plane.speed + Math.min(90, far * 0.6) * (goal.dot(this.dir) > 0 ? 1 : -0.5);
    }
    this.speed += (Math.max(W.minSpeed, Math.min(W.maxSpeed, speed)) - this.speed) * Math.min(1, 2 * dt);

    // turn toward the goal at a limited rate, and never into the ground
    const want = goal.lengthSq() > 1 ? goal.normalize() : this.dir;
    const floor = heightAt(this.pos.x, this.pos.z) + W.minAlt;
    if (this.pos.y < floor) want.y = Math.max(want.y, 0.5);
    const ang = Math.acos(Math.max(-1, Math.min(1, this.dir.dot(want))));
    if (ang > 1e-4) this.dir.lerp(want, Math.min(1, (W.turnRate * dt) / ang)).normalize();
    this.pos.addScaledVector(this.dir, this.speed * dt);
    if (this.pos.y < floor - 40) this.pos.y = floor - 40;

    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.setFromUnitVectors(FWD, this.dir);

    // fire when the target sits in front of the nose and close enough
    this.gunCd -= dt;
    if (best && weapons && this.gunCd <= 0) {
      const to = _w.copy(best.pos).sub(this.pos);
      const d = to.length();
      if (d < W.fireRange && to.multiplyScalar(1 / d).dot(this.dir) > Math.cos(W.fireCone)) {
        this.gunCd = W.cooldown;
        weapons.addAllyBullet(this.pos.clone().addScaledVector(this.dir, 14), this.dir, CFG.gun.damage * W.damageMul);
      }
    }
  }

  clear() {
    this.t = 0;
    this.target = null;
    if (this.mesh && this.mesh.parent) this.scene.remove(this.mesh);
  }
}

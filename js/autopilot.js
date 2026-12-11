// js/autopilot.js: a computer pilot that flies a real plane (the player's flight model: the same pitch, roll,
// bank-to-turn, throttle and speed a person gets from that design), for the hangar's AI Test and the design duels.
// It gives the same inputs a keyboard would (pitchUp, rollLeft, fire...), so what it gets out of a plane is decided
// by the plane: how fast it turns, rolls and flies, its guns, missiles and hull.
//
// It is not a person: it re-decides a few times a second, aims with a little error and never panics. It also never
// dodges on purpose, so agile planes are worth a bit more in human hands than in its.

import * as THREE from 'three';
import { CFG } from './config.js';
import { interceptPoint, pickTarget, pickMissileTarget } from './weapons.js';
import { heightAt, mapWraps } from './terrain.js';

const NONE = { pitchUp: 0, pitchDown: 0, rollLeft: 0, rollRight: 0, yawLeft: 0, yawRight: 0, throttleUp: 0, throttleDown: 0, fire: 0, missile: 0 };
const _d = new THREE.Vector3(), _m = new THREE.Vector3(), _a = new THREE.Vector3(), _c = new THREE.Vector3();
const BLADE_RANGE = 260;
const EXTEND_NEAR = 450, EXTEND_TIME = 2.2;   // blades: break off a turning circle closer than this, for this long                // a plane with guns and blades goes for the cut inside this distance

// is e flying toward pos (so turning to meet it head-on works, and running away doesn't)?
function comingAt(e, pos) {
  if (!e.vel || e.vel.lengthSq() < 1) return false;
  return _c.copy(pos).sub(e.pos).normalize().dot(_a.copy(e.vel).normalize()) > 0.5;
}

const HOME = { home: true, alive: true, radius: 0, pos: new THREE.Vector3(0, 1100, 0), vel: new THREE.Vector3() };

export class Autopilot {
  // rand: a random source (the AI Test uses a seeded one so a plane always gets the same grade)
  constructor(plane, rand = Math.random, { decide = 0.25, aimNoise = 0.15 } = {}) {
    this.plane = plane;
    this.rand = rand;
    this.decide = decide;
    this.aimNoise = aimNoise;

    this.t = 0;
    this.inp = { ...NONE };
    this.target = null;
  }

  // enemies: what it may shoot at. -> the inputs for this frame (also fire / missile wishes)
  update(dt, enemies) {
    const p = this.plane;
    if (!p.alive) return { ...NONE };
    const alive = enemies.filter(e => e.alive);
    const fwd = p.forward();
    this.t -= dt;
    if (this.t <= 0) {
      // re-decide a few times a second: which target, and a new small aiming error
      this.t = this.decide;
      // a plane that can only cut keeps chasing the one it is after (switching to whatever is nearest the nose,
      // like the gunners do, means it never closes on anything)
      const P = p.P || {};
      const cutOnly = (P.bladeMounts || []).length && !(P.cannonMounts || []).length && !(P.railMounts || []).length;
      let tgt;
      if (cutOnly) {
        // the quickest to reach (near, and ahead), but it sticks with the one it is after unless another is much quicker
        const cost = e => { const d = e.pos.distanceTo(p.pos); return d * (2 - _a.copy(e.pos).sub(p.pos).normalize().dot(fwd)); };
        let bc = Infinity;
        // (skip any that is somewhere it can't fly to; enemies.js keepInReach should make that never happen)
        const half = CFG.world.size / 2 - 119, top = Math.min(p.P.ceiling || CFG.world.ceiling, CFG.world.ceiling) + 30;
        const reachable = e => (mapWraps() || (Math.abs(e.pos.x) < half && Math.abs(e.pos.z) < half)) && e.pos.y < top;
        for (const e of alive) { if (!reachable(e)) continue; const c = cost(e); if (c < bc) { bc = c; tgt = e; } }
        if (this.target && this.target.alive && !this.target.home && reachable(this.target) && tgt !== this.target && cost(this.target) < bc / 0.7) tgt = this.target;
        // none in reach: head for the middle of the map, lower down (enemies that circle you follow you back in)
        if (!tgt && alive.length) tgt = HOME;
      } else tgt = pickTarget(p.pos, fwd, alive, 2500, 0.6);
      if (!tgt) { let bd = Infinity; for (const e of alive) { const d = e.pos.distanceToSquared(p.pos); if (d < bd) { bd = d; tgt = e; } } }
      this.target = tgt;
      const n = this.aimNoise;
      this.noise = new THREE.Vector3((this.rand() - 0.5) * n, (this.rand() - 0.5) * n, (this.rand() - 0.5) * n);
    }
    const inp = { ...NONE };
    const tgt = this.target && this.target.alive ? this.target : null;
    let aimDot = -1, dist = Infinity, missFor = 0, cutting = false;
    if (tgt) {
      const P = p.P || {};
      const shotSpeed = P.shotSpeed || CFG.gun.speed;                    // (a railgun-only plane leads for its slugs)
      const lead = interceptPoint(p.pos, shotSpeed, tgt.pos, tgt.vel || new THREE.Vector3()) || tgt.pos;
      const to = _d.copy(lead).sub(p.pos);
      dist = to.length();
      to.normalize();
      aimDot = to.dot(fwd);
      missFor = tgt.radius + CFG.gun.radius + CFG.gun.hitPad;            // a bullet this close counts as a hit
      // Blades: up close (always, on a plane with no gun), steer so the target passes along a blade instead of in
      // front of the nose: aim at where it will be, shifted by the blade's sideways offset (a nose lance: no shift)
      const blades = P.bladeMounts || [];
      const guns = (P.cannonMounts || []).length + (P.railMounts || []).length;
      const tgtDist = p.pos.distanceTo(tgt.pos);
      if (blades.length && (!guns || tgtDist < BLADE_RANGE)) {
        cutting = true;
        const meet = interceptPoint(p.pos, Math.max(p.speed, 1), tgt.pos, tgt.vel || new THREE.Vector3()) || tgt.pos;
        let best = null, bestDot = -2;
        for (const m of blades) {
          const mid = _m.set(m.x + (m.dx || 0) * CFG.blade.length / 2, m.y, m.z + (m.dz || 0) * CFG.blade.length / 2).applyQuaternion(p.quat);
          mid.addScaledVector(fwd, -mid.dot(fwd));                        // only the sideways part of the offset
          const aimAt = _a.copy(meet).sub(mid).sub(p.pos).normalize();
          const d = aimAt.dot(fwd);
          if (d > bestDot) { bestDot = d; best = aimAt.clone(); }
        }
        to.copy(best);                                                   // (aimDot stays the guns' aim: they still fire when lined up)
        // Stuck circling it (close, but off to the side: neither can turn inside the other)? Extend straight out for
        // a moment, then come back round for a head-on pass. That is how a plane that has to touch wins.
        if (this.extendT > 0) {
          this.extendT -= dt;
          to.copy(fwd).setY(0).normalize();
        } else if (tgtDist < EXTEND_NEAR && bestDot < 0.5 && !comingAt(tgt, p.pos)) {   // (one coming at me: turn into it)
          this.extendT = EXTEND_TIME;
        }
      }
      to.add(this.noise || new THREE.Vector3()).normalize();
      // turning: bank toward its heading (the plane turns by banking), pull toward it in the plane's own "up"
      const hf = Math.atan2(-fwd.x, -fwd.z), ht = Math.atan2(-to.x, -to.z);
      let yawErr = ht - hf;                                            // + = it is to the left
      while (yawErr > Math.PI) yawErr -= 2 * Math.PI;
      while (yawErr < -Math.PI) yawErr += 2 * Math.PI;
      const roll = Math.max(-1, Math.min(1, yawErr * 2.5));
      if (roll > 0) inp.rollLeft = roll; else inp.rollRight = -roll;
      const pull = to.dot(p.up()) * 5 + (to.dot(fwd) < 0 ? 1 : 0);
      if (pull > 0) inp.pitchUp = Math.min(1, pull); else inp.pitchDown = Math.min(1, -pull);
      if (cutting || dist > 800) inp.throttleUp = 1; else if (dist < 250 && aimDot > 0.9) inp.throttleDown = 1;
    }
    // the ground: wings level and pull up, before anything else
    const gh = heightAt(p.pos.x, p.pos.z);
    const ahead2 = heightAt(p.pos.x + fwd.x * p.speed * 2, p.pos.z + fwd.z * p.speed * 2);
    if (p.pos.y - gh < 170 || p.pos.y + fwd.y * p.speed * 2 - ahead2 < 120) {
      inp.pitchDown = 0; inp.pitchUp = 1; inp.rollLeft = 0; inp.rollRight = 0;
    }
    // shoot when the lead point is close enough to the nose that the bullets pass within the hit distance
    inp.fire = tgt && aimDot > 0 && dist < 1100 && dist * Math.sqrt(Math.max(0, 1 - aimDot * aimDot)) < missFor * 0.8 ? 1 : 0;
    inp.missile = !!pickMissileTarget(p.pos, fwd, alive, CFG.missile.lockRange, CFG.missile.lockCone, []);
    this.aimDot = aimDot; this.dist = dist;
    return inp;
  }
}

// js/weapons.js: cannon / missiles / enemy projectiles + aim assist
// Whether 3D shooting is fun comes down, 90% of the time, to three things in this file:
//   1) the lead indicator (tells the player where to shoot)
//   2) slight bullet magnetism (turns near misses into hits; currently off, see gun.assistTurn in config.js)
//   3) hit spheres larger than the models (forgiveness)
// Without these, 3D air combat is constant missing and feels terrible.

import * as THREE from 'three';
import { CFG } from './config.js';
import { heightAt, hitsTree } from './terrain.js';
import { rand } from './rand.js';

const _v = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _seg = new THREE.Vector3();
const ZAXIS = new THREE.Vector3(0, 0, 1);
// squared distance from point c to the segment a -> b (a railgun slug moves ~40 units a frame: a point test would skip planes)
function segDist2(a, b, c) {
  _seg.copy(b).sub(a);
  const L = _seg.lengthSq();
  const t = L > 0 ? Math.max(0, Math.min(1, _v2.copy(c).sub(a).dot(_seg) / L)) : 0;
  return _v2.copy(a).addScaledVector(_seg, t).distanceToSquared(c);
}

// A plane's blades in the world: [{ a, b }] edge segments (P = its spec, with bladeMounts; pos, quat = where it is)
export function bladeSegments(P, pos, quat) {
  const L = CFG.blade.length;
  return (P.bladeMounts || []).map(m => {
    const a = new THREE.Vector3(m.x, m.y, m.z).applyQuaternion(quat).add(pos);
    const d = new THREE.Vector3(m.dx || 0, 0, m.dz || 0).applyQuaternion(quat);
    return { a, b: a.clone().addScaledVector(d, L) };
  });
}
// the point of an edge that touches a sphere (center c, radius r), or null
export function bladeTouch(segs, c, r) {
  for (const s of segs) {
    if (segDist2(s.a, s.b, c) < r * r) {
      _seg.copy(s.b).sub(s.a);
      const L = _seg.lengthSq();
      const t = L > 0 ? Math.max(0, Math.min(1, _v2.copy(c).sub(s.a).dot(_seg) / L)) : 0;
      return s.a.clone().addScaledVector(_seg, t);
    }
  }
  return null;
}

/* ================= Lead calculation =================
   Solve |targetPos + targetVel*t - shooterPos| = bulletSpeed*t
   for the intercept time t, then compute the point to aim at. Hitting moving targets depends on it. */
export function interceptPoint(shooterPos, bulletSpeed, targetPos, targetVel) {
  const rel = _v.copy(targetPos).sub(shooterPos);
  const a = targetVel.lengthSq() - bulletSpeed * bulletSpeed;
  const b = 2 * rel.dot(targetVel);
  const c = rel.lengthSq();

  let t;
  if (Math.abs(a) < 1e-4) {
    t = c > 1e-6 ? -c / b : 0;
  } else {
    const disc = b * b - 4 * a * c;
    if (disc < 0) return null;             // can't catch it
    const sq = Math.sqrt(disc);
    const t1 = (-b + sq) / (2 * a);
    const t2 = (-b - sq) / (2 * a);
    t = Math.min(t1 > 0 ? t1 : Infinity, t2 > 0 ? t2 : Infinity);
    if (!isFinite(t)) return null;
  }
  if (t < 0) return null;
  return new THREE.Vector3().copy(targetVel).multiplyScalar(t).add(targetPos);
}

/* the nearest enemy within the crosshair cone. Shared by the indicator and missile lock */
export function pickTarget(pos, fwd, enemies, maxRange, cone) {
  let best = null, bestScore = Infinity;
  for (const e of enemies) {
    if (!e.alive) continue;
    const d = _v.copy(e.pos).sub(pos);
    const dist = d.length();
    if (dist > maxRange || dist < 1) continue;
    const ang = Math.acos(Math.max(-1, Math.min(1, d.dot(fwd) / dist)));
    if (ang > cone) continue;
    // angle first, then distance
    const score = ang * 900 + dist * 0.35;
    if (score < bestScore) { bestScore = score; best = e; }
  }
  return best;
}

// What one missile does to a boss: CFG.missile.damage x bossMul, and (bossScale) growing with the boss level the
// way its hull does, so every boss takes about the same number of missiles (cannons keep up through their numbers).
export function bossMissileDamage(boss) {
  const M = CFG.missile, level = boss.level || 1;
  return M.damage * (M.bossMul ?? 1) * (M.bossScale ? 1 + (level - 1) * CFG.enemy.boss.levelHp : 1);
}

/* Missile lock: the best target in the missile cone that is not already done for. An enemy whose incoming missiles
   will kill it is skipped, so holding F spreads a salvo over several enemies instead of sending three missiles at one
   (missile builds were wasting most of their missiles that way). null if every target is already taken care of. */
export function pickMissileTarget(pos, fwd, enemies, maxRange, cone, missiles = []) {
  const incoming = new Map();
  for (const m of missiles) {
    if (!m.target || !m.target.alive) continue;
    const d = m.target.type === 'boss' ? bossMissileDamage(m.target) : m.dmg;
    incoming.set(m.target, (incoming.get(m.target) || 0) + d);
  }
  return pickTarget(pos, fwd, enemies.filter(e => !((incoming.get(e) || 0) >= e.hp)), maxRange, cone);
}

/* ================= Projectile pools ================= */
export class Weapons {
  constructor(scene) {
    this.scene = scene;
    this.bullets = [];       // player cannon
    this.missiles = [];
    this.enemyShots = [];    // enemy projectiles (in versus: other players' bullets, which only I check against my plane)
    this.pvpMissiles = [];   // versus: other players' missiles (homing on me, or just shown homing on someone else)
    this.missileMul = 1;     // missile damage multiplier for the current wave (set by main.js; bosses ignore it)
    this.bladeMul = 1;       // blade damage multiplier: grows with the wave like enemy hull (set by main.js, planetest.js)
    this.shotsFired = 0;     // accuracy stats (for diagnostics)
    this.shotsHit = 0;
    this.volleys = 0;        // trigger pulls that fired (one per cooldown, however many cannons): trigger time for the aim hint

    this.bulletGeo = new THREE.SphereGeometry(CFG.gun.radius, 6, 4);
    this.bulletMat = new THREE.MeshBasicMaterial({ color: 0xfff08a });
    this.enemyMat = new THREE.MeshBasicMaterial({ color: 0xff6a5a });
    this.missileGeo = new THREE.ConeGeometry(2.6, 12, 6);
    this.missileMat = new THREE.MeshBasicMaterial({ color: 0xe8f4ff });
    this.railGeo = new THREE.BoxGeometry(1.4, 1.4, 46);          // a long bright streak along its flight
    this.railMat = new THREE.MeshBasicMaterial({ color: 0x7ff6ff });
    this.bladeCd = new Map();  // enemy -> seconds until a blade can cut it again
  }

  clear() {
    for (const a of [this.bullets, this.missiles, this.enemyShots, this.pvpMissiles])
      for (const b of a) this.scene.remove(b.mesh);
    this.bullets.length = 0; this.missiles.length = 0; this.enemyShots.length = 0; this.pvpMissiles.length = 0;
    this.shotsFired = 0; this.shotsHit = 0; this.volleys = 0;
    this.bladeCd.clear();
    this.missileMul = 1;                // a new run (or a test flight) starts at wave-1 missile damage
    this.bladeMul = 1;
  }

  /* ---------- Player cannon ---------- */
  fireGun(plane, enemies) {
    this.fireRail(plane);                          // railguns fire with the cannon button, on their own reload
    if (plane.gunCd > 0) return;
    plane.gunCd = CFG.gun.cooldown * (plane.rapidT > 0 ? CFG.power.rapidMul : 1);   // rapid fire power-up

    const fwd = plane.forward();
    const rgt = plane.right();

    // muzzle positions: a hangar-built plane has one muzzle per cannon (plane-local coordinates);
    // without a blueprint (the test path) it falls back to the original single muzzle, 16 ahead of the nose.
    const mounts = plane.P && plane.P.cannonMounts
      ? plane.P.cannonMounts
      : [{ x: 0, y: 0, z: -16 }];
    if (!mounts.length) return;                    // missile-only plane: no cannon
    this.volleys++;

    // twin cannon drop: one shot to each side of every muzzle
    const twin = plane.doubleT > 0;
    const spread = twin ? (mounts.length > 1 ? [-3.5, 3.5] : [-7, 7]) : [0];

    for (const m of mounts) {
      const base = new THREE.Vector3(m.x, m.y, m.z).applyQuaternion(plane.quat).add(plane.pos);
      for (const off of spread) {
        const dir = fwd.clone();
        dir.x += (rand() - 0.5) * CFG.gun.spread;
        dir.y += (rand() - 0.5) * CFG.gun.spread;
        dir.z += (rand() - 0.5) * CFG.gun.spread;
        dir.normalize();

        const p = base.clone().addScaledVector(rgt, off);
        const mesh = new THREE.Mesh(this.bulletGeo, this.bulletMat);
        mesh.position.copy(p);
        this.scene.add(mesh);
        // with several cannons each shot's damage is scaled down sublinearly (see gunDamageMul in spec.js); 1 for a single cannon / the test path
        const dmg = CFG.gun.damage * ((plane.P && plane.P.gunDamageMul) || 1);
        this.bullets.push(plane.pierceT > 0 ? { mesh, pos: p, dir, life: CFG.gun.life, dmg, pierce: 1 } : { mesh, pos: p, dir, life: CFG.gun.life, dmg });   // Piercing power-up
        this.shotsFired++;
      }
    }
    if (this.onFire) this.onFire(plane, mounts);         // the game: sound and muzzle flashes (none in the AI Test)
  }

  /* ---------- Railgun (part, 2026-12-10): one fast, heavy slug per railgun, a long reload, no tracking ---------- */
  fireRail(plane) {
    const mounts = plane.P && plane.P.railMounts;
    if (!mounts || !mounts.length || plane.railCd > 0) return;
    const R = CFG.rail;
    plane.railCd = R.cooldown * (plane.rapidT > 0 ? CFG.power.rapidMul : 1);
    const fwd = plane.forward();
    const dmg = R.damage * (plane.P.railDamageMul || 1);
    for (const m of mounts) {
      const pos = new THREE.Vector3(m.x, m.y, m.z).applyQuaternion(plane.quat).add(plane.pos);
      const b = { mesh: this.railMesh(pos, fwd), pos, dir: fwd.clone(), life: R.life, dmg, rail: true, spd: R.speed };
      if (plane.pierceT > 0) b.pierce = 1;
      this.bullets.push(b);
      // (not counted in shotsFired: accuracy is the cannon's. A railgun's few aimed slugs hit far more often, and the
      // leaderboard holds runs over 50 % accuracy as a modified game: a real Longbow run was held for that, 2026-12-11)
    }
    if (this.onRail) this.onRail(plane, mounts); else if (this.onFire) this.onFire(plane, mounts);
  }
  railMesh(pos, dir) {
    const mesh = new THREE.Mesh(this.railGeo, this.railMat);
    mesh.position.copy(pos);
    if (mesh.quaternion && mesh.quaternion.setFromUnitVectors) mesh.quaternion.setFromUnitVectors(ZAXIS, dir);
    this.scene.add(mesh);
    return mesh;
  }

  /* ---------- Blades (part, reworked 2026-12-10): an enemy that touches a blade's long edge takes a heavy cut ---------- */
  // cut by my blades within the last CFG.blade.cooldown s: flying on into it then costs no ram damage (the blade went
  // through first; "close in and you get hurt" was the first blade's worst problem)
  justCut(e) { return this.bladeCd.has(e); }
  // onCut(enemy, damage, where). Returns how many enemies were cut this frame.
  bladeStrike(plane, enemies, onCut, dt) {
    for (const [e, t] of this.bladeCd) { if (t - dt <= 0 || e.alive === false) this.bladeCd.delete(e); else this.bladeCd.set(e, t - dt); }
    const mounts = plane.P && plane.P.bladeMounts;
    if (!plane.alive || !mounts || !mounts.length) return 0;
    const B = CFG.blade;
    const segs = bladeSegments(plane.P, plane.pos, plane.quat);
    let cuts = 0;
    for (const e of enemies) {
      if (e.alive === false || this.bladeCd.has(e)) continue;   // (co-op guests' copies of the enemies have no alive flag)
      const at = bladeTouch(segs, e.pos, e.radius + B.pad);
      if (!at) continue;
      this.bladeCd.set(e, B.cooldown);
      onCut(e, B.damage * (plane.P.bladeDamageMul || 1) * this.bladeMul, at);
      cuts++;
    }
    return cuts;
  }

  // co-op host: a teammate's bullet, simulated here so hits are decided in one place (pierce: their Piercing power-up;
  // spd: a railgun slug's speed)
  addRemoteBullet(p, d, dmg, pierce = 0, spd = 0) {
    const pos = new THREE.Vector3(p[0], p[1], p[2]);
    const dir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    let mesh;
    if (spd) mesh = this.railMesh(pos, dir);
    else { mesh = new THREE.Mesh(this.bulletGeo, this.bulletMat); mesh.position.copy(pos); this.scene.add(mesh); }
    const b = { mesh, pos, dir, life: spd ? CFG.rail.life : CFG.gun.life, dmg, remote: true };
    if (pierce) b.pierce = pierce;
    if (spd) { b.spd = spd; b.rail = true; }
    this.bullets.push(b);
  }
  // the Wingman power-up's bullet (wingman.js): hits like yours, but never counts in your accuracy
  addAllyBullet(pos, dir, dmg) {
    const mesh = new THREE.Mesh(this.bulletGeo, this.bulletMat);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.bullets.push({ mesh, pos: pos.clone(), dir: dir.clone().normalize(), life: CFG.gun.life, dmg, ally: true });
  }

  // versus: another player's bullet (owner = their peer id); it can only hurt the local plane
  addPvpShot(p, d, dmg, owner, speed = 0) {
    const pos = new THREE.Vector3(p[0], p[1], p[2]);
    const dir = new THREE.Vector3(d[0], d[1], d[2]).normalize();
    let mesh;
    if (speed) mesh = this.railMesh(pos, dir);           // a railgun slug (versus.js sends its speed)
    else { mesh = new THREE.Mesh(this.bulletGeo, this.enemyMat); mesh.position.copy(pos); this.scene.add(mesh); }
    this.enemyShots.push({ mesh, pos, dir, life: speed ? CFG.rail.life : CFG.gun.life, dmg, speed: speed || CFG.gun.speed, owner, rail: !!speed });
  }
  // versus: another player's missile. mine = it is homing on the local plane (only then can it do damage)
  addPvpMissile({ pos, dir, target, dmg, owner, mine, vid = null }) {
    const mesh = new THREE.Mesh(this.missileGeo, this.enemyMat);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.pvpMissiles.push({ mesh, pos: pos.clone(), dir: dir.clone().normalize(), life: CFG.missile.life, dmg, target, owner, mine, vid });
  }

  /* ---------- Player missiles (lock-on) ---------- */
  // free = the second missile of a pair (Missile Pairs power-up): no ammo, no cooldown, launched from the other side
  fireMissile(plane, target, free = false) {
    if (!free) {
      if (plane.missCd > 0 || plane.missiles <= 0) return false;
      // Rapid Missiles (Rapid Fire picked up by a missile plane, see powerups.js) halves the time between missiles.
      // No faster reloading: a rack of 6 to 8 pylons already has more missiles than it can fire.
      plane.missCd = CFG.missile.cooldown * (plane.mRapidT > 0 ? CFG.power.rapidMul : 1);
      plane.missiles--;
    }

    const fwd = plane.forward();
    const p = plane.pos.clone().addScaledVector(fwd, 14);
    if (free && plane.right) p.addScaledVector(plane.right(), 8);
    const mesh = new THREE.Mesh(this.missileGeo, this.missileMat);
    mesh.position.copy(p);
    this.scene.add(mesh);
    this.missiles.push({
      mesh, pos: p, dir: fwd.clone(), life: CFG.missile.life,
      dmg: CFG.missile.damage * this.missileMul, target,
    });
    if (this.onLaunch) this.onLaunch(p, plane);
    return true;
  }

  // Missile Pairs: every other missile launch is a pair (the second one is free). Called right after a launch.
  pairDue(plane) {
    if (!(plane.pairT > 0)) return false;
    plane.pairN = (plane.pairN || 0) + 1;
    return plane.pairN % 2 === 0;
  }

  /* ---------- Enemy projectiles ---------- */
  fireEnemy(pos, dir, speed, dmg) {
    if (this.onEnemyFire) this.onEnemyFire(pos, dir, speed, dmg);   // co-op host: tell the guests
    const mesh = new THREE.Mesh(this.bulletGeo, this.enemyMat);
    mesh.scale.setScalar(1.5);
    mesh.position.copy(pos);
    this.scene.add(mesh);
    this.enemyShots.push({ mesh, pos: pos.clone(), dir: dir.clone().normalize(), life: 4.5, dmg, speed });
  }

  /* ================= Per-frame update ================= */
  update(dt, ctx) {
    const { enemies, plane, onEnemyHit, onPlayerHit } = ctx;

    // --- player cannon ---
    for (let i = this.bullets.length - 1; i >= 0; i--) {
      const b = this.bullets[i];
      b.life -= dt;

      // Magnetism: only corrects direction in a very short window right after firing (disabled while assistTurn is 0).
      // Good aim assist must be invisible. Correcting the whole flight makes bullets curve visibly in midair (obviously fake);
      // limited to the moment they leave the nose, the correction happens close to the player and just looks like good aim.
      // After that bullets always fly straight; the real forgiveness comes from the invisible hitPad.
      const age = CFG.gun.life - b.life;
      if (CFG.gun.assistTurn > 0 && age < CFG.gun.assistWindow) {
        const t = pickTarget(b.pos, b.dir, enemies, CFG.gun.assistRange, CFG.gun.assistCone);
        if (t) {
          _v.copy(t.pos).sub(b.pos).normalize();
          b.dir.lerp(_v, Math.min(1, CFG.gun.assistTurn * dt)).normalize();
        }
      }

      const from = b.rail ? b.pos.clone() : null;       // (railgun: test the whole stretch it flew this frame)
      b.pos.addScaledVector(b.dir, (b.spd || CFG.gun.speed) * dt);
      b.mesh.position.copy(b.pos);

      let dead = b.life <= 0;
      if (!dead) {
        for (const e of enemies) {
          if (!e.alive || (b.passed && b.passed.has(e))) continue;
          const rr = e.radius + CFG.gun.radius + CFG.gun.hitPad;
          if ((from ? segDist2(from, b.pos, e.pos) : _v.copy(e.pos).sub(b.pos).lengthSq()) < rr * rr) {
            onEnemyHit(e, b.dmg, b.pos, b);              // (b: duels tell a railgun slug from a missile)
            if (!b.remote && !b.ally && !b.passed && !b.rail) this.shotsHit++;   // (a piercing bullet counts once; railgun slugs not at all)
            // Piercing: through the first enemy, on to the next one (never the same enemy twice); solid ones (boss, bomber) stop it
            if (b.pierce > 0 && !e.solid) { b.pierce--; (b.passed || (b.passed = new Set())).add(e); continue; }
            if (b.rail && CFG.rail.pierce && !e.solid) { (b.passed || (b.passed = new Set())).add(e); continue; }   // a railgun slug goes on through
            dead = true; break;
          }
        }
      }
      if (!dead && b.pos.y < heightAt(b.pos.x, b.pos.z)) dead = true;
      if (dead) { this.scene.remove(b.mesh); this.bullets.splice(i, 1); }
    }

    // --- missiles ---
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i];
      m.life -= dt;

      if (m.target && m.target.alive) {
        // Lead pursuit: steer for where the target will be, not where it is. Chasing its current position (the old
        // way) made missiles swing in behind a crossing enemy and miss: test/missile_sim.mjs measured 40 to 65 %
        // hits on fighters, about 90 to 100 % now (a jinking ace up close still gets away sometimes).
        const lead = m.target.vel ? interceptPoint(m.pos, CFG.missile.speed, m.target.pos, m.target.vel) : null;
        _v.copy(lead || m.target.pos).sub(m.pos).normalize();
        m.dir.lerp(_v, Math.min(1, CFG.missile.turnRate * dt)).normalize();
      }
      m.pos.addScaledVector(m.dir, CFG.missile.speed * dt);
      m.mesh.position.copy(m.pos);
      // point the missile body along its flight direction
      m.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), m.dir);

      let dead = m.life <= 0;
      if (!dead) {
        for (const e of enemies) {
          if (!e.alive) continue;
          const rr = e.radius + CFG.missile.radius + CFG.missile.hitPad;
          if (_v.copy(e.pos).sub(m.pos).lengthSq() < rr * rr) {
            onEnemyHit(e, e.type === 'boss' ? bossMissileDamage(e) : m.dmg, m.pos);
            dead = true; break;
          }
        }
      }
      if (!dead && m.pos.y < heightAt(m.pos.x, m.pos.z)) dead = true;
      if (dead) { this.scene.remove(m.mesh); this.missiles.splice(i, 1); }
    }

    // --- enemy projectiles ---
    for (let i = this.enemyShots.length - 1; i >= 0; i--) {
      const s = this.enemyShots[i];
      s.life -= dt;
      const from = s.rail ? s.pos.clone() : null;       // (a versus railgun slug: test its whole stretch)
      s.pos.addScaledVector(s.dir, s.speed * dt);
      s.mesh.position.copy(s.pos);

      let dead = s.life <= 0;
      if (!dead && plane.alive) {
        const rr = (plane.P ? plane.P.radius : CFG.plane.radius) + 8;   // bigger planes are easier to hit
        if ((from ? segDist2(from, s.pos, plane.pos) : _v.copy(plane.pos).sub(s.pos).lengthSq()) < rr * rr) {
          onPlayerHit(s.dmg, undefined, s);        // s.owner says which player fired it (versus)
          dead = true;
        }
      }
      if (!dead && s.pos.y < heightAt(s.pos.x, s.pos.z)) dead = true;
      if (dead) { this.scene.remove(s.mesh); this.enemyShots.splice(i, 1); }
    }

    // --- versus: other players' missiles ---
    for (let i = this.pvpMissiles.length - 1; i >= 0; i--) {
      const m = this.pvpMissiles[i];
      m.life -= dt;
      const t = m.target;
      if (t && t.alive) {
        _v.copy(t.pos).sub(m.pos).normalize();
        m.dir.lerp(_v, Math.min(1, CFG.missile.turnRate * CFG.versus.missileTurnMul * dt)).normalize();
      }
      m.pos.addScaledVector(m.dir, CFG.missile.speed * dt);
      m.mesh.position.copy(m.pos);
      m.mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), m.dir);
      let dead = m.life <= 0 || m.pos.y < heightAt(m.pos.x, m.pos.z);
      if (!dead && t && t.alive) {
        const rr = (t.P ? t.P.radius : CFG.plane.radius) + CFG.missile.radius + 4;
        if (t.pos.distanceToSquared(m.pos) < rr * rr) {
          if (m.mine) onPlayerHit(m.dmg, 'MISSILE', m);
          dead = true;
        }
      }
      if (dead) { this.scene.remove(m.mesh); this.pvpMissiles.splice(i, 1); }
    }
  }
}

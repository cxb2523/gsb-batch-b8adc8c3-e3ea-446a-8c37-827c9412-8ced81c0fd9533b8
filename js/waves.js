// js/waves.js: wave progression + drops
// Endless waves: count and hp climb with each wave, and a UFO boss arrives every bossEvery waves.

import * as THREE from 'three';
import { CFG } from './config.js';
import { Enemy } from './enemies.js';
import { heightAt, mapWraps } from './terrain.js';
import { POWERUPS, pickDropType } from './powerups.js';
import { rand } from './rand.js';

/* ================= Drops ================= */

const _toPlane = new THREE.Vector3();

export class Drops {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.nextId = 0;
    this.geo = new THREE.OctahedronGeometry(11);
    this.mats = new Map();                     // one material per power-up type, shared (see enemies.js TEMPLATES)
    this.leaveOut = [];                        // types this game can't use (co-op sets CFG.drop.coopLeaveOut)
  }
  mat(type) {
    if (!this.mats.has(type)) this.mats.set(type, new THREE.MeshBasicMaterial({ color: (POWERUPS[type] || POWERUPS.heal).color }));
    return this.mats.get(type);
  }
  clear() {
    for (const d of this.list) this.scene.remove(d.mesh);
    this.list.length = 0;
  }
  // take drop i out of the world for good: mesh gone, out of the list, never updated again
  removeAt(i) {
    const d = this.list[i];
    if (!d) return null;
    this.scene.remove(d.mesh);
    this.list.splice(i, 1);
    return d;
  }
  // How many drops may hang in the world at once. Without a cap a long run that never picks anything up grew the
  // list (and the per-frame loop) without bound; the oldest drop is recycled instead.
  get maxActive() { return CFG.drop.maxActive || 0; }

  // forceType: always drop that type (the boss half-health supply). always: always drop, random type (bombers).
  // Otherwise: drop with CFG.drop.chance, type picked by CFG.drop.weights.
  spawn(pos, forceType = null, always = false) {
    if (!forceType && !always && rand() > CFG.drop.chance) return null;
    const cap = this.maxActive;
    while (cap > 0 && this.list.length >= cap) this.removeAt(0);   // oldest makes room
    const type = forceType || pickDropType(undefined, this.leaveOut);
    const mesh = new THREE.Mesh(this.geo, this.mat(type));
    mesh.position.copy(pos);
    this.scene.add(mesh);
    const d = { id: ++this.nextId, mesh, pos: pos.clone(), type, life: CFG.drop.life };
    this.list.push(d);
    return d;
  }
  // co-op: remove a drop that a teammate picked up (the host decides; returns its type or null)
  take(id) {
    const i = this.list.findIndex(d => d.id === id);
    if (i < 0) return null;
    const d = this.removeAt(i);
    return d ? d.type : null;
  }

  // returns an array of the types picked up this frame
  update(dt, plane) {
    const got = [];
    const D = CFG.drop;
    const cap = this.maxActive;
    while (cap > 0 && this.list.length > cap) this.removeAt(0);   // (a list built before a cap change)
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i];
      d.life -= dt;

      const ground = heightAt(d.pos.x, d.pos.z);
      const floor = ground + D.hoverAboveGround;
      let pulled = false;

      // magnet: drifts toward the player when close, no precise aiming needed. While it pulls, it is not subject to
      // the fall/hover clamp: that used to pin a drop to `heightAt + hoverAboveGround` every frame, so one below a
      // plane overhead could never be lifted the last stretch up to it (it sat in mid-air until its life ran out).
      if (plane.alive) {
        _toPlane.copy(plane.pos).sub(d.pos);
        const dist = _toPlane.length();
        if (dist < D.magnetRange && dist > 1) {
          const pull = Math.min(dist, D.magnetSpeed * (1 - dist / D.magnetRange) * dt);
          d.pos.addScaledVector(_toPlane, pull / dist);
          pulled = true;
        }
      }

      if (!pulled) {
        // stop falling at a safe flying height, never near the crash line
        if (d.pos.y > floor) d.pos.y = Math.max(floor, d.pos.y - D.fallSpeed * dt);
        else d.pos.y = floor + Math.sin(d.life * 2.2) * 6;   // gentle bobbing while hovering
      }
      const minY = ground + 12;                               // even while pulled, never into the ground (or under water)
      if (d.pos.y < minY) d.pos.y = minY;

      d.mesh.position.copy(d.pos);
      d.mesh.rotation.y += 2.2 * dt;
      d.mesh.rotation.x += 1.1 * dt;

      let dead = d.life <= 0;
      if (!dead && plane.alive) {
        const r = D.pickupRadius;
        if (d.pos.distanceToSquared(plane.pos) < r * r) { got.push(d.type); dead = true; }
      }
      if (dead) this.removeAt(i);
    }
    return got;
  }
}

/* ================= Waves ================= */
// Which enemies make up regular wave w with `total` enemies. Specials replace fighters (so the wave size curve
// is unchanged) and each type ramps in slowly from its `from` wave. There is always at least one fighter;
// if the specials don't fit, drones are trimmed first, then aces, bombers, carriers.
export function composeWave(w, total) {
  const E = CFG.enemy;
  const ramp = (T, every, max) => (w >= T.from ? Math.min(max, 1 + Math.floor((w - T.from) / every)) : 0);
  const n = {
    drone: ramp(E.drone, 2, 4),
    bomber: ramp(E.bomber, 6, 2),
    ace: ramp(E.ace, 4, 3),
    carrier: ramp(E.carrier, 6, 2),
  };
  for (const k of ['drone', 'ace', 'bomber', 'carrier']) {
    while (n[k] > 0 && n.drone + n.bomber + n.ace + n.carrier > total - 1) n[k]--;
  }
  const list = [];
  for (const k of ['carrier', 'bomber', 'ace', 'drone']) for (let i = 0; i < n[k]; i++) list.push(k);
  while (list.length < total) list.push('fighter');
  return list;
}

// the Ace's speed on wave w: CFG.enemy.ace.slowSpeed on its first wave, full speed from fullSpeedWave on
export function aceSpeed(w) {
  const A = CFG.enemy.ace;
  const t = Math.min(1, Math.max(0, (w - A.from) / (A.fullSpeedWave - A.from)));
  return A.slowSpeed + (A.speed - A.slowSpeed) * t;
}

export class Waves {
  constructor(scene) {
    this.scene = scene;
    this.enemies = [];
    this.reset();
  }

  // Co-op: every player the enemies can go after (defaults to just the local plane), and how many there are.
  // Each enemy chases the nearest living one; with n players there are n times the enemies and attackers.
  setTargets(list) { this.targets = list; }
  aliveTargets(plane) {
    const t = (this.targets || [plane]).filter(p => p && p.alive);
    return t.length ? t : [plane];
  }
  nearestTarget(e, plane) {
    let best = null, bd = Infinity;
    for (const p of this.aliveTargets(plane)) { const d = p.pos.distanceToSquared(e.pos); if (d < bd) { bd = d; best = p; } }
    return best || plane;
  }
  get players() { return Math.max(1, this.playerCount || 1); }

  // Tear down every enemy of the last run and forget the wave it was on. The caller also clears weapons/drops; this
  // only owns what lives in `this.enemies`, and it runs on every restart and every return to the hangar.
  // Targets are left alone: they belong to the game (main.js/coop.js) and outlive a single run.
  reset() {
    for (const e of this.enemies) { if (e && e.remove) e.remove(); }
    this.enemies.length = 0;
    this.wave = 0;
    this.breakT = 1.2;      // a little prep time at the start
    this.inWave = false;
    this.bossWave = false;
    this.focusT = 0;        // Focus power-up: the enemies move at CFG.power.focusMul speed while this runs
    this.seen = new Set();  // enemy types already introduced this run
    this.newTypes = [];     // types that appeared for the first time in the current wave
    this.waveAdded = 0;     // enemies that actually made it into the current wave (the HUD counts these)
    this.waveSize = 0;      // what the HUD shows for "enemies in this wave"
  }

  get aliveCount() { return this.enemies.filter(e => e.alive).length; }

  // Hard cap on live enemies (0 or missing in CFG = no cap). A regular wave is already bounded by CFG.wave.maxCount,
  // but co-op spawns one wave per player, and a body that somehow outlives its wave would otherwise stack: this keeps
  // the per-frame work (AI, hit tests, radar, markers) bounded no matter what.
  get maxEnemies() { return CFG.wave.maxAlive > 0 ? CFG.wave.maxAlive * this.players : Infinity; }

  isBossWave(n) { return n % CFG.wave.bossEvery === 0; }

  // an enemy can only join the wave if there is room for it (boss and escorts are forced: a wave must be completable)
  addEnemy(e, forced = false) {
    if (!forced && this.enemies.length >= this.maxEnemies) { e.remove(); return false; }
    this.enemies.push(e);
    return true;
  }

  spawnWave(plane) {
    this.wave++;
    const W = CFG.wave;
    this.bossWave = this.isBossWave(this.wave);
    const hpScale = 1 + (this.wave - 1) * W.hpScale;
    this.waveAdded = 0;

    if (this.bossWave) {
      // the boss appears far ahead of the player
      const fwd = plane.forward();
      const p = plane.pos.clone().addScaledVector(fwd, W.spawnDist);
      p.y = Math.max(heightAt(p.x, p.z) + 300, CFG.enemy.boss.hoverHeight);
      const level = Math.round(this.wave / W.bossEvery);            // 1st, 2nd, 3rd boss...
      this.addEnemy(new Enemy(this.scene, 'boss', p, (1 + (level - 1) * CFG.enemy.boss.levelHp) * this.players, level), true);
      this.waveAdded = 1;
      // boss waves get a few escorts
      const guards = Math.min(4, 1 + Math.floor(this.wave / W.bossEvery));
      for (let i = 0; i < guards; i++) if (this.spawnFighter(plane, hpScale)) this.waveAdded++;
    } else {
      const n = Math.min(W.maxCount, Math.round(W.baseCount + (this.wave - 1) * W.countPerWave));
      // co-op: n players = n copies of the wave, each spawned around a different player
      const ts = this.aliveTargets(plane);
      for (let k = 0; k < this.players; k++) {
        for (const type of composeWave(this.wave, n)) {
          if (this.spawnFighter(ts[k % ts.length], hpScale, type)) this.waveAdded++;
        }
      }
    }
    this.newTypes = [];
    for (const e of this.enemies) {
      if (e.type !== 'fighter' && e.type !== 'boss' && !this.seen.has(e.type)) { this.seen.add(e.type); this.newTypes.push(e.type); }
    }
    this.waveSize = this.waveAdded;   // the HUD's "enemies this wave" is what actually spawned
    this.inWave = true;
  }

  // each frame, the nearest N become attackers and the rest wait. The boss always counts as an attacker.
  maxAttackers() {
    const W = CFG.wave;
    return Math.min(W.maxAttackersCap, W.maxAttackers + Math.floor((this.wave - 1) / W.attackerEveryWaves)) * this.players;
  }

  assignAttackers(plane) {
    const fighters = [];
    for (const e of this.enemies) {
      if (!e.alive) continue;
      if (e.type === 'boss') { e.canAttack = true; continue; }
      e.canAttack = false;
      if (e.attacks) fighters.push(e);     // shield carriers never attack
    }
    if (!fighters.length) return;
    const dist = e => e.pos.distanceToSquared(this.nearestTarget(e, plane).pos);
    fighters.sort((a, b) => dist(a) - dist(b));
    const n = this.maxAttackers();
    for (let i = 0; i < Math.min(n, fighters.length); i++) fighters[i].canAttack = true;
  }

  // every enemy within a live carrier's range is shielded this frame (carriers don't shield each other or the boss)
  assignShields() {
    const carriers = this.enemies.filter(e => e.alive && e.type === 'carrier');
    const r2 = CFG.enemy.carrier.shieldRange ** 2;
    const cpos = carriers.length ? carriers.map(c => c.pos) : null;
    for (const e of this.enemies) {
      e.shielded = !!(cpos && e.alive && e.type !== 'carrier' && e.type !== 'boss' &&
        cpos.some(p => p.distanceToSquared(e.pos) < r2));
    }
  }

  // returns true if the enemy joined the wave (false: the live cap is full)
  spawnFighter(plane, hpScale, type = 'fighter') {
    if (this.enemies.length >= this.maxEnemies) return false;
    const W = CFG.wave;
    const a = rand() * Math.PI * 2;
    const d = W.spawnDist * (0.7 + rand() * 0.6);
    const p = new THREE.Vector3(
      plane.pos.x + Math.cos(a) * d,
      0,
      plane.pos.z + Math.sin(a) * d
    );
    const half = CFG.world.size / 2 - 200;
    if (!mapWraps()) {                                 // (a wrap-around map has no edge)
      p.x = Math.max(-half, Math.min(half, p.x));
      p.z = Math.max(-half, Math.min(half, p.z));
    }
    p.y = Math.max(heightAt(p.x, p.z) + 180, plane.pos.y + (rand() - 0.3) * 200);
    const e = new Enemy(this.scene, type, p, hpScale);
    if (type === 'ace') e.speed = aceSpeed(this.wave);
    e.canAttack = false;                               // slots are handed out by assignAttackers
    return this.addEnemy(e);
  }

  // take one enemy out for good: its meshes leave the scene and it stops being updated
  removeEnemyAt(i) {
    const e = this.enemies[i];
    if (!e) return null;
    e.remove();
    this.enemies.splice(i, 1);
    return e;
  }

  // remove every enemy that is no longer alive (idempotent; callers use it after any phase that can kill)
  sweepDead() {
    for (let i = this.enemies.length - 1; i >= 0; i--) {
      if (!this.enemies[i].alive) this.removeEnemyAt(i);
    }
  }

  // returns 'wave-start' / null, for the HUD message
  update(dt, plane, weapons) {
    let event = null;

    // Sweep first as well as last: an enemy killed after last frame's sweep (ramming happens after waves.update in
    // main.js) is gone before any AI, lock-on, radar or collision work touches it again.
    this.sweepDead();

    // ---- assign attacker slots ----
    // The standard action-game approach: there can be many enemies on the field, but only a few fire at once,
    // the rest circle outside. Otherwise enemy count = bullet multiplier, and linear stacking inevitably drowns the player.
    this.assignAttackers(plane);
    this.assignShields();

    // Focus: the enemies live at half speed (moving, turning, reloading); the wave clock and everything else do not
    const edt = this.focusT > 0 ? dt * CFG.power.focusMul : dt;
    if (this.focusT > 0) this.focusT -= dt;
    for (const e of this.enemies) e.update(edt, this.targets ? this.nearestTarget(e, plane) : plane, weapons, this.enemies);

    // clear out the dead (removed from the list and the scene, so nothing keeps updating them or drawing their markers)
    this.sweepDead();

    if (this.inWave && this.enemies.length === 0) {
      this.inWave = false;
      this.breakT = CFG.wave.breakTime;
    }
    if (!this.inWave) {
      this.breakT -= dt;
      if (this.breakT <= 0) { this.spawnWave(plane); event = 'wave-start'; }
    }
    return event;
  }
}

/**
 * Enemies module (ctx.enemies): object pool, birth, radio impact, motion, per frame of advance for two enemy (Spotter Drone Spotter, Lurcher Drone lurcher).
 *
 * The following values also follow the same values: colour brightness of materials (LOOK), frame length upper limit MAX DT, player speed following PL Account Optional FOLLOW, default feed
 * The starting value of the wreck starts to sink, the radial default is as far as 300 m, the default surface of impact is concrete, id starts from 2. The re-engineering of behavior in 9b-9d,
 * LOOK resets the 9d remodel with a contrast. The radium-scrutinised encirclement ball was pushed from the site (reach.ts).
 *
 * - Shared senses and thoughts at tokens.ts, Spotter Drone at Bolts.ts, searchlights at searchlight.ts,
 *   (a) Participation at the turn.ts;
 * - How each enemy moves itself, how does it hit . .  detain Spotter and . / lurcher.ts (createLurcher)?
 *   A common part for host(weapon/typs.ts)
 */
import { Color, DoubleSide, Group, MeshBasicMaterial, Vector3 } from '../../three/binds';
import type { BufferGeometry, Material } from 'three';
import type { GameContext } from '../../context';
import { createRng, mergeGeometries } from '../../core/prelude';
import { GameEvents } from '../../core/events';
import { runVariations } from '../../core/run-variations';
import { createTelegraphConeMaterial } from '../../materials/telegraph-cone';
import { buildLurcher, buildSpotter } from '../weapon';
import type { EnemyHost, EnemyMaterials, WeaponWorld } from '../weapon/types';
import { createBolts } from './bolts';
import { createLurcher, lurcherStats } from './lurcher';
import { createPerception, type Senser } from './perception';
import { ENEMY_REACH } from './reach';
import { createSearchlight, type PooledLight } from './searchlight';
import { createSpotter, spotterStats } from './spotter';
import { createTokens } from './tokens';
import { HEARING, POOLS } from './tuning';

/** Arguable parameters for each of the two enemies; shared (perceptions, quotas, target pool) at `./ts ' . */
export const enemyTune = {
  spotter: spotterStats,
  lurcher: lurcherStats,
};

type Actor = ReturnType<typeof createSpotter> | ReturnType<typeof createLurcher>;
type EmissiveMaterial = Material & {
  isMeshBasicMaterial?: boolean;
  clone(): Material;
  toneMapped?: boolean;
  color: Color;
};
interface EnemiesCtx {
  params?: { eseed?: string };
  scene: { add(obj: Group): void };
  mats: {
    emissive(color: number, intensity: number): EmissiveMaterial;
    get(name: string, opts?: object): Material;
  };
  player: {
    alive?: boolean;
    pos: Vector3;
    eye?: Vector3;
    crouching?: boolean;
    vel?: { x: number; z: number };
    speed?: number;
    damage(amount: number, from: Vector3): void;
  } | null;
  physics: {
    lineOfSight(from: Vector3, to: Vector3): boolean;
    raycast(
      origin: Vector3,
      dir: Vector3,
      dist: number,
    ): { dist: number; point: Vector3; normal: Vector3; surface?: string } | null;
  };
  events: {
    on(event: string, handler: (payload?: unknown) => void): void;
    emit(event: string, payload?: unknown): void;
  };
  camera?: { position: Vector3 };
  render?: { lightPool?: { acquire?: () => PooledLight | null } };
}
/** Which part of the enemy was hit by a firing line (the nearest one). */
type Hit = { dist: number; point: Vector3; normal: Vector3; enemy: Actor | null; part: string };

/** The maximum length of Plans is (s) and it's Traditional. */
const MAX_DT = 0.05;
/** Player speed follows slow (/s): How fast does Spotter Drone move by player? */
const PLAYER_SPEED_FOLLOW = 6;
/** No random seeds for the enemy. */
const DEFAULT_SEED = 9_001;
/** Several materials shared by the two enemies: lenses (Orange, six times bright), shadows of rotary wings (Dark, semi-transparent), bullets (Orange red, 14 times bright). */
const LOOK = {
  lens: { color: 0xffa040, intensity: 6 },
  disc: { color: 0x0c0d0f, opacity: 0.42 },
  bolt: { color: 0xff6a2a, intensity: 14 },
} as const;

/** The material itself is built if the material given by the material bank is not MeshBasicMaterial. */
const basicOr = (m: EmissiveMaterial | undefined, color: number, intensity: number) =>
  m && m.isMeshBasicMaterial
    ? m
    : new MeshBasicMaterial({ color: new Color(color).multiplyScalar(intensity) });

const createMaterials = (ctx: EnemiesCtx) => {
  const white = ctx.mats.emissive(0xffffff, 1),
    glow =
      white && white.isMeshBasicMaterial
        ? (white.clone() as MeshBasicMaterial)
        : new MeshBasicMaterial();
  glow.color.setRGB(1, 1, 1);
  glow.vertexColors = true;
  glow.needsUpdate = true;
  // Build lenses before extracting shell, metal: the same order as the one in which it was created.
  const lensBase = basicOr(
    ctx.mats.emissive(LOOK.lens.color, LOOK.lens.intensity),
    LOOK.lens.color,
    1,
  );
  return {
    shell: ctx.mats.get('armor_white', { triplanar: true, vertexColors: true }),
    metal: ctx.mats.get('gunmetal', { triplanar: true, vertexColors: true }),
    glow,
    lensBase,
    disc: new MeshBasicMaterial({
      color: LOOK.disc.color,
      transparent: true,
      opacity: LOOK.disc.opacity,
      depthWrite: false,
      side: DoubleSide,
      toneMapped: white?.toneMapped ?? true,
    }),
    cone: createTelegraphConeMaterial({
      color: runVariations.telegraph.coneIdleColor,
      gain: runVariations.telegraph.coneIdleGain,
    }),
  };
};

/** Spatter Drone's bullet: an Impact (repeated with the same object of the event) hit on the wall and on the ground. */
const createEnemyBolts = (ctx: EnemiesCtx) => {
  const impactEvent = {
    point: new Vector3(),
    normal: new Vector3(),
    dist: 0,
    surface: 'concrete',
    enemy: null,
    part: null,
    dir: new Vector3(),
    from: 'enemy',
  };
  return createBolts({
    material: basicOr(
      ctx.mats.emissive(LOOK.bolt.color, LOOK.bolt.intensity),
      LOOK.bolt.color,
      LOOK.bolt.intensity,
    ),
    speed: enemyTune.spotter.boltSpeed,
    damage: enemyTune.spotter.boltDamage,
    player: () => ctx.player,
    raycast: (o, d, n) => ctx.physics.raycast(o, d, n),
    impact: (hit, dir) => {
      impactEvent.point.copy(hit.point);
      impactEvent.normal.copy(hit.normal);
      impactEvent.dist = hit.dist;
      impactEvent.surface = hit.surface ?? 'concrete';
      impactEvent.dir.copy(dir);
      ctx.events.emit(GameEvents.Impact, impactEvent);
    },
  });
};

/** Radials against the enemy: First use the54 BROAD filter, then let each enemy's own  raycast be accurate and close. */
const raycastEnemies = (
  live: readonly Actor[],
  origin: Vector3,
  dir: Vector3,
  maxDist: number,
): Hit | null => {
  let hit: Hit | null = null;
  for (const e of live) {
    if (!e.alive) continue;
    const b = ENEMY_REACH[e.type]!,
      dx = e.pos.x - origin.x,
      dy = e.pos.y + b.lift - origin.y,
      dz = e.pos.z - origin.z,
      along = dx * dir.x + dy * dir.y + dz * dir.z;
    if (along < -b.reach || along > maxDist + b.reach) continue;
    if (dx * dx + dy * dy + dz * dz - along * along > b.reach * b.reach) continue;
    hit ??= {
      dist: Infinity,
      point: new Vector3(),
      normal: new Vector3(),
      enemy: null,
      part: 'body',
    };
    e._raycast(origin, dir, maxDist, hit);
  }
  return hit && hit.enemy ? hit : null;
};

/**
 * Listen: Players shoot (suppressor can hear much less), explodes and nearby enemies look; when they return to the title page, they clear up.
 * Returns the pick per frame (the cooling of the gunshot follows game time).
 */
const listen = (
  ctx: EnemiesCtx,
  alert: (at: Vector3, radius: number) => void,
  clear: () => void,
) => {
  let cooldown = 0;
  ctx.events.on(GameEvents.WeaponFire, (payload) => {
    const fire = payload as
      | { origin?: Vector3; muzzle?: Vector3; suppressed?: boolean }
      | undefined;
    // Not every single shot.
    if (cooldown > 0) return;
    cooldown = HEARING.cooldown;
    const at = fire?.origin ?? fire?.muzzle ?? ctx.player?.pos;
    if (at) alert(at, fire?.suppressed ? HEARING.suppressed : HEARING.gunshot);
  });
  ctx.events.on(GameEvents.Explosion, (payload) => {
    const pos = (payload as { pos?: Vector3 } | undefined)?.pos;
    if (pos) alert(pos, HEARING.explosion);
  });
  ctx.events.on(GameEvents.GameState, (payload) => {
    if ((payload as { state?: string } | undefined)?.state === 'title') clear();
  });
  return (dt: number) => {
    cooldown -= dt;
  };
};

/** Host for each enemy (unemyHost for waterpon/ types.ts): They read and write fields (G is the game's Workingx, t is the total time) and how to call. */
const createHost = (
  world: WeaponWorld,
  rng: ReturnType<typeof createRng>,
  live: Actor[],
  wrecks: Actor[],
  parts: {
    tokens: ReturnType<typeof createTokens>;
    perception: ReturnType<typeof createPerception>;
    bolts: ReturnType<typeof createBolts>;
  },
) => {
  const { tokens, perception, bolts } = parts,
    asSenser = (e: object) => e as Senser;
  const host = {
    G: world,
    rng,
    list: live,
    t: 0,
    playerSpeed: 0,
    // The components of the model are the same attribute layout, and the merger will not fail.
    mergeSimple: (geos: BufferGeometry[]) => mergeGeometries(geos, false) as BufferGeometry,
    requestToken: (e: object) => tokens.request(e as Actor),
    releaseToken: (e: object) => tokens.release(e as Actor),
    think: (e: object, dt: number, reaction: number) => perception.think(asSenser(e), dt, reaction),
    provoke: (e: object) => perception.provoke(asSenser(e)),
    report: (e: object, radius: number, target: Vector3, type: string, again: number) =>
      perception.report(asSenser(e), radius, target, type, host.t, again),
    fireBolt: (origin: Vector3, dir: Vector3) => bolts.fire(origin, dir),
    /** Leave a wreck; too much to sink the earliest. */
    addWreck(e: object) {
      wrecks.push(e as Actor);
      while (wrecks.length > POOLS.wrecks) {
        const oldest = wrecks.shift() as (Actor & { sink: number }) | undefined;
        if (oldest?.active) oldest.sink = 0.001;
      }
    },
    /** Recover the target pool (deposition, crash). */
    retire(e: object) {
      const actor = e as Actor;
      actor._deactivate();
      const i = live.indexOf(actor);
      if (i >= 0) live.splice(i, 1);
      const w = wrecks.indexOf(actor);
      if (w >= 0) wrecks.splice(w, 1);
    },
  } satisfies EnemyHost;
  return host;
};

/** Each frame Comprehensive: the frame lengths, follows the player's speed, renews each enemy upside-down (the one that is recovered will not skip Likewise) and pushes after. */
const stepper =
  (
    ctx: EnemiesCtx,
    host: ReturnType<typeof createHost>,
    live: Actor[],
    after: (dt: number) => void,
  ) =>
  (dt: number) => {
    if (dt <= 0) return;
    dt = Math.min(dt, MAX_DT);
    host.t += dt;
    const p = ctx.player;
    if (p) {
      const speed = p.vel ? Math.hypot(p.vel.x, p.vel.z) : (p.speed ?? 0);
      host.playerSpeed += (speed - host.playerSpeed) * (1 - Math.exp(-PLAYER_SPEED_FOLLOW * dt));
    }
    for (let i = live.length - 1; i >= 0; i -= 1) live[i]?._update(dt);
    after(dt);
  };

/** The target pool of each of the two enemies: a model with one set of bones hanging under the group. */
const createPools = (
  host: ReturnType<typeof createHost>,
  materials: EnemyMaterials,
  group: Group,
) => {
  const spotterModel = buildSpotter(),
    lurcherModel = buildLurcher(),
    spotters = Array.from({ length: POOLS.spotters }, (_, i) =>
      createSpotter(host, spotterModel, materials, i),
    ),
    lurchers = Array.from({ length: POOLS.lurchers }, (_, i) =>
      createLurcher(host, lurcherModel, materials, i),
    );
  for (const e of [...spotters, ...lurchers]) group.add(e.rig.group);
  return {
    spotters,
    lurchers,
    tris: {
      spotter: spotterModel.tris + (spotterModel.extra?.tris ?? 0),
      lurcher: lurcherModel.tris,
    },
  };
};

/** Birth: Take an empty one from the subject pool; Lucer Drone's pool is full and the earliest remains are recovered for reuse. */
const spawner = (
  ctx: EnemiesCtx,
  pools: { spotters: Actor[]; lurchers: Actor[] },
  live: Actor[],
  wrecks: Actor[],
  retire: (e: Actor) => void,
) => {
  let nextId = 1;
  return (type: string, at: Vector3, options: object = {}) => {
    const pool = type === 'spotter' ? pools.spotters : type === 'lurcher' ? pools.lurchers : null;
    if (!pool) return null;
    let e = pool.find((x) => !x.active) ?? null;
    if (!e && type === 'lurcher' && wrecks[0]) {
      e = wrecks[0];
      retire(e);
    }
    if (!e) return null;
    nextId += 1;
    e.id = nextId;
    live.push(e);
    e._activate(at, options);
    ctx.events.emit(GameEvents.EnemySpawn, { enemy: e });
    return e;
  };
};

export const createEnemies = async function createEnemies(raw: GameContext) {
  const ctx = raw as unknown as EnemiesCtx,
    seed = ctx.params?.eseed,
    rng = createRng(seed ? Number(seed) : DEFAULT_SEED),
    live: Actor[] = [],
    wrecks: Actor[] = [],
    group = new Group(),
    materials = createMaterials(ctx),
    living = () => live.reduce((n, e) => n + (e.alive ? 1 : 0), 0);
  group.name = 'enemies';
  ctx.scene.add(group);
  // Quota reading host.t (total time); host set below, slots are not required until each frame advances
  const tokens = createTokens(living, () => host.t),
    perception = createPerception({
      rand: rng,
      player: () => ctx.player,
      lineOfSight: (a, b) => ctx.physics.lineOfSight(a, b),
      list: () => live,
      stopFiring: (e) => tokens.release(e as unknown as Actor),
      alerted: (e, noise) =>
        ctx.events.emit(GameEvents.EnemyAlert, noise ? { enemy: e, noise } : { enemy: e }),
    }),
    bolts = createEnemyBolts(ctx),
    host = createHost(raw as unknown as WeaponWorld, rng, live, wrecks, {
      tokens,
      perception,
      bolts,
    }),
    { spotters, lurchers, tris } = createPools(host, materials, group),
    searchlight = createSearchlight({
      borrow: () => ctx.render?.lightPool?.acquire?.() ?? null,
      camera: () => ctx.camera?.position ?? null,
      list: () => spotters,
      raycast: (o, d, n) => ctx.physics.raycast(o, d, n),
    });
  group.add(bolts.mesh);

  const clear = () => {
    for (const e of [...spotters, ...lurchers]) if (e.active) e._deactivate();
    live.length = 0;
    wrecks.length = 0;
    tokens.clear();
    bolts.clear();
    searchlight.clear();
  };
  const alert = (at: Vector3, radius: number = HEARING.alertRadius) => perception.alert(at, radius),
    hear = listen(ctx, alert, clear),
    update = stepper(ctx, host, live, (dt) => {
      hear(dt);
      bolts.update(dt);
      searchlight.update(dt);
    });

  return {
    list: live,
    TUNE: enemyTune,
    spawn: spawner(ctx, { spotters, lurchers }, live, wrecks, host.retire),
    raycast: (origin: Vector3, dir: Vector3, maxDist = 300) =>
      raycastEnemies(live, origin, dir, maxDist),
    aliveCount: living,
    clear,
    alert,
    update,
    debug: {
      ctx: host,
      spotters,
      lurchers,
      wrecks,
      bolts: bolts.bolts,
      mats: materials,
      tris,
    },
  };
};

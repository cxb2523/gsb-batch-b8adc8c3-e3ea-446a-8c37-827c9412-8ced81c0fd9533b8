/**
 * Special effects modules: Special effects interfaces (ctx.fx) to be used everywhere in the game, effects of hits, steps, landings, and special effects display pages to be developed.
 * The actual effects are under systems/particles/, which is only connected:
 * The parameters of the interface (colour, empty vectors, old class names) are converted to the form required by the particle system and the light source is lent to the particle system.
 */
import { BoxGeometry, Color, Group, Mesh, Vector3 } from '../three/binds';
import type { EngineModule, GameContext } from '../context';
import type { Material, Scene } from 'three';
import { GameEvents } from '../core/events';
import { createParticles, type SmokeOptions } from './particles';
import { DECALS, type DecalKind } from './particles/decals';
import { isEmitterKind, type BorrowedLight, type EmitterHandle } from './particles/emitters';
import { kelvinHex } from './particles/store';
import type { TracerOptions } from './particles/tracers';

type VecLike = { x: number; y: number; z: number };
type RGB = [number, number, number];
type Particles = ReturnType<typeof createParticles>;

interface SmokeOpts {
  size?: number;
  life?: number;
  rise?: number;
  color?: unknown;
  vel?: VecLike | null;
  count?: number;
  alpha?: number;
}
interface DebrisOpts {
  color?: unknown;
  mat?: string | { color?: unknown } | null;
  size?: number;
  speed?: number;
  normal?: VecLike | null;
  count?: number;
  spread?: number;
}
interface FlashOpts {
  scale?: number;
}
interface EmitterOpts {
  ttl?: number;
  scale?: number;
}
/** Render prescriber ' s light source (render/light-pool.ts): flash, borrow a constant.*/
interface LightPool {
  flash(pos: Vector3, color: number, intensity: number, distance: number, duration: number): void;
  acquire?: () => {
    light: {
      color: { set(color: number): void };
      distance: number;
      intensity: number;
      position: { set(x: number, y: number, z: number): void };
    };
    release(): void;
  } | null;
}

export interface FxApi {
  update: (dt: number) => void;
  clear: () => void;
  muzzleFlash: (pos: VecLike, dir: VecLike | null, opts?: FlashOpts) => void;
  tracer: (from: VecLike, to: VecLike, opts?: TracerOptions) => void;
  impact: (
    pos: VecLike,
    normal: VecLike | null,
    surface: string,
    dir: VecLike | null,
    from: unknown,
    part?: string | null,
  ) => void;
  sparks: (pos: VecLike, normal: VecLike | null, count?: number) => void;
  smoke: (pos: VecLike, opts?: SmokeOpts) => void;
  /** The larger the dust (scale, the greater the distance, r, g, b is the colour of the dust); the return of this point is taken from the sun to 1 and 0.2 in the shadows.*/
  dust: (
    pos: VecLike,
    normal: VecLike | null,
    scale?: number,
    r?: number,
    g?: number,
    b?: number,
  ) => 1 | 0.2;
  explosion: (pos: VecLike, size?: number) => void;
  /** Throw a casing at speed from pos vel (m/s).*/
  shell: (pos: VecLike, vel: VecLike) => void;
  splash: (pos: VecLike, scale?: number) => void;
  addEmitter: (pos: VecLike, kind?: string, opts?: EmitterOpts) => EmitterHandle;
  debris: (pos: VecLike, opts?: DebrisOpts) => void;
  decal: (pos: VecLike, normal: VecLike | null, kind?: string, size?: number | null) => void;
  wind: Vector3;
  root: Group;
  stats: () => Record<string, number>;
}

/**
 * Wind: Sea inquires at +x (world/sea.ts) during the day, vertically from sea to land on the shore. Seawinds average 2 239 m/s, take 2.5.
 * Smoke, dust, water and steam follow it.
 */
const WIND = new Vector3(-2.5, 0, 0);
/** Lights of fire from the enemy: the colour of the middle fire (about 1900 K) in bold, a frame or two (as long as the middle fire) and a light of up to four or five metres.*/
const MUZZLE_LIGHT = { kelvin: 1_900, intensity: 10, distance: 5, duration: 2 / 60 } as const;
/**
 * fx.debris default value: spare parts, shell fragments, several centimetres large, falling a few metres per second; not falling five blocks in number; maximum 32 pieces at a time
 * (Scattered pieces total only $200). The size and speed given are typical values, and the pieces are taken expel-and-debris from it.
 */
const DEBRIS = { size: 0.04, speed: 6, count: 5, max: 32 } as const;
const DEBRIS_SPREAD = 1.5;
/** fx.spanks do not utilized a number of hours: one bullet hits the steel with a dozen.*/
const SPARKS = 10;
/**
 * Foot step into water accumulation: the height of water splashes and the speed of foot drops are proportional; foot landings are about 1.5 times faster than walking and water is about double.
 */
const STEP_SPLASH = { walk: 0.3, sprint: 0.65 } as const;
/**
 * Down to the ground: around 6.5 m/s (gravity 21 m/s2, 1 m high, systems/input.ts) jump in the game, 30% faster (from around 1.7 m)
 * High ground) is used to raise dust on the dry land; the size of the dust rises at a rate exceeding the rate until LANDING DUST MAX.
 */
const HARD_LANDING = 1.3 * Math.sqrt(2 * 21 * 1);
const LANDING_DUST_MAX = 1.2;
/**
 * Water accumulation: Only on the ground (and on a player.ts test the water 21, which accumulates at the same height), on the upper/58 (the Various Lines and the Straight Cartridges are within 45°).
 */
const PUDDLE_Y = 0.05;
const FACING_UP = Math.SQRT1_2;
const UP: VecLike = { x: 0, y: 1, z: 0 };
const ORIGIN: VecLike = { x: 0, y: 0, z: 0 };

const recordOf = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === 'object' ? (value as Record<string, unknown>) : null;
/** There are three digits of x, y, z in the right vector.*/
const vecOf = (value: unknown): VecLike | null => {
  const r = recordOf(value),
    x = r?.['x'],
    y = r?.['y'],
    z = r?.['z'];
  return typeof x === 'number' && typeof y === 'number' && typeof z === 'number'
    ? { x, y, z }
    : null;
};
/** Unit vector: v takes fallback when empty or too short.*/
const unitOf = (out: Vector3, v: VecLike | null, fallback: VecLike) => {
  out.set(v?.x ?? fallback.x, v?.y ?? fallback.y, v?.z ?? fallback.z);
  if (out.lengthSq() < 1e-9) out.set(fallback.x, fallback.y, fallback.z);
  return out.normalize();
};
const scratchColor = new Color();
/** GPA (0xRRGGBB, '#rrggbb', [r, g, b], three 's Color or  Worldwide)*/
const rgbOf = (value: unknown): RGB | null => {
  if (typeof value === 'number' || typeof value === 'string') {
    scratchColor.set(value);
    return [scratchColor.r, scratchColor.g, scratchColor.b];
  }
  const list = Array.isArray(value) ? value : null,
    rec = list ? null : recordOf(value),
    [r, g, b] = list ? [list[0], list[1], list[2]] : [rec?.['r'], rec?.['g'], rec?.['b']];
  return typeof r === 'number' && typeof g === 'number' && typeof b === 'number' ? [r, g, b] : null;
};
const lightPoolOf = (render: EngineModule | undefined): LightPool | null => {
  const pool = render?.['lightPool'];
  return pool && typeof pool === 'object' && typeof (pool as LightPool).flash === 'function'
    ? (pool as LightPool)
    : null;
};
/** fx.smoke options are converted to particle systems: conducts only given (no default value for the particle-by-particle Ordinance).*/
const smokeOptionsOf = (opts: SmokeOpts): SmokeOptions => {
  const o: SmokeOptions = {},
    rgb = rgbOf(opts.color);
  if (opts.size) o.size = opts.size;
  if (opts.life) o.life = opts.life;
  if (opts.rise !== undefined) o.rise = opts.rise;
  if (rgb) o.rgb = rgb;
  if (opts.vel) o.vel = opts.vel;
  if (opts.count) o.count = opts.count;
  if (opts.alpha) o.alpha = opts.alpha;
  return o;
};

/** The effects of these incidents of hit, foot and landing.*/
const wireEvents = (ctx: GameContext, particles: Particles, impact: FxApi['impact']) => {
  const events = ctx.events;
  if (!events) return;
  // Water: Is that the one below the foot?
  const puddleAt = (p: VecLike) => {
    const isPuddle = recordOf(ctx.ground)?.['isPuddle'];
    return (
      p.y < PUDDLE_Y &&
      typeof isPuddle === 'function' &&
      isPuddle.call(ctx.ground, p.x, p.z) === true
    );
  };
  events.on(GameEvents.Impact, (payload) => {
    const e = recordOf(payload),
      point = vecOf(e?.['point']);
    if (!e || !point) return;
    const normal = vecOf(e['normal']),
      surface = typeof e['surface'] === 'string' ? e['surface'] : '',
      puddle = !e['enemy'] && (normal?.y ?? 1) > FACING_UP && puddleAt(point);
    impact(
      point,
      normal,
      puddle ? 'water' : surface,
      vecOf(e['dir']),
      e['enemy'],
      typeof e['part'] === 'string' ? e['part'] : null,
    );
  });
  const feet = (e: Record<string, unknown> | null) =>
    vecOf(e?.['pos']) ?? vecOf(recordOf(ctx.player)?.['pos']);
  // Footsteps: Splashing water in water, on the ground
  events.on(GameEvents.PlayerStep, (payload) => {
    const e = recordOf(payload),
      pos = feet(e);
    if (!pos || !(e?.['surface'] === 'water' || puddleAt(pos))) return;
    particles.splash(pos, e?.['sprint'] ? STEP_SPLASH.sprint : STEP_SPLASH.walk);
  });
  // Landing: Splashing in water; a circle of dust on dry land at the rate of landing
  events.on(GameEvents.PlayerLand, (payload) => {
    const e = recordOf(payload),
      pos = feet(e),
      speed = Number(e?.['speed']) || 0;
    if (!pos) return;
    if (e?.['surface'] === 'water' || puddleAt(pos))
      particles.splash(pos, Math.min(1.2, 0.3 + 0.1 * speed));
    else if (speed >= HARD_LANDING)
      particles.dust(pos, UP, Math.min(LANDING_DUST_MAX, 0.4 + (speed - HARD_LANDING) / 4));
  });
};

async function createFx(ctx: GameContext): Promise<FxApi> {
  const scene = (ctx.scene ?? recordOf(ctx.render)?.['scene']) as Scene | undefined;
  if (!scene) throw new TypeError('[fx] needs a scene');
  const at = new Vector3(),
    n = new Vector3(),
    d = new Vector3(),
    muzzleHex = kelvinHex(MUZZLE_LIGHT.kelvin),
    flash = (p: VecLike, color: number, intensity: number, distance: number, duration: number) =>
      lightPoolOf(ctx.render)?.flash(at.set(p.x, p.y, p.z), color, intensity, distance, duration),
    borrow = (): BorrowedLight | null => {
      const held = lightPoolOf(ctx.render)?.acquire?.() ?? null;
      return held
        ? {
            set(color, intensity, distance, p) {
              held.light.color.set(color);
              held.light.intensity = intensity;
              held.light.distance = distance;
              held.light.position.set(p.x, p.y, p.z);
            },
            release: () => held.release(),
          }
        : null;
    },
    particles = createParticles({
      physics: ctx.physics,
      wind: WIND,
      // Casing uses the same brass as the copper in the scene; casing builds one when there is no material bank (testing, presentation page)
      shellMaterial: ctx.mats?.get('brass') ?? null,
      onShellBounce: (pos, surface) => ctx.events?.emit(GameEvents.ShellBounce, { pos, surface }),
      camera: () => ctx.camera?.position ?? null,
      flash,
      light: borrow,
    }),
    root = new Group();
  root.name = 'fx';
  root.add(particles.root);
  scene.add(root);

  const impact: FxApi['impact'] = (pos, normal, surface, dir, from, part = null) => {
    const nn = unitOf(n, normal, UP),
      // If you don't give the bullet, you'll hit it right in the direction.
      dd = unitOf(d, dir, { x: -nn.x, y: -nn.y, z: -nn.z });
    particles.impact(pos, nn, surface, dd, from ? (part === 'weak' ? 'weak' : 'body') : null);
  };
  wireEvents(ctx, particles, impact);

  return {
    update: (dt) => particles.update(dt > 0 ? dt : 0, ctx.camera?.position ?? ORIGIN),
    clear: () => particles.clear(),
    muzzleFlash(pos, dir, opts = {}) {
      const scale = opts.scale || 1,
        dd = unitOf(d, dir, { x: 0, y: 0, z: -1 });
      particles.muzzle(pos, dd, scale);
      flash(
        {
          x: pos.x + dd.x * 0.2 * scale,
          y: pos.y + dd.y * 0.2 * scale,
          z: pos.z + dd.z * 0.2 * scale,
        },
        muzzleHex,
        MUZZLE_LIGHT.intensity * scale,
        MUZZLE_LIGHT.distance * scale,
        MUZZLE_LIGHT.duration,
      );
    },
    tracer: (from, to, opts) => particles.tracer(from, to, opts),
    impact,
    sparks: (pos, normal, count = SPARKS) => particles.sparks(pos, unitOf(n, normal, UP), count),
    smoke: (pos, opts = {}) => particles.smoke(pos, smokeOptionsOf(opts)),
    dust(pos, normal, scale = 1, r, g, b) {
      const rgb: RGB | undefined =
        r !== undefined && g !== undefined && b !== undefined ? [r, g, b] : undefined;
      return particles.dust(pos, unitOf(n, normal, UP), scale, rgb) ? 1 : 0.2;
    },
    explosion(pos, size = 1) {
      particles.explosion(pos, size);
      ctx.events?.emit(GameEvents.Explosion, { pos: new Vector3(pos.x, pos.y, pos.z), size });
    },
    shell: (pos, vel) => particles.shell(pos, vel),
    splash: (pos, scale = 1) => particles.splash(pos, scale),
    addEmitter: (pos, kind = 'steam', opts = {}) =>
      particles.emitter(
        pos,
        isEmitterKind(kind) ? kind : 'steam',
        opts.ttl ?? Infinity,
        opts.scale ?? 1,
      ),
    debris(pos, opts = {}) {
      const size = opts.size || DEBRIS.size,
        speed = opts.speed || DEBRIS.speed,
        mat = typeof opts.mat === 'string' ? ctx.mats?.get(opts.mat) : opts.mat;
      particles.debris('concrete', pos, unitOf(n, opts.normal ?? null, UP), {
        count: Math.min(opts.count || DEBRIS.count, DEBRIS.max),
        speed: [speed / DEBRIS_SPREAD, speed * DEBRIS_SPREAD],
        half: Math.min(Math.PI / 2, 0.8 * (opts.spread || 1)),
        rgb: rgbOf(opts.color) ?? rgbOf(recordOf(mat)?.['color']),
        size: [size / DEBRIS_SPREAD, size * DEBRIS_SPREAD],
      });
    },
    decal(pos, normal, kind = 'bullet_concrete', size = null) {
      // Old type; unknown concrete bullet holes
      const k: DecalKind = Object.hasOwn(DECALS, kind) ? (kind as DecalKind) : 'bullet_concrete';
      particles.decal(pos, unitOf(n, normal, UP), k, { size });
    },
    wind: WIND,
    root,
    stats: () => ({
      ...particles.stats(),
      // Smoke, luminescence, casing/45, bullet holes.
      drawCalls: 6,
    }),
  };
}

/**
 * The wall of the display/78. The target wall is Reconstruction of the z/3/x line, with the shooter and the camera over there.
 * (The display page does START with no card lights or sky, and all display pages are now dark and do not see the face of the sun: the problem of rendering the environment is not here.
 */
const TARGETS = [
  { mat: 'concrete', surface: 'concrete', z: 4.8 },
  { mat: 'paint_blue', surface: 'metal', z: 2.4 },
  { mat: 'steel_dark', surface: 'hull', z: 0 },
  { mat: 'wood_pallet', surface: 'wood', z: -2.4 },
  { mat: 'glass', surface: 'glass', z: -4.8 },
] as const;
/** Presentation page: Several rounds per second (one shot), one tracer per second, several seconds apart, explosion range.*/
const SHOW = { shotsPerSecond: 4, tracerEvery: 3, boomEvery: 5, boomSize: [0.6, 1.8] } as const;

/** A wall (wall and physical box) with a display page.*/
const buildTargets = (ctx: GameContext, mats: { get(name: string): unknown }, scene: Scene) => {
  const stage = new Group(),
    physics = ctx.physics as
      | { addBox?: (a: number[], b: number[], o: object) => void; build?: () => void }
      | undefined;
  stage.name = 'fx-showcase';
  for (const t of TARGETS) {
    const wall = new Mesh(new BoxGeometry(0.2, 2.4, 2), mats.get(t.mat) as Material);
    wall.position.set(0, 1.2, t.z);
    wall.castShadow = wall.receiveShadow = true;
    stage.add(wall);
    physics?.addBox?.([-0.1, 0, t.z - 1], [0.1, 2.4, t.z + 1], { surface: t.surface });
  }
  scene.add(stage);
  physics?.build?.();
};

/**
 * Special effects display page (?s Representation = fx Experienced): the target wall of a row of five materials is hit in turn (with tracer, bullet, casing) and exploded 2200 hours later.
 * A continuous line of fireworks in the back. & fxhow=impact | exception.
 * Windows.   setShot ({fxage, fxsize}): clear up, blow up (fxsize default 1), push fxage seconds and fix it.
 * It's for co-location.
 */
const showcaseFx = function showcaseFx(ctx: GameContext) {
  const fx = ctx.fx as FxApi | undefined,
    mats = ctx.mats,
    scene = ctx.scene;
  if (!fx || !mats || !scene) throw new TypeError('[fx] showcase needs fx, mats and scene');
  buildTargets(ctx, mats, scene);
  const mode = String(recordOf(ctx.params)?.['fxshow'] || 'all'),
    rand = Math.random,
    shooter = new Vector3(-9, 1.5, 0),
    hit = new Vector3(),
    boomAt = new Vector3(-4, 0.3, 0),
    // fx/53/7e does nothing in the game cycle after setting; display pages advance themselves with advance
    advance = fx.update;
  let frozen = false;
  fx.update = (dt) => {
    if (!frozen) advance(dt);
  };
  const lightShow = () => {
    if (mode !== 'explosion')
      (['steam', 'smolder', 'embers', 'fire', 'drip'] as const).forEach((kind, k) =>
        fx.addEmitter({ x: -2, y: kind === 'drip' ? 3 : 0.02, z: 7 - 3.5 * k }, kind),
      );
  };
  lightShow();

  let shotTimer = 0,
    shots = 0,
    boomTimer = mode === 'explosion' ? 1 : SHOW.boomEvery;
  const shoot = () => {
    const t = TARGETS[Math.floor(rand() * TARGETS.length)]!;
    hit.set(-0.1, 0.3 + rand() * 1.8, t.z + (rand() - 0.5) * 1.6);
    const dir = hit.clone().sub(shooter).normalize();
    fx.muzzleFlash(shooter, dir, { scale: 0.9 });
    fx.tracer(shooter, hit, { tracer: shots++ % SHOW.tracerEvery === 0 });
    fx.shell(
      { x: shooter.x, y: shooter.y - 0.05, z: shooter.z + 0.1 },
      { x: rand() - 0.5, y: 1.5 + rand(), z: 2 + rand() },
    );
    ctx.events?.emit(GameEvents.Impact, {
      point: hit.clone(),
      normal: new Vector3(-1, 0, 0),
      surface: t.surface,
      dir,
      enemy: null,
    });
  };
  const prevShot = window.__setShot;
  window.__setShot = (shot): void => {
    if (shot && shot['fxage'] !== undefined) {
      frozen = false;
      fx.clear();
      lightShow();
      fx.explosion(boomAt, Number(shot['fxsize'] ?? 1));
      // Follow 120 Hz steps to the point of time.
      const age = Number(shot['fxage']),
        steps = Math.round(age * 120);
      for (let k = 0; k < steps; k += 1) advance(1 / 120);
      frozen = true;
    }
    prevShot?.(shot);
  };
  return {
    cam: mode === 'explosion' ? [-14, 2.2, 0] : [-9.5, 1.8, 0],
    target: mode === 'explosion' ? [-4, 1.8, 0] : [0, 1.1, 0],
    update(dt: number): void {
      if (frozen) return;
      if (mode !== 'explosion' && (shotTimer -= dt) <= 0) {
        shotTimer += 1 / SHOW.shotsPerSecond;
        shoot();
      }
      if (mode !== 'impact' && (boomTimer -= dt) <= 0) {
        boomTimer += SHOW.boomEvery;
        fx.explosion(boomAt, SHOW.boomSize[0] + rand() * (SHOW.boomSize[1] - SHOW.boomSize[0]));
      }
    },
  };
};

const fxModule = {};

export { createFx, showcaseFx, fxModule };

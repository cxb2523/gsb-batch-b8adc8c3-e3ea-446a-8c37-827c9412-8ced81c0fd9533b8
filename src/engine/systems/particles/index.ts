/**
 * Particle systems: two layers (lighted dust droplets, glowing sparks), four most common special effects (smoke, dust, sparks, water), weapon effects
 * Mozzle.ts, casing shells.ts, impact points (impacts.ts: bullet holes)
 * Fragments debris.ts, explosions (explosions.ts) and ongoing fireworks (emitters.ts).
 * The special effects interface of the systems/fx.ts is transferred here.
 * The value is based on the real thing, and the notes to each formulation contain the basis.
 */
import { Group, Vector3 } from '../../three/binds';
import { createRng, sunConfig } from '../../core/prelude';
import { Frame, makeParticleAtlas } from './atlas';
import { createDebris, type DebrisBurst, type DebrisKind } from './debris';
import { createDecals, type DecalKind, type DecalOptions } from './decals';
import { createEmitters, type BorrowedLight, type EmitterKind } from './emitters';
import { createExplosions } from './explosions';
import { createImpacts } from './impacts';
import { createLayer } from './layer';
import { createMuzzle } from './muzzle';
import { createShells, type ShellDeps } from './shells';
import {
  Floor,
  G,
  Kind,
  Mode,
  ParticleStore,
  RADIANCE,
  Ramp,
  VISIBLE_K,
  emberColor,
} from './store';
import { createTracers, type TracerOptions } from './tracers';
import { between as betweenOf, coneDir } from './sample';

type Vec = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];
interface Physics {
  raycast?: (
    origin: Vector3,
    dir: Vector3,
    dist: number,
  ) => { point: { y: number }; surface?: string } | null;
}
export interface SmokeOptions {
  size?: number;
  life?: number;
  /** Upward acceleration (m/s2), negative sinking.*/
  rise?: number;
  rgb?: RGB;
  vel?: Vec | null;
  count?: number;
  /** How thick the smoke is on average (0–1).*/
  alpha?: number;
  /** Air resistance (/s, speed slow to wind); no 1 (smoke to wind around a second).*/
  drag?: number;
  /** The index of de minimisity ( Proportion reduced by this sub-point of the radius); not 1 It's a lot of smoke. It's a lot smaller.*/
  thin?: number;
}

/** How many particles can be placed on each of the two layers: dozens of impact points at the same time, and one or two clusters of explosive smoke.*/
const SMOKE_CAP = 1_600;
const GLOW_CAP = 1_000;
/** Camera exposure time (s): Long sparks, drops of water, by which the length of the drag is measured (world/rain.ts, like rain).*/
const SHUTTER = 1 / 30;
/** Pyrotechnics: Steel crumbs have just come out about 1,700-2,100 K (heads, grinding steel), cold to 900 K and the red light below is too weak to see.*/
const SPARK_K = [1_700, 2_100] as const;
/**
 * Pyrotechnic cooling time constant (s): 0.5-1 mm steel crumbs, 1,800 K above and below, mainly by radiation dispersion (heat exchange factor 4 ε T3 ≈ 1,000 W/m2K),
 * τ = ρ c d / (6 h) ≈ 0.3–0.7 s。
 */
const SPARK_COOL = [0.3, 0.7] as const;
/**
 * The initial concentration of a smoke is higher than its average: the radius is √t long, the concentration drops by 1 / radius, with an average of about 0.45 over the entire lifetime.
 * So at first, it was 2.2 times the average concentration.
 */
const PUFF_PEAK = 2.2;

export const createParticles = (opts: {
  physics: Physics | undefined;
  wind: Vector3;
  /** Casing on the ground.*/
  onShellBounce?: ShellDeps['onBounce'];
  shellMaterial?: ShellDeps['material'];
  /** Camera position (lower impact from far away, full of bullet holes).*/
  camera?: () => Vec | null;
  /** A flash of light (fired, arc, explosion on metal).*/
  flash?: (pos: Vec, color: number, intensity: number, distance: number, duration: number) => void;
  /** Take a bright light source (fire); no empty return.*/
  light?: () => BorrowedLight | null;
}) => {
  const rand = createRng(8_117),
    // The system's random number-taking range ( 0.05%)
    between = (a: number, b: number) => betweenOf(rand, a, b),
    smoke = new ParticleStore(SMOKE_CAP),
    glow = new ParticleStore(GLOW_CAP),
    atlas = makeParticleAtlas(),
    smokeLayer = createLayer('smoke', smoke, atlas),
    glowLayer = createLayer('glow', glow, atlas),
    root = new Group(),
    probe = new Vector3(),
    down = new Vector3(0, -1, 0),
    dir = new Vector3();
  root.name = 'particles';
  /** Radioactivity of Discrimination in the Physical World (casing, ground below the foot of the shredding).*/
  const raycast = (o: Vector3, d: Vector3, n: number) => opts.physics?.raycast?.(o, d, n) ?? null;
  root.add(smokeLayer.mesh, glowLayer.mesh);
  let time = 0;

  /** p 5.1 below 3 m; low if not.*/
  const floorBelow = (p: Vec) => {
    probe.set(p.x, p.y + 0.1, p.z);
    try {
      return opts.physics?.raycast?.(probe, down, 3)?.point.y ?? -1e4;
    } catch {
      return -1e4;
    }
  };
  /** P (8 cm along n to avoid hitting its paste) can it be photographed by the sun.*/
  const sunVisible = (p: Vec, n: Vec) => {
    probe.set(p.x + n.x * 0.08, p.y + n.y * 0.08 + 0.05, p.z + n.z * 0.08);
    try {
      return !opts.physics?.raycast?.(probe, sunConfig.dir, 80);
    } catch {
      return true;
    }
  };
  /** The cone around axis (in a vector), half-opposite halfAngle evens one direction (in dir).*/
  const cone = (axis: Vec, halfAngle: number) => coneDir(axis, halfAngle, rand, dir);

  /** Smoke: A few rolls of smoke that float upwards, follows the wind, turns around and fades. The radius is about 0.35 times the size up to 1.6 times.*/
  const smokePuffs = (pos: Vec, o: SmokeOptions = {}, floorY = floorBelow(pos)) => {
    // Non-required smoke with a barbed-up smoke: radius from about 0.3 m to 1.3 m, spread out in three seconds, slowly up,
    // It's warm gray.
    const size = o.size ?? 0.8,
      life = o.life ?? 3,
      rgb = o.rgb ?? ([0.38, 0.37, 0.35] as const),
      f = smoke.f;
    for (let n = 0; n < (o.count ?? 2); n += 1) {
      const i = smoke.spawn(
        pos.x + between(-0.15, 0.15) * size,
        pos.y + between(-0.1, 0.15) * size,
        pos.z + between(-0.15, 0.15) * size,
        life * between(0.8, 1.2),
        0.35 * size,
      );
      f.vx[i] = o.vel?.x ?? 0;
      f.vy[i] = o.vel?.y ?? 0;
      f.vz[i] = o.vel?.z ?? 0;
      f.size1[i] = 1.6 * size * between(0.85, 1.15);
      // Declining index 1: A smoke is not even, rolls to Foreign Minister. The smoke spreads much slower than the flat ball.
      f.thin[i] = o.thin ?? 1;
      [f.r[i], f.g[i], f.b[i]] = rgb;
      f.a[i] = Math.min(1, (o.alpha ?? 0.35) * PUFF_PEAK);
      f.fall[i] = -(o.rise ?? 0.5);
      f.drag[i] = o.drag ?? 1;
      f.swirl[i] = 0.6;
      f.rot[i] = rand() * 2 * Math.PI;
      // A half-metre round of smoke for about a dozen seconds.
      f.spin[i] = between(-0.4, 0.4);
      f.floorY[i] = floorY;
      smoke.u.frame[i] = Frame.Smoke + Math.floor(rand() * Frame.SmokeVariants);
    }
  };

  /**
   * Dust: Crush a thin sand (approximately 0.1 mm) from a cone along the line of law on the ground. According to Stokes' lawICAL, this size of grain is about 0.08 s
   * (Retrenchment 12/s), closing speed g / 12 ≈ 0.8 m/s: Decades of falling centimetres will stop, sink and fall; one or two more pieces of slowly scattered dust.
   * The size of the scale is larger and farther away; rgb is the ash colour. Return this without the sun.
   */
  const dust = (pos: Vec, normal: Vec, scale = 1, rgb: RGB = [0.4, 0.39, 0.37]) => {
    const floorY = floorBelow(pos),
      f = smoke.f,
      grains = Math.round(6 + 6 * scale);
    for (let n = 0; n < grains; n += 1) {
      const d = cone(normal, 0.9),
        speed = between(3, 8) * scale,
        tint = between(0.92, 1.08),
        i = smoke.spawn(
          pos.x + d.x * 0.01,
          pos.y + d.y * 0.01,
          pos.z + d.z * 0.01,
          between(0.6, 1.3),
          0.06 * scale,
        );
      f.vx[i] = d.x * speed;
      f.vy[i] = d.y * speed;
      f.vz[i] = d.z * speed;
      f.size1[i] = between(0.25, 0.4) * scale;
      f.thin[i] = 1;
      f.r[i] = rgb[0] * tint;
      f.g[i] = rgb[1] * tint;
      f.b[i] = rgb[2] * tint;
      f.a[i] = 0.85;
      f.drag[i] = 12;
      f.fall[i] = G;
      f.rot[i] = rand() * 2 * Math.PI;
      f.floorY[i] = floorY;
      smoke.u.floor[i] = Floor.Rest;
      smoke.u.frame[i] = Frame.Grit;
    }
    smokePuffs(
      pos,
      { size: 0.7 * scale, life: 3, rise: 0.1, rgb, count: 1 + Math.round(scale), alpha: 0.3 },
      floorY,
    );
    return sunVisible(pos, normal);
  };

  /**
   * Sparks: steel scrapes 275 degrees from the cone along the line of 60° of impact point at speeds ranging from 6 to 30 m/s by logarithm (mostly slow, few fast);
   * Gravity, impact (restoration stood at 0.35, co More of cologne); colour and brightness drop with temperature in bold (Newton cooling, see SPARK COOL),
   * Life expectancy is up to 900 K. Another frame salutes the impact point (white light about 3,000 K).
   */
  const sparks = (pos: Vec, normal: Vec, count = 12) => {
    const floorY = floorBelow(pos),
      f = glow.f;
    for (let n = 0; n < count; n += 1) {
      const d = cone(normal, 1.05),
        speed = 6 * 5 ** rand(),
        t0 = between(SPARK_K[0], SPARK_K[1]),
        cool = between(SPARK_COOL[0], SPARK_COOL[1]),
        life = cool * Math.log((t0 - 300) / (VISIBLE_K - 300)),
        i = glow.spawn(pos.x, pos.y, pos.z, life, between(0.008, 0.015));
      f.vx[i] = d.x * speed;
      f.vy[i] = d.y * speed;
      f.vz[i] = d.z * speed;
      f.r[i] = f.g[i] = f.b[i] = RADIANCE;
      f.fall[i] = G;
      f.drag[i] = 0.4;
      f.temp0[i] = t0;
      f.cool[i] = cool;
      f.blur[i] = SHUTTER;
      f.floorY[i] = floorY;
      f.bounce[i] = 0.35;
      glow.u.mode[i] = Mode.Streak;
      glow.u.floor[i] = Floor.Bounce;
      glow.u.ramp[i] = Ramp.Ember;
      glow.u.frame[i] = Frame.Glow;
    }
    const flash = glow.spawn(pos.x, pos.y, pos.z, 1 / 60, 0.12),
      [r, g, b] = emberColor(3_000, 3_000);
    f.r[flash] = r * 8;
    f.g[flash] = g * 8;
    f.b[flash] = b * 8;
    glow.u.frame[flash] = Frame.Glow;
  };

  /** A bead: Fly out of the pos along d and fall back to the surface.ees*/
  const drop = (pos: Vec, d: Vec, speed: number, size: number) => {
    const f = smoke.f,
      i = smoke.spawn(pos.x, pos.y + 0.02, pos.z, 2, size);
    f.vx[i] = d.x * speed;
    f.vy[i] = d.y * speed;
    f.vz[i] = d.z * speed;
    f.r[i] = 0.75;
    f.g[i] = 0.8;
    f.b[i] = 0.82;
    f.a[i] = 0.9;
    f.fall[i] = G;
    f.drag[i] = 0.2;
    f.blur[i] = SHUTTER;
    f.floorY[i] = pos.y;
    smoke.u.mode[i] = Mode.Streak;
    smoke.u.floor[i] = Floor.Die;
    smoke.u.kind[i] = Kind.Liquid;
    smoke.u.frame[i] = Frame.Drop;
  };

  /** ( Pluricentimetre wave repatriated far from the rain point)*/
  const ripple = (pos: Vec, scale: number) => {
    const f = smoke.f,
      i = smoke.spawn(pos.x, pos.y + 0.004, pos.z, 0.9, 0.06 * scale);
    f.size1[i] = 0.6 * scale;
    f.r[i] = 0.9;
    f.g[i] = 0.92;
    f.b[i] = 0.95;
    f.a[i] = 0.8;
    f.rot[i] = rand() * 2 * Math.PI;
    smoke.u.mode[i] = Mode.Flat;
    smoke.u.kind[i] = Kind.Liquid;
    smoke.u.frame[i] = Frame.Ripple;
  };

  /**
   * Water florist: a round of beads thrown into the water, flying out of a cone 40° vertically, at an initial rate at the height of the splash (v = √ (2gh), h 5–35 cm x scale);
   * The true be Exploitation is a few millimeters and less than one pixel a few metres away.
   * Jet is a small and fast thing like a bullet into the water: the skipped point starts a column of water, 30 cm to 1 m high.
   */
  const splash = (pos: Vec, scale = 1, jet = false) => {
    const up = { x: 0, y: 1, z: 0 },
      drops = Math.round(6 + 10 * scale);
    for (let n = 0; n < drops; n += 1) {
      const speed = Math.sqrt(2 * G * between(0.05, 0.35) * scale);
      drop(pos, cone(up, 0.7), speed, between(0.01, 0.026) * Math.sqrt(scale));
    }
    if (jet)
      for (let n = 0; n < 8; n += 1)
        drop(pos, cone(up, 0.15), Math.sqrt(2 * G * between(0.3, 1)), between(0.02, 0.035));
    ripple(pos, scale);
    const mist = {
      size: 0.35 * scale,
      life: 0.8,
      rise: 0,
      rgb: [0.8, 0.82, 0.85] as const,
      count: 1,
      alpha: 0.12,
    };
    smokePuffs(pos, mist, pos.y);
  };

  const tracers = createTracers(glow, smoke),
    muzzle = createMuzzle(glow, between, (pos, vel, size) =>
      smokePuffs(pos, { size, life: 1.6, rise: 0.4, vel, count: 1, alpha: 0.2 }),
    ),
    shells = createShells({
      raycast,
      onBounce: opts.onShellBounce,
      material: opts.shellMaterial ?? null,
      // Casing's a hundred degrees. Hot air with a little smoke.
      puff: (pos) =>
        smokePuffs(pos, { size: 0.08, life: 0.9, rise: 0.8, count: 1, alpha: 0.12 }, -1e4),
    });
  root.add(shells.mesh);
  const decals = createDecals(opts.camera ?? (() => null)),
    // Fragments fell into the water: a little bit of Amendment
    debris = createDebris(raycast, (pos) => splash(pos, 0.15)),
    burstDebris = (kind: DebrisKind, pos: Vec, toward: Vec, o: DebrisBurst) =>
      debris.burst(kind, pos, toward, { ...o, rand }),
    impacts = createImpacts({
      glow,
      rand,
      sparks,
      dust,
      smoke: (pos, o) => smokePuffs(pos, o),
      splash,
      decal: (pos, n, kind, d) => decals.add(pos, n, kind, { dir: d, rand }),
      debris: burstDebris,
      flash: opts.flash ?? (() => {}),
    });
  root.add(decals.mesh, ...debris.meshes);
  const emitters = createEmitters({
      smokeStore: smoke,
      glow,
      rand,
      smoke: smokePuffs,
      floorBelow,
      ripple,
      light: opts.light ?? (() => null),
    }),
    explosion = createExplosions({
      glow,
      rand,
      smoke: smokePuffs,
      sparks,
      debris: burstDebris,
      decal: (pos, n, kind, o) => decals.add(pos, n, kind, { ...o, rand }),
      floorBelow,
      flash: opts.flash ?? (() => {}),
      smolder: (pos, ttl, scale) => emitters.add(pos, 'smolder', ttl, scale),
    });

  return {
    root,
    smoke: smokePuffs,
    /** One bullet: from flying to the point, every waterline, every tracer (tracers.ts).*/
    tracer: (from: Vec, to: Vec, o?: TracerOptions) => tracers.fire(from, to, o),
    /** Gunfire: Gunshot Approaches, dir, scale is the size Factus.*/
    muzzle,
    /** Throw a casing.*/
    shell: (pos: Vec, vel: Vec) => shells.eject(pos, vel, rand),
    /** Point of impact: n, material label, bullet direction dir; enemy hits the enemy (impacts.ts).*/
    impact: impacts.hit,
    /** A mark (bullet holes, focal marks); size does not give the size of the mark, shadows on Surveys Recommendation, and alpha on Cover.*/
    decal: (pos: Vec, n: Vec, kind: DecalKind, o: Omit<DecalOptions, 'rand'> = {}) =>
      decals.add(pos, n, kind, { ...o, rand }),
    /** A piece of debris.ts.*/
    debris: burstDebris,
    /** Explosion: size is the multiple of the charge (explosions.ts).*/
    explosion,
    /** Start a continuous pyrotechnic (emitters.ts) and return to the handle that can stop and move.*/
    emitter: (pos: Vec, kind: EmitterKind, ttl = Infinity, scale = 1) =>
      emitters.add(pos, kind, ttl, scale),
    dust,
    sparks,
    splash,
    /** Push dt seconds, write example data. Cam is the camera position.*/
    update(dt: number, cam: Vec): void {
      time += dt;
      // Drill out the liner of this frame. Step: just once.
      tracers.update(dt);
      impacts.update(dt);
      emitters.update(dt);
      smoke.step(dt, opts.wind, time);
      glow.step(dt, opts.wind, time);
      shells.update(dt);
      debris.update(dt);
      smokeLayer.write(cam);
      glowLayer.write(cam);
    },
    clear(): void {
      smoke.clear();
      glow.clear();
      tracers.clear();
      shells.clear();
      debris.clear();
      impacts.clear();
      emitters.clear();
      decals.clear();
      smokeLayer.write({ x: 0, y: 0, z: 0 });
      glowLayer.write({ x: 0, y: 0, z: 0 });
    },
    stats: () => ({
      smoke: smoke.count,
      glow: glow.count,
      tracers: tracers.count,
      shells: shells.count,
      debris: debris.count,
      decals: decals.count,
    }),
  };
};

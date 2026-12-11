/**
 * Explosion: The game is filled with drones, four-foot batteries and ammunition (small loads), in several parts in the true shape.
 *
 * The size and time are measured by the hopkinson-Cranz cube root: the same explosive phenomenon is proportional to the cube root of the quality of the restrict.
 * - Flash: a flash of explosion, a mass of incandescent (about 3,500 K), only one or two frames;
 * - Fireballs: Fireballs of about 2,000 K when the blast products (CO, H2, carbon) and air are Authorized; 0.2 kg TNT equivalents of about 2 m in diameter Down
 *   About 5 m3/kg or 0.2 kg is 1 m3 up answered and re-fired; the rear flame continues at 0.1-0.3 s, and the light Available about 0.1 s, 0.3 s is cold enough to be invisible;
 * - An impact wave: when a fireball touches the ground, it pushes the dust from the ground into a circle of dust spreading out;
 * - Fragments: shells of batteries, hot steel pieces (fires of 8a, in the upper cones), and pieces of ironed pieces (8c);
 * - Smoke: after burning, there is a cloud of carbon-black smoke that rolls up and follows the wind;
 * - Declared explosions: 8c on the ground, with a smolder from the remains. There was no wreckage in the air explosion.
 * - Lights: one, from flash to fireball burn (only a few light sources, with the point of fire and the point of impact).
 * look, size is a multiplication of charge: about 0.2 kg TNT (cells plus ammunition for an drone).
 */
import { Frame } from './atlas';
import type { DebrisBurst, DebrisKind } from './debris';
import type { DecalKind, DecalOptions } from './decals';
import { RADIANCE, Ramp, emberColor, kelvinHex, type ParticleStore } from './store';
import { between } from './sample';
import type { SmokeOptions } from './index';

type Vec = { x: number; y: number; z: number };

/**
 * Scope of charge (size): The smallest is the battery of a small drone (approximately 50 g TNT equivalent, 0.25), the largest being the battery of an Potential forklift Group
 * (approximately 1 kg, 5).
 */
const POWER = [0.25, 5] as const;
/** Fireball radius (m), time constant for cooling (s, magnified by cube root; see the duration of subsequent combustion above) at size 1.*/
const FIREBALL_R = 1;
const FIREBALL_COOL = 0.3;
/** The temperature of flash (K), how long (s).*/
const FLASH_K = 3_500;
const FLASH_S = 0.03;
/** The initial temperature (K), the launch rate (carbon black in the ball, brighter than pure gas), the invisible temperature (K, no dark red).*/
const FIREBALL_K = 2_000;
const FIREBALL_EMISSIVITY = 0.5;
const FIREBALL_GONE_K = 1_000;
/**
 * Dust rings: impact waves push dust on the ground. Commencement speed (m/s; magnified with length and time by cube root scale, with constant speed; push far due to the size of the dust ring itself
 * Long delays, air resistance (/s, size 1: the launch of two or three fireball radius stops).
 */
const RING_SPEED = [6, 11] as const;
const RING_DRAG = 3;
/** Dust rings: one circle is wrongly 52/2led.*/
const RING_PUFFS = 14;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));
/**
 * Smoke: size 1 group (magnified by cube root), colour (carbon black with only a few percentage points of albedo), concentration, index of dilution (carbon is much more black and growing up),
 * The acceleration (m/s2, hot smoke), how long (s).
 */
const SMOKE_PUFFS = 13;
const SMOKE_RGB = [0.06, 0.056, 0.052] as const;
const SMOKE_ALPHA = 0.85;
const SMOKE_THIN = 0.5;
const SMOKE_RISE = [1.2, 2] as const;
const SMOKE_LIFE = [5, 9] as const;
/** How 10:30 smoked (s, size 1; magnified by cubic root).*/
const SMOLDER_S = 6;
/**
 * Lights: Lights by charge (energy of light and positive charge), size 1 100; 10 times the radius of the fireball (a further distance, the light of the scene can be counted).
 * Color the temperature of the fireball.
 */
const LIGHT = { intensity: 100, reach: 10 } as const;
/** Fragmentation (thermal steel): size 1 hour in a few pieces; the number of fragments is related to the size of the shell, 2/3 below the charge.*/
const FRAGMENTS = 24;
/** The Enhance of the Earth's Dust.*/
const DUST_RGB = [0.4, 0.39, 0.37] as const;

interface ExplosionDeps {
  glow: ParticleStore;
  rand: () => number;
  smoke: (pos: Vec, o: SmokeOptions, floorY?: number) => void;
  sparks: (pos: Vec, normal: Vec, count: number) => void;
  debris: (kind: DebrisKind, pos: Vec, toward: Vec, o: DebrisBurst) => void;
  decal: (pos: Vec, n: Vec, kind: DecalKind, o: Omit<DecalOptions, 'rand'>) => void;
  /** became high on the top Line (a very low amount from a very long CN).*/
  floorBelow: (p: Vec) => number;
  /** A flash (point source): Color ANNEX, brightness, how far (m), how long (s).*/
  flash: (pos: Vec, color: number, intensity: number, distance: number, duration: number) => void;
  /** Scatter smoke: a smolder, ttl seconds, scale is size.*/
  smolder: (pos: Vec, ttl: number, scale: number) => void;
}

export const createExplosions = (deps: ExplosionDeps) => {
  const { glow, rand } = deps,
    f = glow.f,
    span = (a: number, b: number) => between(rand, a, b),
    flash = emberColor(FLASH_K, 2_000).map((c) => c * RADIANCE),
    lightHex = kelvinHex(FIREBALL_K),
    up = { x: 0, y: 1, z: 0 };

  /** Flash: a bulge of light, one or two frames.*/
  const blast = (p: Vec, r: number) => {
    const i = glow.spawn(p.x, p.y, p.z, FLASH_S, 0.8 * r);
    f.r[i] = flash[0]!;
    f.g[i] = flash[1]!;
    f.b[i] = flash[2]!;
    f.fadeIn[i] = 0;
    glow.u.frame[i] = Frame.Glow;
  };

  /** Fireballs: Several clusters of fire (the contours of the smoke pack) stretch from half a ball to more than one radius, float up and cool down in bold. Return it burn for how long.*/
  const fireball = (p: Vec, r: number, k: number) => {
    const lobes = 6 + Math.round(3 * rand()),
      cool = FIREBALL_COOL * k,
      // How long does it take to see? Newton cools from FIREBALL K to 300K
      life = cool * Math.log((FIREBALL_K - 300) / (FIREBALL_GONE_K - 300));
    for (let n = 0; n < lobes; n += 1) {
      const a = rand() * 2 * Math.PI,
        out = 0.35 * r * Math.sqrt(rand()),
        i = glow.spawn(
          p.x + Math.cos(a) * out,
          p.y + 0.3 * r * rand(),
          p.z + Math.sin(a) * out,
          life * span(0.9, 1.3),
          0.5 * r,
        );
      f.size1[i] = r * span(1, 1.3);
      // Gas pushes out, floats up, is towed by air (by scale, at speeds that do not change with the charge, at time to drag, zoom in by cubic root)
      f.vx[i] = Math.cos(a) * span(1, 3);
      f.vz[i] = Math.sin(a) * span(1, 3);
      f.vy[i] = span(1, 3);
      f.fall[i] = -8;
      f.drag[i] = 3 / k;
      f.r[i] = f.g[i] = f.b[i] = RADIANCE * FIREBALL_EMISSIVITY;
      f.temp0[i] = FIREBALL_K * span(0.95, 1.05);
      f.cool[i] = cool * span(0.8, 1.2);
      f.rot[i] = rand() * 2 * Math.PI;
      f.spin[i] = span(-2, 2) / k;
      f.fadeIn[i] = 0;
      glow.u.ramp[i] = Ramp.Ember;
      glow.u.frame[i] = Frame.Smoke + Math.floor(rand() * Frame.SmokeVariants);
    }
    return life;
  };

  /** Dust rings: a circle of dust to be pushed out of the ground, the size, the extent to which it's being pushed out of the fireball radius.*/
  const ring = (p: Vec, floorY: number, r: number, k: number) => {
    const start = rand() * 2 * Math.PI;
    for (let n = 0; n < RING_PUFFS; n += 1) {
      const a = start + n * GOLDEN_ANGLE,
        speed = span(RING_SPEED[0], RING_SPEED[1]);
      deps.smoke(
        { x: p.x + Math.cos(a) * 0.3 * r, y: floorY + 0.15, z: p.z + Math.sin(a) * 0.3 * r },
        {
          size: 0.6 * r,
          life: span(2, 3) * k,
          rise: 0.1,
          rgb: DUST_RGB,
          count: 1,
          alpha: 0.35,
          vel: { x: Math.cos(a) * speed, y: 0.4, z: Math.sin(a) * speed },
          drag: RING_DRAG / k,
        },
        floorY,
      );
    }
  };

  /** Smoke: Fireballs are just as big as a smoke (about 0.8 from the initial radius) Collecting three or four times Priorities.*/
  const column = (p: Vec, floorY: number, r: number, k: number) => {
    for (let n = 0; n < Math.round(SMOKE_PUFFS * k); n += 1)
      deps.smoke(
        { x: p.x + span(-0.4, 0.4) * r, y: p.y + span(0, 0.8) * r, z: p.z + span(-0.4, 0.4) * r },
        {
          size: 2.2 * r,
          life: span(SMOKE_LIFE[0], SMOKE_LIFE[1]),
          rise: span(SMOKE_RISE[0], SMOKE_RISE[1]),
          rgb: SMOKE_RGB,
          count: 1,
          alpha: SMOKE_ALPHA,
          thin: SMOKE_THIN,
          vel: { x: span(-1, 1), y: span(1, 2.5), z: span(-1, 1) },
        },
        floorY,
      );
  };

  /** At p, size is the multiple of the charge (1 about Embassies kg TNT).*/
  return (p: Vec, size = 1) => {
    const power = Math.min(POWER[1], Math.max(POWER[0], size)),
      // Cube root scale: length, time times k
      k = Math.cbrt(power),
      r = FIREBALL_R * k,
      floorY = deps.floorBelow(p),
      // Fireballs touch the ground: a tip-off.
      onGround = p.y - floorY < r;
    blast(p, r);
    const burn = fireball(p, r, k);
    deps.flash(p, lightHex, LIGHT.intensity * power, LIGHT.reach * r, burn);
    deps.sparks(p, up, Math.round(FRAGMENTS * power ** (2 / 3)));
    deps.debris('concrete', { x: p.x, y: Math.max(p.y, floorY + 0.1), z: p.z }, up, {
      count: Math.round(10 * power),
      speed: [5, 18 * Math.sqrt(power)],
      half: 1.3,
      rgb: [0.16, 0.15, 0.14],
      size: [0.01, 0.05],
    });
    column(p, floorY, r, k);
    if (!onGround) return;
    ring(p, floorY, r, k);
    deps.decal({ x: p.x, y: floorY, z: p.z }, up, 'scorch', { size: 2 * r });
    deps.smolder({ x: p.x, y: floorY + 0.05, z: p.z }, SMOLDER_S * k, r);
  };
};

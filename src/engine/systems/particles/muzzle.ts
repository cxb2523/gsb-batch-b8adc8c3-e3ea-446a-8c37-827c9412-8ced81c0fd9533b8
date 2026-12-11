/**
 * Muzzle flash.
 *
 * The real muzzle flash is in three parts:
 * - One fire: the high-temperature gas that comes out of the gun's mouth, with a small mass attached to the gun, the brightest and whitest;
 * - Intermediate flames: gas rushes out and swells, and is pressured behind the hot waves (machettes), a conical orange fire in the direction of the barrel;
 * - Second flames: gas and air, rich in carbon monoxide and hydrogen gas, will be burned when mixed, large, dark red, semi-transparent, and only a fraction of the bullets will be present in the front dozens of cm.
 * It's only one or two frames. The colour corresponds to the fire temperature in bold and the brightness multiplied by the gas launch rate at the same scale as the space (low fire rate).
 * Leave a gun smoke behind.
 */
import { lerp } from '../../core/prelude';
import { EMBER_REF_K } from './layer';
import { Frame } from './atlas';
import { emberColor, type ParticleStore, RADIANCE } from './store';

type Vec = { x: number; y: number; z: number };
type Range = readonly [number, number];
interface Stage {
  /** Sssss sss sss ss ss ss ss ss ss s ss s s ss s s Balances s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s  s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s  s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s s */
  kelvin: number;
  emissivity: number;
  /** How far (m), radius (m): scale is 1 from the beginning to the end of this segment. */
  at: Range;
  radius: Range;
  /** Light a few frames. */
  frames: Range;
  /** In which of the atlas: a single fire is a round light, and the contours of a cluster of smoke are used outside. */
  lumpy: boolean;
}

const FRAME_S = 1 / 60;
/**
 * Three paragraphs. High-speed photograph of the rifle by size: a single fire with a few centimetres on the Maintenance of the gun, with a middle flame of between 10 and 30 centimetres in the direction of the barrel and about 10 centimetres in length,
 * The second fire is half a metre above and half a metre above. The gas of a single fire is hot and dense, and it is optically thick (launch rate close to 1); it is thinner and thinner.
 */
const PRIMARY: Stage = {
  kelvin: 2_300,
  emissivity: 0.9,
  at: [0.02, 0.02],
  radius: [0.05, 0.05],
  frames: [1, 1],
  lumpy: false,
};
const INTERMEDIATE: Stage = {
  kelvin: 1_900,
  emissivity: 0.45,
  at: [0.06, 0.35],
  radius: [0.05, 0.12],
  frames: [1, 2],
  lumpy: true,
};
const SECONDARY: Stage = {
  kelvin: 1_750,
  emissivity: 0.15,
  at: [0.35, 0.6],
  radius: [0.18, 0.3],
  frames: [2, 3],
  lumpy: true,
};
/** The fire in the middle Recalls how many clusters (each random, every shape different). */
const LOBES: Range = [3, 5];
/** The size and temperature of each group are randomly different (gas flow, one mass and one mass). */
const SIZE_JITTER = 0.2;
const HEAT_JITTER = 0.05;
/** The ratio of second flames: depending on the charge, there are almost no anti-flammation munitions and about 30% of ordinary munitions. */
const SECONDARY_ODDS = 0.35;
/**
 * Gun smoke: The smoke from the gas belt starts at 15 cm in front of the gun, and there's a little speed to move forward (m/s, gas from the gun mouth stops within a metre).
 * The resistance of the smoke pack 1/s, which is less than a metre) is measured by the size of the gun.
 */
const SMOKE = { at: 0.15, speed: 0.8, size: 0.25 };

export const createMuzzle = (
  glow: ParticleStore,
  between: (a: number, b: number) => number,
  puff: (pos: Vec, vel: Vec, size: number) => void,
) => {
  /** A fire: the position of s (0 CRC) in this segment, with a random angle and a random contour of the smoke pack. */
  const flame = (pos: Vec, dir: Vec, scale: number, stage: Stage, s: number) => {
    const f = glow.f,
      at = lerp(stage.at[0], stage.at[1], s) * scale,
      radius =
        lerp(stage.radius[0], stage.radius[1], s) *
        scale *
        between(1 - SIZE_JITTER, 1 + SIZE_JITTER),
      // Halve the lifetime frame: at least once each particle is drawn, and From the moment of life, it's so bright.
      frames = Math.round(between(stage.frames[0], stage.frames[1])),
      c = emberColor(stage.kelvin * between(1 - HEAT_JITTER, 1 + HEAT_JITTER), EMBER_REF_K),
      k = RADIANCE * stage.emissivity,
      i = glow.spawn(
        pos.x + dir.x * at,
        pos.y + dir.y * at,
        pos.z + dir.z * at,
        (frames - 0.5) * FRAME_S,
        radius,
      );
    f.r[i] = c[0] * k;
    f.g[i] = c[1] * k;
    f.b[i] = c[2] * k;
    f.rot[i] = between(0, 2 * Math.PI);
    f.fadeIn[i] = 0;
    glow.u.frame[i] = stage.lumpy
      ? Frame.Smoke + Math.floor(between(0, Frame.SmokeVariants))
      : Frame.Glow;
  };

  /** One shot: the gun was in pos, directed to dir (unit vector), scale was the size of the gun ( Item 1 rifle). */
  return (pos: Vec, dir: Vec, scale = 1) => {
    flame(pos, dir, scale, PRIMARY, 0);
    const lobes = Math.round(between(LOBES[0], LOBES[1]));
    for (let k = 0; k < lobes; k += 1)
      flame(pos, dir, scale, INTERMEDIATE, (k + between(0, 1)) / lobes);
    if (between(0, 1) < SECONDARY_ODDS) flame(pos, dir, scale, SECONDARY, between(0, 1));
    const at = SMOKE.at * scale;
    puff(
      { x: pos.x + dir.x * at, y: pos.y + dir.y * at, z: pos.z + dir.z * at },
      { x: dir.x * SMOKE.speed, y: dir.y * SMOKE.speed, z: dir.z * SMOKE.speed },
      SMOKE.size * scale,
    );
  };
};

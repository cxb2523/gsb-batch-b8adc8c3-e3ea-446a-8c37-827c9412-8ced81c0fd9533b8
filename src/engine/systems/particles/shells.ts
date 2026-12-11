/**
 * Throwing casing: 5.56 x 45 mm casing in real size, in hard form, jumping, rolling (rigid.ts).
 *
 * - Shape: the exterior of the cart, which is based on SAAMI drawings (dependency angle, shell slots, a slightly conical shell, shoulder, neck133, 1-3);
 * - Collisions: one ball each (the thick one at the bottom, the thin one on the neck), a capsule rolled up with an arc (like the real casing);
 * - Casing is a hundred degrees and a little hot in the first half-seconds;
 * - A call when you land (it presses) and sink in the water.
 */
import { LatheGeometry, MeshStandardMaterial, Vector2, Vector3 } from '../../three/binds';
import type { Material } from 'three';
import { createRigid, type Body, type BodyShape, type Raycast } from './rigid';

type Vec = { x: number; y: number; z: number };
export interface ShellDeps {
  raycast?: Raycast;
  /** Landing down (the ones that are heavy enough): position (shared vector, read on the spot), ground materials.*/
  onBounce?: ((pos: Vector3, surface: string) => void) | undefined;
  /** Take a little heat.*/
  puff?: (pos: Vec) => void;
  material?: Material | null;
}

/** 5.56 x 45 mm (SAAMI): Full length 44.7 mm, base diameter 9.6 mm, neck diameter 6.43 mm.*/
const LENGTH = 0.0447;
const BASE_R = 0.0048;
const NECK_R = 0.0032;
const TAU = 2 * Math.PI;
/** Copper colliding with concrete: The recovery factor is about 0.4 when it falls.*/
const RESTITUTION = 0.4;
/** Bronze friction coefficients on concrete.*/
const FRICTION = 0.35;
/** Rolling resistance: the rate of decline per second at the corner and speed (coarse and deformation of the ground; rolling for one or two seconds).*/
const ROLL_DAMP = 2;
/** The Normally Minimum Impact Speed (m/s) with a landing sound, with a maximum of a few Obtainables per piece.*/
const SOUND_V = 0.6;
const SOUND_MAX = 3;
/** How long before you sink on the ground (s).*/
const KEEP_S = 10;
/** The shell bumps on the bottom edge of the casing undertakes the main spin around the axis at 8-14 laps per second; the long axis is only a little.*/
const TUMBLE_REV = [8, 14] as const;
const ROLL_REV = 1;
/** Heat: Head 0.4 s per 0.2 s a little bit (a little heat, two clusters in one).*/
const HOT_S = 0.4;
const PUFF_EVERY = 0.2;
/** Number of parts of the carbed: 4.5 cm things are round and round.*/
const LATHE_SEGMENTS = 16;
/** Copper without scene material: polished casing brass (ref/28 / 0.7 / 0.4), roughness 0.25.*/
const BRASS = { color: 0xe6b366, roughness: 0.25 };
const CAP = 64;

/** The outer contours (radio, height from the bottom, mm), from the bottom to the inside of the mouth, do not go back up.*/
const OUTLINE_MM: readonly (readonly [number, number])[] = [
  [0, 0],
  [4.5, 0],
  [4.8, 0.3],
  [4.8, 1.14],
  [4.1, 1.6],
  [4.1, 2.6],
  [4.79, 3.3],
  [4.5, 39.5],
  [3.22, 41.2],
  [3.22, 44.3],
  [3.0, 44.7],
  [2.85, 44.7],
];

/** The shape of a casing: two balls, a symmetrical rotational inertia (mass 5,000 ⁄2r2, arc (3r2 + L2) / 12).*/
const SHAPE: BodyShape = {
  ends: [
    { y: -LENGTH / 2 + BASE_R, r: BASE_R },
    { y: LENGTH / 2 - NECK_R, r: NECK_R },
  ],
  inertiaAxis: 0.5 * BASE_R * BASE_R,
  inertiaCross: (3 * BASE_R * BASE_R + LENGTH * LENGTH) / 12,
  scale: { x: 1, y: 1, z: 1 },
  restitution: RESTITUTION,
  friction: FRICTION,
  rollDamp: ROLL_DAMP,
  keep: KEEP_S,
  // A diameter.
  sink: 2 * BASE_R,
};

export const createShells = (deps: ShellDeps) => {
  const geo = new LatheGeometry(
    OUTLINE_MM.map(([r, y]) => new Vector2(r / 1000, y / 1000 - LENGTH / 2)),
    LATHE_SEGMENTS,
  );
  geo.computeVertexNormals();
  const landed = new Vector3(),
    axis = new Vector3(),
    sound = (b: Body, speed: number) => {
      if (speed < SOUND_V || b.marks >= SOUND_MAX) return;
      b.marks += 1;
      deps.onBounce?.(landed.set(b.p.x, b.groundY, b.p.z), b.ground);
    },
    rigid = createRigid({
      name: 'weapon-shells',
      geometry: geo,
      material: deps.material ?? new MeshStandardMaterial({ ...BRASS, metalness: 1 }),
      cap: CAP,
      raycast: deps.raycast,
      hooks: {
        land(b, speed) {
          if (b.ground === 'water') {
            // Fall into the water: a bang, sink
            sound(b, Math.max(speed, SOUND_V));
            return false;
          }
          sound(b, speed);
          return true;
        },
        fly(b, dt) {
          if (
            b.age < HOT_S &&
            Math.floor(b.age / PUFF_EVERY) !== Math.floor((b.age - dt) / PUFF_EVERY)
          )
            deps.puff?.(b.p);
        },
      },
    });

  const between = (rand: () => number, lo: number, hi: number) => lo + (hi - lo) * rand();

  return {
    mesh: rigid.mesh,
    /** Throw one from the pos at speed: heading for random, turning around the axis.*/
    eject(pos: Vec, vel: Vec, rand: () => number) {
      const b = rigid.spawn(pos, vel, SHAPE);
      b.q.setFromAxisAngle(
        axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
        rand() * TAU,
      );
      // Crossing its own x 0.7.
      const tumble = TAU * between(rand, TUMBLE_REV[0], TUMBLE_REV[1]) * (rand() < 0.5 ? -1 : 1);
      b.w.set(tumble, TAU * ROLL_REV * (rand() - 0.5), 0).applyQuaternion(b.q);
    },
    update: rigid.update,
    clear: rigid.clear,
    get count() {
      return rigid.count;
    },
  };
};

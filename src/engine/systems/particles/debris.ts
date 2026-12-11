/**
 * (b) debris: bullets, concrete from explosion, wooden stings, glass splatters, fragments of the outer shell, earth blocks, crumbling, stopping (rigid.ts).
 *
 * Two grids: rough (concrete, wood, soil, composites) and smooth (glass); each piece has its own size (an irregular six-sided size of the same unit); Body
 * Scaled in three directions: long wood gills, Facilitated glass, fragments of shell are thin, colours and materials (restoration factor, the friction). Fall into the water in the sink, splatter the surface Mapping.
 */
import {
  BufferGeometry,
  Float32BufferAttribute,
  MeshStandardMaterial,
  Vector3,
} from '../../three/binds';
import { hash01 } from '../../world/noise';
import { createRigid, type Body, type BodyShape, type Raycast } from './rigid';
import { TAU, coneDir, logBetween } from './sample';

type Vec = { x: number; y: number; z: number };
type RGB = readonly [number, number, number];

/** Each debris: the size of the three directions (m, y is the longest side), the recovery factor, the friction factor, the rolling drag, the colour, and the duration (s). */
interface Kind {
  /** Length (y); width (x), thickness (z) is several times longer. */
  length: readonly [number, number];
  width: number;
  thick: number;
  restitution: number;
  friction: number;
  rollDamp: number;
  rgb: RGB;
  glossy?: boolean;
  keep: number;
}

/**
 * The values are based on concrete debris ranging from a few millimeters to one centimetre, with a concrete block impacting concrete recovery factor of approximately Whereas the wood stings are torn off several centimetres long and a few mm wide;
 * The glass is thin (3 mm flat glass) with a recovery recommenda of about 0.35 on the hard floor and a small friction; the earth is soft and almost non-balled;
 * The inspection robot's shell is a composite plate around 2 mm, and the fragments are thin. Scrolling resistance by shape: a block roll stops, and thins hardly roll.
 */
export const DEBRIS = {
  concrete: {
    length: [0.004, 0.013],
    width: 0.8,
    thick: 0.6,
    restitution: 0.3,
    friction: 0.6,
    rollDamp: 4,
    rgb: [0.56, 0.55, 0.51],
    keep: 8,
  },
  wood: {
    length: [0.02, 0.06],
    width: 0.1,
    thick: 0.05,
    restitution: 0.25,
    friction: 0.5,
    rollDamp: 6,
    rgb: [0.62, 0.48, 0.3],
    keep: 8,
  },
  glass: {
    length: [0.006, 0.022],
    width: 0.7,
    thick: 0.15,
    restitution: 0.35,
    friction: 0.3,
    rollDamp: 8,
    rgb: [0.55, 0.62, 0.6],
    glossy: true,
    keep: 8,
  },
  dirt: {
    length: [0.004, 0.01],
    width: 0.8,
    thick: 0.7,
    restitution: 0.1,
    friction: 0.8,
    rollDamp: 6,
    rgb: [0.25, 0.19, 0.13],
    keep: 6,
  },
  composite: {
    length: [0.005, 0.014],
    width: 0.7,
    thick: 0.15,
    restitution: 0.3,
    friction: 0.45,
    rollDamp: 8,
    rgb: [0.82, 0.82, 0.78],
    keep: 8,
  },
  plastic: {
    length: [0.003, 0.007],
    width: 0.7,
    thick: 0.25,
    restitution: 0.35,
    friction: 0.45,
    rollDamp: 6,
    rgb: [0.4, 0.4, 0.42],
    keep: 6,
  },
} as const satisfies Record<string, Kind>;
export type DebrisKind = keyof typeof DEBRIS;

/** Burst debris: count, speed range (m/s, log-uniform), cone half-angle; optional color and size override. */
export interface DebrisBurst {
  count: number;
  speed: readonly [number, number];
  half?: number;
  rgb?: RGB | null;
  size?: readonly [number, number] | null;
}

const CAP_ROUGH = 200;
const CAP_GLOSSY = 60;

/**
 * Unpre Conversely hexa recovered body size (-0.5.0.5): The debris fractures are a few roughly squares, with different angles. The eight angles are moving in three directions.
 * Within 20 per cent of the length of the side (Hashi by an angle number), each side is split into two triangles with a flat colour (precise angle).
 */
const CORNER_JITTER = 0.2;
const chunkGeometry = () => {
  const corner = (i: number) =>
      [0, 1, 2].map((k) => ((i >> k) & 1 ? 0.5 : -0.5) + CORNER_JITTER * (hash01(i, k, 977) - 0.5)),
    // Four angles on each side.
    faces = [
      [0, 2, 3, 1],
      [4, 5, 7, 6],
      [0, 1, 5, 4],
      [2, 6, 7, 3],
      [0, 4, 6, 2],
      [1, 3, 7, 5],
    ],
    pos: number[] = [];
  for (const [a, b, c, d] of faces)
    for (const i of [a!, b!, c!, a!, c!, d!]) pos.push(...corner(i));
  const g = new BufferGeometry();
  g.setAttribute('position', new Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
};

export const createDebris = (raycast: Raycast, onWater?: (pos: Vec) => void) => {
  // Fall into the water. Splash the water.
  const hooks = {
      land: (b: Body) => {
        if (b.ground !== 'water') return true;
        onWater?.(b.p);
        return false;
      },
    },
    geo = chunkGeometry(),
    rough = createRigid({
      name: 'impact-debris',
      geometry: geo,
      // Liechtenstein's rough. No light.
      material: new MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, metalness: 0 }),
      cap: CAP_ROUGH,
      raycast,
      hooks,
      colored: true,
    }),
    glossy = createRigid({
      name: 'impact-debris-glass',
      geometry: geo,
      material: new MeshStandardMaterial({ color: 0xffffff, roughness: 0.05, metalness: 0 }),
      cap: CAP_GLOSSY,
      raycast,
      hooks,
      colored: true,
    }),
    axis = new Vector3(),
    dir = new Vector3();

  return {
    meshes: [rough.mesh, glossy.mesh],
    /**
     * Pops out of the country block kind (for options see Debrisburst): Flows out of the pos cone along the half-peak of the toward (unit vector) half at equal speed in the specs range.
     * rgb, size (long range) does not follow this debris.
     */
    burst(kind: DebrisKind, pos: Vec, toward: Vec, o: DebrisBurst & { rand: () => number }) {
      const k: Kind = DEBRIS[kind],
        rand = o.rand,
        set = k.glossy ? glossy : rough,
        [l0, l1] = o.size ?? k.length,
        rgb = o.rgb ?? k.rgb;
      for (let n = 0; n < o.count; n += 1) {
        const len = logBetween(rand, l0, l1),
          w = len * k.width * (0.7 + 0.6 * rand()),
          t = Math.max(0.0008, len * k.thick * (0.7 + 0.6 * rand())),
          // Capsule: Take the thin half of the radius. The heart of both Recognitions is a radius from the end.
          r = Math.max(0.0005, Math.min(w, t) / 2),
          tip = Math.max(0, len / 2 - r),
          shape: BodyShape = {
            ends: [
              { y: -tip, r },
              { y: tip, r },
            ],
            inertiaAxis: (w * w + t * t) / 12,
            inertiaCross: (len * len + (w * w + t * t) / 2) / 12,
            scale: { x: w, y: len, z: t },
            restitution: k.restitution,
            friction: k.friction,
            rollDamp: k.rollDamp,
            keep: k.keep * (0.8 + 0.4 * rand()),
            sink: 2 * r + len * 0.2,
          },
          d = coneDir(toward, o.half ?? 0.8, rand, dir),
          speed = logBetween(rand, o.speed[0], o.speed[1]),
          b = set.spawn(pos, { x: d.x * speed, y: d.y * speed, z: d.z * speed }, shape),
          tint = 0.85 + 0.3 * rand();
        b.q.setFromAxisAngle(
          axis.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(),
          rand() * TAU,
        );
        // I'll be back, and I will be back.
        b.w.set(rand() - 0.5, rand() - 0.5, rand() - 0.5).multiplyScalar(TAU * 20);
        b.color.setRGB(rgb[0] * tint, rgb[1] * tint, rgb[2] * tint);
      }
    },
    update(dt: number) {
      rough.update(dt);
      glossy.update(dt);
    },
    clear() {
      rough.clear();
      glossy.clear();
    },
    get count() {
      return rough.count + glossy.count;
    },
  };
};

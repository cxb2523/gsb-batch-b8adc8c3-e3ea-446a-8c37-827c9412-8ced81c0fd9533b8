/**
 * Cargo ship's hull: three-coat paint (red antifouling paint, black waterline strip, dark green hull), flat bottom, square stern sealing plate, main deck and forecastle deck, forecastle bulwarks,
 * The underwater bulbous bow, tail fin, rudder and a propeller that is exposed above the water. See cargo-ship-kit.ts for ship shape.
 */
import { box, lathe, pose, slab, smooth, type PropBuilder, type RGB, type V3 } from '../props/kit';
import { BufferAttribute, BufferGeometry, Vector3 } from '../three/binds';
import {
  ANTIFOUL,
  BOOT_TOP,
  CLEAN,
  DECK,
  DECK_GREY,
  HOUSE_WHITE,
  HULL_GREEN,
  KEEL,
  PAINT,
  SHIP,
  WATERLINE,
  WEATHERED,
  clampU,
  deckAt,
  halfBreadth,
  shellTop,
  stemU,
  sternU,
  zOf,
} from './cargo-ship-kit';

/** Section (u) taken along the length of the ship: dense at both ends; one on each side of the rear wall of the forecastle (u 106) and the front end of the stern bulwark (u 8), where the bulwarks are broken. */
const STATIONS = [
  0,
  0.5,
  1,
  2,
  3,
  4,
  5,
  6.5,
  SHIP.poop.to - 0.01,
  SHIP.poop.to,
  10,
  12,
  14,
  17,
  20,
  23,
  26,
  30,
  36,
  42,
  48,
  54,
  60,
  66,
  72,
  78,
  84,
  87,
  90,
  93,
  96,
  99,
  102,
  104,
  SHIP.forecastle.from - 0.01,
  SHIP.forecastle.from,
  108,
  110,
  112,
  113,
  114,
  115,
  116,
  117,
  118,
  119,
  119.6,
  120,
];

/** The height of a row (along the length of the ship): can vary with u (the rows above the deck follow the sheer and forecastle). */
type Row = (u: number) => number;
const at =
  (y: number): Row =>
  () =>
    y;
/** Above deck: from the height of the main deck (midship side) to the upper edge of the hull, taken in proportion. */
const above =
  (k: number): Row =>
  (u) =>
    DECK + (shellTop(u) - DECK) * k;

/** Separate rows of three coats of paint: a separate strip for each coat, and the points between the strips coincide (smooth connects the normals). */
const BANDS: ReadonlyArray<{ color: RGB; rows: Row[] }> = [
  {
    color: ANTIFOUL,
    rows: [
      at(KEEL),
      at(KEEL + 0.12),
      at(KEEL + 0.45),
      at(KEEL + 0.9),
      at(KEEL + SHIP.bilge),
      at(-2.4),
      at(WATERLINE),
      at(-0.6),
      at(0.4),
      at(0.8),
      at(1.0),
      at(SHIP.transomY - 0.1),
      at(SHIP.transomY),
      at(PAINT.antifoul),
    ],
  },
  { color: BOOT_TOP, rows: [at(PAINT.antifoul), at(PAINT.bootTop)] },
  {
    color: HULL_GREEN,
    rows: [at(PAINT.bootTop), at(3.4), at(4.6), above(0), above(0.5), above(1)],
  },
];

/**
 * A grid surface: rows[i][j] (i is along the section, j is along the point in the section). The orientation of the triangle is automatically determined by out (the general direction outward).
 * Map coordinates are in meters (u along z, v along y + x).
 */
const sheet = (rows: V3[][], out: V3): BufferGeometry => {
  const n = rows.length,
    m = rows[0]!.length,
    pos: number[] = [],
    uv: number[] = [];
  for (const row of rows)
    for (const p of row) {
      pos.push(...p);
      uv.push(p[2], p[1] + p[0]);
    }
  const index: number[] = [];
  for (let i = 0; i < n - 1; i += 1)
    for (let j = 0; j < m - 1; j += 1) {
      const a = i * m + j,
        b = a + m;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  // Find a non-degenerate triangle and see if its normal and out are in the same direction. If not, just turn the whole triangle over.
  const v = (k: number) => new Vector3(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
  for (let t = 0; t < index.length; t += 3) {
    const a = v(index[t]!),
      nrm = v(index[t + 1]!)
        .sub(a)
        .cross(v(index[t + 2]!).sub(a));
    if (nrm.lengthSq() < 1e-8) continue;
    if (nrm.dot(new Vector3(...out)) < 0)
      for (let k = 0; k < index.length; k += 3) {
        const tmp = index[k + 1]!;
        index[k + 1] = index[k + 2]!;
        index[k + 2] = tmp;
      }
    break;
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  return smooth(geo);
};

const hullPaint = (b: PropBuilder, geo: BufferGeometry, color: RGB, wear: object = WEATHERED) =>
  b.add('hull_plate', geo, color, wear);

/** The point of the hull at (u, y), s side (−1 starboard, +1 port) (u is sandwiched into the fore and aft boundaries of the hull). */
export const shellPoint = (u: number, y: number, s: number): V3 => {
  const uu = clampU(u, y);
  return [SHIP.x + s * halfBreadth(uu, y), y, zOf(uu)];
};

/** The point at (u, y) on the hull, the point where the s side is turned outward, and the angle where the plane attached there faces outward. */
export const onHull = (u: number, y: number, s: number, off = 0.03) => {
  const a = shellPoint(u - 0.3, y, s),
    c = shellPoint(u + 0.3, y, s),
    tx = c[0] - a[0],
    tz = c[2] - a[2],
    len = Math.hypot(tx, tz) || 1,
    nx = (s < 0 ? -tz : tz) / len,
    nz = (s < 0 ? tx : -tx) / len,
    p = shellPoint(u, y, s);
  return { p: [p[0] + nx * off, y, p[2] + nz * off] as V3, ry: Math.atan2(nx, nz) };
};

/** Shell: three coats of paint on each side. */
const shell = (b: PropBuilder) => {
  for (const s of [-1, 1])
    for (const { color, rows } of BANDS)
      hullPaint(
        b,
        sheet(
          STATIONS.map((u) => rows.map((row) => shellPoint(u, row(u), s))),
          [s, 0, 0],
        ),
        color,
      );
};

/** Bottom: The flat bottom with a high keel, from starboard bilge to port bilge. */
const bottom = (b: PropBuilder) => {
  const xs = STATIONS.filter((u) => u > sternU(KEEL) && u < stemU(KEEL)),
    us = [sternU(KEEL), ...xs, stemU(KEEL)];
  hullPaint(
    b,
    sheet(
      us.map((u) => [-1, 0, 1].map((k) => [SHIP.x + k * halfBreadth(u, KEEL), KEEL, zOf(u)] as V3)),
      [0, -1, 0],
    ),
    ANTIFOUL,
  );
};

/** Outline (x from centerline, y) of a transverse plate (at u): sides following the hull, from lo to hi; top edge cambered against the deck. */
const crossPlate = (u: number, lo: number, hi: number, camber = 0) => {
  const ys = Array.from({ length: 6 }, (_, i) => lo + ((hi - lo) * i) / 5),
    w = halfBreadth(u, hi),
    top = [0.75, 0.5, 0.25, 0, -0.25, -0.5, -0.75].map(
      (k) => [k * w, hi + camber * (1 - k * k)] as const,
    );
  return [
    ...ys.map((y) => [-halfBreadth(u, y), y] as const),
    ...top.toReversed(),
    ...ys.toReversed().map((y) => [halfBreadth(u, y), y] as const),
  ];
};

/**
 * Square stern sealing plate: from the bottom of the sealing plate to the top of the bulwark, followed by the hull on both sides, with the same three coats of paint as the sides.
 * The bottom of the boat under the sealing plate is retracted forward into the skeg, the hulls on both sides are brought together to a point on the center line, and the triangle left in the middle (the two corners of the bottom edge of the sealing plate and this point) is made up separately.
 */
const transom = (b: PropBuilder) => {
  const z = zOf(0) + 0.03,
    plate = (lo: number, hi: number, color: RGB) =>
      hullPaint(b, pose(slab(crossPlate(0, lo, hi), 0.06), { p: [SHIP.x, 0, z] }), color);
  plate(SHIP.transomY, PAINT.antifoul, ANTIFOUL);
  plate(PAINT.antifoul, PAINT.bootTop, BOOT_TOP);
  plate(PAINT.bootTop, shellTop(0), HULL_GREEN);
  const tip = shellPoint(0, SHIP.transomY - 0.1, 1);
  hullPaint(
    b,
    sheet(
      [
        [shellPoint(0, SHIP.transomY, -1), shellPoint(0, SHIP.transomY, 1)],
        [tip, tip],
      ],
      [0, -1, 0],
    ),
    ANTIFOUL,
  );
};

/** A deck: on the section from u0 to u1, from side to side, the middle is arched according to the beam. */
const deckSheet = (us: readonly number[], y: (u: number) => number) =>
  sheet(
    us.map((u) => {
      const yy = y(u),
        uu = clampU(u, yy),
        w = halfBreadth(uu, yy);
      return [-1, -0.5, 0, 0.5, 1].map(
        (k) => [SHIP.x + k * w, yy + SHIP.camber * (1 - k * k), zOf(uu)] as V3,
      );
    }),
    [0, 1, 0],
  );

/** Deck: main deck (stern to forecastle front), forecastle deck, forecastle rear wall. */
const decks = (b: PropBuilder) => {
  const fc = SHIP.forecastle.from,
    main = STATIONS.filter((u) => u < fc),
    fore = STATIONS.filter((u) => u >= fc);
  hullPaint(b, deckSheet(main, deckAt), DECK_GREY, CLEAN);
  hullPaint(b, deckSheet(fore, deckAt), DECK_GREY, CLEAN);
  b.add(
    'paint_white',
    pose(slab(crossPlate(fc, deckAt(fc - 0.01), deckAt(fc), SHIP.camber), 0.08), {
      p: [SHIP.x, 0, zOf(fc) - 0.04],
    }),
    HOUSE_WHITE,
    CLEAN,
  );
};

/**
 * Bulwarks (a section of the forecastle and a section of the stern mooring deck): The outside is the hull, and the inside is a layer of white inner plate (0.14 m away from the hull, and converges to the center line at the bow post),
 * There is a strip on the top, which is sealed at the middle end of the boat. end is the section of the seal.
 */
const bulwark = (b: PropBuilder, us: readonly number[], end: number) => {
  const t = 0.14;
  for (const s of [-1, 1]) {
    const inner = (u: number, y: number): V3 => {
      const uu = clampU(u, y);
      return [SHIP.x + s * Math.max(0, halfBreadth(uu, y) - t), y, zOf(uu)];
    };
    hullPaint(
      b,
      sheet(
        us.map((u) => [inner(u, deckAt(u)), inner(u, shellTop(u))]),
        [-s, 0, 0],
      ),
      HOUSE_WHITE,
      CLEAN,
    );
    hullPaint(
      b,
      sheet(
        us.map((u) => [inner(u, shellTop(u)), shellPoint(u, shellTop(u), s)]),
        [0, 1, 0],
      ),
      HOUSE_WHITE,
      CLEAN,
    );
    const h = shellTop(end) - deckAt(end),
      p = shellPoint(end, deckAt(end), s),
      dz = end > SHIP.length / 2 ? 0.05 : -0.05;
    hullPaint(
      b,
      pose(box(t, h, 0.1, Infinity), { p: [p[0] - (s * t) / 2, deckAt(end) + h / 2, p[2] + dz] }),
      HOUSE_WHITE,
      CLEAN,
    );
  }
};

/** Bulb bow: An ellipsoid extending forward from the bow column, with the top just touching the water surface (the top of the bulbous bow is exposed a little when ballasted). */
const bulb = (b: PropBuilder) => {
  const len = 3.8,
    r = 1.55,
    profile = Array.from({ length: 13 }, (_, i) => {
      const t = -1 + (2 * i) / 12;
      return [r * Math.sqrt(Math.max(0, 1 - t * t)), t * len] as const;
    });
  hullPaint(
    b,
    pose(lathe(profile, 20), {
      p: [SHIP.x, WATERLINE - r + 0.12, zOf(115.6)],
      r: [Math.PI / 2, 0, 0],
      s: [0.82, 1, 1],
    }),
    ANTIFOUL,
  );
};

/** The height of the hull above the centerline with the stern tucked forward (the inverse function of sternU). */
const runY = (u: number) => {
  const t = Math.min(1, Math.max(0, u / SHIP.runKeel));
  return SHIP.transomY - (SHIP.transomY - KEEL) * t ** (1 / 0.7);
};

/** The skeg (a vertical plate on the center line that fills the space between the keel line and the upwardly retracted bottom) and rudder. */
const stern = (b: PropBuilder) => {
  const along = { r: [0, -Math.PI / 2, 0] as V3 },
    skeg = [7, 10, 14, 18, 22, SHIP.runKeel + 0.5].map((u) => [u, runY(u) + 0.3] as const);
  hullPaint(
    b,
    pose(slab([[7, KEEL], [SHIP.runKeel + 0.5, KEEL], ...skeg.toReversed()], 0.5), {
      p: [SHIP.x, 0, SHIP.sternZ],
      ...along,
    }),
    ANTIFOUL,
  );
  const rudder = [
    [1.0, KEEL + 0.35],
    [3.6, KEEL + 0.35],
    [3.4, runY(3.4) + 0.2],
    [1.2, SHIP.transomY - 0.05],
  ] as const;
  hullPaint(b, pose(slab(rudder, 0.45), { p: [SHIP.x, 0, SHIP.sternZ], ...along }), ANTIFOUL);
};

/** The shaft center height of the propeller and the z of the propeller hub. */
const PROP = { y: -2.7, z: zOf(5.2) };

/** The propeller hub (the deflector cap that tapers back) and the tail shaft bracket (connected to the tail fin). */
const hub = (b: PropBuilder) => {
  const hubY = PROP.y,
    hubZ = PROP.z;
  b.add(
    'steel_dark',
    pose(
      lathe(
        [
          [0.01, -0.6],
          [0.36, -0.4],
          [0.4, 0.3],
          [0.5, 0.6],
        ],
        16,
      ),
      { p: [SHIP.x, hubY, hubZ + 0.1], r: [Math.PI / 2, 0, 0] },
    ),
  );
  hullPaint(
    b,
    pose(
      lathe(
        [
          [0.4, -1.3],
          [0.55, 0],
          [0.5, 1.3],
        ],
        14,
      ),
      {
        p: [SHIP.x, hubY, zOf(7.2)],
        r: [Math.PI / 2, 0, 0],
      },
    ),
    ANTIFOUL,
  );
};

/** Propeller: four blades, each blade is mounted diagonally on the propeller hub according to the pitch; the upper blade is exposed to the water when ballasted. */
const propeller = (b: PropBuilder) => {
  const blade = [
    [0, 0.3],
    [0.28, 0.6],
    [0.38, 1.1],
    [0.3, 1.55],
    [0.08, 1.8],
    [-0.12, 1.65],
    [-0.2, 1.1],
    [-0.12, 0.55],
  ] as const;
  for (let k = 0; k < 4; k += 1) {
    const geo = pose(slab(blade, 0.05), { r: [0, 0.55, 0] });
    b.add(
      'brass',
      pose(geo, { p: [SHIP.x, PROP.y, PROP.z], r: [0, 0, 0.4 + (k * Math.PI) / 2] }),
      [0.75, 0.62, 0.42],
      CLEAN,
    );
  }
};

/** Hull (excluding deck stuff). */
export const buildHull = (b: PropBuilder) => {
  shell(b);
  bottom(b);
  transom(b);
  decks(b);
  bulwark(
    b,
    STATIONS.filter((u) => u >= SHIP.forecastle.from),
    SHIP.forecastle.from,
  );
  bulwark(
    b,
    STATIONS.filter((u) => u < SHIP.poop.to),
    SHIP.poop.to - 0.01,
  );
  bulb(b);
  stern(b);
  hub(b);
  propeller(b);
};

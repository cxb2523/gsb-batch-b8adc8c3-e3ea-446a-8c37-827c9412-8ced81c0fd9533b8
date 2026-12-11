/**
 * Superstructure at the stern of the freighter: five-story living building (windows, doors, external decks and railings on each floor, external ladder at the rear), wheelhouse and bridge wings on both sides,
 * The radar mast on the top of the cab (two radars can rotate), the satellite radome, the chimney behind the living building, the free-fall lifeboat on the stern ramp, and the boat decks on both sides
 * (rescue boat and davit, life raft on port side), material crane forward on starboard side, mooring deck aft.
 */
import {
  bevelBox,
  box,
  cyl,
  lathe,
  pose,
  rod,
  slab,
  type PropBuilder,
  type V3,
} from '../props/kit';
import { Group, type BufferGeometry } from '../three/binds';
import { bitts, chock, railAlong, winch } from './cargo-ship-deck';
import {
  CLEAN,
  FAIRLEADS,
  HOUSE,
  HOUSE_WHITE,
  HULL_GREEN,
  NAME,
  PAINTED_TEXT,
  SHIP,
  UNTINTED,
  WEATHERED,
  dark,
  deckAt,
  deckTop,
  galv,
  shellTop,
  zOf,
} from './cargo-ship-kit';

const white = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_white', geo, HOUSE_WHITE, { ...CLEAN, streaks: 0.45 });
const yellow = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_yellow', geo, [1, 0.95, 0.85], WEATHERED);
const orange = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_orange', geo, [1.15, 1, 1], CLEAN);
const glass = (b: PropBuilder, geo: BufferGeometry) => b.add('glass', geo, UNTINTED, CLEAN);
const ALONG_Z = { r: [Math.PI / 2, 0, 0] as V3 };

/** The living floor (deck) is high and each floor is high. */
const BASE = deckAt(HOUSE.u1) - 0.05;
const STOREY = 2.8;
/**
 * Five layers: back u, front u, half width. The rear end of the lower two floors and the upper one is retracted forward to make way for an overhanging deck.
 * The number of tiers is determined by the height of the bridge eye (approximately 21 m): looking forward, the boxes on the deck block no more than twice the length of the water (for SOLAS requirements, see STACK_TIERS in cargo-ship-deck.ts).
 */
const STOREYS = [
  { u0: HOUSE.u0, u1: HOUSE.u1, half: 8.0 },
  { u0: 9.5, u1: HOUSE.u1, half: 8.0 },
  { u0: 11, u1: 21.6, half: 7.8 },
  { u0: 11, u1: 21.4, half: 7.7 },
  { u0: 11, u1: 21.2, half: 7.6 },
] as const;
const TOP = STOREYS[STOREYS.length - 1]!;
/** Cab: rear end, front end, half width, height; where the bridge wing extends (half width). */
const BRIDGE = { u0: 15.5, u1: 21, half: 6.2, h: 2.9, wing: 9.6 };
const floorOf = (i: number) => BASE + i * STOREY;
/** Fore and aft (u) and transverse extent (off centerline) of the boat deck. */
const BOAT_DECK = { u0: 10, u1: 19.6, inner: 7.9, outer: 10.1 };
const BRIDGE_Y = floorOf(STOREYS.length);
/** The height of the cab roof (compass deck). */
export const ROOF_Y = BRIDGE_Y + BRIDGE.h;

/** A row of windows on one wall: from a to c along the direction, spacing step, window size w × h; random windows are lit. */
const windows = (
  b: PropBuilder,
  a: V3,
  c: V3,
  step: number,
  w: number,
  h: number,
  facing: number,
) => {
  const len = Math.hypot(c[0] - a[0], c[2] - a[2]),
    n = Math.max(1, Math.floor(len / step));
  for (let k = 0; k <= n; k += 1) {
    const t = k / n,
      p: V3 = [a[0] + (c[0] - a[0]) * t, a[1], a[2] + (c[2] - a[2]) * t],
      geo = pose(box(w, h, 0.04, Infinity), { p, r: [0, facing, 0] });
    if (b.rand() < 0.3) b.glow(geo, 0xffd9a8, 1.6);
    else glass(b, geo);
  }
};

/** The door on the back wall: opens on the open-air overhanging deck on the lower floor (if the back wall is flush with the lower floor, the door will not open). */
const aftDoors = (b: PropBuilder, i: number, y: number, z0: number) => {
  const below = STOREYS[i - 1];
  if (below && below.u0 >= STOREYS[i]!.u0 - 0.5) return;
  for (const s of [-1, 1])
    dark(b, pose(box(0.9, 2.0, 0.05, Infinity), { p: [SHIP.x + s * 2.2, y + 1.0, z0 - 0.02] }));
};

/** One-story living building: walls, windows on all sides, door on the back wall, overhanging deck on top and railings on the open-air sides. */
const tier = (b: PropBuilder, i: number) => {
  const { u0, u1, half } = STOREYS[i]!,
    y = floorOf(i),
    z0 = zOf(u0),
    z1 = zOf(u1),
    wy = y + 1.5,
    x0 = SHIP.x - half,
    x1 = SHIP.x + half;
  white(
    b,
    pose(bevelBox(2 * half, STOREY, u1 - u0, 0.04), { p: [SHIP.x, y + STOREY / 2, (z0 + z1) / 2] }),
  );
  white(
    b,
    pose(box(2 * half + 0.6, 0.15, u1 - u0 + 0.6, 4), {
      p: [SHIP.x, y + STOREY + 0.07, (z0 + z1) / 2],
    }),
  );
  windows(b, [x0 + 1.2, wy, z1 + 0.02], [x1 - 1.2, wy, z1 + 0.02], 1.8, 1.1, 0.9, 0);
  for (const s of [-1, 1])
    windows(
      b,
      [SHIP.x + s * (half + 0.02), wy, z0 + 1.2],
      [SHIP.x + s * (half + 0.02), wy, z1 - 1.2],
      2.2,
      1.0,
      0.8,
      Math.PI / 2,
    );
  aftDoors(b, i, y, z0);
  const next = STOREYS[i + 1],
    deck = y + STOREY + 0.15,
    back = z0 - 0.28,
    upTo = next ? zOf(next.u0) : zOf(BRIDGE.u0),
    // The two sides of the first floor roof are connected to the boat deck, and the railings end at the boat deck.
    side = i === 1 ? Math.min(upTo, zOf(BOAT_DECK.u0)) : upTo;
  if (upTo > back + 0.5) {
    railAlong(b, [
      [x0 - 0.28, deck, side],
      [x0 - 0.28, deck, back],
      [x1 + 0.28, deck, back],
      [x1 + 0.28, deck, side],
    ]);
    // The outer ladder is close to the rear edge of the overhanging deck on the upper floor. Going up to it is the roof of the upper floor.
    if (next) stair(b, SHIP.x + 4.2, SHIP.x + 5.9, deck, deck + STOREY, upTo - 0.3 - 0.45);
  }
};

/** Outer ladder: A steep ladder (two stringers, treads, handrails) along x, from (x0, y0) up to (x1, y1), at z. */
const stair = (b: PropBuilder, x0: number, x1: number, y0: number, y1: number, z: number) => {
  for (const dz of [-0.4, 0.4]) {
    galv(b, rod([x0, y0, z + dz], [x1, y1, z + dz], 0.04, 4));
    galv(b, rod([x0, y0 + 1, z + dz], [x1, y1 + 1, z + dz], 0.02, 4));
  }
  for (let k = 1; k < 10; k += 1) {
    const t = k / 10;
    galv(
      b,
      pose(box(0.22, 0.03, 0.8, Infinity), { p: [x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z] }),
    );
  }
};

/** Bridge wing: the deck protruding from both sides of the cab, the windshields at the front and wing ends, diagonally braced to the lower level, and the wing end control console. */
const wings = (b: PropBuilder) => {
  const { u1, half, wing } = BRIDGE,
    y = BRIDGE_Y,
    wz = zOf(u1) - 1.3;
  for (const s of [-1, 1]) {
    const mid = SHIP.x + (s * (wing + half)) / 2;
    white(b, pose(box(wing - half, 0.18, 2.6, 4), { p: [mid, y, wz] }));
    white(b, pose(box(wing - half, 1.1, 0.06, Infinity), { p: [mid, y + 0.64, wz + 1.27] }));
    white(b, pose(box(0.06, 1.1, 2.6, Infinity), { p: [SHIP.x + s * wing, y + 0.64, wz] }));
    white(
      b,
      rod(
        [SHIP.x + s * (wing - 0.3), y - 0.1, wz],
        [SHIP.x + s * (TOP.half - 0.1), y - 1.8, wz],
        0.1,
        6,
      ),
    );
    b.add(
      'polymer_black',
      pose(bevelBox(0.5, 1.0, 0.6, 0.03), { p: [SHIP.x + s * (wing - 0.6), y + 0.6, wz + 0.6] }),
      UNTINTED,
      CLEAN,
    );
  }
};

/** Wheelhouse: wall, row of windows (sash) in front, windows on sides and rear; compass deck and railing on top. */
const wheelhouse = (b: PropBuilder) => {
  const { u0, u1, half, h } = BRIDGE,
    y = BRIDGE_Y,
    z0 = zOf(u0),
    z1 = zOf(u1),
    r = ROOF_Y + 0.15;
  white(b, pose(bevelBox(2 * half, h, u1 - u0, 0.04), { p: [SHIP.x, y + h / 2, (z0 + z1) / 2] }));
  glass(b, pose(box(2 * half - 0.3, 1.25, 0.05, Infinity), { p: [SHIP.x, y + 1.85, z1 + 0.02] }));
  for (let x = -half + 0.15; x <= half - 0.1; x += 1.18)
    white(b, pose(box(0.07, 1.3, 0.07, Infinity), { p: [SHIP.x + x, y + 1.85, z1 + 0.04] }));
  for (const s of [-1, 1])
    windows(
      b,
      [SHIP.x + s * (half + 0.02), y + 1.8, z0 + 0.9],
      [SHIP.x + s * (half + 0.02), y + 1.8, z1 - 0.9],
      1.4,
      1.0,
      1.1,
      Math.PI / 2,
    );
  windows(
    b,
    [SHIP.x - half + 1, y + 1.8, z0 - 0.02],
    [SHIP.x + half - 1, y + 1.8, z0 - 0.02],
    1.6,
    1.0,
    1.0,
    0,
  );
  white(
    b,
    pose(box(2 * half + 0.4, 0.15, u1 - u0 + 0.5, 4), {
      p: [SHIP.x, ROOF_Y + 0.07, (z0 + z1) / 2],
    }),
  );
  railAlong(b, [
    [SHIP.x - half - 0.2, r, z0 - 0.2],
    [SHIP.x - half - 0.2, r, z1 + 0.2],
    [SHIP.x + half + 0.2, r, z1 + 0.2],
    [SHIP.x + half + 0.2, r, z0 - 0.2],
    [SHIP.x - half - 0.2, r, z0 - 0.2],
  ]);
};

/** The name of the ship is written on the top floor of the front face of the living building, and the IMO number is written on the starboard side. */
const houseNames = (b: PropBuilder) => {
  b.label(
    NAME.ship,
    0.75,
    { p: [SHIP.x, floorOf(STOREYS.length - 1) + 2.45, zOf(TOP.u1) + 0.03] },
    PAINTED_TEXT,
  );
  b.label(
    NAME.imo,
    0.55,
    { p: [SHIP.x - STOREYS[2].half - 0.03, floorOf(2) + 2.35, zOf(18)], r: [0, -Math.PI / 2, 0] },
    PAINTED_TEXT,
  );
};

/**
 * Radar mast: a mast on the top of the cab, with a platform extending forward in the middle (the X-band radar sits on the base in front of the platform, and cannot scan the mast and railing when it is turned).
 * Signal beam (the cable falls forward to the top of the cab), masthead light holder; S-band radar on a short column at the right rear; satellite radome, whip antenna.
 * Returns the position of the two radar rotors (X-band, S-band) and the position of the masthead light.
 */
const mast = (b: PropBuilder) => {
  const u = 17.6,
    z = zOf(u),
    y0 = ROOF_Y + 0.15,
    top = y0 + 6.5,
    deck = y0 + 3.4,
    pz = zOf(18.4),
    xPivot: V3 = [SHIP.x, deck + 1.35, zOf(19.2)];
  white(b, pose(cyl(0.14, 0.26, top - y0, 12, false, 2), { p: [SHIP.x, (y0 + top) / 2, z] }));
  white(b, pose(box(1.8, 0.12, 3.4, Infinity), { p: [SHIP.x, deck, pz] }));
  railAlong(b, [
    [SHIP.x - 0.9, deck + 0.06, pz - 1.7],
    [SHIP.x - 0.9, deck + 0.06, pz + 1.7],
    [SHIP.x + 0.9, deck + 0.06, pz + 1.7],
    [SHIP.x + 0.9, deck + 0.06, pz - 1.7],
  ]);
  white(
    b,
    pose(cyl(0.15, 0.18, xPivot[1] - deck, 10, false, 1), {
      p: [SHIP.x, (deck + xPivot[1]) / 2, xPivot[2]],
    }),
  );
  white(b, pose(box(4.4, 0.1, 0.1, Infinity), { p: [SHIP.x, y0 + 5.2, z] }));
  for (const s of [-1, 1])
    dark(b, rod([SHIP.x + s * 2.1, y0 + 5.2, z], [SHIP.x + s * 4.5, y0, zOf(20.4)], 0.008, 3));
  dark(b, pose(cyl(0.12, 0.12, 0.35, 8, false, 1), { p: [SHIP.x, top + 0.17, z] }));
  return { pivots: [xPivot, roofKit(b, y0)], light: [SHIP.x, top + 0.45, z] as V3 };
};

/** Things beyond the mast on top of the cab: the stub for the S-band radar (returning to its pivot), the satellite radome, the whip antenna. */
const roofKit = (b: PropBuilder, y0: number): V3 => {
  const stub: V3 = [SHIP.x + 3.2, y0 + 2.3, zOf(16.2)];
  white(b, pose(cyl(0.18, 0.2, 2.3, 10, false, 1), { p: [stub[0], y0 + 1.15, stub[2]] }));
  white(
    b,
    pose(
      lathe(
        [
          [0.5, -0.25],
          [0.55, 0],
          [0.4, 0.45],
          [0.01, 0.6],
        ],
        14,
      ),
      { p: [SHIP.x - 3.4, y0 + 1.2, zOf(16.4)] },
    ),
  );
  white(b, pose(cyl(0.08, 0.08, 1, 6, false, 1), { p: [SHIP.x - 3.4, y0 + 0.5, zOf(16.4)] }));
  for (const [dx, du] of [
    [-4.6, 19.4],
    [-5.4, 18.6],
    [5.6, 15.9],
  ] as const)
    dark(b, rod([SHIP.x + dx, y0, zOf(du)], [SHIP.x + dx, y0 + 3.2, zOf(du)], 0.015, 4));
  return stub;
};

/** The rotating parts of a radar (the origin is on the axis of rotation): base box, horizontal slotted antenna. */
const radar = (len: number, at: V3, mk: (seed: number) => PropBuilder): Group => {
  const b = mk(len * 10);
  dark(b, pose(bevelBox(0.5, 0.35, 0.5, 0.03), { p: [0, 0.17, 0] }));
  white(b, pose(bevelBox(len, 0.28, 0.3, 0.05), { p: [0, 0.5, 0.05] }));
  const g = new Group();
  g.add(b.build([len, 0.7, 0.6], []));
  g.position.set(...at);
  g.name = 'ship-radar';
  return g;
};

/** Chimney: On the top of the living building on the top floor, behind the cab, the box-shaped chimney slopes back (the company color is dark green), with a green diamond-shaped logo on a white stripe, a black top, and three exhaust pipes on the top. */
const funnel = (b: PropBuilder) => {
  const y0 = floorOf(STOREYS.length),
    rake = 0.8,
    prof = (a: number, c: number, lo: number, hi: number, grow = 0) => {
      const k = (y: number) => (rake * (y - y0)) / 7;
      return [
        [a - k(lo) - grow, lo],
        [c - k(lo) + grow, lo],
        [c - k(hi) + grow, hi],
        [a - k(hi) - grow, hi],
      ] as const;
    },
    put = (geo: BufferGeometry) =>
      pose(geo, { p: [SHIP.x, 0, SHIP.sternZ], r: [0, -Math.PI / 2, 0] });
  b.add(
    'paint_green',
    put(slab(prof(11.4, 15, y0, y0 + 6.2), 3.4, 0.05)),
    [1.1, 1.3, 1.15],
    WEATHERED,
  );
  b.add(
    'paint_white',
    put(slab(prof(11.4, 15, y0 + 3.0, y0 + 5.2, 0.03), 3.46, 0.02)),
    HOUSE_WHITE,
    CLEAN,
  );
  b.add(
    'steel_dark',
    put(slab(prof(11.4, 15, y0 + 6.2, y0 + 7, 0.02), 3.44, 0.02)),
    [0.4, 0.4, 0.4],
    CLEAN,
  );
  for (const s of [-1, 1])
    b.add(
      'hull_plate',
      pose(box(1.2, 1.2, 0.04, Infinity), {
        p: [SHIP.x + s * 1.75, y0 + 4.1, zOf(13.2 - 0.47)],
        r: [0, (s * Math.PI) / 2, Math.PI / 4],
      }),
      HULL_GREEN,
      CLEAN,
    );
  for (const [dx, r] of [
    [-0.6, 0.28],
    [0.6, 0.28],
    [0, 0.16],
  ] as const)
    dark(b, pose(cyl(r, r, 1.4, 12, true, 1), { p: [SHIP.x + dx, y0 + 7.4, zOf(12.6)] }));
};

/** Free-fall lifeboat: A tilted frame (two slide rails, extending outside the stern sealing plate) behind the living building, with a fully enclosed orange lifeboat on top, with the bow facing down toward the stern. */
const lifeboat = (b: PropBuilder) => {
  const top: V3 = [SHIP.x, floorOf(2) + 0.2, zOf(STOREYS[1].u0 - 0.1)],
    foot: V3 = [SHIP.x, shellTop(0) + 0.5, zOf(-0.8)],
    pitch = Math.atan2(top[1] - foot[1], top[2] - foot[2]),
    along = (u: number): V3 => {
      const t = (zOf(u) - foot[2]) / (top[2] - foot[2]);
      return [foot[0], foot[1] + (top[1] - foot[1]) * t, zOf(u)];
    };
  for (const s of [-1, 1]) {
    galv(
      b,
      rod([top[0] + s * 0.9, top[1], top[2]], [foot[0] + s * 0.9, foot[1], foot[2]], 0.12, 6),
    );
    for (const u of [1.2, 5]) {
      const p = along(u);
      galv(b, rod([p[0] + s * 0.9, p[1], p[2]], [p[0] + s * 0.9, deckAt(u), p[2]], 0.1, 6));
    }
  }
  const len = 8,
    profile = Array.from({ length: 11 }, (_, i) => {
      const t = i / 10;
      return [1.3 * Math.sin(Math.PI * (0.06 + 0.88 * t)) ** 0.6, (t - 0.5) * len] as const;
    }),
    mid: V3 = [(top[0] + foot[0]) / 2, (top[1] + foot[1]) / 2 + 1.25, (top[2] + foot[2]) / 2];
  orange(b, pose(lathe(profile, 18), { p: mid, r: [Math.PI / 2 - pitch, 0, 0], s: [1, 1, 0.95] }));
  b.add(
    'glass',
    pose(box(2.45, 0.35, 3.6, Infinity), {
      p: [mid[0], mid[1] + 0.55, mid[2] + 0.6],
      r: [-pitch, 0, 0],
    }),
    UNTINTED,
    CLEAN,
  );
};

/** Boat deck: a platform extending outward from both sides of the roof of the first-floor living building (to the side of the ship), with diagonal braces below (supported between windows) and railings on the outside; rescue boats and life rafts are placed on it. */
const boatDecks = (b: PropBuilder) => {
  const { u0, u1, inner, outer } = BOAT_DECK,
    y = floorOf(2) + 0.08,
    z0 = zOf(u0),
    z1 = zOf(u1);
  for (const s of [-1, 1]) {
    white(
      b,
      pose(box(outer - inner, 0.15, u1 - u0, 4), {
        p: [SHIP.x + (s * (inner + outer)) / 2, y, (z0 + z1) / 2],
      }),
    );
    for (const u of [11.8, 16.2, 18.4])
      white(
        b,
        rod(
          [SHIP.x + s * STOREYS[1].half, y - 1.6, zOf(u)],
          [SHIP.x + s * (outer - 0.1), y - 0.05, zOf(u)],
          0.07,
          5,
        ),
      );
    railAlong(b, [
      [SHIP.x + s * (outer - 0.05), y + 0.07, z0],
      [SHIP.x + s * (outer - 0.05), y + 0.07, z1],
    ]);
  }
};

/** Rescue boat: an orange boat (with pontoon) in a bracket on the port side boat deck, and a davit at the back (the pole is outside the living building wall). */
const rescueBoat = (b: PropBuilder) => {
  const y = floorOf(2) + 0.15,
    x = SHIP.x + 8.75,
    z = zOf(16.5),
    // Stern width, bow tip: half width along the length of the boat (u from −2.3 stern to 2.3 bow)
    hull = [
      [0.7, -2.3],
      [0.9, -1.4],
      [0.92, 0.2],
      [0.72, 1.3],
      [0.3, 2.05],
      [0.02, 2.3],
    ] as const;
  galv(b, pose(box(1.4, 0.5, 3.4, Infinity), { p: [x, y + 0.25, z] }));
  orange(b, pose(lathe(hull, 14), { p: [x, y + 0.95, z], ...ALONG_Z, s: [1, 1, 0.55] }));
  b.add(
    'polymer_black',
    pose(
      lathe(
        hull.map(([r, h]) => [r + 0.08, h] as const),
        14,
      ),
      { p: [x, y + 1.15, z], ...ALONG_Z, s: [1, 1, 0.22] },
    ),
    UNTINTED,
    CLEAN,
  );
  const post: V3 = [SHIP.x + 8.2, y, zOf(19)];
  yellow(b, pose(cyl(0.18, 0.22, 3.4, 10, false, 1), { p: [post[0], y + 1.7, post[2]] }));
  yellow(b, rod([post[0], y + 3.3, post[2]], [x, y + 3.9, z + 0.4], 0.12, 6));
  dark(b, rod([x, y + 3.8, z + 0.4], [x, y + 1.6, z + 0.4], 0.01, 3));
};

/** Life raft: a white raft bucket on the deck of a two-sided boat, one bucket and one bracket. */
const liferafts = (b: PropBuilder) => {
  for (const s of [-1, 1])
    for (const u of [10.8, 12.4]) {
      const x = SHIP.x + s * 9.2,
        y = floorOf(2) + 0.15,
        z = zOf(u);
      dark(b, pose(box(0.8, 0.3, 1.3, Infinity), { p: [x, y + 0.15, z] }));
      b.add(
        'paint_white',
        pose(cyl(0.34, 0.34, 1.25, 14, false, 1), { p: [x, y + 0.62, z], ...ALONG_Z }),
        [0.98, 0.98, 0.98],
        CLEAN,
      );
    }
};

/** Material crane: On the starboard side, on the main deck in front of the accommodation building, the column and boom are stowed on the front shelf. */
const provisionCrane = (b: PropBuilder) => {
  const x = SHIP.x - 6.8,
    y = deckTop(23, x - SHIP.x),
    z = zOf(23),
    yel = (geo: BufferGeometry) => yellow(b, geo);
  yel(pose(cyl(0.38, 0.45, 2.6, 14, false, 1), { p: [x, y + 1.3, z] }));
  yel(pose(bevelBox(1.0, 0.9, 1.3, 0.04), { p: [x, y + 3.0, z] }));
  // The jib rests in front of the coaming of the first bay (coaming from u 29.4)
  yel(rod([x, y + 3.2, z + 0.3], [x + 0.2, y + 2.3, zOf(28)], 0.16, 8));
  yel(pose(box(0.2, 2.1, 0.2, Infinity), { p: [x + 0.2, y + 1.05, zOf(28.2)] }));
  dark(b, rod([x + 0.2, y + 2.25, zOf(27.9)], [x + 0.2, y + 1.6, zOf(27.9)], 0.01, 3));
};

/** The mooring deck at the stern (the outer ring is the bulwark, see cargo-ship-hull.ts): two cable winches, four sets of bitts, and fairleads on the bulwark; the ship's name and port of registry are on the sealing plate. */
const sternDeck = (b: PropBuilder) => {
  for (const s of [-1, 1]) {
    winch(b, SHIP.x + s * 4, 4.4);
    bitts(b, SHIP.x + s * 6.6, 1.6, false);
    bitts(b, SHIP.x + s * 7.6, 6.6);
    for (const { u, dy } of FAIRLEADS.filter((f) => f.u < SHIP.poop.to))
      chock(b, u, deckAt(u) + dy, s);
  }
  const y = shellTop(0);
  b.label(
    NAME.ship,
    1.0,
    { p: [SHIP.x, y - 1.5, zOf(0) - 0.03], r: [0, Math.PI, 0] },
    PAINTED_TEXT,
  );
  b.label(
    NAME.port,
    0.6,
    { p: [SHIP.x, y - 2.6, zOf(0) - 0.03], r: [0, Math.PI, 0] },
    PAINTED_TEXT,
  );
};

/** Floodlights from the front and sides of the living building to the deck. */
const floodlights = (b: PropBuilder) => {
  for (const x of [-6, -2, 2, 6]) {
    const p: V3 = [SHIP.x + x, floorOf(STOREYS.length - 1) + 0.4, zOf(TOP.u1) + 0.25];
    dark(b, pose(box(0.5, 0.35, 0.3, Infinity), { p }));
    b.glow(pose(box(0.42, 0.28, 0.02, Infinity), { p: [p[0], p[1], p[2] + 0.16] }), 0xfff1d6, 5);
  }
};

/** Collision box of the superstructure (world coordinates {min, max}): accommodation building, wheelhouse, bridge wing, two-sided boat deck, and chimney. */
export const houseColliders = () => {
  const x = SHIP.x,
    b3 = (x0: number, y0: number, u0: number, x1: number, y1: number, u1: number) => ({
      min: [x0, y0, zOf(u0)],
      max: [x1, y1, zOf(u1)],
    }),
    { u0, u1, half, wing } = BRIDGE;
  return [
    b3(x - 8, BASE, HOUSE.u0, x + 8, BRIDGE_Y, HOUSE.u1),
    b3(x - half, BRIDGE_Y, u0, x + half, ROOF_Y, u1),
    b3(x - wing, BRIDGE_Y - 0.1, u1 - 2.6, x + wing, BRIDGE_Y + 1.2, u1),
    b3(
      x - BOAT_DECK.outer,
      floorOf(2) - 0.1,
      BOAT_DECK.u0,
      x + BOAT_DECK.outer,
      floorOf(2) + 1.2,
      BOAT_DECK.u1,
    ),
    b3(x - 1.7, BRIDGE_Y, 10.5, x + 1.7, BRIDGE_Y + 7.4, 15),
  ];
};

/**
 * Superstructure. radars is the part where the two radars will turn (X-band, S-band, the caller turns every frame); light is the position of the radar masthead deck lighting.
 */
export const buildHouse = (b: PropBuilder, mk: (seed: number) => PropBuilder) => {
  STOREYS.forEach((_, i) => tier(b, i));
  wheelhouse(b);
  wings(b);
  houseNames(b);
  const { pivots, light } = mast(b);
  funnel(b);
  lifeboat(b);
  boatDecks(b);
  rescueBoat(b);
  liferafts(b);
  provisionCrane(b);
  sternDeck(b);
  floodlights(b);
  return { radars: [radar(2.4, pivots[0]!, mk), radar(3.6, pivots[1]!, mk)], light };
};

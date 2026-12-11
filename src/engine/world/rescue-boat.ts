/**
 * Evacuation response boat: a 7.5 m class rescue rigid bottom inflatable boat (RIB).
 *
 * The shape of the ship is defined by an analytical formula, not a table of positions: the parallel midbody is folded into the bow according to an ellipse; the keel is lifted from x 1 m to the bow according to a power function; the bottom lift angle of the bottom is 24°.
 * The pontoon rides on the outside of the deck edge and has a diameter of 0.6 m. It is closed on the center line of the bow and the stern extends beyond the stern plate to form a closed tip.
 * The layout is based on a common center console rescue boat: the driving station is forward, and there is an aluminum tube sunshade ceiling (radar, mast light, flashlight, and antenna are all installed on the ceiling).
 * There is a standing frame (with cushion and storage box seat) behind the bridge, an anchor hatch cover at the bow, and a high-power outboard motor in the middle of the stern.
 * Local coordinates: x toward the bow, y toward the top (0 is the waterline), z toward starboard.
 */
import type { GameContext } from '../context';
import {
  PropBuilder,
  bevelBox,
  box,
  cyl,
  pose,
  ring,
  rod,
  slab,
  smooth,
  type RGB,
  type V3,
} from '../props/kit';
import { BufferAttribute, BufferGeometry, Group } from '../three/binds';
import type { Lamps } from './lamps';

const WHITE: RGB = [1, 1, 1];
const HULL_WHITE: RGB = [0.93, 0.94, 0.95];
const ALU: RGB = [0.86, 0.87, 0.89];
/** Distressing: There is no "ground" darkness on the ship (the waterline is not the ground). */
const CLEAN = { ground: 0 };

/** Main dimensions of the hull: transom, x of the bow, half width of the parallel midbody, where it ends, angle of heel. */
const HULL = {
  stern: -3.2,
  bow: 3.75,
  half: 1.07,
  parallelTo: 0.8,
  deadrise: (24 * Math.PI) / 180,
};
/** The radius of the buoy, the distance between the center of the buoy and the edge of the deck (outward, upward), and how long the tail end extends beyond the stern plate. */
const TUBE = { r: 0.3, out: 0.17, up: 0.17, tail: 0.55 };
/** The deck is high (above the waterline). */
const DECK_Y = 0.24;
/** The radius of cables and slings (mooring.ts uses the same thickness). */
export const ROPE_R = 0.016;

/** Cross-section of the hull at x: half width w, keel height, bilge height (the bottom turns to the side at 0.85 w), deck side height. The keel is not higher than the gunwale. */
const hullAt = (x: number) => {
  const { bow, half, parallelTo } = HULL,
    k = Math.max(0, (x - parallelTo) / (bow - parallelTo)),
    w = half * Math.sqrt(Math.max(0, 1 - k * k)),
    rise = Math.max(0, (x - 1) / (bow - 1)),
    sheer = 0.26 + 0.18 * Math.min(1, Math.max(0, (x - 0.5) / (bow - 0.5))) ** 1.5,
    keel = Math.min(sheer - 0.06, -0.48 + 0.95 * rise ** 2.2);
  return {
    w,
    keel,
    chine: Math.min(sheer - 0.03, keel + w * 0.85 * Math.tan(HULL.deadrise)),
    sheer,
  };
};
/** The half-width of the inside of the hull at y height (the intersection of the section fold line keel → bilge → gunwale and the horizontal line); y is 0 below the keel. */
const beamAt = (x: number, y: number) => {
  const { w, keel, chine, sheer } = hullAt(x);
  if (y <= keel) return 0;
  if (y <= chine) return (0.85 * w * (y - keel)) / Math.max(1e-6, chine - keel);
  return 0.85 * w + 0.15 * w * Math.min(1, (y - chine) / Math.max(1e-6, sheer - chine));
};
/** Take 24 sections along the length of the ship (the bow is denser). */
const STATIONS = Array.from(
  { length: 24 },
  (_, i) => HULL.stern + (HULL.bow - HULL.stern) * (1 - (1 - i / 23) ** 1.4),
);

/** A grid of (rows + 1) × (cols + 1) vertices connected to form a triangle. */
const grid = (pos: number[], uv: number[], rows: number, cols: number) => {
  const index: number[] = [];
  for (let i = 0; i < rows; i += 1) {
    for (let k = 0; k < cols; k += 1) {
      const a = i * (cols + 1) + k,
        b = a + cols + 1;
      index.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(index);
  return smooth(geo);
};

/** A strip: take two points from and to along each section of xs, and the triangle faces the side of (to − from) × x (flip over). */
const strip = (
  xs: readonly number[],
  from: (x: number) => V3,
  to: (x: number) => V3,
  flip: boolean,
) => {
  const pos: number[] = [],
    uv: number[] = [];
  for (const x of xs) {
    const [a, b] = flip ? [to(x), from(x)] : [from(x), to(x)];
    pos.push(...a, ...b);
    uv.push(x, a[1] + a[2], x, b[1] + b[2]);
  }
  return grid(pos, uv, xs.length - 1, 1);
};

/** Hull: dark antifouling paint on the bottom, white sides and stern; the deck is trimmed according to the inside of the hull, and an anchor hatch cover on the bow is connected to the pontoon. */
const hull = (b: PropBuilder) => {
  for (const s of [-1, 1]) {
    const keel = (x: number): V3 => [x, hullAt(x).keel, 0],
      chine = (x: number): V3 => [x, hullAt(x).chine, s * hullAt(x).w * 0.85],
      sheer = (x: number): V3 => [x, hullAt(x).sheer, s * hullAt(x).w];
    b.add('polymer_black', strip(STATIONS, keel, chine, s < 0), WHITE, { blotch: 0.2, ...CLEAN });
    b.add('paint_white', strip(STATIONS, chine, sheer, s < 0), HULL_WHITE, {
      streaks: 0.25,
      ...CLEAN,
    });
  }
  const t = hullAt(HULL.stern),
    transom: Array<readonly [number, number]> = [
      [-t.w, t.sheer],
      [-t.w * 0.85, t.chine],
      [0, t.keel],
      [t.w * 0.85, t.chine],
      [t.w, t.sheer],
    ];
  b.add(
    'paint_white',
    pose(slab(transom, 0.05), { p: [HULL.stern, 0, 0], r: [0, Math.PI / 2, 0] }),
    HULL_WHITE,
    {
      streaks: 0.35,
      ...CLEAN,
    },
  );
  const deckXs = STATIONS.filter((x) => beamAt(x, DECK_Y) > 0.12),
    outline: Array<readonly [number, number]> = [
      ...deckXs.map((x) => [x, beamAt(x, DECK_Y) - 0.02] as const),
      ...deckXs.toReversed().map((x) => [x, -(beamAt(x, DECK_Y) - 0.02)] as const),
    ];
  b.add(
    'rubber',
    pose(slab(outline, 0.03), { p: [0, DECK_Y, 0], r: [Math.PI / 2, 0, 0] }),
    [0.5, 0.52, 0.55],
    {
      blotch: 0.3,
      ...CLEAN,
    },
  );
  // Anchor hatch cover: from the front edge of the deck to the bow, with high sides, covering the opening between the pontoons (upwards: the starboard side is in front)
  const lid = STATIONS.filter((x) => x >= deckXs.at(-1)! - 0.1);
  b.add(
    'paint_white',
    strip(
      lid,
      (x) => [x, hullAt(x).sheer, hullAt(x).w],
      (x) => [x, hullAt(x).sheer, -hullAt(x).w],
      false,
    ),
    HULL_WHITE,
    { streaks: 0.2, ...CLEAN },
  );
};

/** The centerline of the pontoon is at starboard (side 1) or port (−1) x: center and radius. When x = bow, both sides of the ship fall on the center line. */
const tubeAtX = (x: number, side: number): { p: V3; r: number } => {
  const h = hullAt(Math.max(HULL.stern, x)),
    z = side * (h.w + TUBE.out * Math.min(1, h.w / 0.3)),
    taper = Math.min(1, (x - (HULL.stern - TUBE.tail)) / TUBE.tail);
  return { p: [x, h.sheer + TUBE.up, z], r: TUBE.r * Math.sqrt(Math.max(0, taper)) };
};
/** Centerline of the pontoon: t runs from 0 (starboard stern tip) through 0.5 (ship bow) to 1 (port port stern tip); points should be chosen closer together near the bow. */
const tubeAt = (t: number) => {
  const u = t < 0.5 ? t * 2 : (1 - t) * 2,
    x0 = HULL.stern - TUBE.tail;
  return tubeAtX(x0 + (HULL.bow - x0) * (1 - (1 - u) ** 1.6), t < 0.5 ? 1 : -1);
};

/** Float: sweep a circular cross-section along the center line (the cross-section is vertical, and the transverse direction is the normal direction of the horizontal plane facing inward and outward), the two ends are pointed, and the bow is closed on the center line. */
const tubes = (b: PropBuilder) => {
  const steps = 140,
    seg = 14,
    pos: number[] = [],
    uv: number[] = [];
  for (let i = 0; i <= steps; i += 1) {
    const t = i / steps,
      { p, r } = tubeAt(t),
      q = tubeAt(Math.min(1, t + 1e-3)).p,
      o = tubeAt(Math.max(0, t - 1e-3)).p,
      len = Math.hypot(q[0] - o[0], q[2] - o[2]) || 1,
      nx = -(q[2] - o[2]) / len,
      nz = (q[0] - o[0]) / len;
    for (let k = 0; k <= seg; k += 1) {
      const a = (k / seg) * Math.PI * 2;
      pos.push(p[0] + nx * Math.cos(a) * r, p[1] + Math.sin(a) * r, p[2] + nz * Math.cos(a) * r);
      uv.push(t * 15, k / seg);
    }
  }
  b.add('paint_orange', grid(pos, uv, steps, seg), [1.04, 0.97, 0.94], {
    blotch: 0.22,
    streaks: 0.15,
    ...CLEAN,
  });
};

/** Molded handrails on the pontoon: five black semicircular handles on each side, standing on the top of the pontoon and following the direction of the pontoon. */
const HANDLE_XS = [-2.4, -1.3, -0.2, 0.9, 2.0];
const handles = (b: PropBuilder) => {
  for (const x of HANDLE_XS) {
    for (const s of [-1, 1]) {
      const { p, r } = tubeAtX(x, s),
        ahead = tubeAtX(x + 0.05, s).p,
        yaw = Math.atan2(-(ahead[2] - p[2]), ahead[0] - p[0]);
      // First stand it up (turn the torus to xy), and then turn it according to the direction of the float.
      const loop = pose(ring(0.08, 0.016, 10, 5), { r: [Math.PI / 2, 0, 0] });
      b.add(
        'polymer_black',
        pose(loop, { p: [p[0], p[1] + r, p[2]], r: [0, yaw, 0] }),
        WHITE,
        CLEAN,
      );
    }
  }
};

/** Position and dimensions of the bridge (x center, depth along x, width along z, height). */
const HELM = { x: 1.0, d: 0.9, w: 0.95, h: 1.1 };

/** Driver's station: platform body, instrument panel slanted toward the driver, three low windshields wrapped back, and RESCUE written on the front. */
const helmConsole = (b: PropBuilder) => {
  const { x, d, w, h } = HELM,
    top = DECK_Y + h;
  b.add(
    'paint_white',
    pose(bevelBox(d, h, w, 0.05), { p: [x, DECK_Y + h / 2, 0] }),
    HULL_WHITE,
    CLEAN,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.4, 0.03, w - 0.12, 0.01), { p: [x - 0.1, top + 0.09, 0], r: [0, 0, 0.5] }),
    WHITE,
    CLEAN,
  );
  for (const [z, yaw, span] of [
    [0, 0, 0.6],
    [-0.38, 0.55, 0.3],
    [0.38, -0.55, 0.3],
  ] as const) {
    const fx = x + d / 2 - 0.06 - (z ? 0.12 : 0);
    b.add(
      'glass',
      pose(box(0.015, 0.3, span, Infinity), { p: [fx, top + 0.15, z], r: [0, yaw, 0.28] }),
      WHITE,
      CLEAN,
    );
  }
  b.label(
    'RESCUE',
    0.14,
    { p: [x + d / 2 + 0.003, DECK_Y + 0.7, 0], r: [0, Math.PI / 2, 0] },
    { color: 'red' },
  );
};

/** Rudder and throttle: The steering wheel is mounted on the rear wall of the bridge, and the steering axis is perpendicular to the rear wall; the throttle is a side-mounted handle on the starboard side wall of the platform. */
const helmControls = (b: PropBuilder) => {
  const { x, d, w, h } = HELM,
    back = x - d / 2,
    wheelY = DECK_Y + h - 0.12;
  b.add(
    'polymer_black',
    pose(ring(0.17, 0.016, 20, 6), { p: [back - 0.07, wheelY, -0.1], r: [0, 0, Math.PI / 2] }),
    WHITE,
    CLEAN,
  );
  b.add('steel_galv', rod([back, wheelY, -0.1], [back - 0.07, wheelY, -0.1], 0.02, 6), ALU, CLEAN);
  b.add(
    'polymer_black',
    pose(bevelBox(0.2, 0.18, 0.06, 0.01), { p: [back + 0.18, wheelY - 0.05, w / 2 + 0.03] }),
    WHITE,
    CLEAN,
  );
  b.add(
    'steel_galv',
    rod(
      [back + 0.18, wheelY - 0.02, w / 2 + 0.06],
      [back + 0.05, wheelY + 0.12, w / 2 + 0.1],
      0.013,
      6,
    ),
    ALU,
    CLEAN,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.05, 0.05, 0.12, 0.02), { p: [back + 0.05, wheelY + 0.12, w / 2 + 0.1] }),
    WHITE,
    CLEAN,
  );
};

/** Sunshade roof: x (front and rear), z (left and right) and top height of four columns. */
const TTOP = { x0: 0.6, x1: 1.4, z: 0.42, y: 2.3 };

/** Ceiling: four aluminum columns stand at the four corners of the driver's platform, and the canopy extends back over the driver's head; the canopy has a radome, mast, and two whip antennas; a lifebuoy is hung on the rear column. */
const tTop = (b: PropBuilder) => {
  const { x0, x1, z, y } = TTOP,
    foot = DECK_Y + HELM.h,
    alu = (a: V3, c: V3, r = 0.024) => b.add('steel_galv', rod(a, c, r, 8), ALU, CLEAN);
  for (const x of [x0, x1]) {
    for (const s of [-1, 1]) alu([x, foot, s * z], [x, y, s * z]);
    alu([x, y, -z], [x, y, z]);
  }
  for (const s of [-1, 1]) alu([x0 - 0.7, y, s * z], [x1, y, s * z]);
  b.add(
    'paint_white',
    pose(bevelBox(x1 - x0 + 0.95, 0.05, 2 * z + 0.4, 0.02), {
      p: [(x0 + x1) / 2 - 0.32, y + 0.05, 0],
    }),
    HULL_WHITE,
    CLEAN,
  );
  b.add(
    'paint_white',
    pose(cyl(0.3, 0.3, 0.22, 22, false, 1), { p: [(x0 + x1) / 2 + 0.1, y + 0.185, 0] }),
    HULL_WHITE,
    CLEAN,
  );
  alu([x0 - 0.45, y + 0.075, 0.25], [x0 - 0.45, y + 0.8, 0.25], 0.018);
  for (const s of [-1, 1]) {
    b.add(
      'polymer_black',
      rod([x1 + 0.1, y + 0.075, s * (z + 0.12)], [x1 + 0.06, y + 2.0, s * (z + 0.14)], 0.007, 4),
      WHITE,
      CLEAN,
    );
  }
  // The lifebuoy is hung on the bracket on the outside of the port rear pillar.
  alu([x0, 1.75, -z], [x0, 1.75, -z - 0.12], 0.015);
  b.add(
    'paint_orange',
    pose(ring(0.29, 0.055, 18, 6), { p: [x0, 1.48, -z - 0.17], r: [Math.PI / 2, 0, 0] }),
    [1.1, 1, 1],
    CLEAN,
  );
};

/** Standing frame: The soft cushion for the driver to stand on is placed across two risers, with a storage box used as a seat below and an armrest at the back. */
const leaningPost = (b: PropBuilder) => {
  const x = -0.15,
    alu = (a: V3, c: V3, r = 0.022) => b.add('steel_galv', rod(a, c, r, 8), ALU, CLEAN);
  b.add(
    'paint_white',
    pose(bevelBox(0.55, 0.5, 0.85, 0.04), { p: [x - 0.1, DECK_Y + 0.25, 0] }),
    HULL_WHITE,
    CLEAN,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.5, 0.08, 0.82, 0.03), { p: [x - 0.1, DECK_Y + 0.54, 0] }),
    WHITE,
    CLEAN,
  );
  for (const s of [-1, 1]) {
    alu([x - 0.3, DECK_Y + 0.5, s * 0.36], [x - 0.3, DECK_Y + 1.05, s * 0.36]);
    alu([x - 0.3, DECK_Y + 1.05, s * 0.36], [x - 0.45, DECK_Y + 1.05, s * 0.36]);
  }
  alu([x - 0.45, DECK_Y + 1.05, -0.36], [x - 0.45, DECK_Y + 1.05, 0.36]);
  b.add(
    'polymer_black',
    pose(bevelBox(0.16, 0.22, 0.8, 0.05), { p: [x - 0.22, DECK_Y + 0.85, 0], r: [0, 0, 0.12] }),
    WHITE,
    CLEAN,
  );
};

/** Outboard motor: The plywood attached to the stern plate, fairing, middle section, and gear box; the anti-corrosion plate is flush with the bottom of the boat, and the skeg and propeller hub are below it. There is one in the middle of the tailgate. */
const outboard = (b: PropBuilder) => {
  const ax = HULL.stern - 0.42,
    plate = hullAt(HULL.stern).keel + 0.02,
    black = (geo: BufferGeometry) => b.add('polymer_black', geo, WHITE, CLEAN);
  b.add(
    'steel_dark',
    pose(box(0.3, 0.4, 0.4, Infinity), { p: [HULL.stern - 0.15, 0.1, 0] }),
    WHITE,
    CLEAN,
  );
  black(pose(bevelBox(0.8, 0.9, 0.58, 0.12), { p: [ax - 0.08, plate + 1.42, 0] }));
  black(pose(bevelBox(0.34, 0.98, 0.2, 0.04), { p: [ax, plate + 0.48, 0] }));
  black(pose(box(0.52, 0.02, 0.32, Infinity), { p: [ax + 0.02, plate, 0] }));
  black(pose(bevelBox(0.6, 0.2, 0.16, 0.06), { p: [ax + 0.04, plate - 0.13, 0] }));
  black(pose(box(0.22, 0.24, 0.035, Infinity), { p: [ax - 0.06, plate - 0.34, 0] }));
  b.add(
    'steel_dark',
    pose(cyl(0.07, 0.05, 0.16, 12, false, 1), {
      p: [ax - 0.33, plate - 0.13, 0],
      r: [0, 0, Math.PI / 2],
    }),
    WHITE,
    CLEAN,
  );
  for (const s of [-1, 1]) {
    b.label(
      '300',
      0.11,
      { p: [ax - 0.1, plate + 1.55, s * 0.291], r: [0, s > 0 ? 0 : Math.PI, 0] },
      { color: 'white' },
    );
  }
};
/** How deep below the waterline is the lowest point of the boat (the base of the skeg). */
export const BOAT_DRAFT = -(hullAt(HULL.stern).keel + 0.02 - 0.46);

/** There are two points on the buoy where the cable passes: the inner shoulder of the buoy (at 45°) and the top of the buoy, both of which are one rope radius from the surface of the buoy. */
const overTube = (x: number, side: number, toward: number): V3[] => {
  const { p, r } = tubeAtX(x, side),
    k = r + ROPE_R + 0.005,
    c = Math.SQRT1_2;
  return [
    [p[0], p[1] + k * c, p[2] - side * toward * k * c],
    [p[0], p[1] + k, p[2]],
  ];
};
/** The points at which the two cables are on the ship (from the bitts and over the buoys): the bow cable passes over the bow from the pilings on the anchor hatch cover, and the stern cable passes from the starboard stern pile over the starboard buoy. */
const bowTop = tubeAtX(HULL.bow, 1);
export const BOAT_LINES = {
  bow: [
    [HULL.bow - 0.5, hullAt(HULL.bow - 0.5).sheer, 0],
    [
      bowTop.p[0] - (bowTop.r + ROPE_R) * Math.SQRT1_2,
      bowTop.p[1] + (bowTop.r + ROPE_R) * Math.SQRT1_2,
      0,
    ],
    [bowTop.p[0], bowTop.p[1] + bowTop.r + ROPE_R + 0.005, 0],
  ] as V3[],
  stern: [[-2.85, DECK_Y, 0.78] as V3, ...overTube(-2.85, 1, 1)],
};

/** The biting piles on the deck, the stern tow pile, and the two large fenders on the starboard side (the dock side) are hung from the handrail. */
const fittings = (b: PropBuilder) => {
  const alu = (geo: BufferGeometry) => b.add('steel_galv', geo, ALU, CLEAN),
    cleat = ([x, y, z]: V3, yaw = 0) => {
      alu(pose(bevelBox(0.25, 0.035, 0.05, 0.012), { p: [x, y + 0.07, z], r: [0, yaw, 0] }));
      alu(
        pose(box(0.035, 0.06, 0.12, Infinity), {
          p: [x, y + 0.03, z],
          r: [0, yaw + Math.PI / 2, 0],
        }),
      );
    };
  cleat(BOAT_LINES.bow[0]!);
  cleat(BOAT_LINES.stern[0]!);
  cleat([BOAT_LINES.stern[0]![0], DECK_Y, -BOAT_LINES.stern[0]![2]]);
  alu(pose(cyl(0.05, 0.05, 0.32, 12, false, 1), { p: [-2.55, DECK_Y + 0.16, 0] }));
  alu(rod([-2.55, DECK_Y + 0.25, -0.12], [-2.55, DECK_Y + 0.25, 0.12], 0.018, 6));
  for (const x of [HANDLE_XS[1]!, HANDLE_XS[3]!]) {
    const { p, r } = tubeAtX(x, 1),
      fz = p[2] + r + FENDER.r,
      top: V3 = [x, p[1] - 0.2, fz];
    b.add(
      'polymer_black',
      pose(cyl(FENDER.r, FENDER.r, FENDER.len, 16, false, 2), {
        p: [x, top[1] - FENDER.len / 2, fz],
      }),
      WHITE,
      CLEAN,
    );
    // The hanging rope is pulled from the top of the fender to the handrail (outside and above the buoy) without passing through the buoy.
    b.add('rope', rod(top, [x, p[1] + r * 0.75, p[2] + r * 0.75], 0.009, 4), WHITE, CLEAN);
  }
};
/** Fender: radius, length. */
const FENDER = { r: 0.15, len: 0.6 };
/** How far is the outermost edge of the starboard side of the ship (the fender skin) from the centerline of the ship: when berthing, it should be farther away from the shore wall than this. */
export const BOAT_REACH = tubeAtX(0, 1).p[2] + TUBE.r + 2 * FENDER.r;

/** Lights: white mast light on the roof mast (always on), amber rescue flashing light on the rear edge of the canopy, red and green side lights on both sides of the bridge. */
const boatLamps = (lamps: Lamps) => {
  const { x0, y } = TTOP,
    side = HELM.w / 2 + 0.005,
    dot = (p: V3, r: number) => pose(cyl(r, r, r * 1.5, 8, false, 1), { p });
  lamps.add(dot([x0 - 0.45, y + 0.83, 0.25], 0.035), [9, 9, 8.5]);
  lamps.add(dot([x0 - 0.75, y + 0.13, -0.3], 0.07), [11, 5.2, 0.8], 1.3, 0, 0.1);
  lamps.add(dot([HELM.x + 0.2, DECK_Y + 0.95, -side], 0.03), [9, 0.6, 0.4]);
  lamps.add(dot([HELM.x + 0.2, DECK_Y + 0.95, side], 0.03), [0.6, 8, 2.4]);
};

/** The local bounding box of the ship (for collision): from the outboard motor to the outer skin of the bow pontoon, the width to the outer edge of the pontoon, and the height from a point below the waterline to above the deck. */
export const BOAT_BOX = {
  min: [HULL.stern - TUBE.tail - 0.4, -0.1, -(HULL.half + TUBE.out + TUBE.r)] as V3,
  max: [HULL.bow + TUBE.r, 0.9, HULL.half + TUBE.out + TUBE.r] as V3,
};

/**
 * Build a response boat. Return the root (the layer that is placed into the scene) and the hull (the layer that undulates and sways with the waves, and the lights are hung below it).
 * A separate batch of lamps is required for the ship (shared for time and perspective lights).
 */
export const buildRescueBoat = (ctx: GameContext, lamps: Lamps) => {
  const b = new PropBuilder(ctx, 7_301);
  hull(b);
  tubes(b);
  handles(b);
  helmConsole(b);
  helmControls(b);
  tTop(b);
  leaningPost(b);
  outboard(b);
  fittings(b);
  const size = [0, 1, 2].map((i) => BOAT_BOX.max[i]! - BOAT_BOX.min[i]!) as unknown as V3,
    hullGroup = b.build(size, []);
  boatLamps(lamps);
  const lampMesh = lamps.build();
  if (lampMesh) hullGroup.add(lampMesh);
  const root = new Group();
  root.name = 'boat';
  root.add(hullGroup);
  root.userData['noMerge'] = true;
  return { root, hull: hullGroup };
};

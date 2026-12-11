/**
 * Stockyards at Berth 4 (fences x −38..30, z −30..28, outside storage sheds).
 *
 * Layout: Coming in from the west gate is an east-west main lane (z 2..8), which leads all the way to the front of the pier; coming out of the north gate (x −7..−3) is a north-south lane.
 * After passing the main lane, go eastward by 1.5 m, widen to 5 m, and aim at the north gate of the warehouse (x −6..−1). The two lanes intersect. The boxes are stacked in a north-south direction (staggered from the east-west boxes in the north yard):
 * - Northwest box block: three columns, with passages of 7 m and 6 m between the columns. The two east columns are cut off halfway, leaving an east-west passage, and the one at the north end touches the fence;
 * - Northeast box block: There is a walkway between two single-layer 40-foot boxes, and the stairs climb up from the main lane to the west one. The top of the box is the commanding height, and behind it is a row of two-layer boxes;
 * - To the southeast are two rows of refrigerated boxes (oriented east-west, with refrigeration units attached), and to the southwest is a vacant parking area: a 40-foot box parked at an angle, a 20-foot box with the door open, and a forklift;
 * - There are two rows of empty boxes on the west side of the warehouse, and at the front edge of the pier (between the crane tracks) are boxes and bulk cargo waiting to be shipped.
 * Puddles, ruts and markings on the ground are also generated based on the lanes and boxes here (world/berth4-ground.ts).
 */

import type {
  DistrictPiece,
  DistrictPieceOpts,
  LevelDistrictDef,
  LevelSpawnDef,
  Vec2Tuple,
  Vec3Tuple,
} from './types';

const HALF_PI = Math.PI / 2;
const WIDTH = 2.44;
const LEN = { 20: 6.06, 40: 12.19 } as const;
const TIER = 2.59;
/** The walkway is placed at the same height as the top of the box (consistent with the north side yard). */
const DECK = 2.54;

export const YARD = {
  west: -38,
  east: 30,
  south: -30,
  north: 28,
  westGate: [2, 8] as Vec2Tuple,
  northGate: [-7, -3] as Vec2Tuple,
  /** Inner edge of quay parapet (world/quay.ts: shoreline x 30 1.3 m inward): shelter points are not placed on the parapet. */
  cope: 28.7,
} as const;

/**
 * The outer wall of the warehouse shed (SHED of world/berth4-shed-kit.ts, levels/ does not quote world/, copy it here, and check levels.test to check that both sides are consistent).
 * The spawn point and bunker point are in berth4.ts, and the points generated here will be removed as soon as they come in.
 */
export const SHED_RECT = { x0: -16, x1: 12, z0: -28, z1: -11 } as const;

type Item = readonly [20 | 40, string, DistrictPieceOpts?];
/** A box location: center, direction (0 = long edge x), bottom-up box; row is the box number sprayed on the ground (if not written, it will not be sprayed). */
export interface YardStack {
  at: Vec2Tuple;
  yaw: number;
  items: readonly Item[];
  row?: string;
}

export const YARD_STACKS: readonly YardStack[] = [
  // The northwest box block; the one at the north end of W3, W4, and W5 touches the fence (leave 0.4 m, so people can’t pass through)
  {
    at: [-33.4, 19.3],
    yaw: HALF_PI,
    items: [
      [40, 'blue'],
      [40, 'white'],
    ],
    row: 'W1',
  },
  {
    at: [-30.9, 19.3],
    yaw: HALF_PI,
    items: [
      [40, 'grey'],
      [20, 'white', { dz: -3 }],
    ],
    row: 'W2',
  },
  {
    at: [-21.4, 15],
    yaw: HALF_PI,
    items: [
      [20, 'red'],
      [20, 'blue'],
    ],
    row: 'W3',
  },
  { at: [-21.4, 24.6], yaw: HALF_PI, items: [[20, 'green']], row: 'W3' },
  {
    at: [-18.9, 15],
    yaw: HALF_PI,
    items: [
      [20, 'red'],
      [20, 'teal'],
      [20, 'yellow'],
    ],
    row: 'W4',
  },
  {
    at: [-18.9, 24.6],
    yaw: HALF_PI,
    items: [
      [20, 'orange', { doors: 0.25 }],
      [20, 'blue'],
    ],
    row: 'W4',
  },
  { at: [-10.6, 14.6], yaw: HALF_PI, items: [[20, 'blue']], row: 'W5' },
  {
    at: [-10.6, 24.6],
    yaw: HALF_PI,
    items: [
      [20, 'orange'],
      [20, 'red'],
    ],
    row: 'W5',
  },
  // Northeast box block: C1, C2 single-layer (box roof walkway), C3 two-layer
  { at: [1.6, 18.2], yaw: HALF_PI, items: [[40, 'green']], row: 'C1' },
  { at: [7, 18.2], yaw: HALF_PI, items: [[40, 'white']], row: 'C2' },
  {
    at: [9.5, 18.2],
    yaw: HALF_PI,
    items: [
      [40, 'blue'],
      [40, 'red'],
    ],
    row: 'C3',
  },
  { at: [15, 13.5], yaw: HALF_PI, items: [[20, 'orange']], row: 'C4' },
  {
    at: [15, 24.6],
    yaw: HALF_PI,
    items: [
      [20, 'green'],
      [20, 'yellow'],
    ],
    row: 'C4',
  },
  // Southeast refrigerated container: two rows back to back, with the units at the west end
  { at: [6.4, -1.9], yaw: 0, items: [[20, 'white', { reefer: true }]], row: 'R1' },
  {
    at: [13, -1.9],
    yaw: 0,
    items: [
      [20, 'white', { reefer: true }],
      [20, 'white', { reefer: true }],
    ],
    row: 'R1',
  },
  {
    at: [6.4, -4.4],
    yaw: 0,
    items: [
      [20, 'white', { reefer: true }],
      [20, 'teal', { reefer: true }],
    ],
    row: 'R2',
  },
  { at: [13, -4.4], yaw: 0, items: [[20, 'white', { reefer: true }]], row: 'R2' },
  // Southwest parking area: 40-foot containers parked at an angle, 20-foot containers with open doors
  { at: [-23.5, -4.2], yaw: 0.42, items: [[40, 'red']] },
  { at: [-13.6, -6.2], yaw: HALF_PI + 0.18, items: [[20, 'blue', { doors: 1 }]] },
  // The empty box on the west side of the shed
  {
    at: [-27.5, -24.5],
    yaw: 0,
    items: [
      [40, 'grey'],
      [40, 'yellow'],
    ],
    row: 'E1',
  },
  { at: [-27.5, -22], yaw: 0, items: [[40, 'teal']], row: 'E2' },
  // East of the main driveway intersection: A 20-foot box temporarily parked on the north half of the driveway, blocking the north half when viewed from the west gate
  { at: [5.6, 6.8], yaw: 0, items: [[20, 'grey']] },
  // Front of the dock: Two layers of 40-foot containers waiting to be loaded, and a 20-foot container with the door crookedly open.
  {
    at: [23.4, -17.5],
    yaw: HALF_PI,
    items: [
      [40, 'orange'],
      [40, 'green'],
    ],
    row: 'Q1',
  },
  { at: [22.8, 9.5], yaw: HALF_PI + 0.12, items: [[20, 'red', { doors: 1 }]] },
];

/** The length of the longest box in the box slot. */
export const stackLen = (s: YardStack) => Math.max(...s.items.map(([size]) => LEN[size]));
const byRow = (row: string) => YARD_STACKS.find((s) => s.row === row)!;

/**
 * Whether point (x, z) falls in a certain box position (calculated according to the actual direction of the box, the pad is how much wider it is).
 * Use it to avoid boxes at bunker points, spawn points, and puddles.
 */
export const onStack = (x: number, z: number, pad = 0): boolean =>
  YARD_STACKS.some((s) => {
    const dx = x - s.at[0],
      dz = z - s.at[1],
      c = Math.cos(s.yaw),
      n = Math.sin(s.yaw),
      u = dx * c - dz * n,
      v = dx * n + dz * c;
    return Math.abs(u) < stackLen(s) / 2 + pad && Math.abs(v) < WIDTH / 2 + pad;
  });

/** The bounding rectangle of the box on the ground: [x0, z0, x1, z1] (used for drawing box boxes on the ground, only for axis-aligned boxes). */
export const stackFootprint = (s: YardStack): readonly [number, number, number, number] => {
  const L = stackLen(s),
    c = Math.abs(Math.cos(s.yaw)),
    n = Math.abs(Math.sin(s.yaw)),
    hx = (c * L + n * WIDTH) / 2,
    hz = (n * L + c * WIDTH) / 2;
  return [s.at[0] - hx, s.at[1] - hz, s.at[0] + hx, s.at[1] + hz];
};

/** High ground: Stairs at the south end of C1 (3 m long, climb towards the north), walkway from C1 to C2. */
const C1 = byRow('C1');
const C2 = byRow('C2');
export const YARD_STAIRS: Vec2Tuple = [C1.at[0], C1.at[1] - LEN[40] / 2 - 1.5];
const CATWALK_X = (C1.at[0] + WIDTH / 2 + (C2.at[0] - WIDTH / 2)) / 2;
export const YARD_VANTAGE = {
  stairsFoot: [YARD_STAIRS[0], 0, YARD_STAIRS[1] - 1.9] as Vec3Tuple,
  roof: [C1.at[0], TIER, C1.at[1] + 2.3] as Vec3Tuple,
};

/** Lane: both ends and width of the center line (for ruts and markings on the ground). */
export interface YardLane {
  from: Vec2Tuple;
  to: Vec2Tuple;
  width: number;
}
export const YARD_LANES = {
  /** From the west gate to the front of the pier. */
  main: { from: [-38, 5], to: [17, 5], width: 6 },
  /** From the north gate to the main driveway, it is as wide as the north gate. */
  north: { from: [-5, 28], to: [-5, 8], width: 4 },
  /** The main driveway to the north door of the shed is as wide as the door. */
  spur: { from: [-3.5, 2], to: [-3.5, -11], width: 5 },
  /** The section east of Q1 at the dock front (where forklifts and trailers go). */
  apron: { from: [26.6, -24], to: [26.6, -5], width: 3 },
} as const satisfies Record<string, YardLane>;

/**
 * Puddle: center, radius in x and z directions, depth. They are all in driveways, passages and parking areas, within 1.2 times the radius (the water is still more than 10% deep)
 * Boxes and props are not pressed (yardHeight of world/berth4-ground.ts: bottoms out at 1.45x radius).
 */
export const YARD_PUDDLES: ReadonlyArray<readonly [number, number, number, number, number]> = [
  [-26.8, 3.4, 2.2, 1.4, 0.22],
  [-15, 6.6, 2.6, 1.2, 0.25],
  [-6, 4.2, 2, 1.8, 0.2],
  [4, 3.4, 2.6, 1.1, 0.22],
  [14.2, 6.4, 1.8, 1.3, 0.18],
  [-4, 16.6, 1.2, 2.4, 0.2],
  [-5.2, 24.4, 1.6, 2, 0.18],
  [-25.4, -11.2, 2.6, 1.5, 0.2],
  [-8.6, -3.6, 1.6, 1.6, 0.17],
  [-2.6, -6.2, 1.8, 1.4, 0.2],
  [-26, 14.6, 1.4, 3, 0.18],
  [4.4, 15.2, 1.1, 2.6, 0.17],
  [21.2, -6.4, 1.4, 3.2, 0.2],
  [24.6, 16.2, 2.4, 1.6, 0.2],
  [27, -9.6, 1, 2.2, 0.2],
  [-29.4, -17.6, 2.4, 1.6, 0.18],
  [14.4, -26.4, 1.1, 2.2, 0.2],
];

/** Scattered props: [name, x, z, direction]. The oil stains on the ground are affected by the forklifts and generators inside. */
export const YARD_PROPS: ReadonlyArray<readonly [string, number, number, number]> = [
  // Ximenli: Two horizontal isolation piers, each blocking half of the lane, staggered one to the south and one to the north, and the car must go around the S bend.
  ['jersey_barrier', -30.5, 2.7, HALF_PI],
  ['jersey_barrier', -26.5, 7.3, HALF_PI + 0.04],
  // To the west of the main road intersection: There are also two horizontal isolation piers, one north and one south (short, blocking bullets but not blocking sight)
  ['jersey_barrier', -19.5, 6.6, HALF_PI + 0.06],
  ['jersey_barrier', -10.5, 3.5, HALF_PI - 0.1],
  ['pallet_stack', -13, 3, 0.3],
  ['tire_stack', -7.8, 7.4, 0],
  ['cable_reel', -0.6, 2.8, 0.5],
  ['crate_stack', 8.6, 5, 0.1],
  ['jersey_barrier', 12.6, 3.3, -0.05],
  // North Gate Drive
  ['jersey_barrier', -6, 13.2, HALF_PI + 0.05],
  ['jersey_barrier', -3.6, 20.4, HALF_PI - 0.04],
  ['ibc_tote', -14.8, 26.6, 0.2],
  // Passages to the northwest and northeast boxes
  ['barrel', -25.2, 25.6, 0],
  ['barrel', -24.5, 26.1, 0],
  ['pallet_stack', -14.4, 18.8, -0.2],
  ['tire_stack', 4.4, 25.8, 0],
  ['gas_cylinders', -27.4, 21.8, 0],
  ['toolbox_cart', -25, 20.2, 0.6],
  ['crate_wood', -31.8, 11.6, 0.3],
  ['crate_wood', -30.3, 10.9, -0.2],
  ['floodlight_stand', -32.4, 9.6, 2.8],
  ['pallet_stack', 5.2, 11.2, 0.1],
  // Parking area, cooler
  ['forklift', -16.8, -1.4, 2.3],
  ['tarp_cargo', -31.5, -2.2, 0.1],
  ['pallet_stack', -30.6, -6.8, 0],
  ['pallet_stack', -29.4, -7.9, 0.15],
  ['crate_stack', -10.2, -1.2, -0.1],
  ['cardboard_boxes', -11.4, -1.8, 0.4],
  ['traffic_cone', -11.6, -4.4, 0],
  ['traffic_cone', -11.4, -8.2, 0],
  ['tarp_cargo', -8.6, -7.4, 0.1],
  ['ibc_tote', -0.2, -8.6, 0],
  ['generator', 8, -7.6, 0],
  ['cable_reel', 3.4, -7.2, 1.2],
  ['toolbox_cart', 14.6, -8, 0.1],
  // West of the shed
  ['dumpster', -35.6, -19.2, HALF_PI],
  ['barrel', -34.5, -27, 0],
  ['barrel', -35.2, -26.2, 0],
  ['ibc_tote', -21, -28.4, 0.1],
  ['sandbags', -24, -15.8, 0.1],
  ['cable_reel', -33.4, -18, 0.4],
  ['pipe_stack', -30.2, -13.4, 0.05],
  // Pier front (no items placed on crane track x 18.5, 28.5)
  ['forklift', 25.6, 2, 0.3],
  ['pipe_stack', 24.6, -4.2, HALF_PI],
  ['cable_reel', 24, 0.2, 0.2],
  ['ibc_tote', 26.4, -26, 0],
  ['ibc_tote', 25, -26.6, 0.1],
  ['barrel', 20.6, -27.4, 0],
  ['barrel', 21.4, -27, 0],
  ['guard_booth', 21.2, 24.8, HALF_PI],
  ['generator', 26.2, 13.6, HALF_PI],
  ['jersey_barrier', 25.8, 7.4, HALF_PI],
  ['gas_cylinders', 20.6, -15.4, HALF_PI],
  ['crate_stack', 20.4, -10.8, 0.2],
  ['pallet_stack', 20.2, -21.2, 0],
  ['traffic_cone', 26, 17.6, 0],
  ['traffic_cone', 26, 22.4, 0],
];

const pieces: DistrictPiece[] = [];
const place = (name: string, x: number, z: number, yaw = 0, opts: DistrictPieceOpts = {}, y = 0) =>
  pieces.push({
    ...(name === 'gate_post' ? { post: true } : {}),
    kind: 'place',
    name,
    at: [x, z],
    yaw,
    y,
    opts: { seed: 800 + pieces.length, ...opts },
  });

// The gatepost is erected first (marked as post, write down the location in districts.ts, the fence behind will no longer have its own post here).
// The west door sliding door opens from north to south, and the base of the south doorpost (part +
{
  const { west: W, east: E, south: S, north: N, westGate: g, northGate: ng } = YARD;
  place('gate_post', W, g[0], -HALF_PI);
  place('gate_post', W, g[1], 0, { catch: 0 });
  for (const x of ng) place('gate_post', x, N, 0, { catch: 0 });
  // Fence: The west side is disconnected at the west gate, and the north side is disconnected at the north gate (the east and west fences of the north side yard are connected from here to the north); the east side is the dock
  pieces.push(
    { kind: 'fence', from: [W, S], to: [E, S], seed: 810 },
    { kind: 'fence', from: [W, S], to: [W, g[0]], seed: 820 },
    { kind: 'fence', from: [W, g[1]], to: [W, N], seed: 830 },
    { kind: 'fence', from: [W, N], to: [ng[0], N], seed: 840 },
    { kind: 'fence', from: [ng[1], N], to: [E, N], seed: 850 },
  );
}

// West Gate: The sliding door is open and parked on the inside of the fence and north of the door opening (the door head faces south, 0.45 m away from the door opening); the barrier gate is raised, and the guard box is on the north side of the driveway.
// The sign faces outside the door (visible to people entering the port); the cones are placed on both sides of the door.
place('slide_gate', YARD.west + 0.32, YARD.westGate[1] + 0.45 + 4.25, HALF_PI);
place('gate_arm', -35.8, 4.9, -HALF_PI, { open: 1 });
place('guard_booth', -34.4, 10.6, Math.PI);
place('sign_post', -36.2, 1.3, -HALF_PI, { sign: 'berth4' });
place('sign_post', -36.4, 9.1, -HALF_PI, { sign: 'hazard_general' });
place('bollard_post', -37.3, 1.3);
place('bollard_post', -37.3, 8.7);
place('traffic_cone', -36.7, 1.7);
place('traffic_cone', -36.7, 8.3);

for (const s of YARD_STACKS) {
  pieces.push({
    kind: 'stack',
    at: s.at,
    yaw: s.yaw,
    items: s.items,
    jitter: s.items.length > 1 ? 0.3 : 0,
  });
}
// Commanding heights: Stairs heading north to C1, a section of walkway from C1 to C2 (both ends are placed 2 cm on the top of the box); a row of sandbags along the west edge of the top of C1 box (box blocks facing northwest), a stack of pallets on top of C2 box
pieces.push(
  { kind: 'stairs', at: YARD_STAIRS, yaw: -HALF_PI, seed: 870 },
  { kind: 'catwalk', at: [CATWALK_X, C1.at[1] + 2.4], y: DECK, seed: 871 },
);
place('sandbags', C1.at[0] - 0.85, C1.at[1] + 3, HALF_PI, {}, TIER);
place('pallet_stack', C2.at[0], 14.6, 0.15, {}, TIER);

// Light pole: driveway intersection, northwest passage, parking area, east of storage shed
for (const [x, z] of [
  [-26.2, 21],
  [-8.6, 9.2],
  [16.4, 8.4],
  [-31.8, -9.6],
  [16, -12.6],
] as const) {
  place('light_mast', x, z);
}

for (const [name, x, z, yaw] of YARD_PROPS) place(name, x, z, yaw);

export const BERTH4_YARD: LevelDistrictDef = { id: 'yard', pieces };

/** Enemy spawn points: on the ground in lanes, passages and parking areas, and on the air above boxes. */
export const BERTH4_YARD_SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'yard', pos: [-15, 0, 12.2] },
  { type: 'ground', zone: 'yard', pos: [-14.6, 0, 22] },
  { type: 'ground', zone: 'yard', pos: [-5, 0, 23.8] },
  { type: 'ground', zone: 'yard', pos: [5.5, 0, 26.4] },
  { type: 'ground', zone: 'yard', pos: [11.4, 0, 8.6] },
  { type: 'ground', zone: 'yard', pos: [12.2, 0, 19] },
  { type: 'ground', zone: 'yard', pos: [-20, 0, -8.8] },
  { type: 'ground', zone: 'yard', pos: [-5.2, 0, -4] },
  { type: 'ground', zone: 'yard', pos: [1, 0, 0.6] },
  { type: 'ground', zone: 'yard', pos: [10, 0, -7.2] },
  { type: 'air', zone: 'yard', pos: [-22, 11, 18] },
  { type: 'air', zone: 'yard', pos: [-8, 12, 22] },
  { type: 'air', zone: 'yard', pos: [6, 11, 24] },
  { type: 'air', zone: 'yard', pos: [12, 10, 3] },
  { type: 'air', zone: 'yard', pos: [-16, 12, -4] },
  { type: 'air', zone: 'yard', pos: [2, 12.5, -6] },
  // Outside the warehouse (inside the warehouse zone)
  { type: 'ground', zone: 'shed', pos: [-19.4, 0, -27.4] },
  { type: 'ground', zone: 'shed', pos: [-18.4, 0, -17.8] },
  { type: 'ground', zone: 'shed', pos: [14.4, 0, -26.2] },
  { type: 'ground', zone: 'shed', pos: [14.6, 0, -14.2] },
  // pier front
  { type: 'ground', zone: 'quay', pos: [27.4, 0, -28.2] },
  { type: 'ground', zone: 'quay', pos: [21.4, 0, -8.6] },
  { type: 'ground', zone: 'quay', pos: [26.6, 0, -9] },
  { type: 'ground', zone: 'quay', pos: [20.2, 0, 3.2] },
  { type: 'ground', zone: 'quay', pos: [26.8, 0, 6.4] },
  { type: 'ground', zone: 'quay', pos: [19.8, 0, 18.6] },
  { type: 'ground', zone: 'quay', pos: [25.4, 0, 25.4] },
  { type: 'air', zone: 'quay', pos: [35, 9, 6] },
  { type: 'air', zone: 'quay', pos: [37, 11, -8] },
  { type: 'air', zone: 'quay', pos: [34, 8.5, 18] },
  { type: 'air', zone: 'quay', pos: [23, 12.5, 6] },
  { type: 'air', zone: 'quay', pos: [33, 10, 26] },
  { type: 'air', zone: 'quay', pos: [21, 13, -12] },
];

/**
 * Bunker points: 1 m outside the two long sides of each landing box, 1/4 of the length from both ends, plus 1 m on both sides of the isolation pier, and two high points on the top of the box
 * (The navigation grid expands the obstacles outward by about 1 m, and any points that are closer will be moved to the nearest walkable grid by level.ts).
 * Remove points that fall in other boxes, sheds, parapets or outside fences.
 */
const inShed = (x: number, z: number) =>
  x > SHED_RECT.x0 - 0.4 &&
  x < SHED_RECT.x1 + 0.4 &&
  z > SHED_RECT.z0 - 0.4 &&
  z < SHED_RECT.z1 + 0.4;
const inYard = (x: number, z: number) =>
  x > YARD.west + 0.8 &&
  x < YARD.cope - 0.3 &&
  z > YARD.south + 0.8 &&
  z < YARD.north - 0.8 &&
  !inShed(x, z);
const round = (v: number) => Math.round(v * 10) / 10;
const stackCover = YARD_STACKS.flatMap((s): Vec3Tuple[] => {
  const L = stackLen(s),
    c = Math.cos(s.yaw),
    n = Math.sin(s.yaw),
    d = WIDTH / 2 + 1;
  return [-L / 4, L / 4].flatMap((u) =>
    [-d, d].map((v): Vec3Tuple => [
      round(s.at[0] + u * c + v * n),
      0,
      round(s.at[1] - u * n + v * c),
    ]),
  );
});
const barrierCover = YARD_PROPS.filter(([name]) => name === 'jersey_barrier').flatMap(
  ([, x, z, yaw]): Vec3Tuple[] =>
    [-1, 1].map((s): Vec3Tuple => [round(x + s * Math.sin(yaw)), 0, round(z + s * Math.cos(yaw))]),
);
export const BERTH4_YARD_COVER: readonly Vec3Tuple[] = [
  ...[...stackCover, ...barrierCover].filter(([x, , z]) => inYard(x, z) && !onStack(x, z, 0.35)),
  [C1.at[0], TIER, C1.at[1] + 3.2],
  [C2.at[0], TIER, 15.6],
];

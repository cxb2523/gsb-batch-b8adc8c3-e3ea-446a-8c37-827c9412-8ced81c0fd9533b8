/**
 * The second picture: Port office area (same section of pier, x −38..30, z −30..28). Several buildings surrounded the courtyard and alleys, and they were beaten at close range and up and down the stairs.
 * - Harbor Master's Building (third floor, dock side): Relay A is on the top floor;
 * - Two office buildings (two floors) on the west side: Relay B is on the first floor of the south building;
 * - Garage (single storey, door facing south): trunk C inside;
 * - The archives room (single floor) is in the middle of the courtyard, with doors opening at both ends. It is a shortcut through the courtyard.
 * The legs of the crane are at x 18.5 / 28.5, z ±5.4 (world/level-kit.ts, dock scenery shared by all levels), and the buildings are placed west of x 16.
 * Evacuation is still the response boat at the dock ladder (29, 0, 20).
 */

import { STOREY_HEIGHT as STOREY, windowBays } from '../building';
import type { BuildingOpening, DistrictPiece, LevelDef, LevelSpawnDef, Vec3Tuple } from './types';

const HALF_PI = Math.PI / 2;

const pieces: DistrictPiece[] = [];
const place = (
  name: string,
  x: number,
  z: number,
  yaw = 0,
  opts: Record<string, string | number | boolean> = {},
): void => {
  pieces.push({
    kind: 'place',
    name,
    at: [x, z],
    yaw,
    opts: { seed: 2000 + pieces.length, ...opts },
  });
};

/** The door should be at least 2.2 m wide: the navigation grid should extend the wall by 0.5 m. If it is narrower, the hound will not be able to get in (same as the north end work area). */
const door = (
  side: BuildingOpening['side'],
  at: number,
  width = 2.2,
  height = 2.2,
): BuildingOpening => ({
  side,
  at,
  width,
  y0: 0,
  y1: height,
});

/**
 * Doors plus window bays on every floor of the north, east and west walls (the stairs run along the south wall), with
 * a broken full-height panel on the first upper floors of `breach` to drop out of (world/building.ts windowBays).
 */
const withWindows = (
  size: readonly [number, number],
  storeys: number,
  doors: BuildingOpening[],
  breach: BuildingOpening['side'],
): BuildingOpening[] => [
  ...doors,
  ...windowBays(size, storeys, ['n', 'e', 'w'], { doors, breach }),
];

// Periphery: The north and south sides are drawn to the pier, with the gate on the west (same as the west gate of Berth 4), and the pier on the east
pieces.push(
  { kind: 'fence', from: [-38, -30], to: [30, -30], seed: 2100 },
  { kind: 'fence', from: [-38, 28], to: [30, 28], seed: 2150 },
  { kind: 'fence', from: [-38, -30], to: [-38, 2], seed: 2200 },
  { kind: 'fence', from: [-38, 8], to: [-38, 28], seed: 2250 },
);
place('guard_booth', -35.2, 0.35, 0);
place('gate_arm', -36.3, 5, HALF_PI, { open: 1 });
place('sign_post', -33.2, 9.6, HALF_PI, { sign: 'no_entry' });

// Harbor Master's Building: three floors, with doors on the north and west sides, and window bays on the north, east and west sides of every floor (there are stairs on the south wall)
const HQ = { at: [6, -14] as const, size: [14, 12] as const, storeys: 3 };
pieces.push({
  kind: 'building',
  at: HQ.at,
  size: HQ.size,
  storeys: HQ.storeys,
  openings: withWindows(HQ.size, HQ.storeys, [door('n', -3), door('w', 3)], 'e'),
});

// Two office buildings on the west side: two floors, opening to the courtyard
const OFFICE_S = { at: [-24, -14] as const, size: [12, 10] as const, storeys: 2 };
const OFFICE_N = { at: [-24, 14] as const, size: [12, 10] as const, storeys: 2 };
pieces.push(
  {
    kind: 'building',
    at: OFFICE_S.at,
    size: OFFICE_S.size,
    storeys: OFFICE_S.storeys,
    openings: withWindows(OFFICE_S.size, OFFICE_S.storeys, [door('e', 1.5), door('n', 3)], 'w'),
  },
  {
    kind: 'building',
    at: OFFICE_N.at,
    size: OFFICE_N.size,
    storeys: OFFICE_N.storeys,
    openings: withWindows(OFFICE_N.size, OFFICE_N.storeys, [door('e', -1.5), door('s', 3)], 'w'),
  },
);

// Garage: single floor 5 m, one large door on the south and small door on the west
const GARAGE = { at: [4, 16] as const, size: [14, 9] as const, height: 5 };
pieces.push({
  kind: 'building',
  at: GARAGE.at,
  size: GARAGE.size,
  height: GARAGE.height,
  openings: [door('s', 0, 6, 4.2), door('w', 1)],
});

// Archives Room: In the middle of the courtyard, with doors at the east and west ends
const ARCHIVE = { at: [-8, -2] as const, size: [9, 7] as const, height: 3.5 };
pieces.push({
  kind: 'building',
  at: ARCHIVE.at,
  size: ARCHIVE.size,
  height: ARCHIVE.height,
  openings: [door('e', 0), door('w', 0), { side: 'n', at: 0, width: 4, y0: 1.2, y1: 2.4 }],
});

// Indoor lights: one on each floor of the Harbor Master's Building, one on each floor of the office building, one each in the garage and archives (9 lights in total, maximum 16)
for (let s = 0; s < HQ.storeys; s += 1) {
  pieces.push({
    kind: 'light',
    at: [HQ.at[0], HQ.at[1] + 2],
    y: s * STOREY + 2.2,
    intensity: 16,
    distance: 9,
  });
}
for (const office of [OFFICE_S, OFFICE_N]) {
  for (let s = 0; s < office.storeys; s += 1) {
    pieces.push({
      kind: 'light',
      at: [office.at[0], office.at[1] + 1.5],
      y: s * STOREY + 2.2,
      intensity: 14,
      distance: 8,
    });
  }
}
pieces.push(
  { kind: 'light', at: GARAGE.at, y: GARAGE.height - 0.6, intensity: 24, distance: 11 },
  { kind: 'light', at: ARCHIVE.at, y: ARCHIVE.height - 0.4, intensity: 12, distance: 7 },
);

// Furnishings in the house
// The shelves are all 4.2 m high and will pass through the floor with a floor height of 3.0 m. Only short furnishings are placed in the room; they are attached to the north wall and do not block the stairwell on the south wall.
place('crate_stack', -27.5, -10.6, 0);
place('cardboard_boxes', -20.5, -16.5, 0.3);
place('toolbox_cart', 0, 18, 0.4);
place('generator', 9, 18.5, 0);
place('pallet_stack', -1.5, 13.8, 0.1);
place('pallet_stack', -9.5, 0.4, 0);
place('crate_stack', -5.5, -4.3, 0);
place('cardboard_boxes', 10, -9.5, 0.2);

// Bunkers in yards and alleys
for (const [name, x, z, yaw] of [
  ['jersey_barrier', -14, -12, HALF_PI],
  ['jersey_barrier', -14, 10, HALF_PI + 0.05],
  ['pallet_stack', -2, 4, 0.2],
  ['dumpster', -16, 22, 0],
  ['sandbags', 2, -4, 0.1],
  ['tarp_cargo', -30, 2, 0],
  ['crate_stack', 12, 4, 0.1],
  ['gas_cylinders', -12, -25, 0],
  ['tire_stack', 14, -26, 0],
  ['ibc_tote', -32, -24, 0],
] as const) {
  place(name, x, z, yaw);
}
// Several containers beside the dock block the open dock and serve as bunkers on the evacuation route.
pieces.push(
  {
    kind: 'stack',
    at: [22, -18],
    items: [
      [20, 'blue'],
      [20, 'grey'],
    ],
    jitter: 0.3,
    yaw: HALF_PI,
  },
  { kind: 'stack', at: [22, 14], items: [[20, 'orange']], jitter: 0.3, yaw: HALF_PI },
);
for (const [x, z] of [
  [-36.5, -27],
  [-36.5, 26],
  [15.5, -2],
  [15.5, 26],
] as const) {
  place('light_mast', x, z);
}
// Yard driveway lines
pieces.push({ kind: 'line', from: [-36, 5], to: [14, 5], width: 0.12, color: 'white', dash: 2 });

const SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'court', pos: [0, 0, 7] },
  { type: 'ground', zone: 'court', pos: [12, 0, -2] },
  { type: 'ground', zone: 'court', pos: [-14, 0, 24] },
  { type: 'ground', zone: 'court', pos: [-12, 0, -24] },
  { type: 'ground', zone: 'quay', pos: [20, 0, -24] },
  { type: 'ground', zone: 'quay', pos: [22, 0, 22] },
  { type: 'ground', zone: 'quay', pos: [24, 0, 2] },
  { type: 'ground', zone: 'court', pos: [6, 0, 25] },
  { type: 'ground', zone: 'court', pos: [-4, 0, -26] },
  { type: 'ground', zone: 'west', pos: [-30, 0, -2] },
  { type: 'ground', zone: 'west', pos: [-20, 0, 24] },
  { type: 'air', zone: 'court', pos: [0, 10, 0] },
  { type: 'air', zone: 'west', pos: [-22, 9, 0] },
  { type: 'air', zone: 'quay', pos: [14, 10, -22] },
  { type: 'air', zone: 'quay', pos: [12, 10, 22] },
  { type: 'air', zone: 'quay', pos: [26, 11, -6] },
  { type: 'air', zone: 'hq', pos: [6, 13, -14] },
];

const COVER: readonly Vec3Tuple[] = [
  [-1.6, 0, -7.2],
  [13.6, 0, -7.2],
  [-1.6, 0, -20.6],
  [-17.4, 0, -9],
  [-17.4, 0, 9],
  [-17.4, 0, -19],
  [-17.4, 0, 19],
  [-3.6, 0, 11],
  [11.6, 0, 11],
  [-13.3, 0, -4.5],
  [-2.7, 0, 0.5],
  [-14.8, 0, -12],
  [-14.8, 0, 10],
  [-2, 0, 5],
  [12, 0, 5],
  [22, 0, -14.2],
  [20.2, 0, 12],
  [2, 0, -3],
];

export const OFFICE_LEVEL: LevelDef = {
  id: 'office',
  title: 'Cordon Terminal · Harbour Office',
  base: 'quay',
  terrain: {
    min: [-40, -30],
    max: [40, 30],
    quayX: 30,
    groundY: 0,
    seaY: -1.6,
    nav: { min: [-40, -32], max: [31, 30] },
  },
  playerStart: { pos: [-33, 0, 5], yaw: -HALF_PI },
  relays: [
    { id: 'relay_a', zone: 'hq', pos: [9, 2 * STOREY, -10], yaw: Math.PI, seed: 21 },
    { id: 'relay_b', zone: 'west', pos: [-26.5, 0, -16], yaw: HALF_PI, seed: 22 },
    { id: 'relay_c', zone: 'court', pos: [7, 0, 18], yaw: 0, seed: 23 },
  ],
  extraction: { pos: [29, 0, 20], radius: 2.5 },
  enemySpawns: SPAWNS,
  zones: [
    { name: 'west', min: [-40, -30], max: [-17, 28] },
    { name: 'court', min: [-17, -30], max: [16, 28] },
    { name: 'hq', min: [-1, -20], max: [13, -8] },
    { name: 'quay', min: [16, -30], max: [40, 28] },
  ],
  cinematicPath: [
    { pos: [-34, 1.6, 5], look: [-12, 2.4, 5] },
    { pos: [-20, 6, -2], look: [6, 4, -14] },
    { pos: [-4, 9, 8], look: [6, 3, -12] },
    { pos: [14, 7, 10], look: [4, 2, 16] },
    { pos: [24, 4, 0], look: [-8, 3, 0] },
    { pos: [8, 3, 4], look: [-24, 3, 14] },
  ],
  coverPoints: COVER,
  districts: [{ id: 'office_block', pieces }],
  vantage: {
    stairsFoot: [HQ.at[0] - 1.5, 0, HQ.at[1] - HQ.size[1] / 2 + 0.95],
    roof: [HQ.at[0], 2 * STOREY, HQ.at[1] + 2],
  },
  // The relay is in the house: random movement could push it into the wall
  relayJitterM: 0,
  mission: {
    introSeconds: 3.5,
    retryIntroSeconds: 1.3,
    interactRange: 2.2,
    interactFacing: 0.45,
    cutSeconds: 2.4,
    spawnFar: 18,
    boardSeconds: 4.2,
    boardMinAlive: 3,
    titleSpeed: 1.15,
    titleFov: 50,
  },
};

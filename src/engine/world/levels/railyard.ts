/**
 * The first level: Freight station (x −40..30, z −30..28), river bank level: the river is to the east, and the cranes of the port are on the skyline in the distance.
 * The floodlights were just coming on during the evening blues hour.
 * - Four roads run through the site from north to south, with parked boxcars, flatbed trucks, and tank trucks dividing the passages;
 * - In the dispatching building on the two floors to the west, there is an access card in the cabinet on the first floor;
 * - To the east is the loading and unloading platform: containers, pallets, forklifts;
 * - There is an electric sliding gate on the north fence. After swiping the card, wait for the door to recharge by the control cabinet. The door will open and walk to the door opening.
 */

import { STOREY_HEIGHT as STOREY, windowBays } from '../building';
import type { BuildingOpening, DistrictPiece, LevelDef, LevelSpawnDef, Vec3Tuple } from './types';

const HALF_PI = Math.PI / 2;
/** Same as RAIL_SECTION_M, FLATCAR_DECK_TOP_M of props/builders-rail.ts. */
const RAIL_SECTION = 12;
const FLATCAR_DECK = 1.4;
/** x of the four-track road: the spacing is 6 m, and a passage of about 3 m is left between two vehicles when parking. */
const TRACKS = [-16.5, -10.5, -4.5, 1.5] as const;
/** North door: door leaf center, control cabinet (1.1 m outside the right end of the door leaf, see buildRailGate). */
const GATE = { x: -4.5, z: 27.4 } as const;
const GATE_CABINET_X = GATE.x + 4.5 + 1.1;
const OFFICE = { at: [-31, -4] as const, size: [10, 8] as const, storeys: 2 };

const pieces: DistrictPiece[] = [];
const place = (
  name: string,
  x: number,
  z: number,
  yaw = 0,
  opts: Record<string, string | number | boolean> = {},
  y = 0,
): void => {
  pieces.push({
    kind: 'place',
    name,
    at: [x, z],
    yaw,
    y,
    opts: { seed: 3000 + pieces.length, ...opts },
  });
};

// Perimeter: Fences on the west and south sides; the north fence is disconnected on both sides of the gate
pieces.push(
  { kind: 'fence', from: [-40, -30], to: [-40, 28], seed: 3000 },
  { kind: 'fence', from: [-40, -30], to: [29, -30], seed: 3050 },
  { kind: 'fence', from: [-40, 28], to: [GATE.x - 4.9, 28], seed: 3100 },
  { kind: 'fence', from: [GATE_CABINET_X + 0.7, 28], to: [29, 28], seed: 3150 },
);

// Track: Each track is laid out section by section from south to north, extending out of the north gate.
// Only the middle track (TRACKS[2]) stretches out through the gate, and the other three tracks are blocked in front of the gate.
for (const x of TRACKS) {
  const through = x === TRACKS[2];
  for (let z = -30 + RAIL_SECTION / 2; z < (through ? 36 : 18); z += RAIL_SECTION) {
    place('rail_track', x, z, HALF_PI);
  }
  // The concrete block of the car stop is on the +x side, turn to the outside of the track
  place('buffer_stop', x, -29, HALF_PI);
  if (!through) {
    place('buffer_stop', x, 18.6, -HALF_PI);
  }
}

// Parked car: length along z(yaw π/2). Leave a gap between the two cars so that people can cross between them
const wagons: ReadonlyArray<readonly [string, number, number, Record<string, string>?]> = [
  ['boxcar', TRACKS[0], -20],
  ['flatcar', TRACKS[0], -5],
  ['tank_car', TRACKS[0], 10],
  ['tank_car', TRACKS[1], -16],
  ['boxcar', TRACKS[1], 4, { color: 'paint_blue' }],
  ['flatcar', TRACKS[2], -21],
  ['boxcar', TRACKS[3], -9, { color: 'paint_green' }],
  ['flatcar', TRACKS[3], 7.5],
  ['tank_car', TRACKS[2], -3, { color: 'paint_grey' }],
];
for (const [name, x, z, opts] of wagons) {
  place(name, x, z, HALF_PI, opts ?? {});
}
// Containers on flatbed truck
place('container40', TRACKS[0], -5, HALF_PI, { color: 'orange' }, FLATCAR_DECK);
place('container20', TRACKS[3], 4.4, HALF_PI, { color: 'grey' }, FLATCAR_DECK);
place('container20', TRACKS[3], 10.8, HALF_PI, { color: 'teal' }, FLATCAR_DECK);
place('container40', TRACKS[2], -21, HALF_PI, { color: 'blue' }, FLATCAR_DECK);

// The gate itself is placed by LevelDef.hold.gate (world/level.ts), where only surrounding things are placed.
// Between the car block and the gate is an open space for guarding. Place a few things you can hide in.
place('pallet_stack', -13, 22.5, 0.2);
place('crate_stack', -1.8, 21.5, -0.1);
place('cable_reel', 5.5, 21, 0.6);
place('floodlight_stand', GATE.x - 7, 25.6, Math.PI + 0.3);
place('floodlight_stand', GATE_CABINET_X + 2.5, 25.4, Math.PI - 0.4);
place('jersey_barrier', GATE.x - 6.4, 23.5, 0.08);
place('jersey_barrier', GATE_CABINET_X + 3, 22.6, -0.1);
place('sign_post', GATE.x - 5.4, 26.6, 0, { sign: 'no_entry' });
pieces.push(
  { kind: 'light', at: [GATE.x - 6, 24], y: 6, intensity: 30, distance: 16 },
  { kind: 'light', at: [GATE_CABINET_X + 1.5, 24], y: 6, intensity: 30, distance: 16 },
);

// Dispatching building: two floors, doors on the east and north, window bays on both floors
pieces.push({
  kind: 'building',
  at: OFFICE.at,
  size: OFFICE.size,
  storeys: OFFICE.storeys,
  // Windows on the north and east walls (the keycard cabinet stands on the west wall, the stairs on the south);
  // a broken full-height panel upstairs on the east side to drop out of
  openings: ((): BuildingOpening[] => {
    const doors: BuildingOpening[] = [
      { side: 'e', at: 1.6, width: 2.2, y0: 0, y1: 2.2 },
      { side: 'n', at: 0, width: 2.2, y0: 0, y1: 2.2 },
    ];
    return [
      ...doors,
      ...windowBays(OFFICE.size, OFFICE.storeys, ['n', 'e'], { doors, breach: 'e' }),
    ];
  })(),
});
pieces.push({
  kind: 'light',
  at: [OFFICE.at[0], OFFICE.at[1] + 1],
  y: 2.2,
  intensity: 10,
  distance: 8,
});
place('cardboard_boxes', OFFICE.at[0] - 3.5, OFFICE.at[1] - 2.8, 0.2);
place('toolbox_cart', OFFICE.at[0] + 3.4, OFFICE.at[1] + 2.6, 0.4);
place('generator', OFFICE.at[0] + 7.5, OFFICE.at[1] + 5.5, HALF_PI);
place('cable_reel', OFFICE.at[0] + 7.8, OFFICE.at[1] - 3, 0.3);

// Signal Room in the Northwest Corner: Single-Story Cottage
pieces.push({
  kind: 'building',
  at: [-32, 19],
  size: [6, 5],
  height: 3.2,
  openings: [
    { side: 's', at: 0, width: 2.2, y0: 0, y1: 2.2 },
    { side: 'e', at: 0, width: 2.4, y0: 1.0, y1: 2.0 },
  ],
});
pieces.push({ kind: 'light', at: [-32, 19], y: 2.6, intensity: 6, distance: 6 });

// Loading and unloading dock on the east side
pieces.push(
  {
    kind: 'stack',
    at: [14, -20],
    items: [
      [40, 'red'],
      [40, 'grey'],
    ],
    yaw: HALF_PI,
    jitter: 0.3,
  },
  { kind: 'stack', at: [20, -6], items: [[20, 'blue']], yaw: HALF_PI, jitter: 0.2 },
  { kind: 'stack', at: [14, 10], items: [[40, 'green']], yaw: HALF_PI, jitter: 0.2 },
  {
    kind: 'stack',
    at: [21, 21],
    items: [
      [20, 'yellow'],
      [20, 'white'],
    ],
    yaw: HALF_PI,
    jitter: 0.3,
  },
);
const platform: ReadonlyArray<readonly [string, number, number, number]> = [
  ['forklift', 9, -9, 0.4],
  ['pallet_stack', 9.5, 2, 0.1],
  ['pallet_stack', 10.8, 2.3, -0.1],
  ['crate_stack', 19, 4, 0.05],
  ['ibc_tote', 25, -14, 0],
  ['ibc_tote', 25.1, -12.6, 0.1],
  ['tarp_cargo', 24, 9, 0.02],
  ['barrel', 8.5, 17, 0],
  ['barrel', 9.2, 17.6, 0],
  ['dumpster', 26, -26, 0],
  ['tire_stack', 8, -24, 0],
];
for (const [name, x, z, yaw] of platform) {
  place(name, x, z, yaw, name === 'forklift' ? { forksUp: 0.3 } : {});
}
for (const [x, z] of [
  [7, -16],
  [7, 14],
  [27.5, 0],
] as const) {
  place('light_mast', x, z);
}
pieces.push(
  { kind: 'light', at: [12, -14], y: 7, intensity: 26, distance: 16 },
  { kind: 'light', at: [12, 13], y: 7, intensity: 26, distance: 16 },
);
// A row of isolation piers by the river
for (let z = -24; z <= 22; z += 4.2) {
  place('jersey_barrier', 27, z, HALF_PI);
}

const SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'tracks', pos: [-7.5, 0, 14] },
  { type: 'ground', zone: 'tracks', pos: [-13.5, 0, -8] },
  { type: 'ground', zone: 'office', pos: [-36, 0, 12] },
  { type: 'ground', zone: 'platform', pos: [17, 0, 16] },
  { type: 'ground', zone: 'tracks', pos: [-1.5, 0, 24] },
  { type: 'air', zone: 'tracks', pos: [-8, 10, 18] },
  { type: 'air', zone: 'office', pos: [-30, 11, 10] },
  { type: 'air', zone: 'platform', pos: [16, 10, 0] },
];

/** Bunker points: both ends of the carriages, the gap between the carriages, behind the containers on the platform, and at the door of the dispatching building. */
const COVER: readonly Vec3Tuple[] = [
  [-13.5, 0, -12],
  [-13.5, 0, 5],
  [-7.5, 0, -6],
  [-7.5, 0, 12.5],
  [-1.5, 0, -1],
  [-1.5, 0, 16],
  [4.5, 0, -15],
  [4.5, 0, 0],
  [12, 0, -14],
  [12, 0, 6],
  [18, 0, -9],
  [-25, 0, -1],
  [-25, 0, 6],
  [-19.5, 0, 20],
  [-2, 0, 21],
];

export const RAILYARD_LEVEL: LevelDef = {
  id: 'railyard',
  title: 'Cordon · Railyard',
  base: 'riverbank',
  terrain: {
    min: [-40, -30],
    max: [40, 30],
    quayX: 30,
    groundY: 0,
    seaY: -1.6,
    nav: { min: [-40, -32], max: [31, 30] },
  },
  // yaw π toward +z (in the field), yaw 0 toward −z
  playerStart: { pos: [20, 0, -26], yaw: Math.PI },
  // Access card: On the first floor of the dispatching building, in the cabinet near the west wall
  relays: [
    {
      id: 'keycard',
      zone: 'office',
      pos: [OFFICE.at[0] - 3.6, 0, OFFICE.at[1] + 1.5],
      yaw: HALF_PI,
      seed: 31,
      prop: 'keycard_case',
    },
  ],
  // Ring in front of the gate, from the leaf's middle to the control cabinet: a player who walks up to the gate is in it
  hold: {
    pos: [(GATE.x + GATE_CABINET_X) / 2, 0, GATE.z - 2],
    radius: 6.5,
    seconds: 40,
    gate: { at: [GATE.x, GATE.z], yaw: 0 },
  },
  // The door leaf's collision body remains in the closed position (props/builders-rail.ts), and the exit is directly in front of the door opening.
  extraction: { pos: [GATE.x, 0, GATE.z - 1], radius: 3 },
  enemySpawns: SPAWNS,
  zones: [
    { name: 'office', min: [-40, -30], max: [-22, 28] },
    { name: 'tracks', min: [-22, -30], max: [6, 28] },
    { name: 'platform', min: [6, -30], max: [40, 28] },
  ],
  // Title page and opening shot: Slightly overlooking and advancing along Platform Avenue on the east side of the river. The open screen on the right includes reflections from the wet ground on a rainy night, high-pole street lamps, the river and the illuminated industrial skyline.
  cinematicPath: [
    { pos: [23.2, 2.8, -24], look: [21.5, 1.5, 18] },
    { pos: [23.0, 2.9, -15], look: [21.0, 1.6, 24] },
    { pos: [22.8, 2.7, -6], look: [20.5, 1.5, 30] },
  ],
  coverPoints: COVER,
  districts: [{ id: 'railyard', pieces }],
  vantage: {
    stairsFoot: [OFFICE.at[0] - 1.5, 0, OFFICE.at[1] - OFFICE.size[1] / 2 + 0.95],
    roof: [OFFICE.at[0], STOREY, OFFICE.at[1] + 2],
  },
  // The access control is stuck in the house: random movement may push the cabinet into the wall
  relayJitterM: 0,
  // Blues moment in the evening: the sun has just set on the western horizon, the zenith is dark blue, the horizon is a warm color, and the floodlights are brighter than the sky
  lighting: {
    sunDir: [-0.9, 0.035, 0.43],
    sunColor: [1, 0.5, 0.42],
    sunIntensity: 0.7,
    zenith: [0.008, 0.016, 0.04],
    horizon: [0.3, 0.17, 0.2],
    horizonAway: [0.035, 0.055, 0.1],
    fog: [0.08, 0.1, 0.15],
    envIntensity: 1.4,
    viewFill: 1.1,
    exposure: 1.4,
    // Blues Moment: The warm colors of the sunset fade away, the clear sky turns to cooler colors, and there is only a touch of light pink on the horizon.
    skyWarmth: 0.55,
    skyTint: [0.82, 0.9, 1.12],
  },
  mission: {
    introSeconds: 3.5,
    retryIntroSeconds: 1.3,
    interactRange: 2.2,
    interactFacing: 0.45,
    cutSeconds: 1.2,
    spawnFar: 18,
    boardSeconds: 2.5,
    boardMinAlive: 2,
    titleSpeed: 1.1,
    titleFov: 50,
  },
};

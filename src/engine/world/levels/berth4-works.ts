/**
 * The operating area at the northern end of Berth 4 (x −38..24, z 90..140), enter through the opening of the north fence of the container yard (x −16..−8).
 * An accessible warehouse (36 × 22 m, height 8 m: two rolling doors on the south, one on the north, small door on the east, high window on the west;
 * There are three rows of shelves, pallets, and forklifts inside, and there are stairs and mezzanine walkways on the north wall), and a four-story control building in the northeast corner (each upstairs floor has windows on the north, east, and west sides, and the top floor overlooks the entire site).
 */

import { STOREY_HEIGHT as STOREY, windowBays } from '../building';
import type {
  BuildingOpening,
  DistrictPiece,
  LevelDistrictDef,
  LevelSpawnDef,
  LevelZoneDef,
  Vec3Tuple,
} from './types';

const HALF_PI = Math.PI / 2;
const WAREHOUSE = { at: [-12, 113] as const, size: [36, 22] as const, height: 8 };
const TOWER = { at: [16, 132] as const, size: [7, 7] as const, storeys: 4 };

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
    opts: { seed: 1100 + pieces.length, ...opts },
  });
};

// Periphery: west, north, and east sides (the south side is the north fence of the yard, with an opening)
pieces.push(
  { kind: 'fence', from: [-38, 90], to: [-38, 140], seed: 1000 },
  { kind: 'fence', from: [-38, 140], to: [24, 140], seed: 1050 },
  { kind: 'fence', from: [24, 140], to: [24, 90], seed: 1100 },
);

// storehouse
{
  const doors: BuildingOpening[] = [
    { side: 's', at: -9, width: 5, y0: 0, y1: 4.6 },
    { side: 's', at: 9, width: 5, y0: 0, y1: 4.6 },
    { side: 'n', at: 0, width: 5, y0: 0, y1: 4.6 },
    // The door must be at least 2.2 m wide: the navigation grid extends the wall by 0.5 m. If it is narrower, the hound will not be able to get in.
    { side: 'e', at: 4, width: 2.2, y0: 0, y1: 2.2 },
    ...[-6, 0, 6].map((at): BuildingOpening => ({ side: 'w', at, width: 3, y0: 5.2, y1: 6.4 })),
  ];
  pieces.push({
    kind: 'building',
    at: WAREHOUSE.at,
    size: WAREHOUSE.size,
    height: WAREHOUSE.height,
    openings: doors,
  });
  const [cx, cz] = WAREHOUSE.at;
  // Three rows of shelves (east-west direction), with an aisle in the middle
  for (const z of [cz - 5, cz, cz + 5]) {
    for (const x of [cx - 13, cx - 10.2, cx - 7.4, cx + 2.6, cx + 5.4])
      place('shelf_rack', x, z, 0);
  }
  place('forklift', cx + 10, cz - 2, 0.3, { forksUp: 0.5 });
  place('pallet_stack', cx + 13, cz - 7, 0.1);
  place('pallet_stack', cx + 14.4, cz - 7.2, -0.05);
  place('crate_stack', cx + 13.5, cz + 2, 0);
  place('ibc_tote', cx - 15.5, cz - 8, 0);
  place('ibc_tote', cx - 15.5, cz - 6.6, 0.05);
  place('cardboard_boxes', cx - 2.5, cz - 8.5, 0.2);
  // Loading and unloading area in front of the two rolling shutter doors on the south: yellow frame
  for (const dx of [-9, 9]) {
    const doorZ = cz - WAREHOUSE.size[1] / 2;
    pieces.push(
      {
        kind: 'line',
        from: [cx + dx - 3, doorZ - 6],
        to: [cx + dx - 3, doorZ - 0.3],
        width: 0.15,
        color: 'yellow',
      },
      {
        kind: 'line',
        from: [cx + dx + 3, doorZ - 6],
        to: [cx + dx + 3, doorZ - 0.3],
        width: 0.15,
        color: 'yellow',
      },
      {
        kind: 'line',
        from: [cx + dx - 3, doorZ - 6],
        to: [cx + dx + 3, doorZ - 6],
        width: 0.15,
        color: 'yellow',
      },
    );
  }
  // Three overhead lights, hung under the roof trusses
  for (const dx of [-11, 0, 11]) {
    pieces.push({
      kind: 'light',
      at: [cx + dx, cz],
      y: WAREHOUSE.height - 1,
      intensity: 40,
      distance: 16,
    });
  }
  // Mezzanine: Go up the stairs at the west end, follow the walkway along the north wall, and go down the stairs at the east end.
  const deckZ = cz + WAREHOUSE.size[1] / 2 - 1.2;
  pieces.push({ kind: 'stairs', at: [cx - 15.5, deckZ], yaw: 0, seed: 1201 });
  for (let i = 0; i < 6; i += 1) {
    pieces.push({ kind: 'catwalk', at: [cx - 12.5 + i * 3, deckZ], y: 2.54, seed: 1210 + i });
  }
  // Columns on the outer edge of the walkway (the walkway part itself has no legs), avoiding the north door (x cx−2.5..cx+2.5)
  for (const x of [cx - 14, cx - 11, cx - 8, cx - 5, cx + 4]) {
    pieces.push({ kind: 'post', at: [x, deckZ - 0.55], height: 2.5 });
  }
  // There is another flight of stairs down from the east end of the corridor. The mezzanine is a circle, so you won't fall down at the end.
  pieces.push({ kind: 'stairs', at: [cx + 5.5, deckZ], yaw: Math.PI, seed: 1220 });
}

// Control building: one door on the west side of the first floor, and a circle of windows on each floor above.
{
  // Window bays on the north, east and west walls (stairs on the south), a broken panel upstairs on the east
  const doors: BuildingOpening[] = [{ side: 'w', at: 1.2, width: 2.2, y0: 0, y1: 2.2 }];
  pieces.push({
    kind: 'building',
    at: TOWER.at,
    size: TOWER.size,
    storeys: TOWER.storeys,
    openings: [
      ...doors,
      ...windowBays(TOWER.size, TOWER.storeys, ['n', 'e', 'w'], { doors, breach: 'e' }),
    ],
  });
}

// There is one light on each floor of the control building, hung in the middle of the room to the north (the stairs are to the south)
for (let s = 0; s < TOWER.storeys; s += 1) {
  pieces.push({
    kind: 'light',
    at: [TOWER.at[0], TOWER.at[1] + 1.2],
    y: s * STOREY + 2.2,
    intensity: 14,
    distance: 7,
  });
}

// Courtyard
for (const [x, z] of [
  [-36.5, 98],
  [22.5, 98],
  [-36.5, 132],
  [6, 136],
] as const) {
  place('light_mast', x, z);
}
place('generator', 18, 116, HALF_PI);
place('cable_reel', 15, 112, 0.4);
place('jersey_barrier', -12, 96.5, 0.04);
place('jersey_barrier', -30, 97.5, -0.06);
place('pallet_stack', 10, 98, 0.2);
place('tire_stack', -32, 104, 0);
place('dumpster', -34, 120, HALF_PI);
place('sign_post', -10, 93, HALF_PI, { sign: 'no_entry' });
pieces.push(
  {
    kind: 'stack',
    at: [-26, 134],
    items: [
      [40, 'grey'],
      [40, 'blue'],
    ],
    jitter: 0.3,
  },
  { kind: 'stack', at: [2, 134], items: [[20, 'red']], jitter: 0.3 },
);

export const BERTH4_NORTH_WORKS: LevelDistrictDef = { id: 'north_works', pieces };

export const BERTH4_WORKS_ZONE: LevelZoneDef = { name: 'works', min: [-38, 90], max: [24, 140] };

export const BERTH4_WORKS_SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'works', pos: [-24, 0, 97] },
  { type: 'ground', zone: 'works', pos: [14, 0, 100] },
  { type: 'ground', zone: 'works', pos: [-12, 0, 115.5] },
  { type: 'ground', zone: 'works', pos: [-34, 0, 128] },
  { type: 'ground', zone: 'works', pos: [6, 0, 129] },
  { type: 'air', zone: 'works', pos: [-12, 12, 98] },
  { type: 'air', zone: 'works', pos: [10, 14, 120] },
];

export const BERTH4_WORKS_COVER: readonly Vec3Tuple[] = [
  [-12, 0, 97.3],
  [-30, 0, 98.3],
  [10, 0, 99.2],
  [-21, 0, 101],
  [-3, 0, 101],
  [-25, 0, 110.5],
  [-9, 0, 110.5],
  [-25, 0, 115.5],
  [-9, 0, 115.5],
  [-1, 0, 108],
  [12, 0, 128],
  [-26, 0, 131.5],
];

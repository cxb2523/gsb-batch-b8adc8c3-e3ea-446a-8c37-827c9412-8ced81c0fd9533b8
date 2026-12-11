/**
 * The container yard on the north side of Berth 4 (x −38..24, z 28..90), enter from the north gate (x −7..−3, levels/berth4-yard.ts) on the north fence of the yard, facing the transverse passage of the first group of box rows.
 * There are four groups of 40-foot box rows back to back, with 9 m of passages between the groups; each group lacks a position, so the lateral passages are staggered to form a maze.
 * The southernmost row only has one floor. There are stairs on the south side to go up. The gaps are connected by walkways to form a box-top passage.
 */

import type {
  DistrictPiece,
  LevelDistrictDef,
  LevelSpawnDef,
  LevelZoneDef,
  Vec3Tuple,
} from './types';

const LEN_40 = 12.19;
const WIDTH = 2.44;
/** The z-distance between the back row and the front row: box width 2.44, leaving a gap of 6 cm to prevent adjacent boxes from passing through the mold. */
const ROW_PITCH = 2.5;
/** The height of the walkway on top of a single-layer box. */
const TOP_1 = 2.54;
/** 40ft box length 12.19, spacing 12.28 leaving 9cm seam. */
const SLOTS_X = [-28.5, -16.22, -3.94, 8.34] as const;
const EAST_20_X = 17.5;
/** The z in the first row of each group; the next row immediately to the north of it. */
const PAIRS_Z = [36, 50, 64, 78] as const;
/** At the missing position of each group (the subscript of SLOTS_X), the lateral channels are staggered. */
const GAP_SLOT = [2, 1, 3, 0] as const;
const COLORS = ['green', 'grey', 'orange', 'white', 'blue', 'teal', 'red', 'yellow'] as const;

const color = (i: number): string => COLORS[i % COLORS.length] ?? 'grey';

const tallStack = (pair: number, slot: number): DistrictPiece => {
  const tiers = 2 + ((pair * 7 + slot * 3) % 3);
  const items: Array<readonly [40, string]> = [];
  for (let t = 0; t < tiers; t += 1) items.push([40, color(pair * 5 + slot * 3 + t)]);
  return {
    kind: 'stack',
    at: [SLOTS_X[slot] ?? 0, (PAIRS_Z[pair] ?? 0) + ROW_PITCH],
    items,
    jitter: 0.3,
  };
};

const pieces: DistrictPiece[] = [];

// Periphery: west, north and east (the south is the north fence of the yard, levels/berth4-yard.ts)
pieces.push(
  { kind: 'fence', from: [-38, 28], to: [-38, 90], seed: 600 },
  // The north fence leaves an opening at x −16..−8, leading to the work area (berth4-works.ts)
  { kind: 'fence', from: [-38, 90], to: [-16, 90], seed: 650 },
  { kind: 'fence', from: [-8, 90], to: [24, 90], seed: 670 },
  { kind: 'fence', from: [24, 90], to: [24, 28], seed: 700 },
);

PAIRS_Z.forEach((z, pair) => {
  SLOTS_X.forEach((x, slot) => {
    if (slot === GAP_SLOT[pair]) return;
    // The front row of the first group only has one level of code, which is used as a channel on the top of the box.
    const front: Array<readonly [40, string]> =
      pair === 0
        ? [[40, color(slot + 2)]]
        : [
            [40, color(pair + slot)],
            [40, color(pair + slot + 3)],
          ];
    pieces.push({ kind: 'stack', at: [x, z], items: front, jitter: pair === 0 ? 0 : 0.3 });
    pieces.push(tallStack(pair, slot));
  });
  pieces.push({
    kind: 'stack',
    at: [EAST_20_X, z],
    items: [
      [20, color(pair + 4)],
      [20, color(pair + 6)],
    ],
  });
});

// Channel center line: yellow dotted line (the channel to the north of each group of box rows)
for (const z of PAIRS_Z.slice(0, 3)) {
  const mid = z + ROW_PITCH + WIDTH / 2 + 4.5;
  pieces.push({
    kind: 'line',
    from: [-36, mid],
    to: [22, mid],
    width: 0.12,
    color: 'yellow',
    dash: 2,
  });
}

// Channel on the top of the box: The stairs are in the open space on the south side of the first row, and climb up to the top of the box toward the north; the gaps in the first group are connected by four sections of walkways.
pieces.push({
  kind: 'stairs',
  at: [SLOTS_X[0], PAIRS_Z[0] - WIDTH / 2 - 1.5],
  yaw: -Math.PI / 2,
  seed: 601,
});
{
  const gapX = SLOTS_X[GAP_SLOT[0]] ?? 0;
  for (let i = 0; i < 4; i += 1) {
    pieces.push({
      kind: 'catwalk',
      at: [gapX - LEN_40 / 2 + 1.55 + i * 3, PAIRS_Z[0]],
      y: TOP_1,
      seed: 610 + i,
    });
  }
}

// Light poles are placed in the side passages on the east and west sides
for (const [x, z] of [
  [-36.5, 44],
  [22.5, 44],
  [-36.5, 72],
  [22.5, 72],
] as const) {
  pieces.push({
    kind: 'place',
    name: 'light_mast',
    at: [x, z],
    opts: { seed: 620 + Math.round(z) },
  });
}

// Bunker in the passage
const loose: Array<readonly [string, number, number, number]> = [
  ['jersey_barrier', -22, 43.5, 0.05],
  ['pallet_stack', 4, 44.6, 0.2],
  ['tire_stack', 14, 42.8, 0],
  ['barrel', -31, 57.2, 0],
  ['crate_stack', -9, 58.8, 0.1],
  ['jersey_barrier', 12, 57.6, -0.04],
  ['cable_reel', -25, 71.4, 0.3],
  ['pallet_stack', -2, 72.8, -0.1],
  ['ibc_tote', 19.6, 70.8, 0],
  ['jersey_barrier', -12, 86.2, 0.08],
  ['tarp_cargo', 6, 86.6, 0.02],
];
loose.forEach(([name, x, z, yaw], i) => {
  pieces.push({ kind: 'place', name, at: [x, z], yaw, opts: { seed: 640 + i } });
});

export const BERTH4_NORTH_STACKS: LevelDistrictDef = { id: 'north_stacks', pieces };

export const BERTH4_NORTH_ZONE: LevelZoneDef = { name: 'stacks', min: [-38, 30], max: [24, 90] };

/** Enemy spawn points: Those on the ground are in various passages, and those in the air are above the rows of boxes. */
export const BERTH4_NORTH_SPAWNS: readonly LevelSpawnDef[] = [
  { type: 'ground', zone: 'stacks', pos: [-30, 0, 44] },
  { type: 'ground', zone: 'stacks', pos: [12, 0, 45] },
  { type: 'ground', zone: 'stacks', pos: [-22, 0, 58] },
  { type: 'ground', zone: 'stacks', pos: [18, 0, 58] },
  { type: 'ground', zone: 'stacks', pos: [-6, 0, 72] },
  { type: 'ground', zone: 'stacks', pos: [-28, 0, 86] },
  { type: 'ground', zone: 'stacks', pos: [8, 0, 86] },
  { type: 'air', zone: 'stacks', pos: [-18, 9, 46] },
  { type: 'air', zone: 'stacks', pos: [6, 9, 60] },
  { type: 'air', zone: 'stacks', pos: [-10, 10, 80] },
];

/** Bunker point: The location of each group of box rows facing the south and north facing the passage. */
export const BERTH4_NORTH_COVER: readonly Vec3Tuple[] = PAIRS_Z.flatMap((z, pair) =>
  SLOTS_X.filter((_, slot) => slot !== GAP_SLOT[pair]).flatMap((x): Vec3Tuple[] => [
    [x - 3, 0, z - WIDTH / 2 - 0.7],
    [x + 3, 0, z + ROW_PITCH + WIDTH / 2 + 0.7],
  ]),
);

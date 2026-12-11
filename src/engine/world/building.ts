/**
 * According to LevelBuildingDef, build a building that can be walked into: the four exterior walls are cut into solid blocks according to the door and window openings (each block has two layers of skin and a collision body).
 * Floor slabs (leave stair openings when there are multiple floors), stairs, and roofs.
 * Facades: single-storey sheds keep the warehouse look (concrete band, profiled steel above); multi-storey buildings are
 * rendered concrete over a plinth with floor-line string courses and a parapet. Window openings (sill above 0.3 m) get a
 * real window: projecting sill, aluminium frame with mullion and transom, and glass that blocks people but not bullets;
 * `open` openings are left unglazed (a broken full-height panel to drop out of).
 */

import type { Stage } from './stage';
import type { BuildingOpening, LevelBuildingDef } from './levels/types';

/** Floor-to-floor height of a multi-storey building (2.85 m clear under a 0.15 m slab); stairs_metal is built to it. */
export const STOREY_HEIGHT = 3.0;
/** Window bays (relative to their floor): sill, head, width and spacing along the wall. */
export const WINDOW = { sill: 0.9, head: 2.3, width: 1.3, pitch: 2.6 } as const;
/** Plinth of rendered facades (concrete up to here, rendered concrete above). */
const PLINTH = 0.5;
const PARAPET = 0.9;
const WALL = 0.25;
/** The thickness of the outer skin; the inner skin makes up the rest. */
const SKIN = 0.12;
/** The height of the concrete in the lower section of the exterior wall is the same as the storage shed in Berth 4. */
const BAND = 1.2;
const SLAB = 0.15;
const ROOF = 0.2;
/** The stairwell is wider on all sides than the staircase (3 m long and 1 m wide) to avoid bumping heads. */
const STAIR_HOLE = { halfX: 1.6, halfZ: 0.6 } as const;

export type InteriorBox = { min: [number, number, number]; max: [number, number, number] };

type Rect = { x0: number; z0: number; x1: number; z1: number };

/** The wall coordinates (u along the wall, depth from the outer surface inward) are converted into the xz range of world coordinates. */
const wallRect = (
  b: LevelBuildingDef,
  side: BuildingOpening['side'],
  u0: number,
  u1: number,
  d0: number,
  d1: number,
): Rect => {
  const [cx, cz] = b.at,
    [sx, sz] = b.size;
  switch (side) {
    case 'n':
      return { x0: cx + u0, x1: cx + u1, z0: cz + sz / 2 - d1, z1: cz + sz / 2 - d0 };
    case 's':
      return { x0: cx + u0, x1: cx + u1, z0: cz - sz / 2 + d0, z1: cz - sz / 2 + d1 };
    case 'e':
      return { x0: cx + sx / 2 - d1, x1: cx + sx / 2 - d0, z0: cz + u0, z1: cz + u1 };
    case 'w':
      return { x0: cx - sx / 2 + d0, x1: cx - sx / 2 + d1, z0: cz + u0, z1: cz + u1 };
  }
};

/** [0, height] The solid interval remaining after removing the openings. */
const solidSpans = (
  height: number,
  gaps: ReadonlyArray<readonly [number, number]>,
): Array<[number, number]> => {
  const sorted = [...gaps].sort((a, b) => a[0] - b[0]);
  const out: Array<[number, number]> = [];
  let y = 0;
  for (const [g0, g1] of sorted) {
    if (g0 > y + 0.01) out.push([y, g0]);
    y = Math.max(y, g1);
  }
  if (height > y + 0.01) out.push([y, height]);
  return out;
};

const buildWall = (
  kit: Stage,
  b: LevelBuildingDef,
  side: BuildingOpening['side'],
  height: number,
  rendered: boolean,
): void => {
  // The north and south walls occupy the entire width, the east and west walls are sandwiched between them, and the corners do not overlap
  const half = side === 'n' || side === 's' ? b.size[0] / 2 : b.size[1] / 2 - WALL;
  const openings = b.openings.filter((o) => o.side === side);
  const cuts = new Set<number>([-half, half]);
  for (const o of openings) {
    cuts.add(Math.max(-half, Math.min(half, o.at - o.width / 2)));
    cuts.add(Math.max(-half, Math.min(half, o.at + o.width / 2)));
  }
  const us = [...cuts].sort((a, c) => a - c);
  for (let i = 0; i < us.length - 1; i += 1) {
    const u0 = us[i] ?? 0,
      u1 = us[i + 1] ?? 0;
    if (u1 - u0 < 0.01) continue;
    const mid = (u0 + u1) / 2;
    const gaps = openings
      .filter((o) => mid > o.at - o.width / 2 && mid < o.at + o.width / 2)
      .map((o) => [o.y0, o.y1] as const);
    for (const [v0, v1] of solidSpans(height, gaps)) {
      const outer = wallRect(b, side, u0, u1, 0, SKIN),
        inner = wallRect(b, side, u0, u1, SKIN, WALL),
        whole = wallRect(b, side, u0, u1, 0, WALL);
      const band = rendered ? PLINTH : BAND;
      if (v0 < band)
        kit.slab(kit.M('concrete'), outer.x0, v0, outer.z0, outer.x1, Math.min(v1, band), outer.z1);
      if (v1 > band)
        kit.slab(
          kit.M(rendered ? 'concrete' : 'corrugated_roof'),
          outer.x0,
          Math.max(v0, band),
          outer.z0,
          outer.x1,
          v1,
          outer.z1,
        );
      kit.slab(kit.MI('concrete_painted'), inner.x0, v0, inner.z0, inner.x1, v1, inner.z1);
      kit.col(whole.x0, v0, whole.z0, whole.x1, v1, whole.z1, 'concrete');
    }
  }
  for (const o of openings) {
    if (o.y0 > 0.3) dressWindow(kit, b, o);
  }
};

const FRAME = 0.05;
/** Frame and glass sit mid-wall; the outer reveal is the wall's own depth in front of them. */
const FRAME_D0 = 0.08;
const FRAME_D1 = 0.14;

/** Sill, frame (head, jambs, mullion, transom) and glass for one window opening. */
const dressWindow = (kit: Stage, b: LevelBuildingDef, o: BuildingOpening): void => {
  const u0 = o.at - o.width / 2,
    u1 = o.at + o.width / 2,
    alu = kit.M('aluminium');
  // Precast sill: 5 cm proud of the facade with 5 cm overhang at each side
  const sill = wallRect(b, o.side, u0 - 0.05, u1 + 0.05, -0.05, FRAME_D0);
  // Sill top 1 mm under the wall's opening face so the two coplanar tops never fight
  kit.slab(kit.M('concrete'), sill.x0, o.y0 - 0.061, sill.z0, sill.x1, o.y0 - 0.001, sill.z1);
  const bar = (a0: number, a1: number, y0: number, y1: number): void => {
    const r = wallRect(b, o.side, a0, a1, FRAME_D0, FRAME_D1);
    kit.slab(alu, r.x0, y0, r.z0, r.x1, y1, r.z1);
  };
  bar(u0, u1, o.y1 - FRAME, o.y1);
  bar(u0, u0 + FRAME, o.y0, o.y1);
  bar(u1 - FRAME, u1, o.y0, o.y1);
  if (o.open) return;
  bar(u0, u1, o.y0, o.y0 + FRAME);
  // Mullion on wide windows, transom at two thirds height (top light)
  if (o.width > 1.0) bar(o.at - FRAME / 2, o.at + FRAME / 2, o.y0, o.y1);
  const transom = o.y0 + (o.y1 - o.y0) * 0.68;
  bar(u0, u1, transom - FRAME / 2, transom + FRAME / 2);
  const glass = wallRect(b, o.side, u0 + FRAME, u1 - FRAME, 0.105, 0.115);
  kit.slab(kit.M('glass'), glass.x0, o.y0 + FRAME, glass.z0, glass.x1, o.y1 - FRAME, glass.z1, {
    cast: false,
  });
  // Glass stops people, lets bullets through (as rails do)
  kit.col(glass.x0, o.y0, glass.z0, glass.x1, o.y1, glass.z1, 'glass', { playerOnly: true });
};

/**
 * Regular window bays for `sides` on every floor (ground floor too unless a door is in the way), and on upper floors
 * of `breach` one bay replaced by a broken full-height panel to drop out of.
 */
/**
 * Breach panels only on the first two upper floors: a 3 m drop is free and 6 m costs about 20 health
 * (player.ts fall damage above 13 m/s at gravity 21); higher drops would be close to lethal.
 */
const BREACH_FLOORS = 2;

export const windowBays = (
  size: readonly [number, number],
  storeys: number,
  sides: ReadonlyArray<BuildingOpening['side']>,
  opts: {
    doors?: readonly BuildingOpening[];
    breach?: BuildingOpening['side'];
    groundFloor?: boolean;
  } = {},
): BuildingOpening[] => {
  const out: BuildingOpening[] = [];
  for (const side of sides) {
    const len = side === 'n' || side === 's' ? size[0] : size[1];
    const count = Math.max(1, Math.floor((len - 1.4) / WINDOW.pitch));
    const first = -((count - 1) * WINDOW.pitch) / 2;
    for (let s = 0; s < storeys; s += 1) {
      if (s === 0 && opts.groundFloor === false) continue;
      for (let k = 0; k < count; k += 1) {
        const at = first + k * WINDOW.pitch;
        const floor = s * STOREY_HEIGHT;
        const clash = (opts.doors ?? []).some(
          (d) =>
            d.side === side &&
            d.y0 < floor + WINDOW.head &&
            d.y1 > floor + WINDOW.sill &&
            Math.abs(d.at - at) < d.width / 2 + WINDOW.width / 2 + 0.3,
        );
        if (clash) continue;
        if (s > 0 && s <= BREACH_FLOORS && side === opts.breach && k === Math.floor(count / 2)) {
          out.push({ side, at, width: 1.4, y0: floor + 0.03, y1: floor + 2.4, open: true });
        } else {
          out.push({
            side,
            at,
            width: WINDOW.width,
            y0: floor + WINDOW.sill,
            y1: floor + WINDOW.head,
          });
        }
      }
    }
  }
  return out;
};

const RAIL_HEIGHT = 1.05;

/** A section of railing: top pole, middle pole and two uprights, plus a whole collision body to block people (bullets can pass through). */
const buildRail = (
  kit: Stage,
  x0: number,
  z0: number,
  x1: number,
  z1: number,
  floorY: number,
): void => {
  const steel = kit.M('steel_galv'),
    alongX = Math.abs(x1 - x0) > Math.abs(z1 - z0);
  for (const y of [RAIL_HEIGHT, RAIL_HEIGHT / 2]) {
    if (alongX) kit.slab(steel, x0, floorY + y - 0.03, z0 - 0.025, x1, floorY + y, z0 + 0.025);
    else kit.slab(steel, x0 - 0.025, floorY + y - 0.03, z0, x0 + 0.025, floorY + y, z1);
  }
  for (const [px, pz] of [
    [x0, z0],
    [x1, z1],
  ] as const) {
    kit.box(steel, 0.05, RAIL_HEIGHT, 0.05, px, floorY + RAIL_HEIGHT / 2, pz);
  }
  kit.col(
    Math.min(x0, x1) - 0.05,
    floorY,
    Math.min(z0, z1) - 0.05,
    Math.max(x0, x1) + 0.05,
    floorY + RAIL_HEIGHT,
    Math.max(z0, z1) + 0.05,
    'metal',
    { playerOnly: true },
  );
};

/** Floor slab: The whole piece minus the stairwell, leaving up to four pieces, each with a collision body. */
const buildFloor = (kit: Stage, inside: Rect, top: number, hole: Rect | null): void => {
  const pieces: Rect[] = hole
    ? [
        { x0: inside.x0, z0: inside.z0, x1: inside.x1, z1: hole.z0 },
        { x0: inside.x0, z0: hole.z1, x1: inside.x1, z1: inside.z1 },
        { x0: inside.x0, z0: hole.z0, x1: hole.x0, z1: hole.z1 },
        { x0: hole.x1, z0: hole.z0, x1: inside.x1, z1: hole.z1 },
      ]
    : [inside];
  for (const p of pieces) {
    if (p.x1 - p.x0 < 0.05 || p.z1 - p.z0 < 0.05) continue;
    kit.slab(kit.MI('floor_epoxy'), p.x0, top - SLAB, p.z0, p.x1, top, p.z1);
    kit.col(p.x0, top - SLAB, p.z0, p.x1, top, p.z1, 'concrete');
  }
};

export const buildBuilding = (kit: Stage, b: LevelBuildingDef): InteriorBox => {
  const [cx, cz] = b.at,
    [sx, sz] = b.size,
    storeys = b.storeys ?? 1,
    height = storeys > 1 ? storeys * STOREY_HEIGHT : (b.height ?? 4),
    inside: Rect = {
      x0: cx - sx / 2 + WALL,
      z0: cz - sz / 2 + WALL,
      x1: cx + sx / 2 - WALL,
      z1: cz + sz / 2 - WALL,
    };
  const rendered = storeys > 1;
  for (const side of ['n', 's', 'e', 'w'] as const) buildWall(kit, b, side, height, rendered);
  // The ground on the first floor should be slightly higher than the outdoor ground to avoid overlapping and flickering with the ground (lower than the height that the stairs can climb)
  kit.slab(kit.MI('floor_epoxy'), inside.x0, -0.05, inside.z0, inside.x1, 0.03, inside.z1);
  // The stairs are in two side-by-side passages on the south wall: the even-numbered floors go up to the east, and the odd-numbered floors go up to the west. The stairwell of the upper floor is facing the next flight of stairs.
  const laneZ = [inside.z0 + 0.7, inside.z0 + 1.85] as const;
  for (let s = 0; s < storeys - 1; s += 1) {
    const z = laneZ[s % 2] ?? 0;
    const up = s % 2 === 0 ? 0 : Math.PI,
      top = (s + 1) * STOREY_HEIGHT,
      hole = {
        x0: cx - STAIR_HOLE.halfX,
        x1: cx + STAIR_HOLE.halfX,
        z0: z - STAIR_HOLE.halfZ,
        z1: z + STAIR_HOLE.halfZ,
      };
    kit.stairs(cx, z, up, s * STOREY_HEIGHT, {
      seed: Math.round(cx * 7 + cz * 3) + s,
      height: STOREY_HEIGHT,
    });
    buildFloor(kit, inside, top, hole);
    // Fence at the stairway: Open at the upper end; block the far end and the long side toward the house to prevent falling into the stairwell from upstairs.
    // The first passage is close to the south wall, and the long side is blocked by the wall; the second passage is blocked on both long sides.
    const farX = up === 0 ? hole.x0 : hole.x1;
    buildRail(kit, farX, hole.z0, farX, hole.z1, top);
    buildRail(kit, hole.x0, hole.z1, hole.x1, hole.z1, top);
    if (s % 2 === 1) buildRail(kit, hole.x0, hole.z0, hole.x1, hole.z0, top);
  }
  // Roof: profiled steel plate on the outside, interior material on the bottom
  const roof: Rect = { x0: cx - sx / 2, z0: cz - sz / 2, x1: cx + sx / 2, z1: cz + sz / 2 };
  kit.slab(kit.MI('concrete_painted'), roof.x0, height, roof.z0, roof.x1, height + 0.03, roof.z1);
  kit.slab(
    kit.M('corrugated_roof'),
    roof.x0,
    height + 0.03,
    roof.z0,
    roof.x1,
    height + ROOF,
    roof.z1,
  );
  kit.col(roof.x0, height, roof.z0, roof.x1, height + ROOF, roof.z1, 'metal');
  if (rendered) {
    // String course at each upper floor line and a parapet with coping round the roof
    for (let s = 1; s < storeys; s += 1) {
      const y = s * STOREY_HEIGHT;
      for (const side of ['n', 's', 'e', 'w'] as const) {
        const half = side === 'n' || side === 's' ? sx / 2 + 0.04 : sz / 2;
        const r = wallRect(b, side, -half, half, -0.04, 0);
        kit.slab(kit.M('concrete'), r.x0, y - 0.12, r.z0, r.x1, y + 0.06, r.z1);
      }
    }
    const top = height + ROOF;
    for (const side of ['n', 's', 'e', 'w'] as const) {
      const ns = side === 'n' || side === 's';
      const half = ns ? sx / 2 : sz / 2 - 0.2;
      const wall = wallRect(b, side, -half, half, 0, 0.2);
      kit.slab(kit.M('concrete'), wall.x0, top, wall.z0, wall.x1, top + PARAPET, wall.z1);
      // Coping: north / south run the full width over the corners, east / west stop against them (no overlap)
      const cap = ns
        ? wallRect(b, side, -half - 0.03, half + 0.03, -0.03, 0.23)
        : wallRect(b, side, -half + 0.03, half - 0.03, -0.03, 0.23);
      kit.slab(
        kit.M('concrete'),
        cap.x0,
        top + PARAPET,
        cap.z0,
        cap.x1,
        top + PARAPET + 0.05,
        cap.z1,
      );
      kit.col(wall.x0, top, wall.z0, wall.x1, top + PARAPET, wall.z1, 'concrete');
    }
  }
  return { min: [inside.x0, 0, inside.z0], max: [inside.x1, height, inside.z1] };
};

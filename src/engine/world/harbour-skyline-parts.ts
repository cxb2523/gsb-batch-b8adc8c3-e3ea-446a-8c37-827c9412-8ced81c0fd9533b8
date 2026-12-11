/**
 * Parts of the port vision (displayed by world/harbour-skyline.ts): quay crane adjacent to the berth, container area and tire crane in the yard, high pole lights,
 * There are several types of ships moored at berths and anchorages, breakwaters and lighthouses, oil tanks, refinery towers, torches, chimneys on the other side, buildings in the city, and wind turbines on the sea.
 * They are all one or two hundred meters away, only the outlines and lights are made: there are structures that can be seen from dozens of meters away (the color of legs, beams, tie rods, ship buildings, boxes), but there are no small parts.
 * The ground parameter is the height of the ground on which the part stands.
 */
import {
  bevelBox,
  box,
  cyl,
  pose,
  rod,
  slab,
  type PropBuilder,
  type RGB,
  type V3,
} from '../props/kit';
import type { BufferGeometry } from '../three/binds';
import type { Lamps } from './lamps';

/** The distant view should not be dark and aged: it will not be visible if it is too far away. */
const FAR = { ground: 0, streaks: 0.15 };
const WHITE: RGB = [0.9, 0.9, 0.88];
const YELLOW: RGB = [1, 0.9, 0.7];
/** Color of white paint (fans), concrete (breakwater, lighthouse base). */
const PAINT_WHITE: RGB = [0.92, 0.92, 0.92];
const CONCRETE: RGB = [0.7, 0.68, 0.64];
/** Aviation obstruction light (red flashing), lighting (warm white steady on), anchor light (white steady on). */
const RED_FLASH = [8, 0.3, 0.15];
const WARM = [5, 4.2, 3];
const ANCHOR_LIGHT = [5, 5, 4.6];

const add = (b: PropBuilder, mat: string, geo: BufferGeometry, color: RGB) =>
  b.add(mat, geo, color, FAR);
/**
 * A light (a small square that turns on and off according to time in a batch of lights). The light of the distant view is a few hundred meters away: the side length is given by 1–4 m (the fire of the torch is the largest),
 * Lights smaller than one pixel will flash on and off.
 */
const lamp = (
  lamps: Lamps,
  p: V3,
  color: number[],
  size: number,
  period = 0,
  phase = 0,
  lit = 0.5,
) => lamps.add(pose(box(size, size, size, Infinity), { p }), color, period, phase, lit);
/** A circle of obstacle lights: four lights outside the barrel at height y and radius r (visible in all four directions). */
const lampRing = (lamps: Lamps, x: number, y: number, z: number, r: number) => {
  for (let k = 0; k < 4; k += 1) {
    const a = (k * Math.PI) / 2;
    lamp(
      lamps,
      [x + Math.cos(a) * (r + 0.6), y, z + Math.sin(a) * (r + 0.6)],
      RED_FLASH,
      1.4,
      1.5,
      0.1,
      0.3,
    );
  }
};

/** A quay crane adjacent to the berth: where (z), track (x on land side, sea side), paint, whether the boom is tilted up (parked). */
export interface TerminalCrane {
  z: number;
  rails: readonly [number, number];
  paint: { mat: string; color: RGB };
  boomUp: boolean;
}
const CRANE_TOP = 33;

/** The gantry of the quay crane: four legs (from the ground), gantry beam, lower beam, main beam, machine room, A-frame. Return to top of A-frame. */
const craneFrame = (b: PropBuilder, c: TerminalCrane, ground: number): V3 => {
  const [land, sea] = c.rails,
    legZ = 9,
    hinge = sea + 1,
    apex: V3 = [sea - 1.5, 55, c.z],
    steel = (geo: BufferGeometry) => add(b, c.paint.mat, geo, c.paint.color),
    legH = 31 - ground;
  for (const x of [land, sea]) {
    for (const s of [-1, 1])
      steel(pose(box(1.2, legH, 1.2, Infinity), { p: [x, ground + legH / 2, c.z + s * legZ] }));
    steel(pose(box(1.2, 2, 2 * legZ + 1.2, Infinity), { p: [x, 32, c.z] }));
  }
  for (const s of [-1, 1]) {
    steel(rod([land, 15, c.z + s * legZ], [sea, 15, c.z + s * legZ], 0.4, 4));
    steel(
      pose(box(hinge - (land - 12), 2, 1, Infinity), {
        p: [(hinge + land - 12) / 2, CRANE_TOP + 1, c.z + s * 2.6],
      }),
    );
  }
  for (const fx of [land + 3.5, sea])
    for (const s of [-1, 1]) steel(rod([fx, CRANE_TOP + 2, c.z + s * 3], apex, 0.5, 4));
  add(
    b,
    'paint_white',
    pose(box(9, 4, 6, Infinity), { p: [land - 7.5, CRANE_TOP + 4, c.z] }),
    WHITE,
  );
  return apex;
};

/**
 * Quayside bridge (distant): mast, boom (flat operation, or raised and parked), front and rear pull rods; red flashing obstacle lights on the top of the tower and the boom head;
 * There are rows of lights under the working jibs and small cars parked on the beams.
 */
export const terminalCrane = (b: PropBuilder, lamps: Lamps, c: TerminalCrane, ground: number) => {
  const apex = craneFrame(b, c, ground),
    [land, sea] = c.rails,
    hinge = sea + 1,
    z = c.z,
    tip: V3 = c.boomUp ? [hinge + 8, CRANE_TOP + 42, z] : [sea + 44, CRANE_TOP + 1, z];
  for (const s of [-1, 1]) {
    add(
      b,
      c.paint.mat,
      rod([hinge, CRANE_TOP + 1, z + s * 2.6], [tip[0], tip[1], z + s * 2.2], 0.7, 4),
      c.paint.color,
    );
    add(
      b,
      'steel_galv',
      rod([apex[0], apex[1], z + s * 2], [tip[0], tip[1], z + s * 2.2], 0.12, 4),
      WHITE,
    );
    add(
      b,
      'steel_galv',
      rod([apex[0], apex[1], z + s * 2], [land - 11.5, CRANE_TOP + 2, z + s * 3], 0.12, 4),
      WHITE,
    );
  }
  if (!c.boomUp) {
    add(
      b,
      'paint_yellow',
      pose(box(5, 2, 6, Infinity), { p: [sea + 12, CRANE_TOP + 3, z] }),
      YELLOW,
    );
    for (const dx of [6, 18, 30]) lamp(lamps, [sea + dx, CRANE_TOP - 0.2, z], WARM, 1.4);
  }
  lamp(lamps, [apex[0], apex[1] + 0.8, z], RED_FLASH, 1.2, 1.5, 0, 0.3);
  lamp(lamps, [tip[0], tip[1] + 1, z], RED_FLASH, 1.2, 1.5, 0, 0.3);
};

/** The color of the box: the ones commonly seen by various shipping companies, all of which are older (the texture of the corrugated steel plate itself is very bright, and the color should be darkened). */
const BOX_COLORS: RGB[] = [
  [0.22, 0.05, 0.035],
  [0.035, 0.09, 0.16],
  [0.04, 0.13, 0.14],
  [0.2, 0.2, 0.2],
  [0.4, 0.4, 0.38],
  [0.05, 0.11, 0.06],
  [0.3, 0.12, 0.03],
  [0.27, 0.22, 0.06],
];
const boxColor = (b: PropBuilder) => BOX_COLORS[Math.floor(b.rand() * BOX_COLORS.length)]!;

/** The portion of the bow that ends at the tip accounts for the proportion of the length of the ship. */
const BOW = 0.18;
/** Plane outline of the ship (partially +x along the centerline, bow at +x): square stern, parallel midbody, and a tapered bow section. */
const hullPlan = (len: number, beam: number) => {
  const h = beam / 2,
    bow = len * BOW;
  return [
    [-len / 2, -h * 0.92],
    [len / 2 - bow, -h],
    [len / 2 - bow * 0.4, -h * 0.7],
    [len / 2, 0],
    [len / 2 - bow * 0.4, h * 0.7],
    [len / 2 - bow, h],
    [-len / 2, h * 0.92],
  ] as const;
};

/** The placement of a ship in the world: p is the position of the center of the ship on the waterline, and heading is the direction of the ship's bow (around y, when 0, the bow of the ship faces +z). */
export interface ShipPose {
  p: V3;
  heading: number;
}
/** The ship's local coordinates (x along the length, y up, z crosswise) to the world's corner: local +x goes to the bow direction. */
const turn = (at: ShipPose) => at.heading - Math.PI / 2;
/** Place the local geometry of the ship into the world. */
const place = (geo: BufferGeometry, at: ShipPose) => pose(geo, { p: at.p, r: [0, turn(at), 0] });
/** The position of a local point on the ship in the world (same rotation method as place: turn around y turn(at)). */
const toWorld = (at: ShipPose, lx: number, ly: number, lz: number): V3 => {
  const c = Math.cos(turn(at)),
    s = Math.sin(turn(at));
  return [at.p[0] + lx * c + lz * s, at.p[1] + ly, at.p[2] - lx * s + lz * c];
};

/** Hull: A section of the red bottom (ballast) and hull exposed above the waterline. */
const hull = (
  b: PropBuilder,
  at: ShipPose,
  len: number,
  beam: number,
  freeboard: number,
  color: RGB,
) => {
  const plan = hullPlan(len, beam),
    up = (geo: BufferGeometry, y0: number, y1: number) =>
      place(pose(geo, { r: [Math.PI / 2, 0, 0], p: [0, (y0 + y1) / 2, 0] }), at);
  add(b, 'hull_plate', up(slab(plan, 2.5, 0.02), -1, 1.5), [0.38, 0.1, 0.1]);
  add(b, 'hull_plate', up(slab(plan, freeboard - 1.5, 0.02), 1.5, freeboard), color);
};

/**
 * Ship building: several floors of white building, with bridge wings protruding from both sides of the bridge on the top, and a chimney at the back; there are several windows on the front and back faces.
 * (It can also be seen from the back of the docked ship facing towards the pier). x is the position of the center of the ship's building along the length of the ship's length.
 */
const house = (
  b: PropBuilder,
  lamps: Lamps,
  at: ShipPose,
  x: number,
  deck: number,
  beam: number,
  floors: number,
  funnel: RGB,
) => {
  const h = floors * 2.8,
    w = beam * 0.8;
  add(
    b,
    'paint_white',
    place(pose(box(10, h, w, Infinity), { p: [x, deck + h / 2, 0] }), at),
    WHITE,
  );
  add(
    b,
    'paint_white',
    place(pose(box(3, 0.4, beam, Infinity), { p: [x + 3.5, deck + h - 0.4, 0] }), at),
    WHITE,
  );
  add(
    b,
    'paint_grey',
    place(pose(box(3.5, 6, 3, Infinity), { p: [x - 3.5, deck + h + 3, 0] }), at),
    funnel,
  );
  for (let k = 0; k < floors; k += 1)
    for (const fx of [5.05, -5.05])
      for (const lz of [-w / 4, w / 4])
        if (b.rand() < 0.5) lamp(lamps, toWorld(at, x + fx, deck + 1.6 + k * 2.8, lz), WARM, 1);
};

/** Two anchor lights for an anchored ship: a high one at the bow and a low one at the stern (white all-round light), each standing on top of a light pole. */
const anchorLights = (b: PropBuilder, lamps: Lamps, at: ShipPose, len: number, deck: number) => {
  for (const [lx, h] of [
    [len / 2 - 4, 7],
    [-len / 2 + 2, 3],
  ] as const) {
    add(b, 'paint_white', place(rod([lx, deck, 0], [lx, deck + h - 0.8, 0], 0.15, 5), at), WHITE);
    lamp(lamps, toWorld(at, lx, deck + h, 0), ANCHOR_LIGHT, 1.6);
  }
};

/** Boxes on the deck: each cabin (12.2 m per box, 0.6 m between cabins) in a row, divided into several sections of color horizontally, and the number of layers may be high or low. */
const deckStacks = (
  b: PropBuilder,
  at: ShipPose,
  from: number,
  to: number,
  deck: number,
  beam: number,
  tiers: number,
) => {
  const n = 4,
    w = (beam - 2) / n;
  for (let x = from; x + 12.2 <= to; x += 12.8)
    for (let k = 0; k < n; k += 1) {
      const h = Math.max(1, tiers - Math.floor(b.rand() * 3)) * 2.6;
      add(
        b,
        'container_steel',
        place(
          pose(box(12.2, h, w - 0.1, Infinity), {
            p: [x + 6.1, deck + 0.4 + h / 2, -beam / 2 + 1 + (k + 0.5) * w],
          }),
          at,
        ),
        boxColor(b),
      );
    }
};

/** The size of the boat, and whether it is at the anchorage (the boat at the anchorage lights the anchor light). */
export interface ShipSize {
  len: number;
  beam: number;
  anchored: boolean;
}

/** Container ship: long hull, a deck full of boxes (to the tip of the bow), and the ship's building at the rear. */
export const containerShip = (
  b: PropBuilder,
  lamps: Lamps,
  at: ShipPose,
  s: ShipSize,
  tiers: number,
) => {
  const deck = 9;
  hull(b, at, s.len, s.beam, deck, [0.12, 0.14, 0.18]);
  house(b, lamps, at, -s.len / 2 + 22, deck, s.beam, 6, [0.7, 0.12, 0.1]);
  deckStacks(b, at, -s.len / 2 + 30, s.len / 2 - s.len * BOW, deck, s.beam, tiers);
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** Bulk carrier: six hatch covers in a row, three deck cranes (uprights and inclined booms) between the hatch covers, and the ship building is at the stern. */
export const bulkCarrier = (b: PropBuilder, lamps: Lamps, at: ShipPose, s: ShipSize) => {
  const deck = 7,
    span = s.len * 0.66,
    start = -s.len / 2 + 22;
  hull(b, at, s.len, s.beam, deck, [0.1, 0.2, 0.3]);
  house(b, lamps, at, -s.len / 2 + 12, deck, s.beam, 5, [0.15, 0.15, 0.15]);
  for (let k = 0; k < 6; k += 1) {
    const x = start + ((k + 0.5) * span) / 6;
    add(
      b,
      'paint_red',
      place(pose(box(span / 6 - 4, 1.4, s.beam * 0.6, Infinity), { p: [x, deck + 0.7, 0] }), at),
      [0.9, 0.9, 0.9],
    );
    if (k % 2 === 1) {
      const cx = x + span / 12;
      add(
        b,
        'paint_yellow',
        place(pose(cyl(0.8, 1, 10, 8, false, 1), { p: [cx, deck + 5, 0] }), at),
        YELLOW,
      );
      add(
        b,
        'paint_yellow',
        place(rod([cx, deck + 9, 0], [cx + 18, deck + 4, s.beam * 0.15], 0.35, 4), at),
        YELLOW,
      );
    }
  }
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** Oil tanker: low flat deck, a pipe corridor in the center line, a set of headers and hose cranes in the middle of the ship, and the ship building at the stern. */
export const tanker = (b: PropBuilder, lamps: Lamps, at: ShipPose, s: ShipSize) => {
  const deck = 6,
    pipe: RGB = [0.55, 0.6, 0.58];
  hull(b, at, s.len, s.beam, deck, [0.1, 0.1, 0.11]);
  house(b, lamps, at, -s.len / 2 + 12, deck, s.beam, 6, [0.85, 0.75, 0.2]);
  add(
    b,
    'paint_grey',
    place(pose(box(s.len * 0.7, 1.2, 2, Infinity), { p: [s.len * 0.05, deck + 1, 0] }), at),
    pipe,
  );
  add(
    b,
    'paint_grey',
    place(pose(box(4, 2.4, s.beam * 0.7, Infinity), { p: [0, deck + 1.4, 0] }), at),
    pipe,
  );
  add(b, 'paint_white', place(rod([2, deck, 0], [2, deck + 12, 0], 0.4, 6), at), WHITE);
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** General cargo ship: three hatches, two masts at the front and rear with booms, and the building is in the middle and aft of the ship. */
export const generalCargo = (b: PropBuilder, lamps: Lamps, at: ShipPose, s: ShipSize) => {
  const deck = 5.5;
  hull(b, at, s.len, s.beam, deck, [0.16, 0.24, 0.18]);
  house(b, lamps, at, -s.len / 2 + 22, deck, s.beam, 4, [0.1, 0.1, 0.1]);
  for (const k of [-0.05, 0.2, 0.38])
    add(
      b,
      'paint_grey',
      place(pose(box(10, 1.2, s.beam * 0.6, Infinity), { p: [s.len * k, deck + 0.6, 0] }), at),
      [0.4, 0.42, 0.4],
    );
  for (const k of [0.08, 0.3]) {
    const x = s.len * k;
    add(b, 'paint_white', place(rod([x, deck, 0], [x, deck + 14, 0], 0.3, 6), at), WHITE);
    add(b, 'paint_white', place(rod([x, deck + 1, 0], [x + 10, deck + 9, 0], 0.15, 4), at), WHITE);
  }
  if (s.anchored) anchorLights(b, lamps, at, s.len, deck);
};

/** A box area in the yard: several rows of boxes along z, each column divided into several sections (different colors and number of layers), sitting on the ground; a tire crane rides on the box area. */
export const yardBlock = (
  b: PropBuilder,
  x0: number,
  z0: number,
  rows: number,
  len: number,
  ground: number,
) => {
  for (let r = 0; r < rows; r += 1) {
    let z = z0;
    while (z < z0 + len - 6) {
      const seg = Math.min(z0 + len - z, 6.1 * (1 + Math.floor(b.rand() * 4))),
        h = (1 + Math.floor(b.rand() * 4)) * 2.6;
      if (b.rand() > 0.12)
        add(
          b,
          'container_steel',
          pose(box(2.44, h, seg - 0.2, Infinity), {
            p: [x0 + r * 2.6, ground + h / 2, z + seg / 2],
          }),
          boxColor(b),
        );
      z += seg;
    }
  }
  const gz = z0 + len * (0.2 + b.rand() * 0.6),
    w = rows * 2.6 + 4,
    yellow = (geo: BufferGeometry) => add(b, 'paint_yellow', geo, [1, 0.88, 0.55]);
  for (const dz of [-3.5, 3.5]) {
    for (const dx of [-2, w - 2])
      yellow(pose(box(0.8, 20, 0.8, Infinity), { p: [x0 + dx, ground + 10, gz + dz] }));
    yellow(pose(box(w + 0.8, 1.4, 0.9, Infinity), { p: [x0 + w / 2 - 2, ground + 20, gz + dz] }));
  }
};

/** High pole lamp: A 35 m pole with a light panel on top. */
export const lightMast = (b: PropBuilder, lamps: Lamps, x: number, z: number, ground: number) => {
  add(b, 'steel_galv', pose(cyl(0.35, 0.6, 35, 8, false, 1), { p: [x, ground + 17.5, z] }), WHITE);
  add(b, 'steel_galv', pose(cyl(2.2, 2.2, 0.4, 10, false, 1), { p: [x, ground + 35, z] }), WHITE);
  for (let k = 0; k < 4; k += 1) {
    const a = (k * Math.PI) / 2;
    lamp(lamps, [x + Math.cos(a) * 1.8, ground + 34.6, z + Math.sin(a) * 1.8], WARM, 1.2);
  }
};

/** The cross-section of the breakwater is: bottom width 28 m, top width 8 m, the top of the breakwater is 4.5 m higher than the sea surface, and the slope is 3:4. */
const MOLE = { foot: 14, crest: 4, top: 4.5, bottom: -3 };

/**
 * A section of the breakwater (along z, from z0 to z1): the body of the riprap slope, the breakwater wall on the sea side (+x) of the top of the breakwater (stopped 12 m from the head of the breakwater,
 * Leave room for the lighthouse), and there are piles of wave-absorbing blocks on the slopes on both sides (the section that is close to the slope and exposed to the water).
 */
export const breakwater = (
  b: PropBuilder,
  x: number,
  z0: number,
  z1: number,
  sea: number,
  head: number,
) => {
  const { foot, crest, top, bottom } = MOLE,
    section = [
      [-foot, sea + bottom],
      [foot, sea + bottom],
      [crest, sea + top],
      [-crest, sea + top],
    ] as const,
    slope = (top - bottom) / (foot - crest),
    w0 = head === z0 ? z0 + 12 : z0,
    w1 = head === z1 ? z1 - 12 : z1;
  add(
    b,
    'concrete_dirty',
    pose(slab(section, z1 - z0, 0.05), { p: [x, 0, (z0 + z1) / 2] }),
    [0.62, 0.6, 0.56],
  );
  add(
    b,
    'concrete',
    pose(box(2.2, 2.2, w1 - w0, 10), { p: [x + 1.5, sea + top + 1.1, (w0 + w1) / 2] }),
    CONCRETE,
  );
  for (let z = z0 + 2; z < z1 - 2; z += 1.5 + b.rand() * 4)
    for (const s of [-1, 1]) {
      const size = 1.4 + b.rand() * 1.4,
        d = 8 + b.rand() * 3.5;
      add(
        b,
        'concrete',
        pose(bevelBox(size, size * 0.8, size, 0.15), {
          p: [x + s * d, sea + bottom + (foot - d) * slope + size * 0.3, z + b.rand() * 1.5],
          r: [b.rand() * 3, b.rand() * 3, b.rand() * 3],
        }),
        [0.6 + b.rand() * 0.1, 0.58 + b.rand() * 0.1, 0.55 + b.rand() * 0.08],
      );
    }
};

/** Dike Head Lighthouse: A white round tower sitting on the top of the embankment (the upper half is painted red or green, the left hand is red when entering the harbor, the right hand is green), a circle of walkways, and between lanterns, the lights flash every 4 seconds. */
export const lighthouse = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  sea: number,
  red: boolean,
) => {
  const base = sea + MOLE.top,
    h = 13,
    tower = (r0: number, r1: number, y0: number, y1: number) =>
      pose(cyl(r1, r0, y1 - y0, 16, false, 1), { p: [x, (y0 + y1) / 2, z] });
  add(b, 'concrete', tower(3.2, 3, base, base + 1.5), CONCRETE);
  add(b, 'paint_white', tower(1.7, 1.3, base + 1.5, base + 1.5 + h / 2), WHITE);
  add(
    b,
    red ? 'paint_red' : 'paint_green',
    tower(1.3, 1.1, base + 1.5 + h / 2, base + 1.5 + h),
    [1, 1, 1],
  );
  add(b, 'steel_dark', tower(1.9, 1.9, base + 1.4 + h, base + 1.6 + h), [1, 1, 1]);
  add(b, 'glass', tower(0.9, 0.9, base + 1.6 + h, base + 3.2 + h), [1, 1, 1]);
  add(b, 'steel_dark', tower(1.1, 0.1, base + 3.2 + h, base + 4.1 + h), [1, 1, 1]);
  // The lamp is inside the glass of the lantern room (block half diagonal 0.85 < glass radius 0.9)
  lamp(
    lamps,
    [x, base + 2.4 + h, z],
    red ? [9, 0.4, 0.2] : [0.3, 8, 1.5],
    1.2,
    4,
    red ? 0 : 0.5,
    0.25,
  );
};

/** Oil tank: a cylindrical tank body with a conical top with a slope of 1:8. */
export const tank = (
  b: PropBuilder,
  x: number,
  z: number,
  r: number,
  h: number,
  ground: number,
) => {
  const roof = r / 8;
  add(
    b,
    'paint_white',
    pose(cyl(r, r, h, 20, false, 1), { p: [x, ground + h / 2, z] }),
    [0.78, 0.8, 0.8],
  );
  add(
    b,
    'paint_white',
    pose(cyl(0.8, r, roof, 20, false, 1), { p: [x, ground + h + roof / 2, z] }),
    [0.7, 0.72, 0.72],
  );
};

/** Refining unit: several towers of different heights and a pipe gallery. */
export const refinery = (b: PropBuilder, x: number, z: number, ground: number) => {
  for (const [dx, dz, r, h] of [
    [0, 0, 2.2, 42],
    [8, 4, 1.6, 34],
    [-7, 6, 2.8, 26],
    [14, -6, 1.2, 48],
  ] as const)
    add(
      b,
      'steel_galv',
      pose(cyl(r, r, h, 12, false, 1), { p: [x + dx, ground + h / 2, z + dz] }),
      [0.75, 0.75, 0.72],
    );
  add(
    b,
    'steel_dark',
    pose(box(50, 6, 3, Infinity), { p: [x + 4, ground + 3, z - 12] }),
    [1, 1, 1],
  );
};

/** Torch Tower: A thin and tall tower with a fire on the top (the lights turn on and off quickly in batches and look like they are dancing); a circle of red lights is halfway up the tower. */
export const flareStack = (b: PropBuilder, lamps: Lamps, x: number, z: number, ground: number) => {
  const h = 85;
  add(
    b,
    'steel_dark',
    pose(cyl(0.8, 1.4, h, 10, false, 1), { p: [x, ground + h / 2, z] }),
    [1, 1, 1],
  );
  lamp(lamps, [x, ground + h + 2, z], [14, 6, 1.5], 4, 0.31, 0, 0.8);
  lamp(lamps, [x, ground + h + 5, z], [10, 3.5, 0.8], 2.6, 0.47, 0.3, 0.7);
  lampRing(lamps, x, ground + h / 2, z, 1.1);
};

/**
 * High chimney: divided into red and white painted strips of about 15 m each according to height (odd numbered sections, the upper and lower ends are red), tapering upward.
 * Obstacle lights: one on the top; divided downwards into several layers with each layer not exceeding 45 m according to height, with four lights in a circle around the outside of the barrel of each layer.
 */
export const chimney = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  ground: number,
  h: number,
) => {
  const n = Math.max(5, Math.round(h / 15) | 1),
    radius = (y: number) => 4 - (2 * y) / h;
  for (let k = 0; k < n; k += 1) {
    const red = k % 2 === 0;
    add(
      b,
      red ? 'paint_red' : 'paint_white',
      pose(cyl(radius((h * (k + 1)) / n), radius((h * k) / n), h / n, 14, false, 1), {
        p: [x, ground + (h * (k + 0.5)) / n, z],
      }),
      red ? [1, 1, 1] : WHITE,
    );
  }
  lamp(lamps, [x, ground + h + 0.7, z], RED_FLASH, 2.2, 1.5, 0.1, 0.3);
  const levels = Math.ceil(h / 45);
  for (let k = 1; k < levels; k += 1)
    lampRing(lamps, x, ground + (h * k) / levels, z, radius((h * k) / levels));
};

/** A building in the city: a dark-colored building with sporadically lit windows facing north (+z) and east (+x) (randomly lit by floor and bay). */
export const building = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  w: number,
  d: number,
  h: number,
  ground: number,
) => {
  add(
    b,
    'concrete',
    pose(box(w, h, d, Infinity), { p: [x, ground + h / 2, z] }),
    [0.32, 0.33, 0.36],
  );
  for (let y = ground + 4; y < ground + h - 2; y += 3.4) {
    for (let k = 0; k < Math.floor(w / 4); k += 1)
      if (b.rand() < 0.22) lamp(lamps, [x - w / 2 + 2 + k * 4, y, z + d / 2 + 0.1], WARM, 1.6);
    for (let k = 0; k < Math.floor(d / 4); k += 1)
      if (b.rand() < 0.22) lamp(lamps, [x + w / 2 + 0.1, y, z - d / 2 + 2 + k * 4], WARM, 1.6);
  }
};

/** The tower and nacelle of the wind turbine (the non-rotating part); the red obstruction light on the nacelle roof (synchronized flashing in the same wind field). Returns the position of the wheel hub. */
export const turbineTower = (
  b: PropBuilder,
  lamps: Lamps,
  x: number,
  z: number,
  sea: number,
): V3 => {
  const h = 92;
  add(
    b,
    'concrete',
    pose(cyl(3.6, 3.6, 4, 14, false, 1), { p: [x, sea + 1, z] }),
    [0.8, 0.75, 0.2],
  );
  add(
    b,
    'paint_white',
    pose(cyl(2.2, 3.2, h, 14, false, 2), { p: [x, sea + 3 + h / 2, z] }),
    PAINT_WHITE,
  );
  add(
    b,
    'paint_white',
    pose(bevelBox(12, 4, 4, 0.4), { p: [x + 2, sea + 3 + h + 2, z] }),
    PAINT_WHITE,
  );
  lamp(lamps, [x + 4, sea + 3 + h + 4.6, z], RED_FLASH, 2.4, 2, 0, 0.5);
  return [x - 4.2, sea + 3 + h + 2, z];
};

/** The rotor of the wind turbine (hub cap tip facing west towards the pier, three blades; origin at the center of the hub, axis of rotation along x). The blades are 60 m long. */
export const turbineRotor = (b: PropBuilder) => {
  add(
    b,
    'paint_white',
    pose(cyl(0.4, 1.8, 3.6, 12, false, 1), { r: [0, 0, Math.PI / 2] }),
    PAINT_WHITE,
  );
  const blade = [
    [-1.6, 1.5],
    [1.6, 1.5],
    [1.1, 20],
    [0.5, 58],
    [-0.2, 60],
    [-1.1, 22],
  ] as const;
  for (let k = 0; k < 3; k += 1)
    add(
      b,
      'paint_white',
      pose(pose(slab(blade, 0.5, 0.05), { r: [0, Math.PI / 2, 0] }), {
        r: [(k * 2 * Math.PI) / 3, 0, 0],
      }),
      PAINT_WHITE,
    );
};

/**
 * The steel structure of the ship-to-shore gantry crane and the assembly of several cranes.
 * For dimensions and colors, see quay-crane-kit.ts; for machine rooms, trolleys, driver's cabs, stairs, ladders, trolleys, lights, see quay-crane-parts.ts, and for spreaders, see quay-crane-spreader.ts.
 *
 * Here are: four door legs and the traveling trolley under the legs (double rim wheels pressed on the rails), the mast beam, lower beam and side cross diagonal braces, two sloping bottom box-shaped main beams connected to the boom
 * (There are stiffening ribs on the side of the beam, the top of the beam is the trolley track, and the beam under the beam), the A-shaped tower and the front and rear tie rods (all fall on the overhang ear plate outside the walkway:
 * The walkway passes between the legs and the beam, and the trolley passes between the two pairs of tower legs), the walkways, brackets and railings on both sides of the main beam, numbers, collisions, and the range occupied by the crane.
 */
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod, slab, type V3 } from '../props/kit';
import { Group, type BufferGeometry } from '../three/binds';
import type { Lamps } from './lamps';
import {
  BOX,
  CLEAN,
  CRANE,
  GALV,
  GIRDER_OUT,
  GIRDER_TOP,
  LEG_FOOT,
  LOW,
  LUG_Y,
  LUG_Z,
  STEEL_BLUE,
  UNTINTED,
  WALK_Y,
  YELLOW,
  beam,
  girderBottom,
  girderH,
  legWidth,
  taperBox,
  type CraneSite,
} from './quay-crane-kit';
import {
  CAB,
  HOUSE,
  craneDetails,
  craneLamps,
  detailBoxes,
  stairTowerBox,
  tower,
  walkwayGaps,
} from './quay-crane-parts';
import { buildSpreader } from './quay-crane-spreader';

const paint = (b: PropBuilder, geo: BufferGeometry, wear: object = CLEAN) =>
  b.add('paint_blue', geo, STEEL_BLUE, wear);
const dark = (b: PropBuilder, geo: BufferGeometry, wear: object = LOW) =>
  b.add('steel_dark', geo, UNTINTED, wear);
const yellow = (b: PropBuilder, geo: BufferGeometry) => b.add('paint_yellow', geo, YELLOW, LOW);
const galv = (b: PropBuilder, geo: BufferGeometry) => b.add('steel_galv', geo, GALV, CLEAN);

/** Cart wheels: Double-rimmed wheels with a diameter of 0.8 m and a tread width of 0.16 m (pressed on crane rails about 0.12 m wide, leaving 2 cm on each side). */
const WHEEL = { r: 0.4, tread: 0.16, flange: 0.03, flangeT: 0.025 };
/** For a crane with its own rails, the rails should be laid as far as possible from the center of the crane to both ends. */
const OWN_RAIL_HALF = CRANE.legZ + 6;
const ACROSS_X = { r: [0, 0, Math.PI / 2] as V3 };
const ALONG_Z = { r: [Math.PI / 2, 0, 0] as V3 };

/** A trolley: frame, two double-rimmed wheels, and a driving motor; the frame is supported on a balance beam. */
const bogie = (b: PropBuilder, x: number, z: number) => {
  const axle = CRANE.railTop + WHEEL.r,
    top = LEG_FOOT - 0.5,
    rim = WHEEL.r + WHEEL.flange;
  yellow(
    b,
    pose(bevelBox(0.9, top - axle + 0.15, 2.8, 0.04), { p: [x, (axle - 0.15 + top) / 2, z] }),
  );
  for (const w of [-0.75, 0.75]) {
    dark(
      b,
      pose(cyl(WHEEL.r, WHEEL.r, WHEEL.tread, 18, false, 1), { p: [x, axle, z + w], ...ACROSS_X }),
    );
    for (const f of [-1, 1])
      dark(
        b,
        pose(cyl(rim, rim, WHEEL.flangeT, 18, false, 1), {
          p: [x + f * (WHEEL.tread / 2 + WHEEL.flangeT / 2), axle, z + w],
          ...ACROSS_X,
        }),
      );
  }
  yellow(b, pose(bevelBox(0.5, 0.45, 0.6, 0.04), { p: [x + 0.65, axle + 0.2, z], ...ACROSS_X }));
  dark(
    b,
    pose(cyl(0.18, 0.18, 0.5, 12, false, 1), { p: [x + 0.65, axle + 0.2, z + 0.5], ...ALONG_Z }),
  );
};

/** The traveling mechanism is a buffer (rubber head, warning sign) and anchor pin (vertical pin inserted into the anchor pit of the dock) at one end of the crane. */
const endStop = (b: PropBuilder, x: number, z: number, outer: number) => {
  const y = LEG_FOOT - 0.75;
  yellow(b, pose(box(0.55, 0.45, 0.4, Infinity), { p: [x, y, z + outer * 3.4] }));
  b.add(
    'rubber',
    pose(cyl(0.17, 0.17, 0.35, 12, false, 1), { p: [x, y, z + outer * 3.77], ...ALONG_Z }),
    [0.4, 0.4, 0.42],
    LOW,
  );
  b.add(
    'hazard_stripes',
    pose(box(0.56, 0.2, 0.02, Infinity), { p: [x, y, z + outer * 3.61] }),
    UNTINTED,
    LOW,
  );
  yellow(b, pose(box(0.3, 0.3, 0.3, Infinity), { p: [x + 0.5, LEG_FOOT - 0.7, z + outer * 3.1] }));
  b.add(
    'steel_galv',
    pose(cyl(0.07, 0.07, LEG_FOOT - 0.55, 8, false, 1), {
      p: [x + 0.5, (LEG_FOOT - 0.55) / 2, z + outer * 3.1],
    }),
    GALV,
    LOW,
  );
};

/**
 * The walking mechanism at the foot of a door leg: the balance beam presses two trolleys (connected by hinge pins), and the top of the balance beam is the door leg.
 * outer is which end of the crane the leg is on (+1 / −1): there are buffers and anchor pins at each end of the crane.
 */
const traveller = (b: PropBuilder, x: number, z: number, outer: number) => {
  yellow(b, pose(bevelBox(0.7, 0.5, 6.4, 0.04), { p: [x, LEG_FOOT - 0.25, z] }));
  for (const s of [-1, 1]) {
    bogie(b, x, z + s * 1.6);
    dark(
      b,
      pose(cyl(0.12, 0.12, 0.95, 10, false, 1), {
        p: [x, LEG_FOOT - 0.55, z + s * 1.6],
        ...ACROSS_X,
      }),
    );
  }
  endStop(b, x, z, outer);
};

/** Door legs: square frustum that retracts upward on the balance beam; 2.5 m yellow and black warning sleeves at the bottom (made according to the retracted points of the legs), and one vertical stiffener on each side (close to the surface and protruding 0.12 m). */
const legs = (b: PropBuilder, zc: number) => {
  const { land, sea, legZ, leg } = CRANE,
    h = leg.topY - LEG_FOOT,
    rib = 0.12;
  for (const x of [land, sea]) {
    for (const s of [-1, 1]) {
      const z = zc + s * legZ;
      paint(b, taperBox(leg.bottom, leg.top, h, [x, LEG_FOOT, z]), LOW);
      b.add(
        'hazard_stripes',
        taperBox(leg.bottom + 0.04, legWidth(LEG_FOOT + 2.5) + 0.04, 2.5, [x, LEG_FOOT, z]),
        UNTINTED,
        LOW,
      );
      for (const [dx, dz] of [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ] as const) {
        const at = (y: number): V3 => [
          x + dx * (legWidth(y) / 2 + rib / 2),
          y,
          z + dz * (legWidth(y) / 2 + rib / 2),
        ];
        // The w of the vertical rod is along x, d and z (beam convention): the ribs on the x surface protrude toward x, and the ribs on the z surface protrude toward z.
        paint(b, beam(at(LEG_FOOT + 2.6), at(leg.topY - 0.2), dx ? rib : 0.05, dx ? 0.05 : rib));
      }
      traveller(b, x, z, s);
    }
  }
};

/** Mast: Mast beams on top of the legs on the same side, lower and top beams between the landside and seaside legs, cross braces on the sides (along the x). */
const portal = (b: PropBuilder, zc: number) => {
  const { land, sea, legZ, leg, portalH, lowTieY } = CRANE,
    top = leg.topY + portalH / 2;
  for (const x of [land, sea])
    paint(b, pose(box(1.2, portalH, 2 * legZ + 1.2, 6), { p: [x, top, zc] }));
  for (const s of [-1, 1]) {
    const z = zc + s * legZ;
    paint(b, beam([land, lowTieY, z], [sea, lowTieY, z], 0.8, 0.7));
    paint(b, beam([land, leg.topY - 0.4, z], [sea, leg.topY - 0.4, z], 0.9, 0.8));
    paint(b, beam([land + 0.4, lowTieY + 0.4, z], [sea - 0.4, leg.topY - 0.8, z], 0.5));
    paint(b, beam([sea - 0.4, lowTieY + 0.4, z], [land + 0.4, leg.topY - 0.8, z], 0.5));
  }
};

/** The side profile of a main beam (joint arm): the top surface is flat, and the bottom of the beam is inclined upward beyond the hinge point; there is a point every 3 m on the profile, and there are vertices that can be drawn when old. */
const girderOutline = () => {
  const { back, tip } = CRANE.girder,
    xs: number[] = [];
  for (let x = back; x < tip; x += 3) xs.push(x);
  xs.push(tip);
  return [
    ...xs.map((x) => [x, GIRDER_TOP] as const),
    ...xs.toReversed().map((x) => [x, girderBottom(x)] as const),
  ];
};

/** One main beam: a box beam with an inclined bottom, a boom hinge (a pin clamped between two ear plates), a stiffening rib every 3 m on the side of the beam, and a trolley track on the top of the beam. */
const girder = (b: PropBuilder, z: number) => {
  const { w, back, hinge, tip } = CRANE.girder;
  paint(b, pose(slab(girderOutline(), w, 0.01), { p: [0, 0, z] }));
  for (const s of [-1, 1])
    paint(
      b,
      pose(box(1.0, 1.3, 0.08, Infinity), {
        p: [hinge, girderBottom(hinge) + 0.65, z + s * (w / 2 + 0.04)],
      }),
    );
  dark(
    b,
    pose(cyl(0.18, 0.18, w + 0.3, 12, false, 1), {
      p: [hinge, girderBottom(hinge) + 0.6, z],
      ...ALONG_Z,
    }),
    CLEAN,
  );
  for (let x = back + 1.5; x < tip - 0.5; x += 3) {
    const h = girderH(x);
    for (const s of [-1, 1])
      paint(
        b,
        pose(box(0.08, h - 0.1, 0.06, Infinity), {
          p: [x, GIRDER_TOP - h / 2, z + s * (w / 2 + 0.03)],
        }),
      );
  }
  dark(
    b,
    pose(box(tip - back, 0.15, 0.12, 6), { p: [(back + tip) / 2, GIRDER_TOP + 0.075, z] }),
    CLEAN,
  );
};

/** Cross beam between two main beams and against the bottom of the beam (one every 6 m). */
const crossBeams = (b: PropBuilder, zc: number) => {
  const { back, tip, z } = CRANE.girder;
  for (let x = back + 1; x < tip; x += 6)
    paint(b, pose(box(0.5, 0.5, 2 * z, Infinity), { p: [x, girderBottom(x) + 0.25, zc] }));
};

/** The overhang protruding from the side of the main beam under the walkway is topped with an ear plate; where the bottom of the beam is higher than the overhang (the jib head), a vertical plate is connected to the side of the beam. */
const outrigger = (b: PropBuilder, x: number, zc: number, s: number) => {
  const top = WALK_Y - 0.03,
    z0 = zc + s * GIRDER_OUT,
    z1 = zc + s * (LUG_Z + 0.55),
    plateTop = Math.max(top, girderBottom(x) + 0.6);
  paint(b, pose(box(1, 0.85, Math.abs(z1 - z0), Infinity), { p: [x, top - 0.425, (z0 + z1) / 2] }));
  paint(
    b,
    pose(box(1, plateTop - top + 0.85, 0.05, Infinity), {
      p: [x, (plateTop + top - 0.85) / 2, z0 + s * 0.025],
    }),
  );
  paint(b, pose(box(1.3, 0.6, 1.1, Infinity), { p: [x, LUG_Y, zc + s * LUG_Z] }));
};

/** A-shaped tower: two pairs of front and rear diagonal legs rise from the cantilever ear plate to the top of the tower, cross diagonal braces between the front legs (above the carriage clearance), a longitudinal crossbar on the waist; top crossbar, platform, wind meter. */
const apexFrame = (b: PropBuilder, zc: number) => {
  const { front, back, x, y, z } = CRANE.apex,
    top = (s: number): V3 => [x, y, zc + s * z],
    at = (from: V3, t: number, s: number): V3 => [
      from[0] + (x - from[0]) * t,
      from[1] + (y - from[1]) * t,
      from[2] + (zc + s * z - from[2]) * t,
    ],
    foot = (fx: number, s: number): V3 => [fx, LUG_Y, zc + s * LUG_Z],
    // The diagonal brace starts from 3.5 m above the rail surface: the top of the trolley frame is about 1.8 m above the rail surface.
    braceT = (GIRDER_TOP + 3.5 - LUG_Y) / (y - LUG_Y);
  for (const s of [-1, 1]) {
    outrigger(b, front, zc, s);
    outrigger(b, back, zc, s);
    paint(b, beam(foot(front, s), top(s), 0.9, 0.8));
    paint(b, beam(foot(back, s), top(s), 0.8, 0.7));
    paint(b, beam(at(foot(front, s), 0.45, s), at(foot(back, s), 0.45, s), 0.45));
  }
  paint(b, beam(at(foot(front, -1), braceT, -1), at(foot(front, 1), braceT + 0.4, 1), 0.4));
  paint(b, beam(at(foot(front, 1), braceT, 1), at(foot(front, -1), braceT + 0.4, -1), 0.4));
  paint(b, pose(box(1, 1, 2 * z + 1, Infinity), { p: [x, y, zc] }));
  galv(b, pose(box(3, 0.08, 2 * z + 1.6, Infinity), { p: [x, y + 0.54, zc] }));
  galv(b, rod([x, y + 0.58, zc], [x, y + 3.2, zc], 0.05, 6));
  for (let k = 0; k < 3; k += 1) {
    const a = (k * Math.PI * 2) / 3;
    dark(
      b,
      rod([x, y + 3.2, zc], [x + Math.cos(a) * 0.35, y + 3.2, zc + Math.sin(a) * 0.35], 0.012, 4),
      CLEAN,
    );
  }
};

/** Tie rods: From the top of the tower to the boom (front tie rod) and to the rear extension end (rear tie rod, passing outside the machine room), they all fall on the lug plate of the overhang, with a connecting plate in the middle of each rod. */
const stays = (b: PropBuilder, zc: number) => {
  const { x, y, z } = CRANE.apex,
    ends = [CRANE.girder.tip - 2, CRANE.girder.tip - 20, CRANE.girder.back + 0.6];
  for (const s of [-1, 1]) {
    for (const ex of ends) {
      const a: V3 = [x, y - 0.3, zc + s * z],
        c: V3 = [ex, LUG_Y, zc + s * LUG_Z];
      outrigger(b, ex, zc, s);
      galv(b, rod(a, c, 0.09, 8));
      const m: V3 = [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2];
      dark(b, beam([m[0] - 0.3, m[1], m[2]], [m[0] + 0.3, m[1], m[2]], 0.25, 0.06), CLEAN);
    }
  }
};

/** Break [x0, x1] according to gaps and return the remaining segments. */
const split = (x0: number, x1: number, gaps: ReadonlyArray<readonly [number, number]>) => {
  const out: Array<[number, number]> = [];
  let from = x0;
  for (const [g0, g1] of gaps.toSorted((p, q) => p[0] - q[0])) {
    if (g0 > from) out.push([from, g0]);
    from = Math.max(from, g1);
  }
  if (from < x1) out.push([from, x1]);
  return out;
};

/**
 * Walkways on both sides of the main beam: grating plates, one diagonal brace every 3 m to support the outer edge; one column every 3 m along the outer edge, with handrails on top, a crossbar in the middle, and skirting boards at the bottom.
 * −z The railing on that side is disconnected at the overpass of the stair tower and the platform of the tower inclined ladder (walkway Gaps).
 */
const walkways = (b: PropBuilder, zc: number) => {
  const { back, tip } = CRANE.girder,
    y = WALK_Y,
    x0 = back + 0.4,
    x1 = tip - 0.6;
  for (const s of [-1, 1]) {
    const wz = zc + s * (GIRDER_OUT + 0.5),
      edge = wz + s * 0.45,
      gaps = s < 0 ? walkwayGaps() : [];
    galv(b, pose(box(x1 - x0, 0.05, 0.9, 6), { p: [(x0 + x1) / 2, y, wz] }));
    for (let x = x0 + 0.3; x < x1; x += 3) {
      if (!gaps.some(([g0, g1]) => x > g0 - 0.1 && x < g1 + 0.1))
        galv(b, rod([x, y, edge], [x, y + 1.1, edge], 0.022, 5));
      galv(b, beam([x, girderBottom(x) + 0.3, zc + s * GIRDER_OUT], [x, y - 0.03, edge], 0.06));
    }
    for (const [r0, r1] of split(x0, x1, gaps)) {
      galv(b, pose(box(r1 - r0, 0.12, 0.02, Infinity), { p: [(r0 + r1) / 2, y + 0.08, edge] }));
      for (const ry of [1.1, 0.55]) galv(b, rod([r0, y + ry, edge], [r1, y + ry, edge], 0.022, 6));
    }
  }
};

/**
 * Number (template spraying): once on each outside of the two main beams (the section between the land side door leg and the tower rear leg without a girder is pressed outside the stiffener),
 * Once the engine room faces the yard, and once the seaside mast beam faces the ship.
 */
const markings = (b: PropBuilder, zc: number, id: string) => {
  const style = { color: 'white', font: 'stencil', distress: 0.25 };
  for (const s of [-1, 1]) {
    b.label(
      id,
      1.1,
      {
        p: [CRANE.land - 1, GIRDER_TOP - 1.1, zc + s * (GIRDER_OUT + 0.08)],
        r: [0, s > 0 ? 0 : Math.PI, 0],
      },
      style,
    );
  }
  b.label(
    id,
    0.9,
    { p: [HOUSE.x0 - 0.06, GIRDER_TOP + HOUSE.h * 0.62, zc], r: [0, -Math.PI / 2, 0] },
    style,
  );
  b.label(
    id,
    1.2,
    { p: [CRANE.sea + 0.61, CRANE.leg.topY + CRANE.portalH / 2, zc], r: [0, Math.PI / 2, 0] },
    style,
  );
};

/** Collision: The four door legs (whole height) and the running mechanism, stair tower, electrical box, and cable guide opening under the legs are all allowed to be bypassed by the enemy (noNav: false). */
const colliders = (zc: number) => {
  const { land, sea, legZ, leg } = CRANE,
    out: Array<{ min: number[]; max: number[]; noNav: boolean }> = [];
  for (const x of [land, sea]) {
    for (const s of [-1, 1]) {
      const z = zc + s * legZ,
        h = leg.bottom / 2;
      out.push({ min: [x - h, 0, z - h], max: [x + h, leg.topY, z + h], noNav: false });
      out.push({ min: [x - 0.5, 0, z - 3.95], max: [x + 0.9, LEG_FOOT, z + 3.95], noNav: false });
    }
  }
  return [
    ...out,
    ...[stairTowerBox(zc), ...detailBoxes(zc)].map((box) => ({ ...box, noNav: false })),
  ];
};

/** The track of the pier is only paved to z −30..28 (world/quay.ts): If it cannot be paved, the crane has two sections of steel rails under its feet. */
const ownRails = (b: PropBuilder, zc: number) => {
  for (const x of [CRANE.land, CRANE.sea]) {
    b.add(
      'steel_worn',
      pose(box(0.1, 0.012, 2 * OWN_RAIL_HALF, 6), { p: [x, CRANE.railTop - 0.006, zc] }),
      UNTINTED,
      LOW,
    );
  }
};

/**
 * Several areas occupied by the crane (axis-aligned box of world coordinates, [x0, y0, z0, x1, y1, z1]), calculated from the size of each part: gantry, stair tower, ground
 * Rails and drums; main beams, walkways, beams and lights under beams; towers, tie rods and machine rooms; trolleys and driver's cabs; spreaders and boxes. Things in the distant view (such as seagulls) should avoid these.
 */
export const craneEnvelope = (zc: number): number[][] => {
  const { sea, girder, apex, trolleyX, boxTop, leg, portalH } = CRANE,
    t = tower(zc),
    side = LUG_Z + 1;
  return [
    [
      t.x0 - 0.2,
      0,
      Math.min(t.z0 - 0.2, zc - OWN_RAIL_HALF),
      sea + 1,
      leg.topY + portalH + 0.2,
      zc + OWN_RAIL_HALF,
    ],
    [girder.back - 0.5, girder.y - 1.2, zc - side, girder.tip + 0.5, GIRDER_TOP + 2, zc + side],
    [girder.back - 0.5, GIRDER_TOP, zc - side, girder.tip, apex.y + 3.6, zc + side],
    [
      trolleyX - 3.2,
      girderBottom(CAB.x) - CAB.h - 0.6,
      zc - 3.5,
      CAB.x + CAB.w / 2 + 0.3,
      GIRDER_TOP + 2.2,
      zc + 3.5,
    ],
    [
      trolleyX - BOX.w / 2 - 0.6,
      boxTop - BOX.h - 0.3,
      zc - BOX.len / 2 - 0.6,
      trolleyX + BOX.w / 2 + 0.6,
      GIRDER_TOP + 1,
      zc + BOX.len / 2 + 0.6,
    ],
  ];
};

/**
 * Build several shore bridges. The immovable parts such as the steel structure, machine room, and trolleys are put into the same modeling batch (several units combined have one grid each based on the material).
 * Each swinging spreader is in a separate group. Return root, and the spreader and collision box of each unit (the order is the same as sites).
 */
export const buildQuayCranes = (ctx: GameContext, lamps: Lamps, sites: readonly CraneSite[]) => {
  const b = new PropBuilder(ctx, 9_401),
    root = new Group();
  root.name = 'crane';
  for (const { zc, id, solid } of sites) {
    legs(b, zc);
    portal(b, zc);
    for (const s of [-1, 1]) girder(b, zc + s * CRANE.girder.z);
    crossBeams(b, zc);
    apexFrame(b, zc);
    stays(b, zc);
    walkways(b, zc);
    markings(b, zc, id);
    craneDetails(b, zc);
    craneLamps(lamps, zc);
    if (!solid) ownRails(b, zc);
  }
  root.add(b.build([CRANE.girder.tip - CRANE.girder.back, CRANE.apex.y, 2 * CRANE.legZ], []));
  const cranes = sites.map(({ zc, solid }) => {
    const spreader = buildSpreader(ctx, zc);
    root.add(spreader);
    return { spreader, colliders: solid ? colliders(zc) : [] };
  });
  return { root, cranes };
};

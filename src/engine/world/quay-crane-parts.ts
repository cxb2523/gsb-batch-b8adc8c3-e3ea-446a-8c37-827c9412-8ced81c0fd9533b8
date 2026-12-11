/**
 * Ancillary parts of the quay crane (for world/quay-crane.ts): the machine room at the rear extension, the trolley on the beam and the driver's cab suspended on its sea side, the stair tower on the land side,
 * Cage ladders for the sea side door legs, inclined ladders on the rear legs of the towers, electrical cabinets for the land side door legs, towing cables, cable drums, floodlights and aviation obstruction lights.
 *
 */
import { bevelBox, box, cyl, pose, rod, slab, type PropBuilder, type V3 } from '../props/kit';
import { Vector3, type BufferGeometry } from '../three/binds';
import type { Lamps } from './lamps';
import {
  CLEAN,
  CRANE,
  GALV,
  GIRDER_OUT,
  GIRDER_TOP,
  LEG_FOOT,
  LUG_Y,
  LUG_Z,
  STEEL_BLUE,
  TROLLEY,
  UNTINTED,
  WALK_Y,
  WHITE,
  YELLOW,
  beam,
  beamBasis,
  girderBottom,
  legWidth,
} from './quay-crane-kit';

const galv = (b: PropBuilder, geo: BufferGeometry) => b.add('steel_galv', geo, GALV, CLEAN);
const dark = (b: PropBuilder, geo: BufferGeometry) => b.add('steel_dark', geo, UNTINTED, CLEAN);
const white = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('paint_white', geo, WHITE, { ...CLEAN, streaks: 0.4 });
const yellow = (b: PropBuilder, geo: BufferGeometry) => b.add('paint_yellow', geo, YELLOW, CLEAN);
const blue = (b: PropBuilder, geo: BufferGeometry) => b.add('paint_blue', geo, STEEL_BLUE, CLEAN);
const rubber = (b: PropBuilder, geo: BufferGeometry) =>
  b.add('rubber', geo, [0.3, 0.3, 0.32], CLEAN);
const ALONG_X = { r: [0, 0, Math.PI / 2] as V3 };
const ALONG_Z = { r: [Math.PI / 2, 0, 0] as V3 };
const shift = (a: V3, c: V3, k = 1): V3 => [a[0] + c[0] * k, a[1] + c[1] * k, a[2] + c[2] * k];

/** A section of railing: along a→c, upright posts every 1.5 m, handrails, and middle crossbar. */
const railing = (b: PropBuilder, a: V3, c: V3) => {
  const len = Math.hypot(c[0] - a[0], c[2] - a[2]),
    n = Math.max(1, Math.round(len / 1.5));
  for (let i = 0; i <= n; i += 1) {
    const t = i / n,
      p: V3 = [a[0] + (c[0] - a[0]) * t, a[1], a[2] + (c[2] - a[2]) * t];
    galv(b, rod(p, [p[0], p[1] + 1.1, p[2]], 0.02, 5));
  }
  for (const h of [1.1, 0.55])
    galv(b, rod([a[0], a[1] + h, a[2]], [c[0], c[1] + h, c[2]], 0.02, 5));
};

/**
 * The dimensions of the ladder are in accordance with ISO 14122-4: clear width between two ladder beams 0.5 m (0.4–0.6), rung spacing 0.28 m (0.225–0.3), rung diameter 26 mm;
 * The guard cage starts at 2.5 m (2.2–3 m), with a circle every 1.2 m (not exceeding 1.5 m), 0.69 m (0.65–0.8) from the running rod, and the vertical bars are spaced not more than 0.3 m apart.
 */
const LADDER = { half: 0.25, pitch: 0.28, rung: 0.013, cageFrom: 2.5, hoop: 1.2, cageDepth: 0.3 };

/** A section of ladder: two ladder beams from foot to head (the last 0.9 m of the top of the ladder beam is not equipped with rungs and serves as handrails), and the rungs are along the across (unit vector). */
const ladder = (b: PropBuilder, foot: V3, head: V3, across: V3) => {
  const run: V3 = [head[0] - foot[0], head[1] - foot[1], head[2] - foot[2]],
    len = Math.hypot(...run);
  for (const s of [-1, 1])
    galv(
      b,
      rod(shift(foot, across, s * LADDER.half), shift(head, across, s * LADDER.half), 0.025, 5),
    );
  for (let d = LADDER.pitch; d < len - 0.9; d += LADDER.pitch) {
    const p = shift(foot, run, d / len);
    galv(b, rod(shift(p, across, -LADDER.half), shift(p, across, LADDER.half), LADDER.rung, 6));
  }
};

/** The scope of the machine room: on the main beam at the rear extension end, and as wide as the outer sides of the two main beams. */
export const HOUSE = {
  x0: CRANE.girder.back + 0.6,
  x1: CRANE.girder.back + 9.6,
  z: GIRDER_OUT - 0.05,
  h: 4,
};

/** Rooftop equipment: two louver ventilators, one condenser (top fan hood). roof is the height of the roof. */
const roofKit = (b: PropBuilder, zc: number, cx: number, roof: number) => {
  for (const vz of [-1.4, 1.4]) {
    galv(b, pose(box(0.9, 0.5, 0.9, Infinity), { p: [cx + 2, roof + 0.25, zc + vz] }));
    for (const s of [-1, 1])
      for (let k = 0; k < 3; k += 1)
        dark(
          b,
          pose(box(0.02, 0.06, 0.8, Infinity), {
            p: [cx + 2 + s * 0.46, roof + 0.12 + k * 0.13, zc + vz],
          }),
        );
  }
  white(b, pose(bevelBox(1.6, 0.7, 1.0, 0.03), { p: [cx - 2.5, roof + 0.35, zc] }));
  dark(b, pose(cyl(0.34, 0.34, 0.02, 20, false, 1), { p: [cx - 2.5, roof + 0.71, zc] }));
  galv(b, pose(cyl(0.06, 0.06, 0.04, 8, false, 1), { p: [cx - 2.5, roof + 0.73, zc] }));
};

/** Machine room: white steel room with vertical ribs and three shutters on each side; galvanized roof, ventilator and condenser, and railings on three sides of the roof (the number is written on the end facing the yard, see quay-crane.ts). */
const machineryHouse = (b: PropBuilder, zc: number) => {
  const { x0, x1, z, h } = HOUSE,
    y = GIRDER_TOP,
    cx = (x0 + x1) / 2,
    roof = y + h + 0.08;
  white(b, pose(bevelBox(x1 - x0, h, 2 * z, 0.05), { p: [cx, y + h / 2, zc] }));
  galv(b, pose(box(x1 - x0 + 0.3, 0.08, 2 * z + 0.3, Infinity), { p: [cx, y + h + 0.04, zc] }));
  for (const s of [-1, 1]) {
    for (let x = x0 + 0.6; x < x1 - 0.3; x += 1.2)
      white(
        b,
        pose(box(0.06, h - 0.2, 0.05, Infinity), { p: [x, y + h / 2, zc + s * (z + 0.025)] }),
      );
    for (const lx of [x0 + 2.4, x0 + 4.8, x0 + 7.2]) {
      for (let k = 0; k < 5; k += 1) {
        dark(
          b,
          pose(box(1.1, 0.03, 0.12, Infinity), {
            p: [lx, y + 2.3 + k * 0.22, zc + s * (z + 0.06)],
            r: [s * 0.6, 0, 0],
          }),
        );
      }
    }
  }
  roofKit(b, zc, cx, roof);
  for (const s of [-1, 1]) railing(b, [x0, roof, zc + s * z], [x1, roof, zc + s * z]);
  railing(b, [x0, roof, zc - z], [x0, roof, zc + z]);
};

/** The door of the machine room: On the +z side, a platform in front of the door extends above the outer edge of the walkway, and a steel ladder (two ladder beams, six steps) goes down +x to the main beam walkway. */
const houseDoor = (b: PropBuilder, zc: number) => {
  const x = HOUSE.x0 + 1.2,
    y = GIRDER_TOP,
    inner = zc + HOUSE.z,
    outer = zc + GIRDER_OUT + 0.95,
    wz = zc + GIRDER_OUT + 0.5,
    run = 0.25,
    n = 7;
  dark(b, pose(box(1.0, 2.1, 0.05, Infinity), { p: [x, y + 1.05, inner + 0.03] }));
  galv(b, pose(box(1.4, 0.05, outer - inner, Infinity), { p: [x, y, (inner + outer) / 2] }));
  for (let k = 1; k < n; k += 1)
    galv(
      b,
      pose(box(0.26, 0.03, 0.8, Infinity), {
        p: [x + 0.7 + k * run, y - ((y - WALK_Y) * k) / n, wz],
      }),
    );
  for (const s of [-1, 1])
    galv(
      b,
      beam([x + 0.7, y, wz + s * 0.42], [x + 0.7 + n * run, WALK_Y, wz + s * 0.42], 0.04, 0.15),
    );
  railing(b, [x - 0.7, y, outer], [x + 0.7, y, outer]);
  railing(b, [x - 0.7, y, inner], [x - 0.7, y, outer]);
};

/** The eight wheels of the trolley: four in each of the two groups of trolleys, with double rims, are pressed on the trolley track on the top of the main beam. */
const trolleyWheels = (b: PropBuilder, x: number, zc: number) => {
  const r = TROLLEY.wheelR,
    gz = CRANE.girder.z;
  for (const s of [-1, 1]) {
    for (const dx of [-2.0, -1.3, 1.3, 2.0]) {
      const p: V3 = [x + dx, TROLLEY.axle, zc + s * gz];
      dark(b, pose(cyl(r, r, 0.13, 14, false, 1), { p, ...ALONG_Z }));
      for (const f of [-1, 1])
        dark(
          b,
          pose(cyl(r + 0.025, r + 0.025, 0.02, 14, false, 1), {
            p: [p[0], p[1], p[2] + f * 0.075],
            ...ALONG_Z,
          }),
        );
    }
  }
};

/** The guide pulley of the boom head: a cross beam rides on the trolley track of the two main beams, and the two side plates sandwich the pulley. The traction and lifting wire ropes are wound back here. */
const TIP_SHEAVE_X = CRANE.girder.tip - 1;
const tipSheave = (b: PropBuilder, zc: number) => {
  const y = TROLLEY.axle + 0.5;
  blue(
    b,
    pose(box(0.8, 0.6, 2 * CRANE.girder.z + CRANE.girder.w, Infinity), {
      p: [TIP_SHEAVE_X, GIRDER_TOP + 0.45, zc],
    }),
  );
  dark(b, pose(cyl(0.45, 0.45, 2.6, 16, false, 1), { p: [TIP_SHEAVE_X, y, zc], ...ALONG_Z }));
  for (const s of [-1, 1])
    blue(b, pose(box(1.2, 1.1, 0.05, Infinity), { p: [TIP_SHEAVE_X, y, zc + s * 1.35] }));
};

/** Trolley: The frame rides on the rails on the top of the two main beams, with pulleys at both ends; the traction and lifting wire rope is pulled from the machine room, passes through the trolley, and then to the guide pulley at the boom head. */
const trolley = (b: PropBuilder, zc: number) => {
  const x = CRANE.trolleyX,
    y = TROLLEY.axle + 0.5;
  yellow(
    b,
    pose(bevelBox(5, 1.3, 2 * CRANE.girder.z + 0.9, 0.06), { p: [x, TROLLEY.axle + 0.65, zc] }),
  );
  trolleyWheels(b, x, zc);
  for (const dx of [-2.6, 2.6])
    dark(b, pose(cyl(0.45, 0.45, 2.6, 16, false, 1), { p: [x + dx, y, zc], ...ALONG_Z }));
  for (const rz of [-1.2, -0.6, 0.6, 1.2]) {
    dark(b, rod([HOUSE.x1, y, zc + rz], [x - 2.6, y, zc + rz], 0.022, 4));
    dark(b, rod([x + 2.6, y, zc + rz], [TIP_SHEAVE_X, y, zc + rz], 0.022, 4));
  }
  tipSheave(b, zc);
  // Cab hanger: two cantilever beams extend from the sea side of the car
  for (const s of [-1, 1])
    yellow(
      b,
      pose(box(3.2, 0.3, 0.3, Infinity), { p: [x + 4.1, TROLLEY.axle + 0.35, zc + s * 0.9] }),
    );
};

/** Driver's cab: Under the cantilever of the car, between the two main beams; the upper edge of the front window leans outward (see that the box below is not reflective). */
export const CAB = { x: CRANE.trolleyX + 4.5, w: 2.7, d: 2.2, h: 2.3, lean: 0.45 };
const cabBox = () => {
  const top = girderBottom(CAB.x) - 0.3;
  return { top, floor: top - CAB.h };
};

/** The shell of the cab: roof, rear wall, side windows (trapezoid, following the slope of the front window), sloping front window, floor window and window frame, four suspenders are hung to the bottom of the cantilever beam. */
const cabShell = (b: PropBuilder, zc: number) => {
  const { x, w, d, h, lean } = CAB,
    { top, floor } = cabBox(),
    front = x + w / 2,
    glass = (geo: BufferGeometry) => b.add('glass', geo, UNTINTED, CLEAN),
    side: Array<readonly [number, number]> = [
      [x - w / 2, floor],
      [front - lean, floor],
      [front, top],
      [x - w / 2, top],
    ];
  white(b, pose(bevelBox(w + 0.1, 0.12, d + 0.1, 0.03), { p: [x, top, zc] }));
  white(b, pose(bevelBox(0.1, h, d, 0.02), { p: [x - w / 2, floor + h / 2, zc] }));
  for (const s of [-1, 1]) {
    const zs = zc + (s * d) / 2;
    glass(pose(slab(side, 0.03), { p: [0, 0, zs] }));
    white(b, pose(box(0.06, h, 0.06, Infinity), { p: [x, floor + h / 2, zs] }));
    white(b, beam([front - lean, floor, zs], [front, top, zs], 0.06));
    white(b, pose(box(w - lean, 0.06, 0.06, Infinity), { p: [x - lean / 2, floor + 0.03, zs] }));
  }
  glass(
    pose(box(0.03, Math.hypot(h, lean), d, Infinity), {
      p: [front - lean / 2, floor + h / 2, zc],
      r: [0, 0, -Math.atan2(lean, h)],
    }),
  );
  glass(pose(box(w - lean, 0.03, d, Infinity), { p: [x - lean / 2, floor, zc] }));
  for (const s of [-1, 1])
    for (const t of [-1, 1])
      galv(
        b,
        rod(
          [x + t * 0.8, top + 0.06, zc + s * 0.9],
          [x + t * 0.8, TROLLEY.axle + 0.2, zc + s * 0.9],
          0.05,
          6,
        ),
      );
};

/** Driver's cab door: On the back wall, there is a small platform with railings outside the door. A ladder is attached to the seaside end of the trolley frame from the platform to the top of the frame. */
const cabDoor = (b: PropBuilder, zc: number) => {
  const { x, w } = CAB,
    { floor } = cabBox(),
    back = x - w / 2,
    ladderX = CRANE.trolleyX + 2.55,
    pz = zc + 0.4;
  dark(b, pose(box(0.05, 2.0, 0.8, Infinity), { p: [back - 0.03, floor + 1.05, pz] }));
  galv(b, pose(box(0.9, 0.05, 1.2, Infinity), { p: [back - 0.45, floor, pz] }));
  railing(b, [back - 0.9, floor, pz - 0.6], [back - 0.9, floor, pz + 0.6]);
  railing(b, [back - 0.9, floor, pz + 0.6], [back, floor, pz + 0.6]);
  ladder(b, [ladderX, floor, pz], [ladderX, TROLLEY.axle + 2.3, pz], [0, 0, 1]);
};

/** In the driver's cab: a seat and backrest sitting on a column, and operating tables on both sides (a bright screen on the table). */
const cabInterior = (b: PropBuilder, zc: number) => {
  const { x } = CAB,
    { floor } = cabBox(),
    black = (geo: BufferGeometry) => b.add('polymer_black', geo, UNTINTED, CLEAN);
  galv(b, pose(cyl(0.06, 0.06, 0.48, 8, false, 1), { p: [x - 0.2, floor + 0.255, zc] }));
  black(pose(bevelBox(0.6, 0.12, 0.55, 0.03), { p: [x - 0.2, floor + 0.55, zc] }));
  black(pose(bevelBox(0.12, 0.7, 0.5, 0.03), { p: [x - 0.5, floor + 0.95, zc], r: [0, 0, 0.2] }));
  for (const s of [-1, 1]) {
    black(pose(bevelBox(0.5, 0.6, 0.3, 0.02), { p: [x + 0.2, floor + 0.315, zc + s * 0.55] }));
    b.glow(
      pose(box(0.3, 0.02, 0.2, Infinity), { p: [x + 0.2, floor + 0.625, zc + s * 0.55] }),
      0x9fd8ff,
      2.5,
    );
  }
};

/** The scope of the stair tower: the land side, the open space to the south of the −z leg, and swing along z (get rid of the east door of the warehouse and the twill area in front of the door). */
export const tower = (zc: number) => ({
  x0: CRANE.land - 2.4,
  x1: CRANE.land - 0.5,
  z0: zc - CRANE.legZ - 9.7,
  z1: zc - CRANE.legZ - 4.5,
});
/** Collision box for stair tower. */
export const stairTowerBox = (zc: number) => {
  const { x0, x1, z0, z1 } = tower(zc);
  return { min: [x0 - 0.1, 0, z0 - 0.1], max: [x1 + 0.1, WALK_Y, z1 + 0.1] };
};
/** 15 stair runs (odd numbered runs, last run falls at the north end, connecting to the walkway bridge). */
const FLIGHTS = 15;
/** Center line x of the overpass (along z, 0.9 m wide) connecting the walkway at the top of the stair tower. */
const BRIDGE_X = CRANE.land - 1.45;

/** One-run stairs: two inclined beams, one step of treads, and handrails on both sides; rising from (x, y, za) to (x, y + rise, zb). */
const flight = (
  b: PropBuilder,
  x: number,
  y: number,
  rise: number,
  za: number,
  zb: number,
  w: number,
) => {
  const steps = 12;
  for (const s of [-1, 1])
    galv(b, beam([x + (s * w) / 2, y, za], [x + (s * w) / 2, y + rise, zb], 0.05, 0.18));
  for (let i = 1; i < steps; i += 1) {
    const t = i / steps;
    galv(b, pose(box(w, 0.03, 0.26, Infinity), { p: [x, y + rise * t, za + (zb - za) * t] }));
  }
  for (const s of [-1, 1])
    yellow(b, rod([x + (s * w) / 2, y + 1, za], [x + (s * w) / 2, y + rise + 1, zb], 0.02, 5));
};

/** Stair tower: four corner columns rest on the concrete foundation, two rows of return stairs go up to the height of the main beam walkway, and there are railings along the outer edge of the platform (the top floor is out of the way of the overpass). */
const stairTower = (b: PropBuilder, zc: number) => {
  const { x0, x1, z0, z1 } = tower(zc),
    lane = (x1 - x0) / 2,
    rise = (WALK_Y - 0.2) / FLIGHTS;
  b.add(
    'concrete',
    pose(bevelBox(x1 - x0 + 0.4, 0.2, z1 - z0 + 0.4, 0.02), {
      p: [(x0 + x1) / 2, 0.1, (z0 + z1) / 2],
    }),
    [0.86, 0.85, 0.82],
    { ground: 0.3 },
  );
  for (const x of [x0, x1])
    for (const z of [z0, z1])
      galv(b, pose(box(0.14, WALK_Y + 1.1, 0.14, Infinity), { p: [x, (WALK_Y + 1.1) / 2, z] }));
  for (let i = 0; i < FLIGHTS; i += 1) {
    const up = i % 2 === 0,
      y = 0.2 + i * rise,
      x = up ? x0 + lane / 2 : x1 - lane / 2,
      lz = up ? z1 - 0.3 : z0 + 0.3,
      ez = up ? z1 : z0;
    flight(b, x, y, rise, up ? z0 + 0.6 : z1 - 0.6, up ? z1 - 0.6 : z0 + 0.6, lane - 0.1);
    galv(b, pose(box(x1 - x0, 0.05, 0.6, Infinity), { p: [(x0 + x1) / 2, y + rise, lz] }));
    if (i < FLIGHTS - 1) railing(b, [x0, y + rise, ez], [x1, y + rise, ez]);
    else {
      railing(b, [x0, y + rise, ez], [BRIDGE_X - 0.45, y + rise, ez]);
      railing(b, [BRIDGE_X + 0.45, y + rise, ez], [x1, y + rise, ez]);
    }
  }
  towerBridge(b, zc);
};

/** Walkway bridge: the walkway from the north end of the tower top to the outside of the −z main beam (the walkway railing is disconnected here); a diagonal brace in the middle is supported on the door leg. */
const towerBridge = (b: PropBuilder, zc: number) => {
  const { z1 } = tower(zc),
    bz1 = zc - GIRDER_OUT - 0.95,
    y = WALK_Y;
  galv(b, pose(box(0.9, 0.05, bz1 - z1, Infinity), { p: [BRIDGE_X, y, (z1 + bz1) / 2] }));
  for (const s of [-1, 1]) railing(b, [BRIDGE_X + s * 0.45, y, z1], [BRIDGE_X + s * 0.45, y, bz1]);
  galv(
    b,
    beam(
      [CRANE.land - 0.6, 25, zc - CRANE.legZ],
      [BRIDGE_X + 0.3, y - 0.05, zc - CRANE.legZ],
      0.12,
    ),
  );
};

/** How much more do the portal beams protrude at both ends than the center of the legs (portal from quay-crane.ts: the beam length is 2 legZ + 1.2). */
const PORTAL_END = 0.6;

/**
 * Cage ladder: sea side −z side with door legs facing outward (−z), from the top of the balance beam to the top of the mast beam (the ladder beam is 1.1 m higher to serve as a handrail),
 * A pair of legs are supported every 3 m; the cage is a semicircular hoop (both ends are connected to the ladder beam) with seven vertical bars on the outside.
 */
const cagedLadder = (b: PropBuilder, zc: number) => {
  const x = CRANE.sea,
    legZ = zc - CRANE.legZ,
    z = legZ - CRANE.leg.bottom / 2 - 0.2,
    top = CRANE.leg.topY + CRANE.portalH,
    cz = z - LADDER.cageDepth,
    R = Math.hypot(LADDER.half, LADDER.cageDepth),
    a0 = Math.atan2(LADDER.half, LADDER.cageDepth),
    arc = (k: number, n: number) => a0 + ((2 * Math.PI - 2 * a0) * k) / n,
    pt = (a: number, y: number): V3 => [x + R * Math.sin(a), y, cz + R * Math.cos(a)];
  ladder(b, [x, LEG_FOOT, z], [x, top + 1.1, z], [1, 0, 0]);
  for (let y = LEG_FOOT + 0.5; y < top; y += 3) {
    const face = y < CRANE.leg.topY ? legWidth(y) / 2 : PORTAL_END;
    for (const s of [-1, 1])
      galv(
        b,
        rod([x + s * LADDER.half, y, z], [x + s * LADDER.half, y, legZ - face + 0.02], 0.02, 5),
      );
  }
  for (let y = LEG_FOOT + LADDER.cageFrom; y < top; y += LADDER.hoop)
    for (let k = 0; k < 10; k += 1)
      galv(b, rod(pt(arc(k, 10), y), pt(arc(k + 1, 10), y), 0.015, 4));
  for (let k = 1; k <= 7; k += 1)
    galv(b, rod(pt(arc(k, 8), LEG_FOOT + LADDER.cageFrom), pt(arc(k, 8), top), 0.012, 4));
};

/** The position of the tower inclined ladder: along the rear leg of the tower at −z, 0.85 m outside the landward side of the leg, the ladder foot is higher than the walkway, and the top of the ladder beam is 1.1 m higher than the tower top platform. */
const apexLadderLine = (zc: number) => {
  const { back, x, y, z } = CRANE.apex,
    a: V3 = [back, LUG_Y, zc - LUG_Z],
    c: V3 = [x, y, zc - z],
    { dir, side, normal } = beamBasis(a, c),
    off = (normal.x < 0 ? normal.clone() : normal.clone().negate()).multiplyScalar(0.85),
    slide = (p: V3, toY: number): V3 => {
      const q = new Vector3(...p).add(off),
        k = (toY - q.y) / dir.y;
      return [q.x + dir.x * k, toY, q.z + dir.z * k];
    };
  return {
    foot: slide(a, WALK_Y),
    head: slide(c, y + 0.54 + 1.1),
    across: [side.x, side.y, side.z] as V3,
  };
};
/** x extent of the small platform at the foot of the tower ramp (where the walkway railing breaks off). */
const landingX = () => {
  const { foot } = apexLadderLine(0);
  return [foot[0] - 0.85, foot[0] + 0.13] as const;
};

/** Tower inclined ladder, and a small platform at the foot of the ladder that protrudes from the outer edge of the walkway (a joist protrudes from the side of the main beam, and there are railings on both sides of the outer edge). */
const apexLadder = (b: PropBuilder, zc: number) => {
  const { foot, head, across } = apexLadderLine(zc),
    [lx0, lx1] = landingX(),
    cx = (lx0 + lx1) / 2,
    zIn = zc - GIRDER_OUT - 0.95,
    zOut = foot[2] - 0.45,
    zFace = zc - GIRDER_OUT;
  ladder(b, foot, head, across);
  galv(b, pose(box(lx1 - lx0, 0.05, zIn - zOut, Infinity), { p: [cx, WALK_Y, (zIn + zOut) / 2] }));
  blue(
    b,
    pose(box(0.3, 0.3, zFace - zOut, Infinity), { p: [cx, WALK_Y - 0.18, (zFace + zOut) / 2] }),
  );
  railing(b, [lx0, WALK_Y, zOut], [lx1, WALK_Y, zOut]);
  railing(b, [lx0, WALK_Y, zIn], [lx0, WALK_Y, zOut]);
};

/** −z The break of the walkway railing on that side: the overpass of the stair tower and the small platform of the tower's inclined ladder. */
export const walkwayGaps = (): Array<readonly [number, number]> => [
  [BRIDGE_X - 0.45, BRIDGE_X + 0.45],
  landingX(),
];

/** Electrical cabinet: On the land side with the two door legs facing outward (±z), a two-door cabinet sits on a bracket, with a high-voltage warning sign on one door. */
const CABINET = { w: 1.2, h: 1.9, d: 0.5, y: 2.95 };
/** How far is the back of the cabinet from the center of the leg: the thickness of the leg surface plus the warning cover. */
const cabinetFace = () => legWidth(CABINET.y) / 2 + 0.02;
const electricalBoxes = (b: PropBuilder, zc: number) => {
  const x = CRANE.land,
    f = cabinetFace(),
    { w, h, d, y } = CABINET;
  for (const s of [-1, 1]) {
    const lz = zc + s * CRANE.legZ,
      front = lz + s * (f + d);
    white(b, pose(bevelBox(w, h, d, 0.03), { p: [x, y, lz + s * (f + d / 2)] }));
    dark(b, pose(box(0.02, h - 0.2, 0.02, Infinity), { p: [x, y, front + s * 0.01] }));
    for (const t of [-1, 1])
      dark(b, pose(box(0.03, 0.18, 0.04, Infinity), { p: [x + t * 0.08, y, front + s * 0.02] }));
    b.decal('hazard_voltage', 0.3, {
      p: [x - 0.35, y + 0.55, front + s * 0.003],
      r: [0, s > 0 ? 0 : Math.PI, 0],
    });
    galv(
      b,
      pose(box(w + 0.1, 0.05, d + 0.1, Infinity), {
        p: [x, y - h / 2 - 0.025, lz + s * (f + d / 2 + 0.05)],
      }),
    );
  }
};

/** Cable drum: landside +z outside door leg; shore power cable hangs from the drum to the bell mouth guide on the ground (into the cable trough of the dock). */
const REEL = { x: CRANE.land - 1.4, dz: 1.9, y: 4.6, r: 1.5, guideR: 0.35 };

/** Crash boxes for electrical cabinets and cable guide openings (next to the door legs, within walking distance). */
export const detailBoxes = (zc: number) => {
  const f = cabinetFace(),
    gz = zc + CRANE.legZ + REEL.dz,
    cabinets = [-1, 1].map((s) => {
      const z0 = zc + s * (CRANE.legZ + f),
        z1 = zc + s * (CRANE.legZ + f + CABINET.d + 0.05);
      return {
        min: [CRANE.land - CABINET.w / 2 - 0.05, 0, Math.min(z0, z1)],
        max: [CRANE.land + CABINET.w / 2 + 0.05, CABINET.y + CABINET.h / 2, Math.max(z0, z1)],
      };
    });
  return [
    ...cabinets,
    {
      min: [REEL.x - REEL.guideR - 0.05, 0, gz - REEL.guideR - 0.05],
      max: [REEL.x + REEL.guideR + 0.05, 0.75, gz + REEL.guideR + 0.05],
    },
  ];
};

/**
 * Tow order: −z An I-rail on the inside of the beam leads to the boom head (a hanger is hung on the side of the beam every 3 m), and twelve pulleys hang three cables hanging down in a circle.
 * The last pulley is pulled by the trolley's tow bar.
 */
const festoon = (b: PropBuilder, zc: number) => {
  const z = zc - CRANE.girder.z + CRANE.girder.w / 2 + 0.35,
    y = GIRDER_TOP - 0.3,
    x0 = HOUSE.x1,
    rail1 = CRANE.girder.tip - 1.5,
    x1 = CRANE.trolleyX - 3,
    n = 12;
  dark(b, pose(box(rail1 - x0, 0.2, 0.15, 6), { p: [(x0 + rail1) / 2, y, z] }));
  for (let x = x0 + 0.5; x < rail1; x += 3)
    dark(b, beam([x, y + 0.1, z], [x, y + 0.1, z - 0.36], 0.06));
  dark(b, beam([x1, y - 0.1, z], [CRANE.trolleyX - 2.2, TROLLEY.axle, z], 0.08));
  for (let i = 0; i <= n; i += 1) {
    const x = x0 + ((x1 - x0) * i) / n;
    dark(b, pose(box(0.3, 0.22, 0.3, Infinity), { p: [x, y - 0.2, z] }));
    if (i === n) continue;
    const xn = x0 + ((x1 - x0) * (i + 1)) / n,
      // The closer the circle is to the car, the wider it is and the shallower it hangs.
      sag = 0.95 - 0.35 * (i / n),
      dip = (k: number) => y - 0.32 - sag * 4 * (k / 4) * (1 - k / 4);
    for (const dz of [-0.07, 0, 0.07])
      for (let k = 0; k < 4; k += 1)
        rubber(
          b,
          rod(
            [x + ((xn - x) * k) / 4, dip(k), z + dz],
            [x + ((xn - x) * (k + 1)) / 4, dip(k + 1), z + dz],
            0.022,
            4,
          ),
        );
  }
};

/** Cable drum: Two spoked rims sandwich a drum filled with cables, with a reduction gearbox and motor at one end, hanging on the cantilever extending from the door legs; the cable hangs to the bell mouth on the ground. */
const cableReel = (b: PropBuilder, zc: number) => {
  const { x, y, r, guideR } = REEL,
    z = zc + CRANE.legZ + REEL.dz,
    drum = 1.05;
  for (const dx of [-0.42, 0.42]) {
    yellow(b, pose(cyl(r, r, 0.04, 32, true, 1), { p: [x + dx, y, z], ...ALONG_X }));
    for (let k = 0; k < 8; k += 1) {
      const c = Math.cos((k * Math.PI) / 4),
        s = Math.sin((k * Math.PI) / 4);
      yellow(b, rod([x + dx, y + s * 0.3, z + c * 0.3], [x + dx, y + s * r, z + c * r], 0.035, 5));
    }
  }
  rubber(b, pose(cyl(drum, drum, 0.8, 28, false, 1), { p: [x, y, z], ...ALONG_X }));
  dark(b, pose(cyl(0.3, 0.3, 1.0, 14, false, 1), { p: [x, y, z], ...ALONG_X }));
  yellow(b, pose(bevelBox(0.4, 0.6, 0.6, 0.03), { p: [x - 0.7, y, z] }));
  dark(b, pose(cyl(0.2, 0.2, 0.45, 12, false, 1), { p: [x - 0.7, y - 0.15, z + 0.5], ...ALONG_Z }));
  blue(b, beam([CRANE.land - 0.45, y, zc + CRANE.legZ + 0.55], [x + 0.5, y, z], 0.3));
  rubber(b, rod([x, y - drum, z], [x, 0.7, z], 0.05, 6));
  galv(b, pose(cyl(guideR, 0.12, 0.45, 16, true, 1), { p: [x, 0.5, z] }));
  galv(b, pose(bevelBox(0.8, 0.06, 0.8, 0.02), { p: [x, 0.03, z] }));
};

/** Floodlight: one light every 8 m under the main beam (avoiding the mast beam), two lights each under the mast beam, with the lights facing downwards. */
const floodlights = (b: PropBuilder, zc: number) => {
  const lamp = (p: V3) => {
    dark(b, pose(box(0.6, 0.3, 0.45, Infinity), { p }));
    b.glow(pose(box(0.5, 0.02, 0.35, Infinity), { p: [p[0], p[1] - 0.16, p[2]] }), 0xfff1d6, 5);
  };
  for (let x = CRANE.girder.back + 2; x < CRANE.girder.tip - 2; x += 8) {
    for (const s of [-1, 1]) lamp([x, girderBottom(x) - 0.15, zc + s * CRANE.girder.z]);
  }
  for (const x of [CRANE.land, CRANE.sea])
    for (const s of [-1, 1]) lamp([x, CRANE.leg.topY - 0.15, zc + s * 3.5]);
};

/** Immovable ancillary parts (machine room to floodlights). */
export const craneDetails = (b: PropBuilder, zc: number) => {
  machineryHouse(b, zc);
  houseDoor(b, zc);
  trolley(b, zc);
  cabShell(b, zc);
  cabDoor(b, zc);
  cabInterior(b, zc);
  stairTower(b, zc);
  cagedLadder(b, zc);
  apexLadder(b, zc);
  electricalBoxes(b, zc);
  festoon(b, zc);
  cableReel(b, zc);
  floodlights(b, zc);
};

/**
 * Aviation obstruction light (ICAO's medium-intensity red flashing light): synchronized flashing on the same crane, 40 times per minute; installed on both ends of the tower top and two beams at the boom head,
 * The rear corner of the machine room roof and the rear extension end sealing plate. There is an always-on warm lamp under the ceiling of the driver's cab.
 */
export const craneLamps = (lamps: Lamps, zc: number) => {
  const red = [9, 0.25, 0.1],
    dot = (p: V3, r = 0.16) => pose(cyl(r, r, r * 1.6, 8, false, 1), { p }),
    flash = (p: V3) => lamps.add(dot(p), red, 1.5, 0, 0.3),
    { x, y, z } = CRANE.apex;
  for (const s of [-1, 1]) {
    flash([x, y + 0.71, zc + s * (z + 0.3)]);
    flash([CRANE.girder.tip - 0.3, GIRDER_TOP + 0.28, zc + s * CRANE.girder.z]);
  }
  flash([HOUSE.x0 + 0.4, GIRDER_TOP + HOUSE.h + 0.21, zc + HOUSE.z - 0.4]);
  flash([CRANE.girder.back - 0.13, GIRDER_TOP - 0.6, zc - CRANE.girder.z]);
  lamps.add(dot([CAB.x, cabBox().top - 0.06 - 0.065, zc], 0.08), [4, 3, 1.8]);
};

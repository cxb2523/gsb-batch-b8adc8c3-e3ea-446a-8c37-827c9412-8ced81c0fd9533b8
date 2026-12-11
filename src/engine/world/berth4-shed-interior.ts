/**
 * Contents of Berth 4 shed: mezzanine and office, linear lights and ridge ventilator, workbench and repair corner, floor markings and cables, goods.
 *
 */
import { PointLight } from '../three/binds';
import type { Group } from '../three/binds';
import type { GameContext } from '../context';
import type { PropOpts } from '../props/runtime';
import { PropBuilder, bevelBox, box, cyl, pose, rod, type RGB } from '../props/kit';
import type { Stage } from './stage';
import {
  DOOR_E,
  EAVE,
  FLOOR,
  FRAMES,
  PITCH,
  PURLINS,
  PURLIN_UNDER,
  RIDGE,
  STEEL,
  WHITE,
  X0,
  X1,
  XC,
  Z0,
  Z1,
  ZR,
  hSection,
  pieces,
} from './berth4-shed-kit';

const MEZZ = { x0: X0, x1: -10.25, z0: Z0, z1: -23.75, top: 2.6 };
const OFFICE = { x0: -15.75, x1: -10.45, z0: -27.75, z1: -23.95, y0: 2.6, y1: 5.2 };

export const mezzanine = (inn: PropBuilder, stage: Stage, seed: number) => {
  const { x1, z1, top } = MEZZ,
    grey: RGB = [0.62, 0.66, 0.72],
    xa = X0 + 0.25,
    za = Z0 + 0.25;
  // Countertop: patterned steel plate, two main beams and several secondary beams below
  inn.add(
    'diamond_plate',
    pose(box(x1 - xa, 0.05, z1 - za, Infinity), { p: [(xa + x1) / 2, top - 0.025, (za + z1) / 2] }),
    WHITE,
    {
      ground: 0,
      streaks: 0.3,
      blotch: 0.3,
    },
  );
  for (const z of [za + 0.25, z1 - 0.15]) {
    for (const g of hSection(x1 - xa, 0.3, 0.15, { p: [(xa + x1) / 2, top - 0.2, z] }))
      inn.add('paint_grey', g, grey, STEEL);
  }
  for (let x = xa + 0.8; x < x1 - 0.3; x += 1.4) {
    inn.add(
      'paint_grey',
      pose(box(0.1, 0.2, z1 - za - 0.5, Infinity), { p: [x, top - 0.15, (za + z1) / 2] }),
      grey,
      STEEL,
    );
  }
  stage.col(X0, top - 0.15, Z0, x1, top, z1, 'metal', { noNav: true });
  // Columns: two at the outer corners of the countertop and three at the outer edge of the walkway
  for (const [x, z, h] of [
    [x1 - 0.2, za + 0.25, top - 0.3],
    [x1 - 0.2, z1 - 0.15, top - 0.3],
    [-15.55, -22.68, top - 0.08],
    [-13.4, -22.68, top - 0.08],
    [-11.1, -22.68, top - 0.08],
    [-9.95, -22.68, top - 0.08],
  ] as const) {
    inn.add('paint_grey', pose(bevelBox(0.14, h, 0.14, 0.01), { p: [x, h / 2, z] }), grey, STEEL);
    inn.add('steel_dark', pose(box(0.26, 0.012, 0.26, 1), { p: [x, 0.006 + FLOOR, z] }), WHITE, {
      ground: 0,
    });
    stage.col(x - 0.07, 0, z - 0.07, x + 0.07, h, z + 0.07, 'metal', { noNav: true });
  }
  // There are two sections of the walkway (only the side facing the shed has railings), and the stairs go towards −x to the east end of the walkway.
  for (const x of [-14.25, -11.25]) {
    stage.catwalk(x, -23.15, 0, top - 0.05, { seed: seed + Math.round(x) }, [false, true]);
  }
  stage.stairs(-8.25, -23.15, Math.PI, 0, { seed: seed + 3 });
};

/** Office: four walls (open doors and windows on the north wall, windows on the east wall), roof, with the door open and leaning against the wall; table, monitor, chair, cabinet, ceiling lamp. */
export const office = (inn: PropBuilder, stage: Stage) => {
  const { x0, x1, z0, z1, y0, y1 } = OFFICE,
    h = y1 - y0,
    wall: RGB = [0.86, 0.86, 0.82],
    wear = {
      ground: 0.3,
      groundH: y0 + 0.5,
      streaks: 0.15,
      blotch: 0.2,
      blotchColor: [0.55, 0.5, 0.42] as RGB,
    },
    frame = { ground: 0, streaks: 0.2 },
    T = 0.1,
    door = { a: -12.45, b: -11.5, top: y0 + 2.05 },
    winN = { a: -15.2, b: -12.95, lo: y0 + 0.95, hi: y0 + 1.9 },
    winE = { a: -27.3, b: -24.4, lo: y0 + 0.95, hi: y0 + 1.9 };
  // North wall (along x): cut by doors and windows
  for (const { a, b, y } of pieces(x0, x1, h, [
    { u0: door.a, u1: door.b, y0: 0, y1: door.top - y0 },
    { u0: winN.a, u1: winN.b, y0: winN.lo - y0, y1: winN.hi - y0 },
  ])) {
    for (const [ya, yb] of y) {
      inn.add(
        'paint_white',
        pose(box(b - a, yb - ya, T, Infinity), {
          p: [(a + b) / 2, y0 + (ya + yb) / 2, z1 - T / 2],
        }),
        wall,
        wear,
      );
      // The window also blocks people: the collision is only disconnected at the door
      if (!(a >= door.a - 0.01 && b <= door.b + 0.01) || ya >= door.top - y0 - 0.01) {
        stage.col(a, y0 + ya, z1 - T, b, y0 + yb, z1, 'metal', { noNav: true });
      }
    }
  }
  stage.col(winN.a, winN.lo, z1 - T, winN.b, winN.hi, z1, 'glass', { noNav: true });
  // East wall (along z): open a window
  for (const { a, b, y } of pieces(z0, z1, h, [
    { u0: winE.a, u1: winE.b, y0: winE.lo - y0, y1: winE.hi - y0 },
  ])) {
    for (const [ya, yb] of y) {
      inn.add(
        'paint_white',
        pose(box(T, yb - ya, b - a, Infinity), {
          p: [x1 - T / 2, y0 + (ya + yb) / 2, (a + b) / 2],
        }),
        wall,
        wear,
      );
    }
  }
  // Collision of the east wall: walls below, above and on both sides of the window, and glass in the window
  stage.col(x1 - T, y0, z0, x1, winE.lo, z1, 'metal', { noNav: true });
  stage.col(x1 - T, winE.hi, z0, x1, y1, z1, 'metal', { noNav: true });
  stage.col(x1 - T, winE.lo, z0, x1, winE.hi, winE.a, 'metal', { noNav: true });
  stage.col(x1 - T, winE.lo, winE.b, x1, winE.hi, z1, 'metal', { noNav: true });
  stage.col(x1 - T, winE.lo, winE.a, x1, winE.hi, winE.b, 'glass', { noNav: true });
  // The west and south walls are against the walls of the shed
  inn.add(
    'paint_white',
    pose(box(T, h, z1 - z0, Infinity), { p: [x0 + T / 2, y0 + h / 2, (z0 + z1) / 2] }),
    wall,
    wear,
  );
  inn.add(
    'paint_white',
    pose(box(x1 - x0, h, T, Infinity), { p: [(x0 + x1) / 2, y0 + h / 2, z0 + T / 2] }),
    wall,
    wear,
  );
  // Window glass and window frames
  for (const [geo, frames] of [
    [
      box(winN.b - winN.a, winN.hi - winN.lo, 0.012, 2).translate(
        (winN.a + winN.b) / 2,
        (winN.lo + winN.hi) / 2,
        z1 - T / 2,
      ),
      [
        box(winN.b - winN.a + 0.08, 0.05, T + 0.04, 1).translate(
          (winN.a + winN.b) / 2,
          winN.lo,
          z1 - T / 2,
        ),
        box(winN.b - winN.a + 0.08, 0.05, T + 0.02, 1).translate(
          (winN.a + winN.b) / 2,
          winN.hi,
          z1 - T / 2,
        ),
        box(0.04, winN.hi - winN.lo, T + 0.02, 1).translate(
          (winN.a + winN.b) / 2,
          (winN.lo + winN.hi) / 2,
          z1 - T / 2,
        ),
      ],
    ],
    [
      box(0.012, winE.hi - winE.lo, winE.b - winE.a, 2).translate(
        x1 - T / 2,
        (winE.lo + winE.hi) / 2,
        (winE.a + winE.b) / 2,
      ),
      [
        box(T + 0.04, 0.05, winE.b - winE.a + 0.08, 1).translate(
          x1 - T / 2,
          winE.lo,
          (winE.a + winE.b) / 2,
        ),
        box(T + 0.02, 0.05, winE.b - winE.a + 0.08, 1).translate(
          x1 - T / 2,
          winE.hi,
          (winE.a + winE.b) / 2,
        ),
      ],
    ],
  ] as const) {
    inn.add('glass', geo, [1, 1.02, 1.04], { ground: 0, streaks: 0.3 });
    for (const f of frames) inn.add('steel_galv', f, WHITE, frame);
  }
  // Door frame, door leaf is open and attached to the wall
  for (const x of [door.a, door.b]) {
    inn.add(
      'steel_galv',
      pose(box(0.05, door.top - y0, T + 0.03, 1), { p: [x, (y0 + door.top) / 2, z1 - T / 2] }),
      WHITE,
      frame,
    );
  }
  inn.add(
    'steel_galv',
    pose(box(door.b - door.a + 0.1, 0.05, T + 0.03, 1), {
      p: [(door.a + door.b) / 2, door.top, z1 - T / 2],
    }),
    WHITE,
    frame,
  );
  inn.add(
    'paint_grey',
    pose(bevelBox(0.04, 2.0, door.b - door.a - 0.04, 0.006), {
      p: [door.a - 0.03, y0 + 1.0, z1 - T - (door.b - door.a) / 2],
    }),
    [0.5, 0.56, 0.64],
    wear,
  );
  stage.col(door.a - 0.06, y0, z1 - T - (door.b - door.a), door.a, y0 + 2.0, z1 - T, 'metal', {
    noNav: true,
  });
  inn.label(
    'OFFICE',
    0.12,
    { p: [(door.a + door.b) / 2, door.top + 0.18, z1 + 0.003] },
    { color: 'black', distress: 0.25 },
  );
  // roof
  inn.add(
    'paint_white',
    pose(box(x1 - x0 + 0.1, 0.1, z1 - z0 + 0.1, Infinity), {
      p: [(x0 + x1) / 2, y1 + 0.05, (z0 + z1) / 2],
    }),
    [0.8, 0.8, 0.78],
    wear,
  );
  stage.col(x0, y1, z0, x1, y1 + 0.1, z1, 'metal', { noNav: true });
  inn.glow(box(1.2, 0.015, 0.3, 1).translate(-12.7, y1 - 0.01, -26.4), 0xf4f1ea, 3.5);
  // Table (against the south wall), monitor, keyboard, chair
  const dx = -13.7,
    dz = z0 + T + 0.38,
    dy = y0 + 0.74;
  inn.add(
    'wood_dark',
    pose(bevelBox(1.5, 0.04, 0.7, 0.006), { p: [dx, dy, dz] }),
    [1.1, 1.0, 0.9],
    { ground: 0 },
  );
  for (const [sx, sz] of [
    [-0.7, -0.3],
    [0.7, -0.3],
    [-0.7, 0.3],
    [0.7, 0.3],
  ] as const) {
    inn.add(
      'steel_dark',
      pose(box(0.04, 0.72, 0.04, 1), { p: [dx + sx, y0 + 0.36, dz + sz] }),
      WHITE,
      { ground: 0 },
    );
  }
  inn.add(
    'polymer_black',
    pose(bevelBox(0.55, 0.34, 0.04, 0.006), { p: [dx + 0.2, dy + 0.3, dz - 0.18] }),
    WHITE,
    { ground: 0 },
  );
  inn.add(
    'polymer_black',
    pose(box(0.06, 0.12, 0.06, 1), { p: [dx + 0.2, dy + 0.08, dz - 0.18] }),
    WHITE,
    { ground: 0 },
  );
  inn.glow(box(0.5, 0.29, 0.004, 1).translate(dx + 0.2, dy + 0.3, dz - 0.157), 0x86b4f0, 1.4);
  inn.add(
    'polymer_black',
    pose(box(0.45, 0.02, 0.15, 1), { p: [dx + 0.15, dy + 0.03, dz + 0.1] }),
    WHITE,
    { ground: 0 },
  );
  inn.add(
    'polymer_black',
    pose(bevelBox(0.48, 0.06, 0.46, 0.01), { p: [dx + 0.1, y0 + 0.46, dz + 0.62] }),
    WHITE,
    { ground: 0 },
  );
  inn.add(
    'polymer_black',
    pose(bevelBox(0.46, 0.5, 0.05, 0.01), {
      p: [dx + 0.1, y0 + 0.78, dz + 0.86],
      r: [-0.12, 0, 0],
    }),
    WHITE,
    { ground: 0 },
  );
  inn.add(
    'steel_dark',
    pose(cyl(0.025, 0.025, 0.42, 6, false, 1), { p: [dx + 0.1, y0 + 0.22, dz + 0.62] }),
    WHITE,
    { ground: 0 },
  );
  stage.col(dx - 0.75, y0, dz - 0.35, dx + 0.75, dy + 0.02, dz + 0.35, 'wood', { noNav: true });
  // Three lockers on the west wall and a file cabinet next to the table
  for (let k = 0; k < 3; k += 1) {
    const lz = -27.0 + k * 0.5;
    inn.add(
      'paint_grey',
      pose(bevelBox(0.45, 1.85, 0.48, 0.01), { p: [x0 + T + 0.23, y0 + 0.925, lz] }),
      [0.55, 0.62, 0.7],
      wear,
    );
    for (const vy of [1.6, 1.68, 1.76]) {
      inn.add(
        'steel_dark',
        pose(box(0.005, 0.02, 0.28, 1), { p: [x0 + T + 0.456, y0 + vy, lz] }),
        WHITE,
        { ground: 0 },
      );
    }
    inn.add(
      'steel_galv',
      pose(box(0.02, 0.12, 0.03, 1), { p: [x0 + T + 0.46, y0 + 1.0, lz + 0.17] }),
      WHITE,
      { ground: 0 },
    );
  }
  stage.col(x0 + T, y0, -27.25, x0 + T + 0.46, y0 + 1.85, -25.75, 'metal', { noNav: true });
  inn.add(
    'paint_grey',
    pose(bevelBox(0.48, 1.3, 0.6, 0.01), { p: [dx - 1.05, y0 + 0.65, dz - 0.05] }),
    [0.5, 0.52, 0.5],
    wear,
  );
  stage.col(dx - 1.29, y0, dz - 0.35, dx - 0.81, y0 + 1.3, dz + 0.25, 'metal', { noNav: true });
};

/** A point on the bottom of the purlin at v (measured from the cornice along the north slope) (the south slope is mirrored by the mirror): here the lamp hangs. */
const underPurlin = (v: number): [number, number] => [
  EAVE + Math.sin(PITCH) * v - Math.cos(PITCH) * PURLIN_UNDER,
  Z1 - Math.cos(PITCH) * v - Math.sin(PITCH) * PURLIN_UNDER,
];

/**
 * High bay lights: rectangular LED linear lights (aluminum shell, a luminous panel on the bottom), one in the middle of each bay, hung under the third purlin on both slopes;
 * Four staggered hanging point lights illuminate the studio (without projection) and one small one in the office.
 */
export const lighting = (inn: PropBuilder, stage: Stage): PointLight[] => {
  const [ty, tz] = underPurlin(PURLINS[2]!),
    hang = 5.4,
    spots: [number, number][] = [];
  for (let i = 0; i < FRAMES.length - 1; i += 1) {
    const x = (FRAMES[i]! + FRAMES[i + 1]!) / 2;
    for (const z of [tz, 2 * ZR - tz]) {
      // The location on the south side of the west end is right on the roof of the office, so no lights are hung.
      if (x < OFFICE.x1 && z < OFFICE.z1) continue;
      spots.push([x, z]);
      for (const dx of [-0.35, 0.35]) {
        inn.add('steel_galv', rod([x + dx, ty, z], [x + dx, hang + 0.07, z], 0.006, 4), WHITE, {
          ground: 0,
        });
      }
      inn.add(
        'aluminium',
        pose(bevelBox(1.1, 0.07, 0.32, 0.015), { p: [x, hang + 0.035, z] }),
        WHITE,
        { ground: 0 },
      );
      inn.glow(box(1.02, 0.006, 0.24, Infinity).translate(x, hang - 0.004, z), 0xf6f3ec, 5.5);
    }
  }
  // Four hanging point lights are staggered in the north and south rows.
  // The order of spots: each bay goes north first and then south (the first bay only has the north side); pick (−7.6 south), (−2 north), (3.6 south), (9.2 north)
  const hall = [spots[2]!, spots[3]!, spots[6]!, spots[7]!].map(([x, z]) => {
    const light = new PointLight(0xffe2bf, 26, 15, 2);
    light.position.set(x, hang - 0.25, z);
    return light;
  });
  const desk = new PointLight(0xeef2ff, 7, 5, 2);
  desk.position.set((OFFICE.x0 + OFFICE.x1) / 2, OFFICE.y1 - 0.25, (OFFICE.z0 + OFFICE.z1) / 2);
  const lights = [...hall, desk];
  for (const light of lights) {
    light.castShadow = false;
    stage.dynRoot.add(light);
  }
  return lights;
};

/**
 * There are three unpowered turbine ventilators on the roof ridge: throat, ball head with a circle of curved blades, and top cover. The ball heads are in a separate group (noMerge) and rotated around the vertical axis by update.
 */
export const ventilators = (ctx: GameContext, out: PropBuilder, stage: Stage): Group[] =>
  [-11.2, -2, 7.2].map((x, i) => {
    const y = RIDGE + 0.02;
    out.add(
      'steel_galv',
      pose(cyl(0.17, 0.2, 0.28, 12, false, 1), { p: [x, y + 0.14, ZR] }),
      WHITE,
      {
        ground: 0,
        streaks: 0.5,
      },
    );
    out.add(
      'steel_galv',
      pose(cyl(0.3, 0.3, 0.02, 12, false, 1), { p: [x, y + 0.01, ZR] }),
      WHITE,
      { ground: 0 },
    );
    const head = new PropBuilder(ctx, 90 + i);
    for (let k = 0; k < 14; k += 1) {
      const a = (k / 14) * Math.PI * 2;
      head.add(
        'steel_galv',
        pose(pose(box(0.012, 0.34, 0.09, 1), { r: [0.35, 0, 0.25] }), {
          p: [Math.cos(a) * 0.21, 0.19, Math.sin(a) * 0.21],
          r: [0, -a, 0],
        }),
        [0.9, 0.9, 0.9],
        { ground: 0, streaks: 0.4 },
      );
    }
    head.add('steel_galv', pose(cyl(0.05, 0.24, 0.07, 14, false, 1), { p: [0, 0.39, 0] }), WHITE, {
      ground: 0,
    });
    head.add('steel_galv', pose(cyl(0.22, 0.22, 0.02, 14, false, 1), { p: [0, 0.02, 0] }), WHITE, {
      ground: 0,
    });
    const group = head.build([0.5, 0.45, 0.5], []);
    group.position.set(x, y + 0.28, ZR);
    group.traverse((o) => {
      o.userData['noMerge'] = true;
    });
    stage.dynRoot.add(group);
    return group;
  });

/** The workbench on the north wall (bench vise, drawer cabinet, hanging board); the repair corner on the west end (mobile crane, engine, parts cabinet). */
export const workshop = (inn: PropBuilder, stage: Stage) => {
  const steel = { ground: 0.2, streaks: 0.3, blotch: 0.3, blotchColor: [0.4, 0.3, 0.2] as RGB },
    bx0 = 1.6,
    bx1 = 5,
    bz = Z1 - 0.7,
    top = 0.9;
  inn.add(
    'wood_dark',
    pose(bevelBox(bx1 - bx0, 0.06, 0.7, 0.008), { p: [(bx0 + bx1) / 2, top, bz] }),
    [1.15, 1.0, 0.85],
    {
      ground: 0,
      blotch: 0.5,
      blotchColor: [0.3, 0.25, 0.2],
    },
  );
  for (const x of [bx0 + 0.06, bx1 - 0.06]) {
    for (const dz of [-0.3, 0.3]) {
      inn.add(
        'paint_grey',
        pose(box(0.05, top - 0.03, 0.05, 1), { p: [x, (top - 0.03) / 2, bz + dz] }),
        [0.4, 0.45, 0.55],
        steel,
      );
    }
  }
  inn.add(
    'paint_grey',
    pose(box(bx1 - bx0 - 0.1, 0.03, 0.6, 1), { p: [(bx0 + bx1) / 2, 0.2, bz] }),
    [0.4, 0.45, 0.55],
    steel,
  );
  inn.add(
    'paint_red',
    pose(bevelBox(0.7, 0.78, 0.62, 0.01), { p: [bx1 - 0.45, 0.42, bz] }),
    [0.9, 0.9, 0.9],
    steel,
  );
  for (let k = 0; k < 4; k += 1) {
    inn.add(
      'steel_galv',
      pose(box(0.4, 0.02, 0.02, 1), { p: [bx1 - 0.45, 0.2 + k * 0.17, bz - 0.32] }),
      WHITE,
      { ground: 0 },
    );
  }
  inn.add(
    'steel_dark',
    pose(bevelBox(0.21, 0.1, 0.26, 0.01), { p: [bx0 + 0.4, top + 0.08, bz - 0.22] }),
    [0.5, 0.55, 0.7],
    steel,
  );
  inn.add(
    'steel_galv',
    rod([bx0 + 0.4, top + 0.12, bz - 0.4], [bx0 + 0.4, top + 0.12, bz - 0.56], 0.01, 6),
    WHITE,
    { ground: 0 },
  );
  inn.add(
    'polymer_black',
    pose(box(bx1 - bx0 - 0.2, 0.9, 0.02, 1), { p: [(bx0 + bx1) / 2, 1.75, Z1 - 0.2] }),
    [0.7, 0.62, 0.5],
    { ground: 0 },
  );
  for (const [x, y, w, h] of [
    [2.1, 1.85, 0.04, 0.32],
    [2.4, 1.8, 0.05, 0.26],
    [2.75, 1.9, 0.22, 0.04],
    [3.3, 1.75, 0.03, 0.4],
    [3.7, 1.82, 0.16, 0.16],
    [4.3, 1.85, 0.05, 0.3],
  ] as const) {
    inn.add('steel_worn', pose(box(w, h, 0.02, 1), { p: [x, y, Z1 - 0.215] }), WHITE, {
      ground: 0,
    });
  }
  stage.col(bx0, 0, bz - 0.35, bx1, top + 0.04, bz + 0.4, 'wood');

  // Repair corner: a mobile crane (U-shaped base with casters, columns, hydraulic jacking arm, hook) is hoisting the engine; a high parts cabinet next to it
  const yellow = { ground: 0.2, streaks: 0.4, blotch: 0.4, blotchColor: [0.45, 0.35, 0.2] as RGB },
    gz = -16.9,
    mx = -12.95;
  for (const dz of [-0.36, 0.36]) {
    inn.add(
      'paint_red',
      pose(box(1.35, 0.08, 0.08, 1), { p: [mx + 0.62, 0.11, gz + dz] }),
      WHITE,
      yellow,
    );
    for (const x of [mx + 0.05, mx + 1.25]) {
      inn.add(
        'rubber',
        pose(cyl(0.05, 0.05, 0.04, 8, false, 1), { p: [x, 0.05, gz + dz], r: [Math.PI / 2, 0, 0] }),
        [0.4, 0.4, 0.42],
        {
          ground: 0,
        },
      );
    }
  }
  inn.add('paint_red', pose(box(0.1, 0.08, 0.8, 1), { p: [mx, 0.11, gz] }), WHITE, yellow);
  inn.add(
    'paint_red',
    pose(bevelBox(0.11, 1.75, 0.11, 0.01), { p: [mx, 0.15 + 0.875, gz] }),
    WHITE,
    yellow,
  );
  const tip: [number, number, number] = [mx + 1.45, 1.95, gz];
  inn.add('paint_red', rod([mx, 1.85, gz], tip, 0.05, 6), WHITE, yellow);
  inn.add('steel_dark', rod([mx, 0.6, gz], [mx + 0.6, 1.95, gz], 0.04, 6), WHITE, steel);
  inn.add('steel_galv', rod(tip, [tip[0], 1.14, gz], 0.01, 4), WHITE, { ground: 0 });
  inn.add(
    'steel_dark',
    pose(cyl(0.04, 0.04, 0.03, 8, false, 1), { p: [tip[0], 1.12, gz], r: [Math.PI / 2, 0, 0] }),
    WHITE,
    steel,
  );
  stage.col(mx - 0.08, 0, gz - 0.42, mx + 0.08, 1.9, gz + 0.42, 'metal');
  // The engine is placed on a low stand, just below the crane hook (the U-shaped base of the crane spans either side of the stand)
  const ex = tip[0] - 0.3;
  inn.add(
    'steel_dark',
    pose(bevelBox(0.95, 0.38, 0.62, 0.02), { p: [ex + 0.3, 0.19 + FLOOR, gz] }),
    [0.7, 0.7, 0.7],
    steel,
  );
  inn.add(
    'steel_worn',
    pose(bevelBox(0.78, 0.56, 0.5, 0.04), { p: [ex + 0.3, 0.68, gz] }),
    [0.72, 0.76, 0.8],
    {
      ground: 0,
      blotch: 0.6,
      blotchColor: [0.25, 0.22, 0.18],
    },
  );
  inn.add(
    'steel_dark',
    pose(bevelBox(0.62, 0.09, 0.3, 0.02), { p: [ex + 0.3, 1.0, gz] }),
    [0.4, 0.42, 0.46],
    steel,
  );
  stage.col(ex - 0.2, 0, gz - 0.33, ex + 0.8, 1.05, gz + 0.33, 'metal');
  // Parts Cabinet: 1.85 tall, behind the bunker point (crane and engine are to the north of it)
  const cz = -17.6;
  inn.add(
    'paint_grey',
    pose(bevelBox(1.2, 1.85, 0.5, 0.01), { p: [-11.8, 0.925 + FLOOR, cz - 0.12] }),
    [0.45, 0.55, 0.6],
    steel,
  );
  for (const y of [0.45, 0.95, 1.45]) {
    inn.add('steel_dark', pose(box(1.16, 0.01, 0.005, 1), { p: [-11.8, y, cz - 0.373] }), WHITE, {
      ground: 0,
    });
  }
  stage.col(-12.4, 0, cz - 0.37, -11.2, 1.88, cz + 0.13, 'metal');
};

/** Floor, access lines, bay numbers on columns, electrical sockets and cables to feed_a, oil stains on the floor and water stains from rain leaks. */
export const floorAndMarks = (
  inn: PropBuilder,
  stage: Stage,
  skylights: { x: number; z: number }[],
) => {
  inn.add(
    'floor_epoxy',
    pose(box(X1 - X0 - 0.1, 0.2, Z1 - Z0 - 0.1, 4), { p: [XC, FLOOR - 0.1, ZR] }),
    [0.95, 0.95, 0.92],
    {
      ground: 0,
      streaks: 0,
      blotch: 0.45,
      blotchColor: [0.55, 0.5, 0.42],
      grain: 0.1,
    },
  );
  stage.col(X0, -0.5, Z0, X1, FLOOR, Z1, 'concrete');
  const line = (xa: number, za: number, xb: number, zb: number) => {
    const along = Math.abs(xb - xa) > Math.abs(zb - za),
      w = 0.1;
    inn.add(
      'paint_yellow',
      pose(box(along ? Math.abs(xb - xa) : w, 0.002, along ? w : Math.abs(zb - za), 2), {
        p: [(xa + xb) / 2, FLOOR + 0.001, (za + zb) / 2],
      }),
      WHITE,
      { ground: 0, blotch: 0.5, blotchColor: [0.5, 0.46, 0.38], grain: 0.15 },
    );
  };
  // The two sides of the pedestrian passage coming in from the north door, and the sides of the aisle in front of the shelves and in the middle
  line(-6.3, -11.5, -6.3, -21.4);
  line(-0.7, -11.5, -0.7, -21.4);
  line(-9.7, -21.5, 10.9, -21.5);
  line(-9.7, -26.25, 10.9, -26.25);
  line(1.2, -22.6, 10.9, -22.6);
  // Bay number on the pillar (facing the shed)
  FRAMES.slice(1, -1).forEach((x, k) => {
    for (const [z, yaw] of [
      [Z1 - 0.51, Math.PI],
      [Z0 + 0.51, 0],
    ] as const) {
      // The one in the north gate has no pillars.
      if (z > ZR && x > -6.3 && x < -0.7) continue;
      inn.label(
        `${k + 2}`,
        0.28,
        { p: [x, 2.1, z], r: [0, yaw, 0] },
        { color: 'yellow', font: 'stencil', distress: 0.35 },
      );
    }
  });
  // On the socket box on the south wall (between the two sets of shelves), the high-voltage sign is affixed to the box door; the cable is connected to feed_a through several bends along the ground.
  const sz = Z0 + 0.2,
    sx = -1.1;
  inn.add(
    'paint_grey',
    pose(bevelBox(0.34, 0.46, 0.14, 0.01), { p: [sx, 0.9, sz + 0.07] }),
    [0.55, 0.6, 0.66],
    STEEL,
  );
  inn.add('paint_red', pose(box(0.06, 0.12, 0.03, 1), { p: [sx + 0.1, 0.8, sz + 0.15] }), WHITE, {
    ground: 0,
  });
  inn.decal('hazard_voltage', 0.16, { p: [sx - 0.04, 1.0, sz + 0.142] });
  const cable: [number, number, number][] = [
    [sx - 0.05, 0.68, sz + 0.15],
    [sx - 0.08, 0.3, sz + 0.26],
    [sx - 0.15, 0.06, sz + 0.6],
    [-1.55, 0.055, -26.3],
    [-2.6, 0.055, -24.2],
    [-1.6, 0.055, -22.4],
    [-2.25, 0.055, -21.0],
    [-1.98, 0.09, -20.15],
  ];
  for (let k = 0; k < cable.length - 1; k += 1) {
    inn.add('rubber', rod(cable[k]!, cable[k + 1]!, 0.028, 7), [0.3, 0.3, 0.32], { ground: 0 });
  }
  const flat = { r: [-Math.PI / 2, 0, 0] as [number, number, number] };
  inn.decal('oil_stain', 1.8, { p: [6.4, FLOOR + 0.004, -15.7], r: [-Math.PI / 2, 0, 0.9] });
  inn.decal('oil_stain', 1.25, { p: [-3.1, FLOOR + 0.004, -12.85], r: [-Math.PI / 2, 0, 2.4] });
  inn.decal('caution_stripes', 2.6, {
    p: [X1 - 1.6, FLOOR + 0.004, (DOOR_E.z0 + DOOR_E.z1) / 2],
    r: [-Math.PI / 2, 0, Math.PI / 2],
  });
  for (const s of skylights) {
    inn.decal('leak_stain', 1.4, { p: [s.x, FLOOR + 0.005, s.z], ...flat });
  }
};

/**
 * Goods in the shed. The position is based on the level data (the bunker point and the birth point are next to these things, see world/levels/berth4.ts), and they cannot be moved;
 * Arranged by type, orientation, color, and variant are determined here.
 */
export const goods = (stage: Stage) => {
  const at = (
    name: string,
    x: number,
    z: number,
    yaw: number,
    opts: PropOpts = {},
    y: number = FLOOR,
  ) => stage.place(name, x, z, yaw, opts, y);
  // Shelves: six in a row on the south wall (back to the wall), three in a row in the middle (back to the middle aisle)
  [-8.4, -5.6, -2.8, 2.8, 5.6, 8.4].forEach((x, k) =>
    at('shelf_rack', x, -27.13, 0, { seed: 500 + k }),
  );
  [2.8, 5.6, 8.4].forEach((x, k) => at('shelf_rack', x, -23.45, Math.PI, { seed: 510 + k }));
  // Pallets, containers
  at('pallet_stack', 2, -17.3, Math.PI / 2, { seed: 520 });
  at('pallet_stack', 0, -26.9, 0, { seed: 521 });
  at('pallet', 10.6, -13.6, Math.PI / 2, { seed: 522 });
  at('crate_stack', 2.9, -15.9, 0, { seed: 523 });
  at('crate_wood', 4.15, -16.3, Math.PI / 2, { seed: 524 });
  at('crate_wood', -12.4, -26.9, 0, { seed: 525 });
  at('crate_wood', -14.7, -24.6, Math.PI / 2, { seed: 526 });
  // The pile stacked on the pallet stack does not register collision (the pallet stack blocks itself); the stack on a single pallet still blocks the collision.
  stage.place('cardboard_boxes', -0.05, -26.9, Math.PI / 2, { seed: 527 }, FLOOR + 1.15, {
    noCol: true,
  });
  at('cardboard_boxes', 10.6, -13.6, 0, { seed: 528 }, 0.17);
  at('cardboard_boxes', -14.6, -26.6, 0, { seed: 529 });
  // Ton barrels, oil barrels
  at('ibc_tote', -7.6, -16.4, 0, { seed: 530 });
  at('ibc_tote', 6.9, -19.6, Math.PI / 2, { seed: 531 });
  for (const [x, z, color] of [
    [6, -18.4, 'grey'],
    [7.9, -18.5, 'blue'],
    [-8.6, -15.3, 'blue'],
    [-7.9, -15, 'red'],
    [-10.9, -27, 'yellow'],
  ] as const) {
    at('barrel', x, z, (x * 7) % 1, { seed: 540 + Math.round(-z), color });
  }
  at('jerry_can', -9.3, -12, Math.PI / 2, { seed: 550 });
  at('jerry_can', -9.7, -12.1, Math.PI / 2 + 0.2, { seed: 551 });
  at('gas_cylinders', 10.9, -11.9, Math.PI, { seed: 552 });
  // cars and other
  at('forklift', 8.3, -13.9, Math.PI, { seed: 560, forksUp: 0.1 });
  at('toolbox_cart', 6, -12.2, Math.PI, { seed: 561 });
  at('sandbags', 10.2, -16.4, Math.PI / 2, { seed: 562 });
  at('tarp_cargo', -13.2, -13.2, Math.PI, { seed: 563 });
  at('tire_stack', -15, -15.6, 0, { seed: 564 });
  at('tire_stack', -14.9, -16.6, 0.8, { seed: 565 });
  at('traffic_cone', -6.6, -12.2, 0, { seed: 566 });
  at('traffic_cone', -0.4, -12.3, 0, { seed: 567 });
};

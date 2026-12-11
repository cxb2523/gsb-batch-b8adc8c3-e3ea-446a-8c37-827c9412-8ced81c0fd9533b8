/**
 * Warehouse at Berth 4: A portal steel frame warehouse.
 *
 * The structure is based on common light steel warehouse:
 * - Six-frame portal steel frame (5.6 m per bay), H-shaped steel columns and inclined beams, purlins on inclined beams, and wall beams on the wall;
 * - The lower section of the exterior wall is a 1.2 m concrete retaining wall, the upper section is a profiled steel plate, and there is a light-colored lining board inside; the two long walls have a lighting strip at 5.3–6.2 m;
 * - Double-slope roof profiled steel plates, several lighting panels (leaking, water stains on the ground), ridge cover, gutters, four corner water pipes;
 * - The roller shutter door on the north wall (rolled up in the roller on the top of the door, the door opening is fully open); the sliding door on the east wall (the door leaf stops on the wall south of the door opening), a torn wall panel above the door;
 * - West end mezzanine: stairs, corridors, an office that can be walked into (door, window, table, cabinet);
 * - Linear lights, turbine ventilators on the ridge, work benches, repair corners (mobile crane, engine, parts cabinet), access lines on the ground, bay numbers on columns.
 *
 * Convention (level data is arranged according to these, see world/levels/berth4.ts): shape x −16..12, z −28..−11, cornice 7 m, ridge 9.5 m (along x, at z −19.5),
 * Top of ground 0.03; north door opening x −6..−1, height 5; east door opening z −22..−17, height 4.5; mezzanine table x −16..−10.25, z −28..−23.75, height 2.6,
 * The walkway is at z −23.15, and the stairs are at (−8.25, −23.15) toward −x; the position of the cargo next to the bunker point and the spawn point remains unchanged.
 */
import type { BufferGeometry } from '../three/binds';
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod, slab, type RGB } from '../props/kit';
import { sheet } from '../props/structures/containers';
import type { Stage } from './stage';
import {
  CLAD,
  DOOR_E,
  DOOR_N,
  EAVE,
  FLOOR,
  FRAMES,
  GLAZE,
  HALF,
  IN_WEAR,
  LINER,
  OUT_WEAR,
  PITCH,
  RIDGE,
  ROOF_WAVE,
  SLOPE,
  STEEL,
  TORN,
  UPSTAND,
  WALLS,
  WALL_WAVE,
  WHITE,
  X0,
  X1,
  XC,
  Z0,
  Z1,
  ZR,
  both,
  mirror,
  PURLINS,
  PURLIN_UNDER,
  hSection,
  onWall,
  pieces,
  roofY,
  wallXZ,
  type Hole,
  type Side,
} from './berth4-shed-kit';
import {
  ventilators,
  floorAndMarks,
  goods,
  lighting,
  mezzanine,
  office,
  workshop,
} from './berth4-shed-interior';

export { SHED, roofY } from './berth4-shed-kit';

/** The openings on each wall: real means that people can walk through and bullets can pass through; glazing means lighting strips (which will still block collisions). */
const openings = (side: Side): { real: Hole[]; glazing: Hole[] } => {
  const band = (u0: number, u1: number): Hole => ({ u0, u1, y0: GLAZE[0], y1: GLAZE[1] });
  switch (side) {
    case 'n':
      return {
        real: [{ u0: DOOR_N.x0, u1: DOOR_N.x1, y0: 0, y1: DOOR_N.h }],
        // The two bays where the door is located are above the door beam, and there is no light strip.
        glazing: [band(X0 + 0.4, FRAMES[1]! - 0.3), band(FRAMES[3]! + 0.3, X1 - 0.4)],
      };
    case 's':
      return { real: [], glazing: [band(-X1 + 0.4, -X0 - 0.4)] };
    case 'e':
      return {
        real: [
          { u0: -DOOR_E.z1, u1: -DOOR_E.z0, y0: 0, y1: DOOR_E.h },
          { u0: -TORN.z1, u1: -TORN.z0, y0: TORN.y0, y1: TORN.y1 },
        ],
        glazing: [],
      };
    case 'w':
      return { real: [], glazing: [] };
  }
};

/** Four walls: retaining walls, exterior panels, lining, daylight strips, wall beams, and collisions; gable triangles at east and west ends. */
const walls = (out: PropBuilder, inn: PropBuilder, stage: Stage) => {
  for (const side of ['n', 's', 'e', 'w'] as Side[]) {
    const [U0, U1] = WALLS[side].u,
      { real, glazing } = openings(side);
    for (const { a, b, y } of pieces(U0, U1, EAVE, [...real, ...glazing])) {
      const du = b - a,
        mid = (a + b) / 2;
      for (const [ya, yb] of y) {
        if (ya < UPSTAND) {
          const top = Math.min(UPSTAND, yb);
          // The outer half of the retaining wall is made of outdoor material (for rain), and the inner half is made of indoor material.
          inn.add(
            'concrete',
            onWall(
              side,
              pose(box(du, top - ya, 0.1, Infinity), { p: [mid, (ya + top) / 2, -0.15] }),
            ),
            [0.86, 0.85, 0.82],
            { ground: 0.3, groundH: 0.4, streaks: 0.1, blotch: 0.2 },
          );
          out.add(
            'concrete',
            onWall(
              side,
              pose(bevelBox(du, top - ya, 0.1, 0.01), { p: [mid, (ya + top) / 2, -0.05] }),
            ),
            [0.92, 0.9, 0.86],
            {
              ground: 0.4,
              groundH: 0.5,
              streaks: 0.3,
              blotch: 0.3,
              blotchColor: [0.4, 0.38, 0.33],
            },
          );
        }
        if (yb > UPSTAND) {
          const lo = Math.max(UPSTAND, ya),
            // One line is enough: The dirt at the foot of the wall is on the concrete retaining wall
            rows = [lo, yb];
          out.add(
            'paint_white',
            onWall(side, sheet(WALL_WAVE, a, b, rows, false, 0.002, U0)),
            CLAD,
            OUT_WEAR,
          );
          inn.add(
            'paint_white',
            // The inner lining is a flat liner (the inner skin of the sandwich insulation), 1 cm from the corrugation trough of the outer panel; only the inward side
            onWall(
              side,
              pose(box(b - a, yb - lo, 0.004, 3), {
                p: [(a + b) / 2, (lo + yb) / 2, -WALL_WAVE.depth - 0.012],
              }),
            ),
            LINER,
            IN_WEAR,
          );
        }
      }
    }
    // Lighting strip: a layer of milky white lighting board, about 1.8 m and a mullion
    for (const g of glazing) {
      const du = g.u1 - g.u0,
        mid = (g.u0 + g.u1) / 2,
        ym = (g.y0 + g.y1) / 2;
      out.add(
        'glass',
        onWall(side, pose(box(du, g.y1 - g.y0, 0.01, Infinity), { p: [mid, ym, -0.012] })),
        [1.1, 1.1, 1.05],
        {
          ground: 0,
          streaks: 0.4,
        },
      );
      const n = Math.max(1, Math.round(du / 1.8));
      for (let k = 0; k <= n; k += 1) {
        out.add(
          'steel_dark',
          onWall(
            side,
            pose(box(0.05, g.y1 - g.y0, 0.05, 1), { p: [g.u0 + (du * k) / n, ym, -0.02] }),
          ),
          WHITE,
          STEEL,
        );
      }
      for (const y of [g.y0, g.y1]) {
        out.add(
          'steel_dark',
          onWall(side, pose(box(du, 0.05, 0.08, Infinity), { p: [mid, y, -0.03] })),
          WHITE,
          STEEL,
        );
      }
    }
    // Wall beam: The inner side of the lining board, disconnected at the opening
    for (const y of [2.6, 4.1]) {
      for (const { a, b, y: solid } of pieces(U0, U1, EAVE, real)) {
        if (solid.some(([ya, yb]) => y > ya + 0.1 && y < yb - 0.1)) {
          inn.add(
            'steel_dark',
            onWall(side, pose(box(b - a, 0.16, 0.06, Infinity), { p: [(a + b) / 2, y, -0.09] })),
            WHITE,
            STEEL,
          );
        }
      }
    }
    // Collision: Cut according to true opening only; wall thickness 0.25
    for (const { a, b, y } of pieces(U0, U1, EAVE, real)) {
      const [ax, az] = wallXZ(side, a, -0.25),
        [bx, bz] = wallXZ(side, b, 0);
      for (const [ya, yb] of y) {
        // The collision on the top of the wall extends upward into the collision on the roof, leaving no gaps in the cornice
        stage.col(ax, ya, az, bx, yb >= EAVE ? EAVE + 0.4 : yb, bz, 'metal');
      }
    }
  }
  // Gable triangle (east and west ends, cornice to ridge)
  for (const side of ['e', 'w'] as Side[]) {
    const [U0, U1] = WALLS[side].u,
      uR = side === 'e' ? -ZR : ZR,
      tri: [number, number][] = [
        [U0, EAVE],
        [U1, EAVE],
        [uR, RIDGE],
      ];
    out.add(
      'paint_white',
      onWall(side, pose(slab(tri, 0.03, 0.002), { p: [0, 0, -0.015] })),
      CLAD,
      OUT_WEAR,
    );
    inn.add(
      'paint_white',
      onWall(side, pose(slab(tri, 0.02, 0.002), { p: [0, 0, -0.06] })),
      LINER,
      IN_WEAR,
    );
    // The collision of the gable is divided into 8 levels along with the roof line, so there is no more invisible wall at the cornice corner.
    const steps = 8;
    for (let k = 0; k < steps; k += 1) {
      const ua = U0 + ((U1 - U0) * k) / steps,
        ub = U0 + ((U1 - U0) * (k + 1)) / steps,
        [ax, az] = wallXZ(side, ua, -0.25),
        [bx, bz] = wallXZ(side, ub, 0),
        // The one with the lower roof height at both ends of this section
        top = Math.min(roofY(wallXZ(side, ua, 0)[1]), roofY(wallXZ(side, ub, 0)[1]));
      stage.col(ax, EAVE, az, bx, top, bz, 'metal');
    }
  }
};

/** The local coordinates of the north slope roof: u = x, v measured from the cornice along the slope to the ridge, w facing outward. */
const DIR = { y: Math.sin(PITCH), z: -Math.cos(PITCH) };
const NRM = { y: Math.cos(PITCH), z: Math.sin(PITCH) };
const onRoof = (geo: BufferGeometry) =>
  pose(geo, { r: [PITCH - Math.PI / 2, 0, 0], p: [0, EAVE, Z1] });
const roofAt = (v: number, w: number): [number, number] => [
  EAVE + DIR.y * v + NRM.y * w,
  Z1 + DIR.z * v + NRM.z * w,
];
/** Daylighting panels on north slope: u range, v range (symmetry on south slope). */
// The lighting panel on the south slope is turned from the north slope (x → −4 − x): avoid the mezzanine and office at the west end (x < −10.25)
const ROOFLIGHTS = [-12, -1, 4.4].map((x) => ({ u0: x - 0.6, u1: x + 0.6, v0: 3, v1: 5 }));

/** x falls in the north door hole (allow 0.3 m on each side). */
const inDoor = (x: number) => x > DOOR_N.x0 - 0.3 && x < DOOR_N.x1 + 0.3;

/** Portal steel frame: columns, inclined beams, purlins; roofs, lighting panels, ridge covers, gutters, downpipes; roof collisions. Return to the daylighting panel (where the rain is leaking). */
const frameAndRoof = (out: PropBuilder, inn: PropBuilder, stage: Stage) => {
  const colH = EAVE - 0.4;
  for (const x of FRAMES) {
    const cx = x === X0 ? X0 + 0.2 : x === X1 ? X1 - 0.2 : x;
    // Columns on long walls: The height direction of the section is perpendicular to the wall. The columns on the south side are turned around from the symmetrical columns on the north side; the one in the north gate has no columns and is supported by the door beam.
    const column = (x: number) =>
      hSection(colH, 0.36, 0.18, { p: [x, colH / 2, Z1 - 0.32], r: [0, Math.PI / 2, Math.PI / 2] });
    if (!inDoor(cx)) {
      for (const g of column(cx)) inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
    }
    for (const g of column(2 * XC - cx))
      inn.add('paint_grey', mirror(g), [0.62, 0.66, 0.72], STEEL);
    // Inclined beam: from the top of the column to the ridge, the top of the beam just supports the bottom of the purlin
    const rafterW = -(PURLIN_UNDER + 0.2),
      [ya, za] = roofAt(0.35, rafterW),
      [yb, zb] = roofAt(SLOPE, rafterW),
      len = Math.hypot(yb - ya, zb - za);
    for (const g of hSection(len, 0.4, 0.18, {
      p: [cx, (ya + yb) / 2, (za + zb) / 2],
      r: [0, Math.PI / 2, PITCH],
    })) {
      both(inn, 'paint_grey', g, [0.62, 0.66, 0.72], STEEL);
    }
    // Auxiliary board: attached to the bottom of the inclined beam, deep at the end of the column and tapering inward.
    const under = (z: number) => {
        const v = (Z1 - z + Math.sin(PITCH) * rafterW) / Math.cos(PITCH);
        return roofAt(v, rafterW)[0] - 0.2 / Math.cos(PITCH);
      },
      zc = Z1 - 0.32,
      yc = under(zc),
      reach = 1.0;
    both(
      inn,
      'paint_grey',
      pose(
        slab(
          [
            [0, yc - 0.55],
            [reach, under(zc - reach)],
            [0, yc],
          ],
          0.012,
          0.002,
        ),
        { p: [cx, 0, zc], r: [0, Math.PI / 2, 0] },
      ),
      [0.62, 0.66, 0.72],
      STEEL,
    );
  }
  // The wind-resistant columns on the gable walls at both ends (the two on the east end are the door frames of the sliding doors)
  for (const [x, zs] of [
    [X1 - 0.2, [DOOR_E.z0 - 0.24, DOOR_E.z1 + 0.24]],
    [X0 + 0.2, [-24.2, -14.8]],
  ] as const) {
    for (const z of zs) {
      const h = roofY(z) - PURLIN_UNDER - 0.3;
      for (const g of hSection(h, 0.26, 0.14, { p: [x, h / 2, z], r: [0, 0, Math.PI / 2] })) {
        inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
      }
      stage.col(x - 0.14, 0, z - 0.08, x + 0.14, h, z + 0.08, 'metal');
    }
  }
  // Collision of columns (the part of the long wall that protrudes inward)
  for (const x of FRAMES) {
    const cx = x === X0 ? X0 + 0.2 : x === X1 ? X1 - 0.2 : x;
    if (!inDoor(cx)) stage.col(cx - 0.1, 0, Z1 - 0.52, cx + 0.1, colH, Z1 - 0.12, 'metal');
    stage.col(cx - 0.1, 0, Z0 + 0.12, cx + 0.1, colH, Z0 + 0.52, 'metal');
  }
  // The door frame columns on both sides of the north door opening, and the door beam on the door opening (spanning two steel frames, supporting the inclined beam in the middle)
  const jambH = DOOR_N.h + 0.9;
  for (const x of [DOOR_N.x0 - 0.22, DOOR_N.x1 + 0.22]) {
    for (const g of hSection(jambH, 0.24, 0.14, {
      p: [x, jambH / 2, Z1 - 0.26],
      r: [0, 0, Math.PI / 2],
    })) {
      inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
    }
    stage.col(x - 0.12, 0, Z1 - 0.34, x + 0.12, jambH, Z1 - 0.18, 'metal');
  }
  const [hx0, hx1] = [FRAMES[1]!, FRAMES[3]!];
  for (const g of hSection(hx1 - hx0, 0.5, 0.2, {
    p: [(hx0 + hx1) / 2, jambH + 0.33, Z1 - 0.32],
  })) {
    inn.add('paint_grey', g, [0.62, 0.66, 0.72], STEEL);
  }
  // Purlins: Section 200 × 70, base under roof PURLIN_UNDER
  for (const v of PURLINS) {
    const [y, z] = roofAt(v, -(PURLIN_UNDER - 0.1));
    both(
      inn,
      'steel_galv',
      pose(box(X1 - X0 - 0.1, 0.2, 0.07, Infinity), { p: [XC, y, z], r: [PITCH, 0, 0] }),
      WHITE,
      { ground: 0, streaks: 0.2 },
    );
  }
  // Roof: The lighting panels are hollowed out, and all blocks use the same corrugated starting point.
  const u0 = X0 - 0.25,
    u1 = X1 + 0.25,
    v0 = -0.3,
    rows = (a: number, b: number) => [a, ...[4.4].filter((r) => r > a + 0.3 && r < b - 0.3), b],
    cuts = [u0, ...ROOFLIGHTS.flatMap((r) => [r.u0, r.u1]), u1];
  for (let i = 0; i < cuts.length - 1; i += 1) {
    const a = cuts[i]!,
      b = cuts[i + 1]!,
      light = ROOFLIGHTS.find((r) => r.u0 === a);
    const vs: [number, number][] = light
      ? [
          [v0, light.v0],
          [light.v1, SLOPE],
        ]
      : [[v0, SLOPE]];
    for (const [va, vb] of vs) {
      both(
        out,
        'paint_white',
        onRoof(sheet(ROOF_WAVE, a, b, rows(va, vb), false, 0.002, u0)).translate(0, 0, 0),
        [0.72, 0.76, 0.8],
        {
          ...OUT_WEAR,
          ground: 0,
          streaks: 0.6,
        },
      );
      both(
        inn,
        'paint_white',
        onRoof(
          // The lining board is only laid on the inside of the wall (the outside is under the eaves) and reaches the top of the wall.
          pose(box(Math.min(b, X1) - Math.max(a, X0), vb - Math.max(va, 0.04), 0.004, 3), {
            p: [
              (Math.min(b, X1) + Math.max(a, X0)) / 2,
              (Math.max(va, 0.04) + vb) / 2,
              -ROOF_WAVE.depth - 0.012,
            ],
          }),
        ),
        LINER,
        IN_WEAR,
      );
    }
  }
  // Lighting board: The milky white board is slightly lower than the crest, and the edges are closed around it.
  for (const r of ROOFLIGHTS) {
    const du = r.u1 - r.u0,
      dv = r.v1 - r.v0,
      um = (r.u0 + r.u1) / 2,
      vm = (r.v0 + r.v1) / 2;
    both(
      out,
      'glass',
      onRoof(pose(box(du, dv, 0.008, Infinity), { p: [um, vm, -0.02] })),
      [1.15, 1.15, 1.1],
      {
        ground: 0,
        streaks: 0.6,
        blotch: 0.4,
        blotchColor: [0.6, 0.6, 0.5],
      },
    );
    for (const [w, h, x, y] of [
      [du + 0.08, 0.04, um, r.v0],
      [du + 0.08, 0.04, um, r.v1],
      [0.04, dv, r.u0, vm],
      [0.04, dv, r.u1, vm],
    ] as const) {
      both(
        out,
        'steel_galv',
        onRoof(pose(box(w, h, 0.05, Infinity), { p: [x, y, 0.005] })),
        WHITE,
        {
          ground: 0,
          streaks: 0.4,
        },
      );
    }
  }
  // Ridge cover (half on each slope), gutters, downspouts
  both(
    out,
    'paint_white',
    onRoof(pose(box(u1 - u0, 0.32, 0.008, Infinity), { p: [XC, SLOPE - 0.12, 0.04] })),
    [0.6, 0.64, 0.68],
    {
      ground: 0,
      streaks: 0.5,
    },
  );
  const gutter = (geo: BufferGeometry) =>
    both(out, 'steel_galv', geo, [0.85, 0.85, 0.85], { ground: 0, streaks: 0.6, blotch: 0.4 });
  // Box gutter: front plate, bottom plate, back plate (the back plate is attached to the wall), under the eaves
  gutter(pose(box(X1 - X0 + 0.5, 0.12, 0.025, Infinity), { p: [XC, EAVE - 0.2, Z1 + 0.34] }));
  gutter(pose(box(X1 - X0 + 0.5, 0.02, 0.26, Infinity), { p: [XC, EAVE - 0.27, Z1 + 0.22] }));
  gutter(pose(box(X1 - X0 + 0.5, 0.12, 0.02, Infinity), { p: [XC, EAVE - 0.2, Z1 + 0.1] }));
  // Downspout: 0.6 m away from the wall end, a pipe clamp on the wall, and an outlet elbow at the bottom
  for (const x of [X0 + 0.6, X1 - 0.6]) {
    const pipe = EAVE - 0.6;
    gutter(pose(cyl(0.045, 0.045, pipe, 8, false, 1), { p: [x, pipe / 2 + 0.25, Z1 + 0.1] }));
    gutter(rod([x, EAVE - 0.26, Z1 + 0.2], [x, EAVE - 0.36, Z1 + 0.1], 0.045, 8));
    gutter(rod([x, 0.26, Z1 + 0.1], [x, 0.09, Z1 + 0.36], 0.045, 8));
    gutter(pose(box(0.12, 0.04, 0.1, 1), { p: [x, 3.2, Z1 + 0.06] }));
  }
  // Roof collision: 6 steps along the slope (not entering the navigation mesh)
  const steps = 6;
  for (let k = 0; k < steps; k += 1) {
    const za = Z1 + 0.3 - ((HALF + 0.3) * k) / steps,
      zb = Z1 + 0.3 - ((HALF + 0.3) * (k + 1)) / steps,
      top = roofY(Math.max(zb, ZR)) + 0.03;
    for (const [p, q] of [
      [za, zb],
      [2 * ZR - za, 2 * ZR - zb],
    ] as [number, number][]) {
      stage.col(u0, top - 0.3, p, u1, top, q, 'metal', { noNav: true });
    }
  }
  // The place where rainwater leaks: the center of the lighting panel (symmetry on the south slope), the width is along x, and the depth is the length projected to z
  return ROOFLIGHTS.flatMap((r) => {
    const [y, z] = roofAt((r.v0 + r.v1) / 2, 0),
      x = (r.u0 + r.u1) / 2,
      d = (r.v1 - r.v0) * Math.cos(PITCH);
    return [
      { x, y, z, w: r.u1 - r.u0, d },
      { x: 2 * XC - x, y, z: 2 * ZR - z, w: r.u1 - r.u0, d },
    ];
  });
};

/** The rolling shutter door on the north wall (rolled in the roller on the top of the door, the door opening is fully open), the sliding door on the east wall (the door leaf stops outside the wall south of the door opening), the torn wall panels, and the small door on the west gable wall. */
const doors = (out: PropBuilder, inn: PropBuilder, stage: Stage) => {
  const { x0, x1, h } = DOOR_N,
    w = x1 - x0,
    xm = (x0 + x1) / 2,
    dark = { ground: 0.2, streaks: 0.5, blotch: 0.4, blotchColor: [0.4, 0.3, 0.22] as RGB };
  // Roller cover: a square box on the inside of the door top; guide rails on both sides (C-shaped groove); the bottom beam of the roller shutter is exposed on the top of the door opening
  inn.add(
    'paint_grey',
    pose(bevelBox(w + 0.5, 0.62, 0.62, 0.02), { p: [xm, h + 0.33, Z1 - 0.36] }),
    [0.7, 0.72, 0.74],
    dark,
  );
  for (const x of [x0 - 0.06, x1 + 0.06]) {
    inn.add(
      'steel_dark',
      pose(box(0.12, h + 0.02, 0.14, 1), { p: [x, h / 2, Z1 - 0.12] }),
      WHITE,
      dark,
    );
    // Anti-collision corner protection by the door: yellow and black twill
    out.add(
      'hazard_stripes',
      pose(bevelBox(0.16, 1.2, 0.16, 0.02), { p: [x + (x < xm ? -0.12 : 0.12), 0.6, Z1 + 0.05] }),
      WHITE,
      {
        ground: 0.3,
        groundH: 0.4,
        streaks: 0.4,
      },
    );
  }
  inn.add(
    'steel_galv',
    pose(box(w, 0.09, 0.07, Infinity), { p: [xm, h - 0.05, Z1 - 0.12] }),
    WHITE,
    dark,
  );
  inn.add(
    'rubber',
    pose(box(w, 0.03, 0.05, Infinity), { p: [xm, h - 0.11, Z1 - 0.12] }),
    [0.4, 0.4, 0.42],
    { ground: 0 },
  );
  // Awning at the door
  out.add(
    'steel_galv',
    pose(box(w + 0.6, 0.04, 0.55, Infinity), { p: [xm, h + 0.25, Z1 + 0.27] }),
    WHITE,
    dark,
  );
  out.label(
    'SHED 2',
    0.55,
    { p: [xm, h + 1.05, Z1 + 0.006] },
    { color: 'black', font: 'stencil', distress: 0.45 },
  );
  stage.col(x0 - 0.3, h, Z1 - 0.68, x1 + 0.3, h + 0.66, Z1 - 0.04, 'metal');
  stage.place('bollard_post', x0 - 0.55, Z1 + 0.75, 0, { seed: 61 });
  stage.place('bollard_post', x1 + 0.55, Z1 + 0.75, 0, { seed: 62 });

  // Sliding door on the east wall: the door leaf is 0.4 m wider than the door opening (the pressure on both sides is 0.2 m when closed), and stops outside the wall south of the door opening;
  // The door leaf is a vertical profiled plate with an angle steel frame around it and a diagonal brace to prevent deformation; the track beam above the door opening extends to the position where the door leaf stops, and there is a guide channel on the ground.
  const { z0, z1, h: eh } = DOOR_E,
    lw = z1 - z0 + 0.4,
    leaf = { z0: z0 - 0.22 - lw, z1: z0 - 0.22, h: eh + 0.3 },
    lx = X1 + 0.13;
  out.add(
    'steel_dark',
    pose(box(0.14, 0.18, z1 + 0.35 - leaf.z0, Infinity), {
      p: [X1 + 0.11, leaf.h + 0.12, (z1 + 0.35 + leaf.z0) / 2],
    }),
    WHITE,
    dark,
  );
  out.add(
    'steel_dark',
    pose(box(0.1, 0.02, z1 + 0.35 - leaf.z0, Infinity), {
      p: [X1 + 0.13, 0.01, (z1 + 0.35 + leaf.z0) / 2],
    }),
    WHITE,
    dark,
  );
  out.add(
    'paint_white',
    // Local x toward −z: u = −z
    pose(sheet(WALL_WAVE, -leaf.z1, -leaf.z0, [0.05, leaf.h]), {
      r: [0, Math.PI / 2, 0],
      p: [lx, 0, 0],
    }),
    [0.66, 0.7, 0.76],
    OUT_WEAR,
  );
  const frame = (a: [number, number, number], b: [number, number, number]) =>
    out.add('steel_dark', rod(a, b, 0.035, 4), WHITE, dark);
  const fx = lx + 0.05;
  frame([fx, 0.05, leaf.z0], [fx, 0.05, leaf.z1]);
  frame([fx, leaf.h, leaf.z0], [fx, leaf.h, leaf.z1]);
  frame([fx, 0.05, leaf.z0], [fx, leaf.h, leaf.z0]);
  frame([fx, 0.05, leaf.z1], [fx, leaf.h, leaf.z1]);
  frame([fx, 0.05, leaf.z0], [fx, leaf.h, leaf.z1]);
  out.add(
    'steel_galv',
    pose(box(0.05, 0.36, 0.05, 1), { p: [fx + 0.05, 1.15, leaf.z1 - 0.25] }),
    WHITE,
    { ground: 0 },
  );
  stage.col(X1 + 0.06, 0, leaf.z0, X1 + 0.22, leaf.h, leaf.z1, 'metal');
  // Door frame and door head of door opening: corner guard, steel plate on door lintel
  for (const z of [z0, z1]) {
    out.add(
      'hazard_stripes',
      pose(bevelBox(0.16, 1.2, 0.16, 0.02), { p: [X1 + 0.05, 0.6, z + (z === z0 ? -0.1 : 0.1)] }),
      WHITE,
      {
        ground: 0.3,
        groundH: 0.4,
      },
    );
  }
  out.add(
    'steel_dark',
    pose(box(0.2, 0.2, z1 - z0 + 0.3, 2), { p: [X1 - 0.08, eh + 0.1, (z0 + z1) / 2] }),
    WHITE,
    dark,
  );
  out.decal('arrow', 1.6, {
    p: [X1 + 1.2, FLOOR + 0.003, (z0 + z1) / 2],
    r: [-Math.PI / 2, 0, Math.PI / 2],
  });

  // Torn wall panels: One piece was turned out from the top edge and drooping outward, and the other piece fell to the ground outside the wall.
  const tu0 = -TORN.z1 + 0.15,
    tu1 = -TORN.z0 - 0.2;
  // Want both sides: what you see through the hole in the shed is the back
  for (const back of [false, true]) {
    out.add(
      'paint_white',
      onWall(
        'e',
        pose(pose(sheet(WALL_WAVE, tu0, tu1, [-0.95, 0], back, 0.003), { r: [-0.55, 0, 0] }), {
          p: [0, TORN.y1, 0],
        }),
      ),
      back ? LINER : CLAD,
      { ...OUT_WEAR, blotch: 0.6 },
    );
  }
  out.add(
    'paint_white',
    pose(sheet(WALL_WAVE, 0, 1.7, [0, 0.9]), {
      r: [-Math.PI / 2 + 0.12, 0.4, 0.06],
      p: [X1 + 0.6, 0.08, -15.2],
    }),
    CLAD,
    { ...OUT_WEAR, ground: 0.5, blotch: 0.6 },
  );

  // Small door on the west gable (locked and cannot be opened): door panel, door frame, push bar, no-passage sign on the door
  const pz = -19.2,
    px = X0 - 0.03;
  out.add(
    'paint_grey',
    pose(bevelBox(0.05, 2.15, 1.0, 0.01), { p: [px, 1.075, pz] }),
    [0.5, 0.56, 0.62],
    OUT_WEAR,
  );
  out.add(
    'steel_dark',
    pose(box(0.03, 2.25, 1.14, 1), { p: [X0 - 0.008, 1.125, pz] }),
    WHITE,
    dark,
  );
  out.add('steel_galv', pose(box(0.04, 0.03, 0.5, 1), { p: [px - 0.05, 1.05, pz] }), WHITE, {
    ground: 0,
  });
  out.decal('no_entry', 0.3, { p: [px - 0.028, 1.65, pz], r: [0, -Math.PI / 2, 0] });
};

/** Posing Berth 4's shed, returning lighting to the level, leaky daylight panels and per-frame updates (turning the ventilator on the ridge). */
export const buildShed = (ctx: GameContext, stage: Stage) => {
  const out = new PropBuilder(ctx, 404),
    inn = new PropBuilder(ctx, 405, { interior: true });
  walls(out, inn, stage);
  const skylights = frameAndRoof(out, inn, stage);
  doors(out, inn, stage);
  mezzanine(inn, stage, 70);
  office(inn, stage);
  const lights = lighting(inn, stage),
    vents = ventilators(ctx, out, stage);
  workshop(inn, stage);
  floorAndMarks(inn, stage, skylights);
  goods(stage);
  const size: [number, number, number] = [X1 - X0, RIDGE, Z1 - Z0];
  stage.staticRoot.add(out.build(size, []), inn.build(size, []));
  return {
    lights,
    skylights,
    update(dt: number): void {
      // The turbine ventilator is rotated slowly by the wind, and the three rotation speeds are slightly different.
      vents.forEach((v, i) => {
        v.rotation.y += dt * (1.1 + i * 0.23);
      });
    },
  };
};

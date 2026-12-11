/**
 * Components on the roadside and site boundaries: concrete isolation piers, barbed wire fences, anti-collision posts, bollards, signs, and gates.
 * Dimensions are to true specifications (New Jersey guardrail sections, ASTM F1083 fence pipe, 6-inch pipe posts, EN 12899 sign board).
 */
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import { matsOf, type PropOpts } from '../runtime';
import {
  PropBuilder,
  attachLod1,
  bevelBox,
  box,
  cached,
  collider,
  cyl,
  lathe,
  lod1Box,
  pose,
  ring,
  rod,
  slab,
  type Collider,
  type P2,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const IN = 0.0254;
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/**
 * New Jersey Guardrail (F-Section): 32 inches high, 24 inches wide at base, 6 inches at top. The section is first 3 inches vertical from the ground,
 * Then press 55° to 13 inches high, then press 84° to top. Extrude 3 m along x; a steel J-shaped connecting plate at each end,
 * There are two lifting rings on the top and a drainage hole in the middle at the bottom.
 */
const jerseyProfile = (): P2[] => {
  const half = 12 * IN,
    lip = 3 * IN,
    knee = 13 * IN,
    top = 32 * IN,
    kneeIn = (knee - lip) / Math.tan((55 * Math.PI) / 180),
    topIn = (top - knee) / Math.tan((84 * Math.PI) / 180),
    zKnee = half - kneeIn,
    zTop = zKnee - topIn;
  return [
    [-half, 0],
    [half, 0],
    [half, lip],
    [zKnee, knee],
    [zTop, top],
    [-zTop, top],
    [-zKnee, knee],
    [-half, lip],
  ];
};

const buildJersey = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 83 + 2),
    L = 3,
    H = 32 * IN,
    half = 12 * IN,
    lip = 3 * IN,
    knee = 13 * IN,
    profile = jerseyProfile(),
    concrete = {
      ground: 0.4,
      groundH: 0.2,
      streaks: 0.5,
      blotch: 0.4,
      blotchColor: [0.62, 0.6, 0.55] as RGB,
      grain: 0.1,
    };
  // Main body: The cross section is in (z, y), extruded along x (slab is extruded along z, and then rotated 90° around y)
  const bodyL = L - 0.02;
  b.add(
    'concrete',
    pose(slab(profile, bodyL, 0.012), { r: [0, Math.PI / 2, 0] }),
    [0.95, 0.94, 0.9],
    concrete,
  );
  // On a 55° inclined surface, the surface at height y (+z side): z and the orientation of the surface
  const slope = (55 * Math.PI) / 180,
    onSlope = (x: number, y: number) => ({
      p: [x, y, half - (y - lip) / Math.tan(slope) + 0.003] as const,
      r: [-(Math.PI / 2 - slope), 0, 0] as const,
    });
  // J-shaped connecting plate: one piece at each end, attached to the end face
  for (const s of [-1, 1]) {
    b.add(
      'steel_rust',
      pose(bevelBox(0.01, H * 0.7, 0.07, 0.003), {
        p: [s * (bodyL / 2 + 0.005), H * 0.42, s * 0.04],
      }),
      WHITE,
      {
        ground: 0.3,
        streaks: 0.5,
        blotch: 0.6,
        blotchColor: [0.6, 0.38, 0.22],
      },
    );
  }
  // Lifting rings: two semicircular steel rings on the top
  for (const x of [-0.8, 0.8]) {
    b.add(
      'steel_rust',
      pose(ring(0.04, 0.009, 10, 4), { p: [x, H, 0], r: [Math.PI / 2, 0, 0] }),
      [0.8, 0.75, 0.7],
      { ground: 0 },
    );
  }
  if (variant % 3 !== 2) {
    b.label(`JB-${310 + variant * 7}`, 0.06, onSlope(0.55, 0.19), {
      color: 'yellow',
      distress: 0.45,
    });
  }
  if (variant % 2 === 0) {
    b.decal('grime_streak', 0.18, onSlope(-0.7, 0.2));
  }
  // Collision: The lower section is as whole as knee height, and the upper section is the average of top width and knee width.
  const upper = (half - (knee - lip) / Math.tan(slope) + 3 * IN) / 2;
  return b.build(
    [L, H, 0.61],
    [
      collider([-L / 2, 0, -half], [L / 2, knee, half], 'concrete'),
      collider([-L / 2, knee, -upper], [L / 2, H, upper], 'concrete'),
    ],
  );
};
/**
 * One bar (3 m) of wire mesh fencing: Galvanized pipe ASTM F1083 - 2-3/8 in. posts, 1-5/8 in. top tube; mesh height 1.8 m,
 * There is a tensioning steel wire at the bottom; a barbed wire bracket inclined outward at 45° on the top of the column, and three barbed wires are pulled to 2.4 m.
 * When posts is 'left', only the left post is erected (shared by the adjacent grid), 'both' means both posts are erected, and 'none' is not erected (the posts at both ends already exist elsewhere).
 */
const buildFence = (ctx: GameContext, variant: number, posts: string) => {
  const b = new PropBuilder(ctx, variant * 89 + 7),
    L = 3,
    meshH = 1.8,
    postR = (2.375 * IN) / 2,
    railR = (1.625 * IN) / 2,
    galv = {
      ground: 0.35,
      groundH: 0.25,
      streaks: 0.35,
      blotch: 0.3,
      blotchColor: [0.6, 0.5, 0.4] as RGB,
    };
  const xs = posts === 'both' ? [-L / 2, L / 2] : posts === 'none' ? [] : [-L / 2];
  for (const x of xs) {
    b.add(
      'steel_galv',
      pose(cyl(postR, postR, meshH + 0.05, 10, false, 2), { p: [x, (meshH + 0.05) / 2, 0] }),
      WHITE,
      galv,
    );
    // Column cap and barbed wire bracket: The bracket is angled 45° from the top of the column outward (−z, outside the fence)
    b.add(
      'steel_galv',
      pose(cyl(postR + 0.006, postR + 0.006, 0.05, 10, false, 1), { p: [x, meshH + 0.06, 0] }),
      WHITE,
      galv,
    );
    const arm = 0.6;
    b.add(
      'steel_galv',
      rod(
        [x, meshH + 0.08, 0],
        [x, meshH + 0.08 + arm * Math.SQRT1_2, -arm * Math.SQRT1_2],
        0.016,
        6,
      ),
      WHITE,
      galv,
    );
    // Tension straps: three hoops on the poles at the edge of the net
    for (const y of [0.3, 0.9, 1.5]) {
      b.add(
        'steel_galv',
        pose(ring(postR + 0.004, 0.005, 10, 3), { p: [x, y, 0] }),
        [0.9, 0.9, 0.9],
        { ground: 0 },
      );
    }
  }
  // Top tube and bottom wire
  b.add('steel_galv', rod([-L / 2, meshH, 0], [L / 2, meshH, 0], railR, 8), WHITE, galv);
  b.add('steel_galv', rod([-L / 2, 0.05, 0], [L / 2, 0.05, 0], 0.003, 4), [0.8, 0.8, 0.8], {
    ground: 0,
  });
  // Mesh: wire mesh material (double-sided, hollow), one circle smaller than the frame
  b.add(
    'chainlink',
    pose(box(L - 0.02, meshH - 0.06, 0.002, 3), { p: [0, meshH / 2 + 0.02, 0.008] }),
    [1, 1, 1],
    { ground: 0.25, groundH: 0.3 },
  );
  // Barbed wire: three lines, running along the bracket, each with a little droop; the barbed wire is represented by a series of small short rods
  for (let k = 1; k <= 3; k += 1) {
    const t = k / 3,
      y = meshH + 0.08 + 0.6 * Math.SQRT1_2 * t,
      z = -0.6 * Math.SQRT1_2 * t,
      sag = 0.015;
    const pts: [number, number, number][] = [];
    for (let i = 0; i <= 6; i += 1) {
      const u = i / 6;
      pts.push([-L / 2 + u * L, y - sag * Math.sin(u * Math.PI), z]);
    }
    for (let i = 0; i < pts.length - 1; i += 1) {
      b.add('steel_bare', rod(pts[i]!, pts[i + 1]!, 0.0045, 4), [0.7, 0.7, 0.7], { ground: 0 });
    }
    for (let i = 0; i < 12; i += 1) {
      const x = -L / 2 + (i + 0.5) * (L / 12);
      b.add(
        'steel_bare',
        pose(box(0.004, 0.03, 0.004, 1), {
          p: [x, y - sag * Math.sin(((x + L / 2) / L) * Math.PI), z],
          r: [0.8, 0, 0.8],
        }),
        [0.7, 0.7, 0.7],
        {
          ground: 0,
        },
      );
    }
  }
  if (variant % 4 === 1) {
    b.decal('no_entry', 0.3, { p: [0.4, 1.3, 0.012] });
  }
  return b.build([L, 2.4, 0.08], [collider([-L / 2, 0, -0.05], [L / 2, 2.4, 0.05], 'metal')]);
};

/**
 * Anti-collision column: 6-inch steel pipe (outer diameter 168 mm) filled with concrete, 1 m above the ground, with a hemisphere on top; yellow paint, two 3-inch-wide black reflective strips.
 * A circle of concrete feet around the base.
 */
const buildBollardPost = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 97 + 1),
    r = 0.084,
    H = 1,
    wear = {
      ground: 0.45,
      groundH: 0.25,
      streaks: 0.5,
      blotch: 0.45,
      blotchColor: [0.4, 0.33, 0.25] as RGB,
    };
  const bands = [
      [0.6, 0.6 + 3 * IN],
      [0.82, 0.82 + 3 * IN],
    ],
    edges = [0.04, bands[0]![0]!, bands[0]![1]!, bands[1]![0]!, bands[1]![1]!, H - r];
  for (let i = 0; i < edges.length - 1; i += 1) {
    const y0 = edges[i]!,
      y1 = edges[i + 1]!,
      dark = i % 2 === 1;
    b.add(
      dark ? 'steel_dark' : 'paint_yellow',
      pose(cyl(r, r, y1 - y0, 18, true, 1), { p: [0, (y0 + y1) / 2, 0] }),
      WHITE,
      wear,
    );
  }
  const dome: P2[] = [];
  for (let k = 0; k <= 6; k += 1) {
    const a = (k / 6) * (Math.PI / 2);
    dome.push([Math.cos(a) * r, H - r + Math.sin(a) * r * 0.8]);
  }
  b.add('paint_yellow', lathe(dome, 18), WHITE, wear);
  b.add(
    'concrete',
    lathe(
      [
        [r + 0.12, 0],
        [r + 0.11, 0.025],
        [r + 0.02, 0.045],
        [r, 0.046],
      ],
      18,
    ),
    [0.9, 0.88, 0.84],
    { ground: 0.3, groundH: 0.05 },
  );
  return b.build([0.17, H, 0.17], [collider([-r, 0, -r], [r, H, r], 'metal')]);
};

/**
 * Bottling pile (T-head pile, 30-ton level): There are four anchor bolts at the four corners of the square base plate. The pile body is a slightly tapered cylinder with a horizontal T-head on top.
 * The two ends are tilted up a little to block the cable. Made of cast steel, painted black, and the top of the T-top is polished to reveal the steel color.
 */
/** The place where the cable is put on the bollard: the height and radius of the section below the T head of the pile body (the 0.12...0.36 section of the lathe profile below, slightly tapered upward). */
export const BOLLARD_ROPE = { y: 0.3, r: 0.19 };

const buildMooringBollard = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 101 + 3),
    paint = {
      ground: 0.35,
      groundH: 0.15,
      streaks: 0.4,
      blotch: 0.55,
      blotchColor: [0.45, 0.3, 0.2] as RGB,
    };
  b.add('steel_dark', pose(bevelBox(0.62, 0.05, 0.62, 0.012), { p: [0, 0.025, 0] }), WHITE, paint);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add(
        'steel_bare',
        pose(cyl(0.022, 0.024, 0.03, 6, false, 1), { p: [sx * 0.25, 0.065, sz * 0.25] }),
        [0.75, 0.72, 0.68],
        { ground: 0 },
      );
    }
  }
  // Pile body: flared at the bottom, slightly narrowed upward, and sealed at the top (the outline goes from bottom to top, and finally reaches the axis, facing outward)
  b.add(
    'steel_dark',
    lathe(
      [
        [0.27, 0.05],
        [0.23, 0.065],
        [0.205, 0.12],
        [0.185, 0.36],
        [0.195, 0.41],
        [0.0, 0.42],
      ],
      22,
    ),
    WHITE,
    paint,
  );
  // T head: A horizontal thick cast steel cylinder is pressed on the top of the pile, and the two ends are turned into bell mouths to block the cable (the rotation profile is around the x-axis)
  const horn: P2[] = [
    [0.0, -0.3],
    [0.135, -0.3],
    [0.14, -0.28],
    [0.115, -0.24],
    [0.11, -0.14],
    [0.11, 0.14],
    [0.115, 0.24],
    [0.14, 0.28],
    [0.135, 0.3],
    [0.0, 0.3],
  ];
  b.add(
    'steel_dark',
    pose(lathe(horn, 20), { p: [0, 0.5, 0], r: [0, 0, -Math.PI / 2] }),
    WHITE,
    paint,
  );
  // A circle in the middle of the horizontal column polished by the cable
  b.add(
    'steel_worn',
    pose(cyl(0.112, 0.112, 0.26, 20, true, 1), { p: [0, 0.5, 0], r: [0, 0, Math.PI / 2] }),
    [0.9, 0.9, 0.9],
    { ground: 0 },
  );
  b.label(
    `B${12 + variant}`,
    0.07,
    { p: [0, 0.24, 0.198] },
    { color: 'white', distress: 0.5 },
    0.198,
  );
  return b.build([0.7, 0.6, 0.7], [collider([-0.31, 0, -0.31], [0.31, 0.64, 0.31], 'metal')]);
};

/** Additional text below the sign (according to the main sign). */
const SUPPLEMENT: Record<string, string> = {
  no_entry: 'AUTHORISED VEHICLES ONLY',
  hazard_voltage: 'HIGH VOLTAGE · KEEP OUT',
  hazard_general: 'PORT SECURITY AREA',
  berth4: 'BERTH 4 · QUAY ROAD',
};

/**
 * Sign pole: 50 mm square tube column (punched in one row on all sides), 600 × 600 aluminum sign board, with an additional text plate below.
 * The board is fixed to the column with two hoops, and the folded edges and hoops of the aluminum plate can be seen on the back.
 */
const buildSignPost = (ctx: GameContext, sign: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 103 + sign.length),
    post = 0.05,
    galv = {
      ground: 0.4,
      groundH: 0.3,
      streaks: 0.4,
      blotch: 0.35,
      blotchColor: [0.6, 0.48, 0.36] as RGB,
    };
  b.add('steel_galv', pose(box(post, 2.4, post, 0.3), { p: [0, 1.2, -0.031] }), WHITE, galv);
  // Punching: a row of small square holes on the front (small dark squares are attached to the cylinder)
  for (let k = 0; k < 40; k += 1) {
    b.add(
      'steel_dark',
      pose(box(0.012, 0.012, 0.002, 1), { p: [0, 0.2 + k * 0.05, -0.031 + post / 2 + 0.001] }),
      [0.4, 0.4, 0.4],
      { ground: 0 },
    );
  }
  b.add(
    'steel_galv',
    pose(bevelBox(post + 0.004, 0.02, post + 0.004, 0.004), { p: [0, 2.41, -0.031] }),
    WHITE,
    galv,
  );
  // Sign board: aluminum plate (logo on the front, aluminum color on the back), fold the edge of the board in one circle
  const panel = 0.6,
    py = 1.95;
  b.add('aluminium', pose(bevelBox(panel, panel, 0.012, 0.004), { p: [0, py, 0] }), WHITE, {
    ground: 0,
    streaks: 0.3,
  });
  b.decal(sign, panel * 0.96, { p: [0, py, 0.007] });
  // additional cards
  const text = SUPPLEMENT[sign] ?? 'PORT SECURITY AREA';
  b.add(
    'paint_white',
    pose(bevelBox(panel, 0.18, 0.01, 0.003), { p: [0, py - panel / 2 - 0.13, 0] }),
    WHITE,
    { ground: 0, streaks: 0.4 },
  );
  b.label(
    text,
    0.05,
    { p: [0, py - panel / 2 - 0.13, 0.006] },
    { color: 'black', font: 'sans', distress: 0.1 },
  );
  // Hoop: Two U-shaped hoops on the back go around the column
  for (const y of [py + 0.2, py - 0.2, py - panel / 2 - 0.13]) {
    b.add(
      'steel_bare',
      pose(box(post + 0.016, 0.03, 0.006, 1), { p: [0, y, -0.031 - post / 2 - 0.004] }),
      [0.85, 0.85, 0.85],
      { ground: 0 },
    );
  }
  return b.build(
    [0.6, 2.4, 0.08],
    [
      collider([-0.025, 0, -0.056], [0.025, 2.4, -0.006], 'metal'),
      collider(
        [-panel / 2, py - panel / 2 - 0.22, -0.006],
        [panel / 2, py + panel / 2, 0.006],
        'metal',
      ),
    ],
  );
};

/**
 * Barrier gate: a chassis at one end (0.36 × 1.0 × 0.32, steel plate, yellow paint, front access door), the rotating shaft is 0.95 m high;
 * 4.6 m long aluminum alloy gate pole, red and white (each section is 0.5 m), with a red indicator light every 1.5 m; a fork bracket at the other end receives the gate pole.
 * open 0..1: The gate rod moves from horizontal to vertical.
 */
const buildGateArm = (ctx: GameContext, open: number, variant: number) => {
  const b = new PropBuilder(ctx, variant * 107 + 5),
    x0 = -2.5,
    cab = { w: 0.3, h: 1.1, d: 0.3 },
    pivotY = 0.86,
    boomL = 4.35,
    a = (open * Math.PI) / 2,
    paint = {
      ground: 0.4,
      groundH: 0.25,
      streaks: 0.45,
      blotch: 0.35,
      blotchColor: [0.5, 0.4, 0.3] as RGB,
    };
  const cx = x0 + 0.08 + cab.w / 2;
  // Footing: a concrete pier larger than the chassis
  b.add(
    'concrete',
    pose(bevelBox(0.62, 0.08, 0.5, 0.01), { p: [cx, 0.04, 0] }),
    [0.9, 0.88, 0.84],
    { ground: 0.2 },
  );
  // Chassis: The top cover is slightly larger, there is an access door (vertical handle) on the upper half of the front, and STOP is sprayed on the top of the door.
  b.add(
    'paint_yellow',
    pose(bevelBox(cab.w, cab.h, cab.d, 0.012), { p: [cx, 0.08 + cab.h / 2, 0] }),
    WHITE,
    paint,
  );
  b.add(
    'paint_yellow',
    pose(bevelBox(cab.w + 0.03, 0.025, cab.d + 0.03, 0.008), { p: [cx, 0.08 + cab.h + 0.0125, 0] }),
    [0.9, 0.9, 0.9],
    paint,
  );
  b.add(
    'steel_dark',
    pose(box(0.22, 0.42, 0.004, 1), { p: [cx, 0.62, cab.d / 2 + 0.002] }),
    [0.85, 0.85, 0.85],
    { ground: 0 },
  );
  b.add(
    'steel_bare',
    pose(box(0.014, 0.08, 0.012, 1), { p: [cx - 0.08, 0.62, cab.d / 2 + 0.01] }),
    WHITE,
    { ground: 0 },
  );
  b.label('STOP', 0.07, { p: [cx, 0.95, cab.d / 2 + 0.002] }, { color: 'red', distress: 0.25 });
  // Shaft cover (chassis +x side)
  const hubX = cx + cab.w / 2 + 0.03;
  b.add(
    'steel_dark',
    pose(cyl(0.085, 0.085, 0.12, 16, false, 1), { p: [hubX, pivotY, 0], r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
  // Gate pole: extends from the axis of rotation (cos a, sin a), red and white segments; the indicator light is along the "top" of the gate pole (perpendicular to the gate pole)
  const dir = [Math.cos(a), Math.sin(a)] as const,
    up = [-Math.sin(a), Math.cos(a)] as const,
    start = [hubX, pivotY] as const,
    seg = 0.45,
    n = Math.ceil(boomL / seg),
    at = (t: number, lift = 0): [number, number, number] => [
      start[0] + dir[0] * t + up[0] * lift,
      start[1] + dir[1] * t + up[1] * lift,
      0,
    ];
  for (let i = 0; i < n; i += 1) {
    const t0 = i * seg,
      t1 = Math.min(boomL, (i + 1) * seg);
    b.add(i % 2 === 0 ? 'paint_red' : 'paint_white', rod(at(t0), at(t1), 0.04, 8), WHITE, {
      ground: 0,
      streaks: 0.3,
      blotch: 0.2,
    });
  }
  for (const t of [1.2, 2.4, 3.6]) {
    b.glow(rod(at(t, 0.04), at(t, 0.065), 0.016, 8), 0xff3020, 4);
  }
  // Bracket: square tube column, U-shaped bracket on top
  // Bracket: round tube column, with a V-shaped bracket on top (two inclined plates), and the bottom of the bracket just touches the bottom of the gate rod
  const restX = start[0] + boomL - 0.25,
    cradle = pivotY - 0.04;
  b.add(
    'paint_yellow',
    pose(cyl(0.04, 0.04, cradle - 0.05, 12, false, 1), {
      p: [restX, 0.05 + (cradle - 0.05) / 2, 0],
    }),
    WHITE,
    paint,
  );
  for (const s of [-1, 1]) {
    b.add(
      'paint_yellow',
      pose(box(0.05, 0.012, 0.11, 1), {
        p: [restX, cradle + 0.035, s * 0.045],
        r: [s * 0.7, 0, 0],
      }),
      WHITE,
      paint,
    );
  }
  b.add(
    'concrete',
    pose(bevelBox(0.36, 0.05, 0.28, 0.006), { p: [restX, 0.025, 0] }),
    [0.9, 0.88, 0.84],
    { ground: 0.2 },
  );
  const cols: Collider[] = [
    collider(
      [cx - cab.w / 2, 0, -cab.d / 2],
      [cx + cab.w / 2, 0.08 + cab.h + 0.025, cab.d / 2],
      'metal',
    ),
    collider([restX - 0.04, 0, -0.06], [restX + 0.04, cradle + 0.07, 0.06], 'metal'),
  ];
  if (open < 0.5) {
    cols.push(
      collider(
        [start[0], pivotY - 0.045, -0.045],
        [start[0] + boomL, pivotY + 0.045, 0.045],
        'metal',
      ),
    );
  }
  return b.build([5, 1.1, 0.3], cols);
};
registerPropPhysics('jersey_barrier', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  const group = cached(`jersey|${v}`, () => buildJersey(ctx, v));
  return attachLod1(
    group,
    matsOf(ctx).get('concrete', { vertexColors: true }),
    lod1Box(3.05, 0.813, 0.46, 0, 0.82, 0.94),
  );
});
registerPropPhysics('fence_panel', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4),
    posts = opts.posts === 'both' || opts.posts === 'none' ? opts.posts : 'left';
  return cached(`fence|${v}|${posts}`, () => buildFence(ctx, v, posts));
});
registerPropPhysics('bollard_post', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`bollard|${v}`, () => buildBollardPost(ctx, v));
});
registerPropPhysics('bollard_mooring', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  return cached(`mooring|${v}`, () => buildMooringBollard(ctx, v));
});
registerPropPhysics('sign_post', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    sign = opts.sign ?? 'no_entry';
  return cached(`sign|${sign}|${v}`, () => buildSignPost(ctx, sign, v));
});
registerPropPhysics('gate_arm', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    open = Math.max(0, Math.min(1, opts.open ?? 0));
  return cached(`gate|${open}|${v}`, () => buildGateArm(ctx, open, v));
});

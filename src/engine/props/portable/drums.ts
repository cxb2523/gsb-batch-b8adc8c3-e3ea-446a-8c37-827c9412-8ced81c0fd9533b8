/**
 * Drums and tanks: 200 liter steel drums, 20 liter oil drums, gas bottle racks, tonnage barrels (IBC).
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
  smooth,
  type P2,
  type RGB,
} from '../kit';

/** The color of the steel barrel → the paint in the material library. */
const DRUM_PAINT: Record<string, string> = {
  blue: 'paint_blue',
  red: 'paint_red',
  green: 'paint_green',
  yellow: 'paint_yellow',
  orange: 'paint_orange',
  white: 'paint_white',
  grey: 'paint_grey',
  black: 'steel_dark',
};

const WHITE: RGB = [1, 1, 1];
const RUST: RGB = [0.52, 0.3, 0.17];

/**
 * 200 liter closed-top steel drum (ISO 15750 profile): outer diameter 585 mm, height 880 mm.
 * There are two rolled edges on the upper and lower sides (thick edges at the bottom of the barrel, the top of the barrel and the barrel body rolled together), two rolling hoops on the barrel body (reinforcement rings that bulge outward), and several shallow ribs between each section;
 * The top of the barrel is a little lower than the crimp, and the two screws (2-inch and 3/4-inch) are on the same diameter.
 */
const R = 0.2925;
const H = 0.88;

/** The rotation profile of the barrel: outward from the center of the bottom of the barrel, upward along the outer wall, to the top of the barrel. */
const drumProfile = (): P2[] => {
  const p: P2[] = [
    [0.0, 0.004],
    [R - 0.022, 0.004],
    [R - 0.006, 0.0],
    [R + 0.002, 0.006],
    [R + 0.004, 0.018],
    [R + 0.001, 0.028],
    [R - 0.004, 0.034],
  ];
  // Barrel body: two rolling hoops at 1/3 and 2/3 height, with a shallow compression rib between the hoops
  const hoops = [H / 3, (2 * H) / 3],
    ribs = [0.17, 0.5, 0.79],
    events = [
      ...hoops.map((y) => ({ y, w: 0.034, d: 0.009 })),
      ...ribs.map((y) => ({ y, w: 0.014, d: 0.0022 })),
    ].sort((a, b) => a.y - b.y);
  for (const e of events) {
    p.push([R - 0.004, e.y - e.w / 2 - 0.004]);
    p.push([R - 0.004 + e.d * 0.6, e.y - e.w / 4]);
    p.push([R - 0.004 + e.d, e.y]);
    p.push([R - 0.004 + e.d * 0.6, e.y + e.w / 4]);
    p.push([R - 0.004, e.y + e.w / 2 + 0.004]);
  }
  p.push(
    [R - 0.004, H - 0.034],
    [R + 0.001, H - 0.028],
    [R + 0.004, H - 0.018],
    [R + 0.002, H - 0.006],
    [R - 0.006, H],
    [R - 0.014, H - 0.006],
    [R - 0.02, H - 0.016],
    // Top of barrel: 16 mm lower than rolled edge, slightly bulging in the middle
    [R - 0.03, H - 0.016],
    [0.1, H - 0.014],
    [0.0, H - 0.012],
  );
  return p;
};

/** Make some dimples on the barrel body: take a few Gaussian dimples according to the angle and height, and press them inward. */
const dent = (geo: ReturnType<typeof lathe>, seed: number) => {
  const pos = geo.getAttribute('position');
  if (!pos) {
    return geo;
  }
  const r = (k: number) => {
    const s = Math.sin(seed * 12.9898 + k * 78.233) * 43_758.5453;
    return s - Math.floor(s);
  };
  const dents = [0, 1, 2].map((k) => ({
    a: r(k) * Math.PI * 2,
    y: 0.09 + r(k + 3) * 0.6,
    depth: 0.003 + r(k + 6) * 0.008,
    size: 0.06 + r(k + 9) * 0.05,
  }));
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i),
      y = pos.getY(i),
      z = pos.getZ(i),
      rad = Math.hypot(x, z);
    // Only press the outer wall of the barrel (the curling edge and the top of the barrel will not move)
    if (rad < R - 0.01 || y < 0.04 || y > H - 0.04) {
      continue;
    }
    const a = Math.atan2(z, x);
    let push = 0;
    for (const d of dents) {
      const da = Math.atan2(Math.sin(a - d.a), Math.cos(a - d.a)) * R,
        dy = y - d.y;
      push += d.depth * Math.exp(-(da * da + dy * dy) / (d.size * d.size));
    }
    const k = (rad - push) / rad;
    pos.setXYZ(i, x * k, y, z * k);
  }
  // The vertices on both sides of the joint of the rotary body are stored separately, and the normals are merged according to the position to avoid leaving a vertical bright line on the barrel.
  return smooth(geo);
};

const buildDrum = (ctx: GameContext, color: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 31 + color.length),
    paint = DRUM_PAINT[color] ?? 'paint_blue';
  b.add(paint, dent(lathe(drumProfile(), 28), variant + 1), WHITE, {
    ground: 0.45,
    groundH: 0.18,
    streaks: 0.55,
    blotch: 0.45,
    blotchColor: RUST,
    grain: 0.07,
  });
  // Two screw ports: flange (steel) and screw plug (hexagonal), on the same diameter on the top of the barrel
  const top = H - 0.014;
  for (const [r, at] of [
    [0.034, 0.205],
    [0.02, -0.215],
  ] as const) {
    b.add(
      'steel_worn',
      pose(cyl(r + 0.008, r + 0.01, 0.008, 18), { p: [at, top + 0.003, 0] }),
      WHITE,
      {
        ground: 0,
      },
    );
    b.add('steel_dark', pose(cyl(r, r, 0.012, 6), { p: [at, top + 0.012, 0] }), WHITE, {
      ground: 0,
    });
  }
  // Spray painting: product name and dangerous goods number (real UN number; non-dangerous goods write NON-HAZ), the words are attached to the barrel body; light-colored barrels use black characters
  const face = (deg: number, y: number) => {
    const a = (deg * Math.PI) / 180,
      rr = R - 0.001;
    return { p: [Math.sin(a) * rr, y, Math.cos(a) * rr] as const, r: [0, a, 0] as const };
  };
  const CARGO: [string, string][] = [
    ['LUBE OIL', 'NON-HAZ'],
    ['SOLVENT', 'UN 1993'],
    ['HYDRAULIC FLUID', 'NON-HAZ'],
    ['WASTE OIL', 'UN 3082'],
  ];
  const [word, un] = CARGO[variant % CARGO.length]!,
    ink = color === 'yellow' || color === 'white' || color === 'orange' ? 'black' : 'white';
  b.label(word, 0.05, face(-6, H * 0.56), { color: ink, distress: 0.35 }, R - 0.001);
  b.label(un, 0.034, face(-6, H * 0.47), { color: ink, distress: 0.35 }, R - 0.001);
  if (un === 'UN 1993') {
    b.decal('hazard_flammable', 0.12, face(38, H * 0.52), R - 0.001);
  } else {
    b.decal('rust_run', 0.18, face(52, H * 0.46), R - 0.001);
  }
  return b.build([0.6, H, 0.6], [collider([-0.29, 0, -0.29], [0.29, H, 0.29], 'metal')]);
};

registerPropPhysics('barrel', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 4,
    color = opts.color ?? ['blue', 'red', 'green', 'blue'][variant]!;
  return cached(`barrel|${color}|${variant}`, () => buildDrum(ctx, color, variant));
});

/**
 * 20 liter oil drum (NATO style): width 345, height 470, thickness 165 mm. Two stamped shells are welded to form a convex edge in the middle, and a large X-shaped reinforcement is pressed on each side;
 * There are three side-by-side handles on the top, and a fuel port with a buckle on the front corner.
 */
const buildJerryCan = (ctx: GameContext, color: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 41 + 9),
    paint = DRUM_PAINT[color] ?? 'paint_green',
    W = 0.345,
    Hb = 0.41,
    T = 0.165,
    wear = {
      ground: 0.3,
      groundH: 0.08,
      blotch: 0.3,
      blotchColor: [0.45, 0.42, 0.36] as RGB,
      streaks: 0.3,
    };
  b.add(paint, pose(bevelBox(W, Hb, T, 0.022), { p: [0, Hb / 2, 0] }), WHITE, wear);
  // Weld edge: a thin frame slightly larger than the shell
  b.add(
    paint,
    pose(bevelBox(W + 0.008, Hb + 0.008, 0.012, 0.004), { p: [0, Hb / 2, 0] }),
    [0.92, 0.92, 0.92],
    wear,
  );
  // X-shaped ribs on both sides
  const diag = Math.hypot(W - 0.07, Hb - 0.07),
    ang = Math.atan2(Hb - 0.07, W - 0.07);
  for (const s of [-1, 1]) {
    for (const a of [ang, -ang]) {
      b.add(
        paint,
        pose(bevelBox(diag, 0.03, 0.008, 0.003), {
          p: [0, Hb / 2, s * (T / 2 + 0.002)],
          r: [0, 0, a],
        }),
        WHITE,
        wear,
      );
    }
  }
  // Three handles: column and beam
  for (const x of [-0.09, 0, 0.09]) {
    b.add(paint, pose(bevelBox(0.02, 0.05, 0.03, 0.005), { p: [x, Hb + 0.025, 0] }), WHITE, wear);
    b.add(paint, rod([x - 0.012, Hb + 0.05, 0], [x + 0.012, Hb + 0.05, 0], 0.012, 8), WHITE, wear);
  }
  b.add(paint, rod([-0.11, Hb + 0.05, 0], [0.11, Hb + 0.05, 0], 0.011, 8), WHITE, wear);
  // Oil filler port: slanted short tube, cap and buckle
  const sx = W / 2 - 0.04;
  b.add(
    'steel_worn',
    pose(cyl(0.024, 0.026, 0.03, 16), { p: [sx, Hb + 0.012, 0], r: [0, 0, -0.35] }),
    WHITE,
    { ground: 0 },
  );
  b.add(
    paint,
    pose(cyl(0.03, 0.03, 0.022, 16), { p: [sx + 0.008, Hb + 0.034, 0], r: [0, 0, -0.35] }),
    WHITE,
    wear,
  );
  b.add(
    'steel_worn',
    pose(bevelBox(0.012, 0.06, 0.016, 0.003), { p: [sx - 0.03, Hb + 0.03, 0], r: [0, 0, 0.5] }),
    WHITE,
    { ground: 0 },
  );
  b.label(
    ['DIESEL', 'PETROL', 'WATER'][variant % 3]!,
    0.035,
    { p: [0, Hb * 0.72, T / 2 + 0.008] },
    { color: 'white', distress: 0.55 },
  );
  return b.build(
    [0.35, 0.47, 0.17],
    [collider([-0.175, 0, -0.085], [0.175, 0.47, 0.085], 'metal')],
  );
};

registerPropPhysics('jerry_can', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 3,
    color = opts.color ?? ['green', 'red', 'green'][variant]!;
  return cached(`jerry|${color}|${variant}`, () => buildJerryCan(ctx, color, variant));
});

/**
 * Gas cylinder: A steel cylinder with an outer diameter of 220 mm and a height of 1.35 m. The shoulder of the bottle is a hemisphere, and the identification color of the gas is painted on the shoulder (EN 1089-3: oxygen white, nitrogen black, carbon dioxide gray,
 * Acetylene maroon), top with bottle valve and protective cap.
 */
const GASES: { body: string; shoulder: string; tone: RGB; name: string }[] = [
  { body: 'paint_grey', shoulder: 'paint_white', tone: WHITE, name: 'OXYGEN' },
  { body: 'paint_grey', shoulder: 'steel_dark', tone: WHITE, name: 'NITROGEN' },
  { body: 'paint_grey', shoulder: 'paint_grey', tone: [0.75, 0.75, 0.78], name: 'CO2' },
  { body: 'paint_red', shoulder: 'paint_red', tone: [0.55, 0.32, 0.3], name: 'ACETYLENE' },
];

const addCylinder = (b: PropBuilder, x: number, z: number, gas: (typeof GASES)[number]) => {
  const r = 0.11,
    h = 1.35,
    body: P2[] = [
      [0, 0.01],
      [r - 0.015, 0.01],
      [r, 0.03],
      [r, h - r - 0.12],
    ],
    shoulder: P2[] = [[r, h - r - 0.12]];
  for (let k = 1; k <= 8; k += 1) {
    const a = (k / 8) * (Math.PI / 2);
    shoulder.push([Math.cos(a) * r + (k === 8 ? 0.03 : 0), h - r - 0.12 + Math.sin(a) * r * 0.9]);
  }
  shoulder.push([0.03, h - 0.12]);
  const wear = {
    ground: 0.35,
    groundH: 0.25,
    streaks: 0.4,
    blotch: 0.25,
    blotchColor: [0.5, 0.42, 0.36] as RGB,
  };
  b.add(
    gas.body,
    pose(lathe(body, 18), { p: [x, 0, z] }),
    gas.body === gas.shoulder ? gas.tone : WHITE,
    wear,
  );
  b.add(gas.shoulder, pose(lathe(shoulder, 18), { p: [x, 0, z] }), gas.tone, wear);
  // Base ring, bottle valve, protective cap
  b.add('steel_dark', pose(cyl(r + 0.004, r + 0.006, 0.05, 28), { p: [x, 0.025, z] }), WHITE, {
    ground: 0.3,
  });
  b.add('brass', pose(cyl(0.02, 0.022, 0.07, 12), { p: [x, h - 0.09, z] }), WHITE, { ground: 0 });
  b.add(
    'brass',
    pose(cyl(0.012, 0.012, 0.05, 8), { p: [x + 0.03, h - 0.08, z], r: [0, 0, Math.PI / 2] }),
    WHITE,
    { ground: 0 },
  );
  b.add(
    'steel_dark',
    pose(
      lathe(
        // The outline moves from bottom to top (the face of the rotary body faces the right-hand side of the forward direction of the outline, that is, outward)
        [
          [0.05, h - 0.13],
          [0.065, h - 0.12],
          [0.068, h - 0.06],
          [0.06, h - 0.02],
          [0.0, h - 0.02],
        ],
        18,
      ),
      { p: [x, 0, z] },
    ),
    WHITE,
    {
      ground: 0,
    },
  );
};

/**
 * Gas bottle rack: a base plate, two uprights (diagonal support at the back), three cross beams, three gas bottles leaning side by side, one chain on the waist and one under the shoulder from one of the uprights around the front of the bottle
 * Pull to the other one. There is a flammable sign on a small sign on the top of the pillar.
 */
const buildGasCylinders = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 43 + 2),
    frame = { ground: 0.4, groundH: 0.2, streaks: 0.3 },
    gap = 0.25,
    xs = [-gap, 0, gap],
    post = 0.4,
    back = -0.17;
  b.add('steel_galv', pose(box(0.88, 0.03, 0.44), { p: [0, 0.015, 0] }), WHITE, frame);
  for (const x of [-post, post]) {
    b.add(
      'steel_galv',
      pose(bevelBox(0.05, 1.48, 0.05, 0.005), { p: [x, 0.77, back] }),
      WHITE,
      frame,
    );
    b.add('steel_galv', rod([x, 0.03, -0.21], [x, 0.45, back], 0.013, 6), WHITE, frame);
  }
  for (const y of [0.5, 1.05, 1.48]) {
    b.add('steel_galv', pose(bevelBox(0.85, 0.04, 0.03, 0.004), { p: [0, y, back] }), WHITE, frame);
  }
  xs.forEach((x, i) => addCylinder(b, x, 0, GASES[(i + variant) % GASES.length]!));
  // Chain: come out from the upright, go around to the front of the bottle (1 cm away from the bottle surface), pull it sideways, and then return to the other upright.
  // The center line of the chain is 13.5 cm from the center of the bottle: the inner edge of the link (half width 1.7 cm) is also outside the bottle surface
  const front = 0.135;
  for (const y of [0.6, 1.1]) {
    const n = 26;
    for (let k = 0; k < n; k += 1) {
      const t = k / (n - 1),
        x = -post + t * 2 * post,
        edge = Math.min(1, Math.min(t, 1 - t) / 0.12),
        z = back + (front - back) * Math.sin((edge * Math.PI) / 2);
      b.add(
        'steel_bare',
        pose(ring(0.014, 0.003, 6, 3), {
          p: [x, y - edge * 0.015, z],
          // Two adjacent sections are perpendicular to each other: one lies flat, and the next section stands up around the chain direction (x)
          r: [(k % 2) * (Math.PI / 2), 0, 0],
        }),
        [0.85, 0.85, 0.85],
        { ground: 0 },
      );
    }
  }
  // The sign on the top of the pillar
  b.add(
    'paint_white',
    pose(box(0.16, 0.16, 0.006), { p: [post - 0.05, 1.36, back + 0.03] }),
    WHITE,
    {
      ground: 0,
    },
  );
  b.decal('hazard_flammable', 0.14, { p: [post - 0.05, 1.36, back + 0.034] });
  xs.forEach((x, i) =>
    b.label(
      GASES[(i + variant) % GASES.length]!.name,
      0.03,
      { p: [x, 0.9, 0.111] },
      { color: 'black', distress: 0.15 },
      0.111,
    ),
  );
  return b.build([0.9, 1.6, 0.5], [collider([-0.45, 0, -0.25], [0.45, 1.6, 0.25], 'metal')]);
};

registerPropPhysics('gas_cylinders', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 4;
  return cached(`gas|${variant}`, () => buildGasCylinders(ctx, variant));
});

/**
 * Ton barrel (IBC, 1000 liters): 1200 × 1000 steel pallet base, with a translucent white plastic liner on top (rounded corners, several horizontal ribs pressed around),
 * The outer circle is a grid cage welded with galvanized pipes. There is a large screw cap on the top and a ball valve with a handle on the bottom front. Hang a nameplate on the cage.
 */
const buildIbc = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 47 + 5),
    W = 1.2,
    D = 1.0,
    TOP = 1.16,
    base = 0.15,
    galv = {
      ground: 0.4,
      groundH: 0.2,
      streaks: 0.35,
      blotch: 0.3,
      blotchColor: [0.55, 0.45, 0.35] as RGB,
    };
  // Base: Steel plate surface, six feet at the four corners and in the middle of the long side, and one skid along the short side (z) under the foot. Forklifts can be inserted from all sides.
  b.add('steel_galv', pose(box(W, 0.035, D), { p: [0, base - 0.0175, 0] }), WHITE, galv);
  for (const x of [-W / 2 + 0.06, 0, W / 2 - 0.06]) {
    b.add(
      'steel_galv',
      pose(bevelBox(0.11, 0.025, D, 0.005), { p: [x, 0.0125, 0] }),
      [0.88, 0.88, 0.88],
      galv,
    );
    for (const z of [-D / 2 + 0.07, D / 2 - 0.07]) {
      b.add(
        'steel_galv',
        pose(bevelBox(0.11, base - 0.06, 0.14, 0.005), { p: [x, 0.025 + (base - 0.06) / 2, z] }),
        [0.9, 0.9, 0.9],
        galv,
      );
    }
  }
  // Inner bladder (chamfer 6 cm)
  const bevel = 0.06;
  const fill = 0.55 + (variant % 3) * 0.15,
    tankW = W - 0.08,
    tankD = D - 0.08,
    tankH = TOP - base - 0.04;
  b.add(
    'paint_white',
    pose(bevelBox(tankW, tankH, tankD, bevel), { p: [0, base + tankH / 2, 0] }),
    [1.45, 1.45, 1.38],
    {
      ground: 0,
      streaks: 0.25,
      blotch: 0.08,
      blotchColor: [0.8, 0.75, 0.6],
    },
  );
  // Liquid level: a dark band showing through the liner (two crossed bands, avoiding the rounded corners of the liner)
  for (const [bw, bd] of [
    [tankW + 0.004, tankD - 2 * bevel],
    [tankW - 2 * bevel, tankD + 0.004],
  ] as const) {
    b.add(
      'paint_white',
      pose(box(bw, 0.012, bd), { p: [0, base + tankH * fill, 0] }),
      [0.62, 0.6, 0.55],
      { ground: 0 },
    );
  }
  // Top cover and valve
  b.add(
    'paint_white',
    pose(cyl(0.09, 0.09, 0.04, 24), { p: [0, TOP - 0.02, 0] }),
    [0.9, 0.9, 0.88],
    {
      ground: 0,
    },
  );
  b.add('paint_white', pose(cyl(0.075, 0.075, 0.05, 12), { p: [0, TOP, 0] }), [0.85, 0.85, 0.82], {
    ground: 0,
  });
  b.add(
    'plastic_grey',
    pose(cyl(0.045, 0.045, 0.12, 16), {
      p: [0, base + 0.08, D / 2 - 0.02],
      r: [Math.PI / 2, 0, 0],
    }),
    [0.9, 0.9, 0.85],
    {
      ground: 0,
    },
  );
  b.add(
    'plastic_red',
    pose(bevelBox(0.16, 0.025, 0.03, 0.006), { p: [0, base + 0.13, D / 2 + 0.03] }),
    WHITE,
    { ground: 0 },
  );
  // Grid cage: four vertical pipes, several horizontal pipes, a top ring and two beams
  const tube = 0.0135,
    levels = [base + 0.02, base + 0.27, base + 0.52, base + 0.77, TOP - 0.01];
  for (const y of levels) {
    for (const [a, c] of [
      [
        [-W / 2, y, -D / 2],
        [W / 2, y, -D / 2],
      ],
      [
        [W / 2, y, -D / 2],
        [W / 2, y, D / 2],
      ],
      [
        [W / 2, y, D / 2],
        [-W / 2, y, D / 2],
      ],
      [
        [-W / 2, y, D / 2],
        [-W / 2, y, -D / 2],
      ],
    ] as const) {
      b.add('steel_galv', rod(a, c, tube, 6), WHITE, galv);
    }
  }
  const vert = (x: number, z: number) =>
    b.add('steel_galv', rod([x, base, z], [x, TOP, z], tube, 6), WHITE, galv);
  for (let i = 0; i <= 6; i += 1) {
    const x = -W / 2 + (i * W) / 6;
    vert(x, -D / 2);
    if (Math.abs(x) > 0.15) {
      vert(x, D / 2);
    }
  }
  for (let i = 1; i < 5; i += 1) {
    const z = -D / 2 + (i * D) / 5;
    vert(-W / 2, z);
    vert(W / 2, z);
  }
  for (const x of [-W / 6, W / 6]) {
    b.add('steel_galv', rod([x, TOP, -D / 2], [x, TOP, D / 2], tube, 6), WHITE, galv);
  }
  b.add(
    'aluminium',
    pose(box(0.2, 0.12, 0.004), { p: [0.35, base + 0.62, D / 2 + 0.014] }),
    WHITE,
    { ground: 0 },
  );
  // Scale and capacity on the front of the liner (molded on plastic, light color)
  b.label(
    `${['DEMIN WATER', 'GLYCOL', 'ADBLUE'][variant % 3]} · 1000 L`,
    0.045,
    { p: [0.12, base + 0.83, D / 2 - 0.035] },
    {
      color: 'navy',
      distress: 0.4,
    },
  );
  b.label(
    '31HA1/Y',
    0.025,
    { p: [0.35, base + 0.64, D / 2 + 0.018] },
    { color: 'black', font: 'sans', distress: 0.2 },
  );
  b.decal('hazard_general', 0.13, { p: [-0.3, base + 0.5, D / 2 - 0.035] });
  return b.build([W, TOP, D], [collider([-W / 2, 0, -D / 2], [W / 2, TOP, D / 2], 'metal')]);
};

registerPropPhysics('ibc_tote', (ctx: GameContext, opts: PropOpts = {}) => {
  const variant = Math.abs(opts.seed ?? 0) % 3;
  const group = cached(`ibc|${variant}`, () => buildIbc(ctx, variant));
  return attachLod1(
    group,
    matsOf(ctx).get('paint_white', { vertexColors: true }),
    lod1Box(1.2, 1.16, 1.0, 0, 0.78, 0.92),
  );
});

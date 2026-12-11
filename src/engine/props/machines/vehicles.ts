/**
 * Equipment that can be driven and pushed: forklifts, front-loading garbage bins, tool carts.
 */
import type { BufferGeometry } from '../../three/binds';
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import type { PropOpts } from '../runtime';
import {
  PropBuilder,
  bevelBox,
  box,
  cached,
  collider,
  cyl,
  lathe,
  ring,
  pose,
  rod,
  slab,
  type Collider,
  type P2,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/**
 * Pneumatic tire (center at origin, axis along z): outer diameter d, width w, tread pattern, rim and hub nut.
 */
const wheel = (
  b: PropBuilder,
  at: [number, number, number],
  d: number,
  w: number,
  rimColor: RGB,
) => {
  const r = d / 2,
    rim = r * 0.55,
    tyre: P2[] = [
      [rim, -w / 2 + 0.01],
      [rim + 0.02, -w / 2],
      [r - 0.03, -w / 2 - 0.004],
      [r, -w / 2 + 0.03],
      [r, w / 2 - 0.03],
      [r - 0.03, w / 2 + 0.004],
      [rim + 0.02, w / 2],
      [rim, w / 2 - 0.01],
    ];
  const put = (geo: BufferGeometry) => pose(pose(geo, { r: [Math.PI / 2, 0, 0] }), { p: at });
  b.add('tire', put(lathe(tyre, 22)), [0.9, 0.9, 0.9], {
    ground: 0.3,
    groundH: 0.2,
    blotch: 0.4,
    blotchColor: [0.7, 0.65, 0.58],
  });
  // Tread stripes: a circle of short horizontal strips
  for (let k = 0; k < 18; k += 1) {
    const a = (k / 18) * Math.PI * 2;
    b.add(
      'tire',
      pose(box(0.03, 0.012, w * 0.8, 1), {
        p: [at[0] + Math.cos(a) * (r + 0.004), at[1] + Math.sin(a) * (r + 0.004), at[2]],
        r: [0, 0, a + Math.PI / 2],
      }),
      [0.8, 0.8, 0.8],
      {
        ground: 0,
      },
    );
  }
  // Rim: a two-sided disc
  for (const s of [-1, 1]) {
    b.add(
      'paint_white',
      pose(cyl(rim, rim, 0.01, 18, false, 1), {
        p: [at[0], at[1], at[2] + s * (w / 2 - 0.01)],
        r: [Math.PI / 2, 0, 0],
      }),
      rimColor,
      { ground: 0, streaks: 0.4 },
    );
  }
  b.add(
    'steel_dark',
    pose(cyl(rim * 0.35, rim * 0.35, w + 0.01, 10, false, 1), { p: at, r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
};

/**
 * Forklift (2.5-ton counterweight type, liquefied gas): wheelbase 1.6 m, front wheel 7.00-12 (outer diameter 0.67 m), rear wheel 6.00-9 (0.54 m), vehicle width 1.15 m.
 * The body is painted yellow, with a large rounded counterweight at the back (yellow and black diagonal stripes on the top), a liquefied gas bottle placed horizontally on the counterweight; a seat, steering wheel, and instruments for the driver's seat;
 * Top roof guard frame (four columns, grille roof, yellow warning light); front mast (two outer channel steel columns, inner mast, chain), fork rack and rack, and two L-shaped forks.
 * The forks are facing +x, with the front end to x = 1.7. forksUp 0..1: The forks are raised by 0..1.8 m (the inner mast is raised by half).
 */
const buildForklift = (ctx: GameContext, forksUp: number, variant: number) => {
  const b = new PropBuilder(ctx, variant * 139 + 5),
    yellow = {
      ground: 0.35,
      groundH: 0.4,
      streaks: 0.5,
      blotch: 0.4,
      blotchColor: [0.4, 0.33, 0.25] as RGB,
    },
    steel = { ground: 0.2, streaks: 0.4, blotch: 0.3, blotchColor: [0.5, 0.35, 0.25] as RGB },
    W = 1.15,
    front = 0.33,
    rear = -1.27,
    lift = forksUp * 1.8,
    cols: Collider[] = [];
  // wheel
  for (const s of [-1, 1]) {
    wheel(b, [front, 0.335, s * (W / 2 - 0.09)], 0.67, 0.17, [1.0, 0.85, 0.2]);
    wheel(b, [rear, 0.27, s * (W / 2 - 0.08)], 0.54, 0.14, [1.0, 0.85, 0.2]);
  }
  // Body: Chassis and side fenders (side profile extrusions), center cockpit floor
  const side: P2[] = [
    [-1.45, 0.25],
    [0.55, 0.25],
    [0.62, 0.5],
    [0.55, 1.02],
    [0.05, 1.05],
    [-0.35, 1.0],
    [-0.62, 1.1],
    [-1.45, 1.1],
  ];
  b.add('paint_yellow', pose(slab(side, W - 0.36, 0.02), {}), WHITE, yellow);
  // Wheel arches: mudguards on both sides
  for (const s of [-1, 1]) {
    b.add(
      'paint_yellow',
      pose(bevelBox(0.8, 0.05, 0.2, 0.01), { p: [front, 0.72, s * (W / 2 - 0.09)] }),
      WHITE,
      yellow,
    );
  }
  // Counterweight: A large piece of cast iron with rounded corners at the rear, sprayed with yellow and black twill
  // The rear wheel top is at y 0.54, the counterweight is the entire width above y 0.6, and the bottom is only the width of the body, leaving room for the wheel arches on both sides
  const cw: P2[] = [];
  for (let k = 0; k <= 8; k += 1) {
    const a = Math.PI / 2 + (k / 8) * Math.PI;
    cw.push([Math.cos(a) * 0.38, 0.75 + Math.sin(a) * 0.48]);
  }
  const arch = 0.6,
    cut = -Math.sqrt(1 - ((arch - 0.75) / 0.48) ** 2) * 0.38,
    upper: P2[] = [...cw.filter(([, y]) => y > arch), [cut, arch], [0, arch]];
  b.add(
    'paint_yellow',
    pose(slab(upper, W, 0.03), { p: [-1.32, 0, 0] }),
    [0.92, 0.92, 0.92],
    yellow,
  );
  b.add(
    'paint_yellow',
    pose(slab(cw, W - 0.36, 0.03), { p: [-1.32, 0, 0] }),
    [0.92, 0.92, 0.92],
    yellow,
  );
  b.add('hazard_stripes', pose(box(0.012, 0.2, W - 0.1, 1), { p: [-1.706, 0.76, 0] }), WHITE, {
    ground: 0,
    streaks: 0.4,
  });
  // Liquefied gas cylinder: placed horizontally in the bracket above the counterweight, with the axis along the z
  b.add(
    'paint_white',
    pose(
      lathe(
        [
          [0.0, -0.42],
          [0.12, -0.42],
          [0.155, -0.36],
          [0.155, 0.36],
          [0.12, 0.42],
          [0.0, 0.42],
        ],
        16,
      ),
      { p: [-1.22, 1.45, 0], r: [Math.PI / 2, 0, 0] },
    ),
    [0.85, 0.85, 0.82],
    {
      ground: 0,
      streaks: 0.4,
    },
  );
  b.add(
    'brass',
    pose(cyl(0.025, 0.025, 0.08, 8, false, 1), { p: [-1.22, 1.45, 0.46], r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
  // Two saddles stand on the top of the car body (y 1.1), supporting the bottom of the cylinder (y 1.295)
  for (const z of [-0.3, 0.3]) {
    b.add('steel_dark', pose(box(0.28, 0.195, 0.04, 1), { p: [-1.22, 1.1975, z] }), WHITE, steel);
  }
  // Driving position: seat, steering wheel, instrument panel
  b.add('polymer_black', pose(bevelBox(0.48, 0.1, 0.5, 0.03), { p: [-0.75, 1.15, 0] }), WHITE, {
    ground: 0,
  });
  b.add(
    'polymer_black',
    pose(bevelBox(0.1, 0.48, 0.48, 0.03), { p: [-0.98, 1.42, 0], r: [0, 0, 0.15] }),
    WHITE,
    { ground: 0 },
  );
  b.add(
    'paint_yellow',
    pose(bevelBox(0.25, 0.32, W - 0.4, 0.02), { p: [0.3, 1.2, 0] }),
    WHITE,
    yellow,
  );
  b.add('steel_dark', rod([0.25, 1.3, 0], [0.08, 1.48, 0], 0.025, 8), WHITE, steel);
  // Steering wheel: the disk surface is perpendicular to the steering column (the column is inclined 0.76 rad upward toward −x), disk rim, hub, and three spokes
  const tilt = 0.76,
    wc: [number, number, number] = [0.06, 1.5, 0],
    u: [number, number, number] = [Math.cos(tilt), Math.sin(tilt), 0];
  b.add('polymer_black', pose(ring(0.16, 0.013, 20, 6), { p: wc, r: [0, 0, tilt] }), WHITE, {
    ground: 0,
  });
  b.add(
    'polymer_black',
    pose(cyl(0.035, 0.035, 0.04, 10, false, 1), { p: wc, r: [0, 0, tilt] }),
    WHITE,
    { ground: 0 },
  );
  for (const t of [Math.PI / 2, (7 * Math.PI) / 6, (11 * Math.PI) / 6]) {
    const end: [number, number, number] = [
      wc[0] + 0.155 * Math.cos(t) * u[0],
      wc[1] + 0.155 * Math.cos(t) * u[1],
      0.155 * Math.sin(t),
    ];
    b.add('polymer_black', rod(wc, end, 0.008, 5), WHITE, { ground: 0 });
  }
  // Overhead guard: four columns, top frame and grille
  // The pillars stand on the fenders on both sides of the vehicle body (the fenders are at z ±0.395) and are retracted a little inward.
  const gTop = 2.12,
    postZ = 0.37,
    posts: [number, number][] = [
      [-1.0, 1.1],
      [0.42, 1.04],
    ];
  for (const [x, y0] of posts) {
    for (const s of [-1, 1]) {
      b.add(
        'steel_dark',
        pose(box(0.07, gTop - y0, 0.06, 0.4), { p: [x, (gTop + y0) / 2, s * postZ] }),
        WHITE,
        steel,
      );
    }
  }
  b.add(
    'steel_dark',
    pose(bevelBox(1.5, 0.06, 2 * postZ + 0.1, 0.01), { p: [-0.29, gTop, 0] }),
    WHITE,
    steel,
  );
  for (let k = 0; k < 7; k += 1) {
    b.add(
      'steel_dark',
      pose(box(0.03, 0.02, 2 * postZ + 0.04, 1), { p: [-0.95 + k * 0.21, gTop + 0.035, 0] }),
      [0.9, 0.9, 0.9],
      steel,
    );
  }
  // Warning light: a black base at the rear left corner of the overhead guard, an amber lampshade (luminous), and a black cover on top
  const bx = -0.635,
    bz = -0.25;
  b.add(
    'polymer_black',
    pose(cyl(0.07, 0.075, 0.04, 12, false, 1), { p: [bx, gTop + 0.065, bz] }),
    WHITE,
    { ground: 0 },
  );
  b.glow(pose(cyl(0.055, 0.06, 0.1, 12, false, 1), { p: [bx, gTop + 0.135, bz] }), 0xffa020, 3);
  b.add(
    'polymer_black',
    pose(cyl(0.045, 0.055, 0.015, 12, false, 1), { p: [bx, gTop + 0.1925, bz] }),
    WHITE,
    { ground: 0 },
  );
  // headlight
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(box(0.06, 0.08, 0.1, 1), { p: [0.485, 1.95, s * postZ] }),
      WHITE,
      steel,
    );
    b.glow(pose(box(0.004, 0.06, 0.08, 1), { p: [0.517, 1.95, s * postZ] }), 0xfff4e0, 3);
  }
  // Mast: Two channel steels on the outer mast (fixed), the inner mast is raised half way, and the fork frame is raised the whole way.
  const mastX = 0.62,
    mastH = 2.05;
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(bevelBox(0.09, mastH, 0.07, 0.006), { p: [mastX, 0.25 + mastH / 2, s * 0.355] }),
      WHITE,
      steel,
    );
    b.add(
      'steel_dark',
      pose(bevelBox(0.07, mastH - 0.1, 0.06, 0.006), {
        p: [mastX + 0.07, 0.3 + (mastH - 0.1) / 2 + lift / 2, s * 0.29],
      }),
      [0.9, 0.9, 0.9],
      steel,
    );
    // Chains: sprockets atop inner mast down to fork carriage
    b.add(
      'steel_bare',
      rod(
        [mastX + 0.12, 0.3 + mastH - 0.1 + lift / 2, s * 0.18],
        [mastX + 0.12, 0.45 + lift, s * 0.18],
        0.012,
        4,
      ),
      [0.7, 0.7, 0.7],
      { ground: 0 },
    );
  }
  for (const y of [0.3, 1.2, 2.25]) {
    b.add('steel_dark', pose(box(0.06, 0.07, 0.8, 1), { p: [mastX, y, 0] }), WHITE, steel);
  }
  // Fork racks and racks
  const carX = mastX + 0.15,
    carY = 0.1 + lift;
  b.add(
    'steel_dark',
    pose(bevelBox(0.06, 0.42, 1.0, 0.01), { p: [carX, carY + 0.21, 0] }),
    WHITE,
    steel,
  );
  for (let k = 0; k < 6; k += 1) {
    b.add(
      'steel_dark',
      pose(box(0.03, 0.8, 0.03, 1), { p: [carX - 0.005, carY + 0.42 + 0.4, -0.45 + k * 0.18] }),
      WHITE,
      steel,
    );
  }
  b.add(
    'steel_dark',
    pose(box(0.04, 0.04, 1.0, 1), { p: [carX - 0.005, carY + 1.22, 0] }),
    WHITE,
    steel,
  );
  // Fork: L-shaped (the vertical section is attached to the fork frame, the horizontal section is 0.9 m long, 0.1 wide, and 0.045 thick)
  const forkEnd = 1.7;
  for (const s of [-1, 1]) {
    const z = s * 0.28;
    b.add(
      'steel_dark',
      pose(box(0.045, 0.45, 0.1, 0.3), { p: [carX + 0.05, carY + 0.225, z] }),
      WHITE,
      steel,
    );
    b.add(
      'steel_dark',
      pose(box(forkEnd - carX - 0.03, 0.045, 0.1, 0.3), {
        p: [(forkEnd + carX + 0.03) / 2, carY + 0.0225, z],
      }),
      WHITE,
      steel,
    );
  }
  b.label(
    '2500 KG',
    0.06,
    { p: [carX + 0.034, carY + 0.3, 0], r: [0, Math.PI / 2, 0] },
    { color: 'black', distress: 0.25 },
  );
  b.label(
    `FL-${7 + variant * 4}`,
    0.12,
    { p: [-0.5, 0.85, W / 2 - 0.17] },
    { color: 'black', distress: 0.35 },
  );
  // Collision: body and counterweight; gas cylinder; mast and fork frame; fork; overhead guard roof and four columns
  cols.push(collider([-1.7, 0, -W / 2], [0.6, 1.1, W / 2], 'metal'));
  cols.push(collider([-1.38, 1.1, -0.43], [-1.06, 1.61, 0.43], 'metal'));
  cols.push(
    collider([mastX - 0.05, 0, -0.4], [carX + 0.03, 0.25 + mastH + lift / 2, 0.4], 'metal'),
  );
  cols.push(collider([carX, carY, -0.34], [forkEnd, carY + 0.05, 0.34], 'metal'));
  cols.push(
    collider([-1.04, gTop - 0.03, -postZ - 0.05], [0.46, gTop + 0.07, postZ + 0.05], 'metal'),
  );
  for (const [x, y0] of posts) {
    for (const s of [-1, 1]) {
      cols.push(
        collider([x - 0.04, y0, s * postZ - 0.035], [x + 0.04, gTop, s * postZ + 0.035], 'metal'),
      );
    }
  }
  return b.build([3.4, 2.2, 1.25], cols);
};

/**
 * Front-loading garbage bin (3 cubic yards, 1.85 m wide): steel plate box, with the front sloping outward and the rear vertical, with a reinforcement rib and a forklift socket on each side.
 * There are two plastic flaps on the top (one can be opened and placed on the back), four swivel casters; the serial number and property name are sprayed on the side.
 */
const buildDumpster = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 149 + 2),
    L = 1.85,
    H = 1.15,
    caster = 0.17,
    paint = {
      ground: 0.45,
      groundH: 0.35,
      streaks: 0.6,
      blotch: 0.55,
      blotchColor: [0.48, 0.32, 0.2] as RGB,
    },
    colors: [string, RGB][] = [
      ['paint_green', [0.9, 0.95, 0.9]],
      ['paint_blue', [0.85, 0.9, 1]],
      ['paint_grey', [0.95, 0.95, 0.95]],
    ],
    [paintMat, tint] = colors[variant % colors.length]!;
  // Side profile of the cabinet (z is front and rear, front +z is slanted outward), extruded along x
  const profile: P2[] = [
    [-0.45, caster],
    [0.38, caster],
    [0.53, caster + H],
    [-0.47, caster + H],
  ];
  b.add(paintMat, pose(slab(profile, L, 0.015), { r: [0, -Math.PI / 2, 0] }), tint, paint);
  // A circle of flanging on the top edge, reinforcement ribs on both sides and forklift inserts
  b.add(
    paintMat,
    pose(bevelBox(L + 0.04, 0.05, 1.04, 0.008), { p: [0, caster + H, 0.03] }),
    tint,
    paint,
  );
  for (const s of [-1, 1]) {
    b.add(
      paintMat,
      pose(box(0.03, H - 0.1, 0.06, 1), { p: [s * (L / 2 + 0.015), caster + H / 2, 0.0] }),
      tint,
      paint,
    );
    b.add(
      'steel_dark',
      pose(bevelBox(0.1, 0.14, 0.85, 0.01), { p: [s * (L / 2 + 0.08), caster + H * 0.62, 0.05] }),
      WHITE,
      paint,
    );
  }
  // Three transverse reinforcing ribs at the front and rear (pressed on the slope/vertical surface), four corner posts
  for (const t of [0.18, 0.5, 0.82]) {
    const y = caster + H * t,
      zf = 0.38 + 0.15 * t;
    b.add(
      paintMat,
      pose(bevelBox(L + 0.01, 0.06, 0.035, 0.006), { p: [0, y, zf + 0.012], r: [0.13, 0, 0] }),
      tint,
      paint,
    );
    b.add(
      paintMat,
      pose(bevelBox(L + 0.01, 0.06, 0.035, 0.006), { p: [0, y, -0.462] }),
      tint,
      paint,
    );
  }
  for (const sx of [-1, 1]) {
    for (const [z0, z1] of [
      [0.38, 0.53],
      [-0.45, -0.47],
    ] as const) {
      b.add(
        'steel_dark',
        rod([sx * (L / 2 + 0.005), caster, z0], [sx * (L / 2 + 0.005), caster + H, z1], 0.025, 6),
        WHITE,
        paint,
      );
    }
  }
  // Lid: two pieces, with a full-length hinge at the back (y hy, z hz), and the lid rotates around the hinge. Closed and laid flat on flange; left piece of variation 1
  // Turn your head 112° and lean back
  const hy = caster + H + 0.04,
    hz = -0.5,
    lidLen = 1.04,
    lidOpen = -1.95;
  for (const [i, s] of [-1, 1].entries()) {
    const open = variant % 3 === 1 && i === 0,
      a = open ? lidOpen : 0,
      half = lidLen / 2;
    b.add(
      'polymer_black',
      pose(box(L / 2 - 0.015, 0.03, lidLen, 1), {
        p: [s * (L / 4), hy - Math.sin(a) * half, hz + Math.cos(a) * half],
        r: [a, 0, 0],
      }),
      WHITE,
      { ground: 0, streaks: 0.3 },
    );
  }
  b.add(
    'steel_dark',
    pose(cyl(0.02, 0.02, L, 8, false, 1), { p: [0, hy, hz], r: [0, 0, Math.PI / 2] }),
    WHITE,
    { ground: 0 },
  );
  // casters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (L / 2 - 0.12),
        z = sz * 0.36;
      b.add('steel_dark', pose(box(0.1, 0.06, 0.08, 1), { p: [x, caster - 0.03, z] }), WHITE, {
        ground: 0.2,
      });
      b.add(
        'rubber',
        pose(cyl(0.065, 0.065, 0.045, 12, false, 1), { p: [x, 0.065, z], r: [Math.PI / 2, 0, 0] }),
        [0.55, 0.55, 0.57],
        { ground: 0 },
      );
    }
  }
  b.label(
    `DB ${210 + variant * 37}`,
    0.09,
    { p: [0, caster + H * 0.66, 0.483], r: [0.13, 0, 0] },
    { color: 'white', distress: 0.45 },
  );
  b.label(
    'PORT WASTE SERVICES',
    0.05,
    { p: [0, caster + H * 0.34, 0.435], r: [0.13, 0, 0] },
    { color: 'white', distress: 0.45 },
  );
  if (variant % 2 === 0) {
    // The graffiti is behind the vertical one, between the two stiffeners below.
    b.decal('graffiti_tag', 0.28, {
      p: [0.25, caster + H * 0.34, -0.461],
      r: [0, Math.PI, 0],
    });
  }
  const cols = [
    collider([-L / 2 - 0.13, 0, -0.5], [L / 2 + 0.13, caster + H + 0.06, 0.55], 'metal'),
  ];
  if (variant % 3 === 1) {
    // opened left piece
    cols.push(collider([-L / 2, hy, -0.72], [0, hy + 0.49, hz], 'metal'));
  }
  return b.build([L + 0.26, 1.35, 1.1], cols);
};

/**
 * Tool trolley (rolling tool cabinet, 0.68 m wide): red steel cabinet, seven drawers (the deeper they go down), an aluminum handle along the lower edge; a black rubber pad and a ring of edge protection on the top.
 * One push handle on the side; four 125 mm casters (the first two have brakes). On the left side is a lock (to lock all drawers) and a sticker.
 */
const buildToolboxCart = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 151 + 8),
    W = 0.68,
    D = 0.46,
    caster = 0.16,
    bodyH = 0.74,
    red = {
      ground: 0.35,
      groundH: 0.2,
      streaks: 0.45,
      blotch: 0.4,
      blotchColor: [0.45, 0.25, 0.2] as RGB,
    },
    colors: [string, RGB][] = [
      ['plastic_red', [1.15, 0.55, 0.5]],
      ['paint_blue', [1, 1, 1]],
    ],
    [mat, tint] = colors[variant % 2]!;
  b.add(mat, pose(bevelBox(W, bodyH, D, 0.01), { p: [0, caster + bodyH / 2, 0] }), tint, red);
  // Drawer: height from top to bottom 0.06, 0.06, 0.08, 0.08, 0.12, 0.14, 0.16
  const heights = [0.06, 0.06, 0.08, 0.08, 0.12, 0.14, 0.16];
  let y = caster + bodyH - 0.02;
  for (const h of heights) {
    y -= h;
    b.add(
      mat,
      pose(box(W - 0.03, h - 0.006, 0.012, 1), { p: [0, y + h / 2, D / 2 + 0.006] }),
      [tint[0] * 1.05, tint[1] * 1.05, tint[2] * 1.05],
      red,
    );
    b.add(
      'aluminium',
      // The handle is an aluminum profile along the lower edge of the drawer
      pose(box(W - 0.12, 0.014, 0.018, 1), { p: [0, y + 0.012, D / 2 + 0.021] }),
      WHITE,
      { ground: 0 },
    );
  }
  // Head pads and edge guards
  b.add(
    'rubber',
    pose(box(W - 0.02, 0.012, D - 0.02, 1), { p: [0, caster + bodyH + 0.006, 0] }),
    [0.45, 0.45, 0.47],
    { ground: 0 },
  );
  for (const s of [-1, 1]) {
    b.add(
      mat,
      pose(box(W, 0.03, 0.01, 1), { p: [0, caster + bodyH + 0.015, s * (D / 2 - 0.005)] }),
      tint,
      red,
    );
  }
  // Push handle: two short vertical poles on the right plus a horizontal pole
  for (const z of [-0.18, 0.18]) {
    b.add(
      'steel_bare',
      rod([W / 2, caster + bodyH - 0.1, z], [W / 2 + 0.08, caster + bodyH - 0.1, z], 0.012, 6),
      WHITE,
      { ground: 0 },
    );
  }
  b.add(
    'polymer_black',
    rod(
      [W / 2 + 0.08, caster + bodyH - 0.1, -0.2],
      [W / 2 + 0.08, caster + bodyH - 0.1, 0.2],
      0.016,
      8,
    ),
    WHITE,
    { ground: 0 },
  );
  // casters
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const x = sx * (W / 2 - 0.07),
        z = sz * (D / 2 - 0.07);
      b.add('steel_galv', pose(box(0.06, 0.05, 0.06, 1), { p: [x, caster - 0.025, z] }), WHITE, {
        ground: 0,
      });
      b.add(
        'rubber',
        pose(cyl(0.0625, 0.0625, 0.035, 12, false, 1), {
          p: [x, 0.0625, z],
          r: [Math.PI / 2, 0, 0],
        }),
        [0.5, 0.5, 0.52],
        { ground: 0 },
      );
      if (sz > 0) {
        b.add(
          'plastic_red',
          pose(box(0.03, 0.012, 0.04, 1), { p: [x + 0.03, caster - 0.02, z + 0.03] }),
          WHITE,
          { ground: 0 },
        );
      }
    }
  }
  b.add(
    'steel_bare',
    pose(cyl(0.012, 0.012, 0.01, 10, false, 1), {
      p: [-W / 2 - 0.005, caster + bodyH - 0.06, D / 2 - 0.06],
      r: [0, 0, Math.PI / 2],
    }),
    WHITE,
    { ground: 0 },
  );
  b.label(
    ['WORKSHOP 2', 'ELEC', 'MAINT'][variant % 3]!,
    0.035,
    { p: [-W / 2 - 0.002, caster + bodyH * 0.6, 0], r: [0, -Math.PI / 2, 0] },
    { color: 'white', distress: 0.25 },
  );
  return b.build(
    [0.9, 0.95, 0.5],
    [collider([-W / 2, 0, -D / 2], [W / 2 + 0.1, caster + bodyH + 0.03, D / 2], 'metal')],
  );
};

registerPropPhysics('forklift', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    up = Math.round(Math.max(0, Math.min(1, opts.forksUp ?? 0)) * 20) / 20;
  return cached(`forklift|${up}|${v}`, () => buildForklift(ctx, up, v));
});
registerPropPhysics('dumpster', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`dumpster|${v}`, () => buildDumpster(ctx, v));
});
registerPropPhysics('toolbox_cart', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2);
  return cached(`toolcart|${v}`, () => buildToolboxCart(ctx, v));
});

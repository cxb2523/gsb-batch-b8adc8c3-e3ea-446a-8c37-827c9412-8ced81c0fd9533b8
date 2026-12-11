/**
 * Wood props: pallets, pallet stacks, wooden boxes, wooden box stacks, cable trays.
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
  lod1Box,
  pose,
  rod,
  slab,
  type Collider,
  type P2,
  type RGB,
  type Wear,
} from '../kit';

const WOOD_WEAR: Wear = {
  ground: 0.4,
  groundH: 0.12,
  blotch: 0.35,
  blotchColor: [0.5, 0.48, 0.46],
  grain: 0.1,
};

/** The color of a piece of wood: new wood is yellowish, old wood is grayish. age 0..1. */
const woodTone = (rand: () => number, age: number): RGB => {
  const v = 0.86 + rand() * 0.22,
    grey = age * (0.6 + rand() * 0.4);
  return [v * (1 - grey * 0.18), v * (1 - grey * 0.12), v * (1 - grey * 0.02)];
};

/**
 * 1200 × 1000 four-way access pallet, 144 mm high: 3 base plates, 9 spacers, 3 longitudinal beams, 7 panels (wide on both sides and in the middle, narrow on the rest).
 * The color and position of each board are slightly different; when broken, one panel is missing and the other is broken in half.
 */
const addPallet = (
  b: PropBuilder,
  y0: number,
  age: number,
  broken: boolean,
  dx = 0,
  dz = 0,
  yaw = 0,
  // For pallets with no visible edges in the stack, use squares without chamfers and save triangles.
  bevelled = true,
) => {
  const plank = (w: number, h: number, d: number, r: number) =>
    bevelled ? bevelBox(w, h, d, r) : box(w, h, d, 9);
  const { rand } = b,
    place = (geo: ReturnType<typeof box>, x: number, y: number, z: number, jitter = 0.004) =>
      pose(
        pose(geo, {
          p: [x + (rand() - 0.5) * jitter, y, z + (rand() - 0.5) * jitter],
          r: [0, (rand() - 0.5) * 0.01, 0],
        }),
        {
          p: [dx, y0, dz],
          r: [0, yaw, 0],
        },
      ),
    wood = (geo: ReturnType<typeof box>) =>
      b.add('wood_pallet', geo, woodTone(rand, age), WOOD_WEAR);
  const rows = [-0.45, 0, 0.45],
    cols = [-0.525, 0, 0.525];
  for (const z of rows) {
    wood(place(plank(1.2, 0.022, 0.1, 0.003), 0, 0.011, z));
  }
  for (const x of cols) {
    for (const z of rows) {
      wood(place(plank(0.145, 0.078, 0.1, 0.006), x, 0.022 + 0.039, z));
    }
  }
  for (const z of rows) {
    wood(place(plank(1.2, 0.022, 0.1, 0.003), 0, 0.111, z));
  }
  const top: [number, number][] = [
    [-0.5275, 0.145],
    [-0.335, 0.1],
    [-0.1675, 0.1],
    [0, 0.145],
    [0.1675, 0.1],
    [0.335, 0.1],
    [0.5275, 0.145],
  ];
  top.forEach(([x, w], i) => {
    if (broken && i === 2) {
      return;
    }
    if (broken && i === 5) {
      // Broken board: only half of it is left, and the broken end is hanging down
      wood(
        place(
          pose(plank(w, 0.022, 0.52, 0.003), { p: [0, 0, -0.24], r: [0.05, 0, 0] }),
          x,
          0.133,
          0,
        ),
      );
      return;
    }
    wood(place(plank(w, 0.022, 1.0, 0.003), x, 0.133, 0));
  });
  // The branding (IPPC heat treatment, peeling mark) on the side of the right front corner spacer facing outward can only be seen clearly on the new pallet.
  if (age < 0.7) {
    const lx = 0.525 + 0.0725 + 0.002,
      lz = 0.45;
    b.label(
      'HT DB',
      0.026,
      {
        p: [
          dx + Math.cos(yaw) * lx + Math.sin(yaw) * lz,
          y0 + 0.058,
          dz - Math.sin(yaw) * lx + Math.cos(yaw) * lz,
        ],
        r: [0, yaw + Math.PI / 2, 0],
      },
      { color: 'black', distress: 0.3 },
    );
  }
};

const PALLET_H = 0.144;

const buildPallet = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 7 + 3);
  addPallet(b, 0, [0.1, 0.5, 0.9, 0.3][variant] ?? 0.3, variant === 3);
  return b.build([1.2, PALLET_H, 1], [collider([-0.6, 0, -0.5], [0.6, PALLET_H, 0.5], 'wood')]);
};

/** Pallet stacking: Eight pallets are stacked up, old and new are mixed, and the positions and angles are slightly staggered. */
const buildPalletStack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 13 + 5),
    n = 8;
  for (let i = 0; i < n; i += 1) {
    const top = i === n - 1;
    addPallet(
      b,
      i * PALLET_H,
      b.rand(),
      top && variant === 3,
      (b.rand() - 0.5) * 0.03 + (top ? 0.03 : 0),
      (b.rand() - 0.5) * 0.03,
      (b.rand() - 0.5) * (top ? 0.08 : 0.02),
      top,
    );
  }
  const h = n * PALLET_H;
  return b.build([1.2, h, 1], [collider([-0.6, 0, -0.5], [0.6, h, 0.5], 'wood')]);
};

/**
 * Transport wooden box (w × h × d): two sleds, the box boards are horizontal wooden bars, a circle of frame bars on the outside (four corner vertical bars, upper and lower horizontal bars), and a diagonal brace on the long side.
 * There are two horizontal strips on the top wooden strips; the four corners above are covered with steel corner codes. Print "THIS SIDE UP" and arrow on the front, and number on the side.
 */
const addCrate = (
  b: PropBuilder,
  w: number,
  h: number,
  d: number,
  at: { x: number; y: number; z: number; yaw: number },
  tag: string,
) => {
  const { rand } = b,
    age = rand() * 0.6,
    put = (geo: ReturnType<typeof box>) => pose(geo, { p: [at.x, at.y, at.z], r: [0, at.yaw, 0] }),
    wood = (geo: ReturnType<typeof box>) =>
      b.add('wood_pallet', put(geo), woodTone(rand, age), WOOD_WEAR),
    skid = 0.08,
    t = 0.02,
    bt = 0.022,
    bw = 0.08;
  // sled
  for (const z of [-d / 2 + 0.1, d / 2 - 0.1]) {
    wood(pose(bevelBox(w, skid, 0.09, 0.006), { p: [0, skid / 2, z] }));
  }
  const y0 = skid,
    bodyH = h - skid,
    planks = Math.max(3, Math.round(bodyH / 0.15));
  // Four-sided box panels: horizontal wooden strips, leaving 4 mm gaps between strips
  const wall = (len: number, normal: number, along: 'x' | 'z', out: number) => {
    for (let i = 0; i < planks; i += 1) {
      const ph = bodyH / planks - 0.004,
        y = y0 + (i + 0.5) * (bodyH / planks),
        geo = bevelBox(len, ph, t, 0.002);
      wood(
        along === 'x'
          ? pose(geo, { p: [0, y, normal * out] })
          : pose(geo, { p: [normal * out, y, 0], r: [0, Math.PI / 2, 0] }),
      );
    }
  };
  wall(w, 1, 'x', d / 2 - t / 2);
  wall(w, -1, 'x', d / 2 - t / 2);
  wall(d - 2 * t, 1, 'z', w / 2 - t / 2);
  wall(d - 2 * t, -1, 'z', w / 2 - t / 2);
  // top cover
  const lidPlanks = Math.max(3, Math.round(d / 0.16));
  for (let i = 0; i < lidPlanks; i += 1) {
    const pw = d / lidPlanks - 0.004;
    wood(
      pose(bevelBox(w, t, pw, 0.002), { p: [0, h - t / 2, -d / 2 + (i + 0.5) * (d / lidPlanks)] }),
    );
  }
  for (const x of [-w / 2 + 0.12, w / 2 - 0.12]) {
    wood(pose(bevelBox(bw, bt, d, 0.004), { p: [x, h + bt / 2, 0] }));
  }
  // Frame strips: add diagonal braces around the long side (±z plane); vertical strips on the short side (±x plane)
  for (const s of [-1, 1]) {
    const z = s * (d / 2 + bt / 2);
    for (const y of [y0 + bw / 2, h - bw / 2]) {
      wood(pose(bevelBox(w, bw, bt, 0.004), { p: [0, y, z] }));
    }
    for (const x of [-w / 2 + bw / 2, w / 2 - bw / 2]) {
      wood(pose(bevelBox(bw, bodyH - 2 * bw, bt, 0.004), { p: [x, y0 + bodyH / 2, z] }));
    }
    const dx = w - 2 * bw,
      dy = bodyH - 2 * bw,
      len = Math.hypot(dx, dy);
    wood(
      pose(bevelBox(len - 0.02, bw * 0.9, bt, 0.004), {
        // The diagonal bracing is nailed to the outer layer of the frame and is not coplanar with the frame.
        p: [0, y0 + bodyH / 2, z + s * bt],
        r: [0, 0, s * Math.atan2(dy, dx)],
      }),
    );
    const x = s * (w / 2 + bt / 2);
    for (const zz of [-d / 2 + bw / 2 + bt, d / 2 - bw / 2 - bt]) {
      wood(pose(bevelBox(bt, bodyH, bw, 0.004), { p: [x, y0 + bodyH / 2, zz] }));
    }
  }
  // Steel angle code
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const p: [number, number, number] = [
        sx * (w / 2 + bt + 0.001),
        h - 0.04,
        sz * (d / 2 + bt + 0.001),
      ];
      b.add(
        'steel_dark',
        put(pose(box(0.003, 0.08, 0.08), { p: [p[0], p[1], sz * (d / 2 - 0.02)] })),
        [1, 1, 1],
        { ground: 0 },
      );
      b.add(
        'steel_dark',
        put(pose(box(0.08, 0.08, 0.003), { p: [sx * (w / 2 - 0.02), p[1], p[2]] })),
        [1, 1, 1],
        { ground: 0 },
      );
    }
  }
  // Spray painting: words and arrows on the front (+z), numbering on the side
  // The words are spray-painted on the box board between the frames
  const faceZ = d / 2 + 0.003,
    onFace = (x: number, y: number, z: number, yaw: number) => ({
      p: [
        at.x + Math.cos(at.yaw) * x + Math.sin(at.yaw) * z,
        at.y + y,
        at.z - Math.sin(at.yaw) * x + Math.cos(at.yaw) * z,
      ] as const,
      r: [0, at.yaw + yaw, 0] as const,
    });
  // Front: Moving instructions above, arrows on the lower left (between two mullion bars, above the diagonal brace)
  b.label('HANDLE WITH CARE', Math.min(0.07, h * 0.07), onFace(0, y0 + bodyH * 0.78, faceZ, 0), {
    color: 'black',
    distress: 0.3,
  });
  b.decal('arrow', Math.min(0.14, h * 0.15), onFace(-w * 0.3, y0 + bodyH * 0.3, faceZ, 0));
  // Right side (+x): item number
  b.label(tag, Math.min(0.08, h * 0.08), onFace(w / 2 + 0.003, y0 + bodyH * 0.55, 0, Math.PI / 2), {
    color: 'black',
    distress: 0.3,
  });
};

const buildCrate = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 19 + 11);
  addCrate(b, 1.04, 0.95, 0.84, { x: 0, y: 0, z: 0, yaw: 0 }, `P9-${2300 + variant * 17}`);
  return b.build([1.1, 1, 0.9], [collider([-0.55, 0, -0.45], [0.55, 1, 0.45], 'wood')]);
};

/**
 * Crate stack: large box on the bottom, smaller box centred on top; orange strap from the bottom skid,
 * up both sides and over the small box to cinch them together. Strap bend points use each box outer frame
 * (half width plus frame thickness).
 */
const buildCrateStack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 23 + 7),
    big = { w: 1.14, h: 1.0, d: 0.94 },
    small = { w: 0.8, h: 0.8, d: 0.7 },
    frame = 0.022 + 0.004,
    lidRail = 0.022;
  addCrate(b, big.w, big.h, big.d, { x: 0, y: 0, z: 0, yaw: 0 }, `P9-${4100 + variant * 13}`);
  addCrate(
    b,
    small.w,
    small.h,
    small.d,
    { x: 0, y: big.h, z: 0, yaw: 0 },
    `P9-${4200 + variant * 11}`,
  );
  const strap: RGB = [1.25, 0.75, 0.35],
    sw = 0.05,
    st = 0.004,
    zs = 0.16,
    bx = big.w / 2 + frame,
    sx = small.w / 2 + frame,
    // The sled of the small box is between the two horizontal bars of the top cover of the large box and falls directly on the cover.
    top = big.h + small.h + lidRail + 0.004,
    ledge = big.h + lidRail + 0.004;
  const pts: [number, number][] = [
    [-bx, 0.1],
    [-bx, ledge],
    [-sx, ledge + 0.03],
    [-sx, top - 0.02],
    [-sx + 0.04, top],
    [sx - 0.04, top],
    [sx, top - 0.02],
    [sx, ledge + 0.03],
    [bx, ledge],
    [bx, 0.1],
  ];
  for (let i = 0; i < pts.length - 1; i += 1) {
    const [x0, y0] = pts[i]!,
      [x1, y1] = pts[i + 1]!,
      len = Math.hypot(x1 - x0, y1 - y0);
    b.add(
      'plastic_red',
      pose(box(len, st, sw, 0.1), {
        p: [(x0 + x1) / 2, (y0 + y1) / 2, zs],
        r: [0, 0, Math.atan2(y1 - y0, x1 - x0)],
      }),
      strap,
      { ground: 0.2 },
    );
  }
  // Ratchet: A small piece of steel on a strap
  b.add(
    'steel_bare',
    pose(bevelBox(0.03, 0.11, 0.07, 0.006), { p: [bx + 0.014, 0.45, zs] }),
    [1, 1, 1],
    {
      ground: 0,
    },
  );
  const cols: Collider[] = [
    collider([-bx, 0, -big.d / 2 - frame], [bx, big.h + lidRail, big.d / 2 + frame], 'wood'),
    collider([-sx, big.h, -small.d / 2 - frame], [sx, top, small.d / 2 + frame], 'wood'),
  ];
  return b.build([1.2, top, 1], cols);
};

/**
 * Cable drum: diameter 1.3 m, width 0.8 m, axis along z. The two side panels are circles made of vertical wooden boards, with two cross braces nailed to the outside; the middle is wrapped with black cables.
 * A cable is spirally wound around the core of the coil, with the ends hanging from one side to the ground. The side panel is sprayed with model number and scrolling direction arrows.
 */
const buildCableReel = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 29 + 1),
    R = 0.65,
    W = 0.8,
    plank = 0.04,
    cy = R,
    age = 0.3 + b.rand() * 0.5;
  // Side panels: seven vertical wooden boards, each with circular edges
  const boards = 7;
  for (const s of [-1, 1]) {
    for (let i = 0; i < boards; i += 1) {
      const x0 = -R + (i * 2 * R) / boards + 0.002,
        x1 = -R + ((i + 1) * 2 * R) / boards - 0.002,
        outline: P2[] = [];
      const top = (x: number) => Math.sqrt(Math.max(0, R * R - x * x));
      const steps = 6;
      for (let k = 0; k <= steps; k += 1) {
        const x = x0 + ((x1 - x0) * k) / steps;
        outline.push([x, -top(x)]);
      }
      for (let k = steps; k >= 0; k -= 1) {
        const x = x0 + ((x1 - x0) * k) / steps;
        outline.push([x, top(x)]);
      }
      b.add(
        'wood_dark',
        pose(slab(outline, plank, 0.004), { p: [0, cy, s * (W / 2 - plank / 2)] }),
        woodTone(b.rand, age),
        WOOD_WEAR,
      );
    }
    // Outer cross brace and central steel bushing
    for (const a of [0, Math.PI / 2]) {
      b.add(
        'wood_dark',
        pose(bevelBox(2 * R - 0.08, 0.1, 0.04, 0.005), {
          p: [0, cy, s * (W / 2 + 0.02)],
          r: [0, 0, a + Math.PI / 4],
        }),
        woodTone(b.rand, age),
        WOOD_WEAR,
      );
    }
    b.add(
      'steel_dark',
      pose(cyl(0.07, 0.07, 0.03, 16), { p: [0, cy, s * (W / 2 + 0.05)], r: [Math.PI / 2, 0, 0] }),
      [1, 1, 1],
      {
        ground: 0,
      },
    );
    // Four bolts through cross braces (braces at 45° and 135°, outer surface at W/2 + 0.04)
    for (let k = 0; k < 4; k += 1) {
      const a = Math.PI / 4 + (k * Math.PI) / 2;
      b.add(
        'steel_bare',
        pose(cyl(0.012, 0.012, 0.02, 6), {
          p: [Math.cos(a) * 0.24, cy + Math.sin(a) * 0.24, s * (W / 2 + 0.048)],
          r: [Math.PI / 2, 0, 0],
        }),
        [0.8, 0.8, 0.8],
        { ground: 0 },
      );
    }
  }
  // Cable: spirally wound on the core - a solid cylinder at the bottom and a cable running in a spiral on the surface (from one side to the other)
  const inner = W - 2 * plank,
    outer = 0.38 + (variant % 3) * 0.03,
    cable = 0.016,
    turns = Math.floor(inner / (cable * 2.4)),
    perTurn = 14;
  b.add(
    'rubber',
    pose(cyl(outer - cable, outer - cable, inner, 28, true, 1), {
      p: [0, cy, 0],
      r: [Math.PI / 2, 0, 0],
    }),
    [0.3, 0.3, 0.32],
    {
      ground: 0.2,
    },
  );
  let prev: [number, number, number] | null = null;
  for (let k = 0; k <= turns * perTurn; k += 1) {
    const a = (k / perTurn) * Math.PI * 2,
      z = -inner / 2 + cable + (k / (turns * perTurn)) * (inner - 2 * cable),
      p: [number, number, number] = [Math.cos(a) * outer, cy + Math.sin(a) * outer, z];
    if (prev) {
      b.add('rubber', rod(prev, p, cable, 5), [0.32, 0.32, 0.34], { ground: 0.2, grain: 0.04 });
    }
    prev = p;
  }
  // Thread: Pull it out from one side of the disc core and hang it from between the two side plates to the ground.
  const end: [number, number, number][] = [
    [outer, cy, inner / 2 - cable],
    [outer + 0.12, cy - 0.2, inner / 2 - 0.04],
    [0.62, 0.28, 0.32],
    [0.72, 0.04, 0.38],
    [0.95, 0.025, 0.36],
  ];
  for (let i = 0; i < end.length - 1; i += 1) {
    b.add('rubber', rod(end[i]!, end[i + 1]!, cable * 1.2, 8), [0.32, 0.32, 0.34], { ground: 0.2 });
  }
  b.add(
    'rubber',
    pose(cyl(cable * 1.2, cable * 1.2, 0.01, 8), {
      p: [0.955, 0.025, 0.36],
      r: [0, 0, Math.PI / 2],
    }),
    [0.6, 0.45, 0.2],
    {
      ground: 0,
    },
  );
  // The words on the side panel (+z side): the model number is on the top, the length and plate number are on the bottom, and the area covered by the cross brace is blocked.
  const face = W / 2 + 0.003;
  b.label(
    ['H07RN-F 5G6', 'NYCWY 4X50', 'N2XSY 1X240'][variant % 3]!,
    0.065,
    { p: [0, cy + 0.5, face] },
    {
      color: 'yellow',
      distress: 0.3,
    },
  );
  b.label(
    `DRUM ${71 + variant * 3} · ${250 + variant * 150} M`,
    0.05,
    { p: [0, cy - 0.5, face] },
    {
      color: 'yellow',
      distress: 0.3,
    },
  );
  b.decal('arrow', 0.15, { p: [-0.5, cy, face], r: [0, 0, Math.PI / 2] });
  return b.build([1.3, 1.3, 0.8], [collider([-0.65, 0, -0.45], [0.65, 1.3, 0.45], 'wood')]);
};

const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

registerPropPhysics('pallet', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = opts.broken ? 3 : seedOf(opts, 3);
  return cached(`pallet|${v}`, () => buildPallet(ctx, v));
});
registerPropPhysics('pallet_stack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  const group = cached(`pallet_stack|${v}`, () => buildPalletStack(ctx, v));
  return attachLod1(
    group,
    matsOf(ctx).get('wood_pallet', { vertexColors: true }),
    lod1Box(1.2, 1.15, 1.0, 0, 0.72, 0.9),
  );
});
registerPropPhysics('crate_wood', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  return cached(`crate_wood|${v}`, () => buildCrate(ctx, v));
});
registerPropPhysics('crate_stack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  const group = cached(`crate_stack|${v}`, () => buildCrateStack(ctx, v));
  return attachLod1(
    group,
    matsOf(ctx).get('wood_pallet', { vertexColors: true }),
    lod1Box(1.14, 1.78, 0.94, 0, 0.76, 0.92),
  );
});
registerPropPhysics('cable_reel', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`cable_reel|${v}`, () => buildCableReel(ctx, v));
});

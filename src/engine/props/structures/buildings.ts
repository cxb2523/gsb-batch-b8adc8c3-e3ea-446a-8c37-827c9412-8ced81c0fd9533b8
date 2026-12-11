/**
 * Small building and storage racking: guard booths, pallet racking.
 */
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
  pose,
  rod,
  type Collider,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/**
 * Guard pavilion (prefabricated steel pavilion, 2.4 × 2.0 m box): vertical profiled steel wall (a bar every 0.25 m), 0.95 to 2.1 m circle with windows,
 * Black aluminum window frame; a door opening on the left side of the front, with a lower half steel plate and an upper half glass; a flat roof with an overhang, a dripping edge, and a wall lamp above the door;
 * An air conditioner outdoor unit is hung on the back wall. In the pavilion, there is a table (two legs) against the right wall, and a monitor on the table facing the chair, which can be seen through the window.
 */
const buildGuardBooth = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 131 + 4),
    W = 2.4,
    D = 2.0,
    H = 2.5,
    plinth = 0.15,
    sill = 0.95,
    head = 2.1,
    t = 0.05,
    paint = {
      ground: 0.4,
      groundH: 0.4,
      streaks: 0.55,
      blotch: 0.35,
      blotchColor: [0.55, 0.48, 0.4] as RGB,
    },
    frame = { ground: 0 };
  b.add(
    'concrete',
    pose(bevelBox(W + 0.1, plinth, D + 0.1, 0.01), { p: [0, plinth / 2, 0] }),
    [0.9, 0.88, 0.84],
    paint,
  );
  type Opening = { u0: number; u1: number; y0: number; y1: number; glass: boolean };
  /**
   * A wall: length len along u, center (cx, cz), alongX means along x; parts beyond the list of openings (windows and door openings) are wall panels.
   * Add half an extra wall thickness at both ends of the wall along x to cover the corners.
   */
  const wall = (len: number, cx: number, cz: number, alongX: boolean, openings: Opening[]) => {
    const place = (u: number, y: number, w: number, h: number, depth = t) =>
      alongX
        ? pose(box(w, h, depth, 0.5), { p: [cx + u, y, cz] })
        : pose(box(depth, h, w, 0.5), { p: [cx, y, cz + u] });
    const y0 = plinth;
    // Wall panels: Cut the wall into vertical strips according to the openings. The parts above and below the openings in each strip are the walls.
    const cuts = [...new Set([-len / 2, len / 2, ...openings.flatMap((o) => [o.u0, o.u1])])].sort(
      (a, c) => a - c,
    );
    for (let i = 0; i < cuts.length - 1; i += 1) {
      const u0 = cuts[i]!,
        u1 = cuts[i + 1]!,
        mid = (u0 + u1) / 2,
        hole = openings.find((o) => mid > o.u0 && mid < o.u1),
        spans: [number, number][] = hole
          ? [
              [y0, hole.y0],
              [hole.y1, H],
            ]
          : [[y0, H]];
      for (const [a, c] of spans) {
        if (c - a > 0.005) {
          b.add('paint_white', place(mid, (a + c) / 2, u1 - u0, c - a), WHITE, paint);
        }
      }
      // Profiled ribs: only on wall panels
      for (let u = Math.ceil(u0 / 0.25) * 0.25; u < u1 - 0.02; u += 0.25) {
        for (const [a, c] of spans) {
          if (c - a > 0.1) {
            b.add(
              'paint_white',
              place(u, (a + c) / 2, 0.035, c - a - 0.02, t + 0.02),
              [0.92, 0.92, 0.92],
              paint,
            );
          }
        }
      }
    }
    for (const o of openings) {
      if (o.glass) {
        b.add(
          'glass',
          place((o.u0 + o.u1) / 2, (o.y0 + o.y1) / 2, o.u1 - o.u0, o.y1 - o.y0, 0.008),
          WHITE,
          frame,
        );
      }
      for (const u of [o.u0, o.u1]) {
        b.add(
          'steel_dark',
          place(u, (o.y0 + o.y1) / 2, 0.045, o.y1 - o.y0 + 0.045, t + 0.025),
          WHITE,
          frame,
        );
      }
      for (const y of [o.y0, o.y1]) {
        if (y > y0 + 0.01) {
          b.add(
            'steel_dark',
            place((o.u0 + o.u1) / 2, y, o.u1 - o.u0, 0.045, t + 0.025),
            WHITE,
            frame,
          );
        }
      }
    }
  };
  const doorU: [number, number] = [-W / 2 + 0.12, -W / 2 + 0.94];
  wall(W + t, 0, D / 2, true, [
    { u0: doorU[0], u1: doorU[1], y0: plinth, y1: head, glass: false },
    { u0: doorU[1] + 0.14, u1: W / 2 - 0.12, y0: sill, y1: head, glass: true },
  ]);
  wall(W + t, 0, -D / 2, true, [{ u0: -W / 2 + 0.25, u1: 0.35, y0: sill, y1: head, glass: true }]);
  wall(D - t, -W / 2, 0, false, [{ u0: -0.55, u1: 0.55, y0: sill, y1: head, glass: true }]);
  wall(D - t, W / 2, 0, false, [{ u0: -0.2, u1: 0.6, y0: sill, y1: head, glass: true }]);
  // Door: lower half steel plate, upper half glass, vertical handle; a small sign on the door
  const dx = (doorU[0] + doorU[1]) / 2,
    dw = doorU[1] - doorU[0] - 0.05,
    dz = D / 2 + 0.005;
  b.add(
    'paint_grey',
    pose(box(dw, 1.05 - plinth, 0.04, 0.5), { p: [dx, (plinth + 1.05) / 2, dz] }),
    WHITE,
    paint,
  );
  b.add(
    'glass',
    pose(box(dw, head - 1.05 - 0.03, 0.008), { p: [dx, (1.05 + head - 0.03) / 2, dz] }),
    WHITE,
    frame,
  );
  b.add('steel_dark', pose(box(dw, 0.05, 0.045), { p: [dx, 1.05, dz] }), WHITE, frame);
  b.add(
    'steel_bare',
    pose(box(0.02, 0.22, 0.03, 1), { p: [doorU[1] - 0.12, 1.05, dz + 0.035] }),
    WHITE,
    frame,
  );
  b.label('STAFF ONLY', 0.05, { p: [dx, 0.75, dz + 0.021] }, { color: 'white', distress: 0.2 });
  // Roof: flat plate with an overhang of 0.12 m, a drip edge
  b.add(
    'steel_galv',
    pose(bevelBox(W + 0.24, 0.07, D + 0.24, 0.01), { p: [0, H + 0.035, 0] }),
    WHITE,
    paint,
  );
  b.add(
    'steel_dark',
    pose(box(W + 0.28, 0.04, D + 0.28, 1), { p: [0, H - 0.005, 0] }),
    [0.8, 0.8, 0.8],
    paint,
  );
  // wall lamp on door
  b.add(
    'steel_dark',
    pose(bevelBox(0.26, 0.09, 0.18, 0.01), { p: [dx + 0.18, head + 0.26, D / 2 + 0.12] }),
    WHITE,
    frame,
  );
  b.glow(
    pose(box(0.22, 0.004, 0.14, 1), { p: [dx + 0.18, head + 0.213, D / 2 + 0.12] }),
    0xffe8c0,
    7,
  );
  // The words above the door: protruding outside the profiled ribs
  b.label(
    ['SECURITY CHECKPOINT', 'VISITOR CONTROL', 'PIER 9 SECURITY'][variant % 3]!,
    0.09,
    { p: [0.45, head + 0.2, D / 2 + t / 2 + 0.024] },
    { color: 'navy', distress: 0.25 },
  );
  // Air conditioner outdoor unit: outside the back wall, on a bracket 0.55 m above the ground
  const acX = 0.75;
  b.add(
    'paint_white',
    pose(bevelBox(0.82, 0.6, 0.28, 0.015), { p: [acX, 0.9, -D / 2 - 0.2] }),
    [0.95, 0.95, 0.93],
    paint,
  );
  b.add(
    'steel_dark',
    pose(cyl(0.2, 0.2, 0.01, 20, false, 1), {
      p: [acX - 0.14, 0.9, -D / 2 - 0.345],
      r: [Math.PI / 2, 0, 0],
    }),
    [0.6, 0.6, 0.6],
    frame,
  );
  for (const x of [acX - 0.3, acX + 0.3]) {
    b.add(
      'steel_dark',
      pose(box(0.04, 0.04, 0.34, 1), { p: [x, 0.58, -D / 2 - 0.19] }),
      WHITE,
      frame,
    );
  }
  // Pavilion: The table (two legs) against the right wall, the monitor on the table faces the person sitting at the table (−x direction)
  const deskX = W / 2 - 0.35,
    deskTop = 0.73;
  b.add('wood_dark', pose(box(0.55, 0.035, 1.1, 1), { p: [deskX, deskTop, 0.1] }), WHITE, {
    ground: 0,
  });
  for (const x of [deskX - 0.22, deskX + 0.22]) {
    for (const z of [-0.38, 0.58]) {
      b.add(
        'steel_dark',
        pose(cyl(0.018, 0.018, deskTop - plinth, 8, false, 1), {
          p: [x, (deskTop + plinth) / 2, z],
        }),
        WHITE,
        frame,
      );
    }
  }
  b.add(
    'polymer_black',
    pose(box(0.12, 0.012, 0.18, 1), { p: [deskX + 0.1, deskTop + 0.024, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'polymer_black',
    pose(box(0.03, 0.12, 0.04, 1), { p: [deskX + 0.1, deskTop + 0.09, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.035, 0.34, 0.56, 0.008), { p: [deskX + 0.08, deskTop + 0.29, 0.1] }),
    WHITE,
    frame,
  );
  b.glow(
    pose(box(0.004, 0.31, 0.52, 1), { p: [deskX + 0.06, deskTop + 0.29, 0.1] }),
    0x7fa8d0,
    0.8,
  );
  // Chair: in front of the table (−x side)
  const chairX = deskX - 0.55;
  b.add(
    'polymer_black',
    pose(bevelBox(0.48, 0.06, 0.46, 0.02), { p: [chairX, 0.58, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'polymer_black',
    pose(bevelBox(0.06, 0.5, 0.44, 0.02), { p: [chairX - 0.22, 0.88, 0.1] }),
    WHITE,
    frame,
  );
  b.add(
    'steel_dark',
    pose(cyl(0.022, 0.022, 0.42, 8, false, 1), { p: [chairX, plinth + 0.21, 0.1] }),
    WHITE,
    frame,
  );
  return b.build(
    [2.6, 2.7, 2.2],
    [collider([-W / 2 - 0.05, 0, -D / 2 - 0.35], [W / 2 + 0.05, H + 0.07, D / 2 + 0.05], 'metal')],
  );
};

/**
 * One pallet (North America 1200 × 1000 pallets, 1.0 m along x, 1.2 m along z across two front and rear beams): three longitudinal beams, seven panels;
 * Above are film-wrapped cartons (two layers staggered) or four 200-liter steel drums. y is the bottom surface of the pallet.
 */
const palletLoad = (b: PropBuilder, x: number, y: number, kind: number) => {
  const wood: RGB = [0.95, 0.88, 0.75],
    pw = 1.0,
    pd = 1.2;
  for (const xx of [-pw / 2 + 0.02, 0, pw / 2 - 0.02]) {
    b.add('wood_pallet', pose(box(0.04, 0.09, pd, 1), { p: [x + xx, y + 0.045, 0] }), wood, {
      ground: 0,
    });
  }
  for (let k = 0; k < 7; k += 1) {
    b.add(
      'wood_pallet',
      pose(box(pw, 0.016, 0.12, 1), { p: [x, y + 0.098, -pd / 2 + 0.06 + (k * (pd - 0.12)) / 6] }),
      wood,
      { ground: 0 },
    );
  }
  const top = y + 0.106;
  if (kind === 0) {
    for (let l = 0; l < 2; l += 1) {
      for (let i = 0; i < 2; i += 1) {
        for (let k = 0; k < 3; k += 1) {
          const bx = x - 0.245 + i * 0.49,
            bz = -0.39 + k * 0.39 + (l % 2) * 0.01;
          b.add(
            'cardboard',
            pose(bevelBox(0.48, 0.38, 0.38, 0.006), { p: [bx, top + 0.19 + l * 0.38, bz] }),
            [1, 0.96, 0.9],
            { ground: 0, blotch: 0.3 },
          );
        }
      }
    }
    b.add('glass', pose(box(0.99, 0.78, 1.18, 1), { p: [x, top + 0.39, 0] }), [1.1, 1.1, 1.1], {
      ground: 0,
    });
  } else {
    for (const [dx, dz] of [
      [-0.21, -0.3],
      [0.21, -0.3],
      [-0.21, 0.3],
      [0.21, 0.3],
    ] as const) {
      b.add(
        kind === 1 ? 'paint_blue' : 'paint_green',
        pose(cyl(0.2, 0.2, 0.88, 16, false, 1), { p: [x + dx, top + 0.44, dz] }),
        WHITE,
        { ground: 0, streaks: 0.4 },
      );
    }
  }
  return top + (kind === 0 ? 0.78 : 0.88);
};

/**
 * Pallet rack (one cargo space): two blue column frames (two 110 × 85 mm punched columns at the front and rear of each piece, Z-shaped diagonal brace in the middle),
 * There are three layers of 135 mm high orange beams (0.18, 1.55, and 2.92 m above the ground), with two pallets on each layer; the column feet are the base plate plus anchor bolts, and the front column foot is covered with a yellow foot guard.
 */
const buildShelfRack = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 137 + 6),
    W = 2.7,
    D = 1.1,
    H = 4.2,
    upW = 0.11,
    upD = 0.085,
    beamH = 0.135,
    blue = {
      ground: 0.3,
      groundH: 0.4,
      streaks: 0.3,
      blotch: 0.25,
      blotchColor: [0.4, 0.4, 0.42] as RGB,
    },
    levels = [0.18, 1.55, 2.92],
    cols: Collider[] = [];
  for (const sx of [-1, 1]) {
    const x = sx * (W / 2 - upW / 2);
    for (const sz of [-1, 1]) {
      const z = sz * (D / 2 - upD / 2);
      b.add('paint_blue', pose(box(upW, H, upD, 0.6), { p: [x, H / 2, z] }), WHITE, blue);
      for (let k = 0; k < 52; k += 1) {
        b.add(
          'steel_dark',
          pose(box(0.016, 0.022, 0.002, 1), {
            p: [x, 0.12 + k * 0.078, z + sz * (upD / 2 + 0.001)],
          }),
          [0.4, 0.4, 0.4],
          { ground: 0 },
        );
      }
      b.add('steel_galv', pose(box(0.16, 0.008, 0.14, 1), { p: [x, 0.004, z] }), WHITE, blue);
      cols.push(collider([x - upW / 2, 0, z - upD / 2], [x + upW / 2, H, z + upD / 2], 'metal'));
    }
    const ys = [0.2, 1.0, 1.8, 2.6, 3.4, 4.1];
    for (let i = 0; i < ys.length - 1; i += 1) {
      const z0 = i % 2 === 0 ? -1 : 1;
      b.add(
        'paint_blue',
        rod([x, ys[i]!, z0 * (D / 2 - upD)], [x, ys[i + 1]!, -z0 * (D / 2 - upD)], 0.016, 6),
        WHITE,
        blue,
      );
    }
    for (const y of [0.2, 4.1]) {
      b.add('paint_blue', rod([x, y, -(D / 2 - upD)], [x, y, D / 2 - upD], 0.016, 6), WHITE, blue);
    }
    // Foot protection: a steel sheath covering three sides of the front column foot (front plus two sides), 15 mm from the column, 0.45 m high
    {
      const zf = D / 2 - upD / 2,
        gw = upW + 0.06,
        gd = upD + 0.04,
        guard = { ground: 0.3, streaks: 0.4, blotch: 0.4 };
      b.add(
        'paint_yellow',
        pose(bevelBox(gw, 0.45, 0.012, 0.004), { p: [x, 0.225, zf + gd / 2] }),
        WHITE,
        guard,
      );
      for (const s2 of [-1, 1]) {
        b.add(
          'paint_yellow',
          pose(bevelBox(0.012, 0.45, gd, 0.004), { p: [x + s2 * (gw / 2), 0.225, zf] }),
          WHITE,
          guard,
        );
      }
    }
  }
  const clear = W - 2 * upW;
  for (const y of levels) {
    for (const sz of [-1, 1]) {
      b.add(
        'paint_orange',
        pose(bevelBox(clear, beamH, 0.055, 0.006), {
          p: [0, y + beamH / 2, sz * (D / 2 - 0.0275)],
        }),
        WHITE,
        {
          ground: 0.2,
          streaks: 0.3,
          blotch: 0.25,
        },
      );
    }
  }
  // Cargo: two pallets per layer, change types according to variant and number of layers, individual spaces are vacant; the bottom of the pallet is pressed on the top of the beam
  levels.forEach((y, li) => {
    for (const [i, x] of [-0.6, 0.6].entries()) {
      const k = (variant + li * 2 + i) % 4;
      if (k === 3 && li > 0) {
        continue;
      }
      const loadTop = palletLoad(b, x, y + beamH, k % 3);
      cols.push(collider([x - 0.5, y, -0.6], [x + 0.5, loadTop, 0.6], 'metal'));
    }
  });
  b.label(
    `A-${10 + variant}`,
    0.07,
    { p: [-0.95, levels[1]! + beamH / 2, D / 2 + 0.001] },
    { color: 'black', font: 'sans', distress: 0.15 },
  );
  return b.build([W, H, D], cols);
};

registerPropPhysics('guard_booth', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`booth|${v}`, () => buildGuardBooth(ctx, v));
});
registerPropPhysics('shelf_rack', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 4);
  return cached(`rack|${v}`, () => buildShelfRack(ctx, v));
});

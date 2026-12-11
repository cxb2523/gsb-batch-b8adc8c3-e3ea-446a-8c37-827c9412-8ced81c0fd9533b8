/**
 * Shoreline: The dockside shared by all levels (LevelDef.base is 'quay' / 'berth4' is the harbor, and 'riverbank' is the river bank).
 *
 * Constructed according to common container terminals:
 * - The quay wall (dirty concrete) goes down to the water, and is topped with a prefabricated breast wall (cope); the edge facing the water is wrapped with an angle steel to prevent the edges from being eroded by boats and wheels.
 * - A yellow safety line 1.1 m away from the edge on the parapet; a row of car blocks (prefabricated blocks, 2 m sections, yellow and black diagonal stripes), disconnected at the cable piles and ladders.
 * - Expansion joints every 7.5 m in the parapet, from the top surface down to the shore wall.
 * - Only available in the harbor: ladder (two flat steel ladder beams, support legs, round steel steps, and two handrails on the top), arched rubber fenders (two steel flanges on the upper and lower sides),
 * Bollard (bollard_mooring prop), two quay crane rails (the rail surface is 6 mm above the ground, pressure plates, car stops at both ends).
 *
 * The position is the convention of the level (the level data and crane are placed according to these): the shore is at x = 30, the shoreline z is from −30 to 28,
 * The ladder is at z = 20, the quay crane track is at x = 18.5 and 28.5, and the bollard is at x = 29.2.
 */
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod, type RGB } from '../props/kit';
import type { Stage } from './stage';

export const QUAY = {
  x: 30,
  z0: -30,
  z1: 28,
  ladderZ: 20,
  rails: [18.5, 28.5],
  bollardX: 29.2,
  /** The center line */
  shipX: 41,
  /** The rail top height of the quayside bridge rails: the rails are buried in the road surface, with only 6 mm exposed (the rail box of the lower rails is 0.012 high, and the center is on the road surface). */
  railTop: 0.006,
  /** The top surface of the parapet is high; the thickness of the angle steel wrapped on the water-facing edge (one piece each on the top surface of the angle steel and the water-facing edge). */
  top: 0.03,
  angle: 0.012,
  /** Sea surface height (seaY for each level). */
  sea: -1.6,
  bollardZ: [-22, -12, -2, 9, 16.4, 25.6],
} as const;

const WHITE: RGB = [1, 1, 1];
/** The width of the breast wall (safety lines, vehicle blocks, and cable piles are all on it), the height of the top surface, and how far down it goes; how deep the shore wall is underwater; and the height of the sea surface. */
const COPE_W = 1.3;
const TOP = QUAY.top;
const COPE_BOTTOM = -0.45;
const WALL_BOTTOM = -4.5;
const SEA = QUAY.sea;
/** Car stop: distance from edge, width, height, length of one section, seam between sections. */
const KERB = { inset: 0.45, w: 0.3, h: 0.25, len: 2, gap: 0.02 };
const JOINT = 7.5;

/** The interval [a, b] removes the segments in holes and leaves the remaining segments. */
const minus = (a: number, b: number, holes: [number, number][]): [number, number][] => {
  const out: [number, number][] = [];
  let at = a;
  for (const [h0, h1] of [...holes].sort((p, q) => p[0] - q[0])) {
    if (h0 > at) {
      out.push([at, Math.min(h0, b)]);
    }
    at = Math.max(at, h1);
  }
  if (at < b) {
    out.push([at, b]);
  }
  return out.filter(([p, q]) => q - p > 0.05);
};

export const buildQuay = (ctx: GameContext, stage: Stage, harbour: boolean): void => {
  const { x: X, z0, z1, ladderZ } = QUAY,
    b = new PropBuilder(ctx, harbour ? 41 : 43),
    span = z1 - z0 + 2,
    zc = (z0 + z1) / 2,
    concrete = { ground: 0, streaks: 0.35, blotch: 0.3, blotchColor: [0.42, 0.4, 0.36] as RGB },
    steel = { ground: 0, streaks: 0.6, blotch: 0.5, blotchColor: [0.45, 0.28, 0.17] as RGB };
  // Shore wall: The vertical surface facing the water becomes increasingly dirty as you go down (algae grows below the tide level)
  b.add(
    'concrete_dirty',
    pose(box(0.6, COPE_BOTTOM - WALL_BOTTOM, span, 0.8), {
      p: [X - 0.3, (COPE_BOTTOM + WALL_BOTTOM) / 2, zc],
    }),
    [0.92, 0.9, 0.86],
    { ground: 0, streaks: 0.6, blotch: 0.55, blotchColor: [0.3, 0.33, 0.27] },
  );
  // Parapet: chamfered edge facing water
  b.add(
    'concrete',
    pose(bevelBox(COPE_W, TOP - COPE_BOTTOM, span, 0.04), {
      p: [X - COPE_W / 2, (TOP + COPE_BOTTOM) / 2, zc],
    }),
    WHITE,
    concrete,
  );
  // Angle steel on the edge: one on the top and one on the water surface
  b.add(
    'steel_worn',
    pose(box(0.12, QUAY.angle, span, 0.6), { p: [X - 0.06, TOP + QUAY.angle / 2, zc] }),
    WHITE,
    steel,
  );
  b.add(
    'steel_worn',
    pose(box(QUAY.angle, 0.12, span, 0.6), { p: [X + QUAY.angle / 2, TOP - 0.06, zc] }),
    WHITE,
    steel,
  );
  // safety line
  b.add('paint_yellow', pose(box(0.1, 0.004, span, 1), { p: [X - 1.1, TOP + 0.002, zc] }), WHITE, {
    ground: 0,
    streaks: 0.2,
    blotch: 0.3,
    blotchColor: [0.5, 0.46, 0.36],
  });
  // expansion joint
  for (let z = z0 + JOINT / 2; z < z1; z += JOINT) {
    b.add(
      'steel_dark',
      pose(box(COPE_W - 0.02, 0.002, 0.02, 1), { p: [X - COPE_W / 2, TOP + 0.0002, z] }),
      WHITE,
      {
        ground: 0,
      },
    );
    b.add(
      'steel_dark',
      pose(box(0.002, TOP - WALL_BOTTOM, 0.02, 1), { p: [X + 0.0008, (TOP + WALL_BOTTOM) / 2, z] }),
      WHITE,
      {
        ground: 0,
      },
    );
  }
  // Vehicle block: Allow 1 m before and after the cable pile, and 1.5 m before and after the ladder.
  const holes: [number, number][] = [
    ...(harbour ? QUAY.bollardZ.map((z): [number, number] => [z - 1, z + 1]) : []),
    ...(harbour ? [[ladderZ - 1.5, ladderZ + 1.5] as [number, number]] : []),
  ];
  const kerbs = minus(z0 + 0.3, z1 - 0.3, holes);
  for (const [a, c] of kerbs) {
    const n = Math.max(1, Math.round((c - a) / KERB.len)),
      step = (c - a) / n;
    for (let k = 0; k < n; k += 1) {
      b.add(
        'hazard_stripes',
        pose(bevelBox(KERB.w, KERB.h, step - KERB.gap, 0.025), {
          p: [X - KERB.inset - KERB.w / 2, TOP + KERB.h / 2, a + step * (k + 0.5)],
        }),
        WHITE,
        { ground: 0.2, groundH: 0.15, streaks: 0.3, blotch: 0.35, blotchColor: [0.4, 0.38, 0.33] },
      );
    }
  }
  // Rust marks and stains on the shore wall: one rust mark on each bottom of the cable pile, and a few random others
  for (const z of harbour ? QUAY.bollardZ : []) {
    b.decal('rust_run', 0.9, {
      p: [X + 0.004, COPE_BOTTOM - 0.48, z + 0.2],
      r: [0, Math.PI / 2, 0],
    });
  }
  for (let k = 0; k < 7; k += 1) {
    const z = z0 + 2 + b.rand() * (z1 - z0 - 4);
    if (Math.abs(z - ladderZ) > 1.2) {
      b.decal('grime_streak', 1.4 + b.rand(), { p: [X + 0.0035, -1.6, z], r: [0, Math.PI / 2, 0] });
    }
  }
  if (harbour) {
    ladder(b, X, ladderZ);
    fenders(b, X);
    rails(b);
  }
  stage.staticRoot.add(b.build([COPE_W, TOP - WALL_BOTTOM, span], []));
  // The collision between the parapet and the shore wall (does not enter the navigation grid), and a wall on the water side that only blocks the player (preventing them from falling into the water)
  stage.col(X - COPE_W, WALL_BOTTOM, z0 - 1, X, TOP, z1 + 1, 'concrete', { noNav: true });
  stage.col(X + 0.03, -5, z0 - 2, X + 0.7, 8, z1 + 2, 'concrete', { playerOnly: true });
  // Car block: Each row of consecutive sections has a collision box (the gap between the sections cannot be drilled through)
  for (const [a, c] of kerbs) {
    stage.col(X - KERB.inset - KERB.w, TOP, a, X - KERB.inset, TOP + KERB.h, c, 'concrete');
  }
  for (const z of harbour ? QUAY.bollardZ : []) {
    stage.place('bollard_mooring', QUAY.bollardX, z, 0, { seed: 7 + Math.round(Math.abs(z) * 3) });
  }
  if (harbour) {
    // Block the car together with the buffer block
    for (const x of QUAY.rails) {
      for (const [z, face] of [
        [z0 + STOP.inset, 1],
        [z1 - STOP.inset, -1],
      ] as const) {
        const near = z + face * (STOP.len / 2 + STOP.buffer),
          far = z - face * (STOP.len / 2);
        stage.col(
          x - STOP.half,
          0,
          Math.min(near, far),
          x + STOP.half,
          0.8,
          Math.max(near, far),
          'metal',
        );
      }
    }
  }
};

/**
 * Ladder: two flat steel ladder beams (80 × 16 mm) 150 mm away from the shore wall, with a pair of legs every 1.2 m; round steel step bars 300 mm each;
 * There are two handrails on the top of the parapet (half ellipse: span 0.6 m from the top of the ladder beam to the shore, arch height 1 m, Ø32 round steel) for handholding when going ashore.
 */
const ladder = (b: PropBuilder, X: number, z: number) => {
  const yellow = { ground: 0, streaks: 0.4, blotch: 0.45, blotchColor: [0.45, 0.3, 0.18] as RGB },
    off = 0.15,
    lx = X + off,
    top = TOP,
    bottom = -4.2;
  for (const s of [-1, 1]) {
    const zz = z + s * 0.23;
    b.add(
      'paint_yellow',
      pose(box(0.016, top - bottom, 0.08, 0.6), { p: [lx, (top + bottom) / 2, zz] }),
      WHITE,
      yellow,
    );
    for (let y = bottom + 0.3; y < top - 0.2; y += 1.2) {
      b.add(
        'paint_yellow',
        pose(box(off, 0.05, 0.016, 1), { p: [X + off / 2, y, zz] }),
        WHITE,
        yellow,
      );
    }
    const pts: [number, number, number][] = [];
    for (let k = 0; k <= 10; k += 1) {
      const a = (k / 10) * Math.PI;
      pts.push([lx - 0.3 + Math.cos(a) * 0.3, top + Math.sin(a) * 1.0, zz]);
    }
    for (let k = 0; k < pts.length - 1; k += 1) {
      b.add('paint_yellow', rod(pts[k]!, pts[k + 1]!, 0.016, 8), WHITE, yellow);
    }
    // Weld a bottom plate to the end that falls on the parapet.
    b.add(
      'steel_dark',
      pose(box(0.09, 0.012, 0.09, 1), { p: [lx - 0.6, top + 0.006, zz] }),
      WHITE,
      { ground: 0 },
    );
  }
  for (let y = bottom + 0.15; y < top - 0.1; y += 0.3) {
    b.add('steel_galv', rod([lx, y, z - 0.23], [lx, y, z + 0.23], 0.0125, 6), WHITE, {
      ground: 0,
      streaks: 0.5,
      blotch: 0.4,
      blotchColor: [0.42, 0.3, 0.2],
    });
  }
  b.label(
    'LADDER',
    0.16,
    { p: [X - 0.75, TOP + 0.003, z], r: [-Math.PI / 2, 0, Math.PI / 2] },
    { color: 'yellow', font: 'stencil', distress: 0.45 },
  );
};

/**
 * Arched rubber fenders: one piece every 6 m (with both sides of the ladder out of the way), from the bottom of the parapet to 0.1 m above the sea (about 1 m high), 0.3 m wide, and protruding 0.25 m.
 * The upper and lower steel flanges are pressed against the quay wall.
 */
const fenders = (b: PropBuilder, X: number) => {
  const { z0, z1, ladderZ } = QUAY,
    hi = COPE_BOTTOM - 0.02,
    lo = SEA + 0.1,
    mid = (hi + lo) / 2;
  for (let z = z0 + 3; z < z1 - 0.5; z += 6) {
    if (Math.abs(z - ladderZ) < 2.5) {
      continue;
    }
    b.add(
      'rubber',
      pose(bevelBox(0.25, hi - lo - 0.16, 0.3, 0.05), { p: [X + 0.125, mid, z] }),
      [0.5, 0.5, 0.52],
      {
        ground: 0,
        streaks: 0.5,
        blotch: 0.4,
        blotchColor: [0.4, 0.4, 0.35],
      },
    );
    for (const y of [hi - 0.07, lo + 0.07]) {
      b.add('steel_dark', pose(box(0.03, 0.14, 0.46, 1), { p: [X + 0.015, y, z] }), WHITE, {
        ground: 0,
        streaks: 0.6,
        blotch: 0.6,
        blotchColor: [0.45, 0.28, 0.17],
      });
      for (const dz of [-0.17, 0.17]) {
        b.add(
          'steel_galv',
          pose(cyl(0.018, 0.018, 0.02, 6, false, 1), {
            p: [X + 0.04, y, z + dz],
            r: [0, 0, Math.PI / 2],
          }),
          WHITE,
          { ground: 0 },
        );
      }
    }
  }
};

/** The distance between the quayside rail car block and the shoreline, the half-width and half-length of the block, and how much the buffer block extends. */
const STOP = { inset: 0.5, half: 0.2, len: 0.5, buffer: 0.16 };

/**
 * Quayside bridge track: The steel rail is buried in the road surface, the rail surface is only 6 mm above the ground (cars can press over it), and there is a 0.42 m wide grouting strip on both sides;
 * The pressure plate is 0.45 m in one piece, staggered left and right; there is a car stop at each end: a welded steel block (yellow and black twill), and two cylindrical rubber buffers facing the track.
 */
const rails = (b: PropBuilder) => {
  const { z0, z1, rails: xs } = QUAY,
    a = z0 + 0.25,
    c = z1 - 0.25,
    len = c - a,
    zc = (a + c) / 2;
  for (const x of xs) {
    b.add('steel_dark', pose(box(0.42, 0.004, len, 1), { p: [x, 0.002, zc] }), [0.7, 0.7, 0.7], {
      ground: 0,
    });
    b.add('steel_worn', pose(box(0.1, 0.012, len, 0.6), { p: [x, 0, zc] }), WHITE, {
      ground: 0,
      blotch: 0.3,
      blotchColor: [0.5, 0.36, 0.25],
    });
    let side = 1;
    for (let z = a + 0.3; z < c - 0.2; z += 0.45) {
      b.add(
        'steel_dark',
        pose(box(0.07, 0.014, 0.09, 1), { p: [x + side * 0.11, 0.007, z] }),
        WHITE,
        { ground: 0 },
      );
      side = -side;
    }
    for (const [z, face] of [
      [z0 + STOP.inset, 1],
      [z1 - STOP.inset, -1],
    ] as const) {
      b.add(
        'hazard_stripes',
        pose(bevelBox(2 * STOP.half, 0.8, STOP.len, 0.03), { p: [x, 0.4, z] }),
        WHITE,
        {
          ground: 0.3,
          groundH: 0.3,
          streaks: 0.4,
        },
      );
      for (const dx of [-0.09, 0.09]) {
        b.add(
          'rubber',
          pose(cyl(0.08, 0.08, STOP.buffer, 12, false, 1), {
            p: [x + dx, 0.5, z + face * (STOP.len / 2 + STOP.buffer / 2)],
            r: [Math.PI / 2, 0, 0],
          }),
          [0.5, 0.5, 0.52],
          { ground: 0 },
        );
      }
    }
  }
};

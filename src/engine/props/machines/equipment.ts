/**
 * Fixed equipment: generator sets, refrigerated container sets, tarpaulin-covered cargo, relay cabinets (level objectives).
 */
import { BufferAttribute, BufferGeometry, Group, Mesh } from '../../three/binds';
import type { Material, Object3D } from '../../three/binds';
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
  ring,
  rod,
  smooth,
  type RGB,
} from '../kit';
import { matsOf } from '../runtime';

const WHITE: RGB = [1, 1, 1];
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/** Louvre: A row of diagonal strips arranged on a panel (on a panel with the normal facing +z, the strips edge x). The strip pitch is 50 mm and the blades are inclined at 30°, which are common rainproof louver specifications. */
const louvres = (
  b: PropBuilder,
  mat: string,
  tint: RGB,
  at: [number, number, number],
  w: number,
  h: number,
  yaw: number,
  wear: object,
) => {
  const n = Math.max(3, Math.round(h / 0.05));
  for (let k = 0; k < n; k += 1) {
    const y = at[1] - h / 2 + (k + 0.5) * (h / n);
    b.add(
      mat,
      pose(pose(box(w, 0.005, 0.042, 1), { p: [0, 0, 0.016], r: [Math.PI / 6, 0, 0] }), {
        p: [at[0], y, at[2]],
        r: [0, yaw, 0],
      }),
      tint,
      wear,
    );
  }
};

/**
 * Generator set (40 kVA silent box): 2.2 × 1.0 m channel steel chassis (with forklift port), a soundproof box on top - two access doors with louvers on each side,
 * One end is the control panel door (with observation window and emergency stop button), the other end is the air inlet louver; the top exhaust pipe and rainproof cap, and a lifting lug in the middle; the fuel tank filler port is at the lower corner of the air inlet end.
 */
const buildGenerator = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 157 + 3),
    L = 2.2,
    D = 1.0,
    base = 0.18,
    H = 1.32,
    colors: [string, RGB][] = [
      ['paint_yellow', [1, 1, 1]],
      ['paint_orange', [1, 1, 1]],
      ['paint_grey', [0.9, 0.95, 0.9]],
    ],
    [mat, tint] = colors[variant % colors.length]!,
    paint = {
      ground: 0.4,
      groundH: 0.35,
      streaks: 0.55,
      blotch: 0.4,
      blotchColor: [0.42, 0.35, 0.28] as RGB,
    },
    frame = {
      ground: 0.4,
      groundH: 0.2,
      streaks: 0.4,
      blotch: 0.5,
      blotchColor: [0.5, 0.32, 0.2] as RGB,
    };
  // Base frame: two 120 mm wide longitudinal channels; forklift opening 240 × 85 mm, center distance 1.04 m (common fork spacing)
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(bevelBox(L, base, 0.12, 0.008), { p: [0, base / 2, s * (D / 2 - 0.06)] }),
      WHITE,
      frame,
    );
    for (const x of [-0.52, 0.52]) {
      b.add(
        'steel_dark',
        pose(box(0.24, 0.085, 0.004, 1), { p: [x, base * 0.45, s * (D / 2 + 0.001)] }),
        [0.3, 0.3, 0.3],
        { ground: 0 },
      );
    }
  }
  b.add('steel_dark', pose(box(L, 0.02, D, 1), { p: [0, base - 0.01, 0] }), WHITE, frame);
  // cabinet
  const top = base + H;
  b.add(mat, pose(bevelBox(L, H, D, 0.015), { p: [0, base + H / 2, 0] }), tint, paint);
  b.add(
    mat,
    pose(bevelBox(L + 0.04, 0.04, D + 0.04, 0.01), { p: [0, top + 0.02, 0] }),
    [tint[0] * 0.92, tint[1] * 0.92, tint[2] * 0.92],
    paint,
  );
  // Access doors on both sides: door seams, hinges, door handles, blinds
  for (const s of [-1, 1]) {
    for (const x of [-0.5, 0.5]) {
      const z = s * (D / 2 + 0.002),
        yaw = s > 0 ? 0 : Math.PI;
      b.add(
        'steel_dark',
        pose(box(0.9, 0.006, 0.004, 1), { p: [x, base + 0.08, z] }),
        [0.4, 0.4, 0.4],
        { ground: 0 },
      );
      b.add(
        'steel_dark',
        pose(box(0.9, 0.006, 0.004, 1), { p: [x, top - 0.1, z] }),
        [0.4, 0.4, 0.4],
        { ground: 0 },
      );
      for (const dx of [-0.45, 0.45]) {
        b.add(
          'steel_dark',
          pose(box(0.006, H - 0.18, 0.004, 1), { p: [x + dx, base + H / 2 - 0.01, z] }),
          [0.4, 0.4, 0.4],
          { ground: 0 },
        );
      }
      louvres(b, mat, tint, [x, base + H * 0.62, z], 0.6, 0.38, yaw, paint);
      b.add(
        'polymer_black',
        pose(box(0.03, 0.12, 0.03, 1), { p: [x + s * 0.38, base + H * 0.45, z + s * 0.015] }),
        WHITE,
        { ground: 0 },
      );
    }
  }
  // Control terminal (+x): panel door, observation window, emergency stop
  const ex = L / 2 + 0.002;
  b.add(
    'steel_dark',
    pose(box(0.004, 0.62, 0.62, 1), { p: [ex, base + H * 0.55, 0] }),
    [0.45, 0.45, 0.45],
    { ground: 0 },
  );
  b.add('glass', pose(box(0.006, 0.22, 0.34, 1), { p: [ex + 0.002, base + H * 0.62, 0] }), WHITE, {
    ground: 0,
  });
  b.glow(
    pose(box(0.002, 0.06, 0.12, 1), { p: [ex + 0.003, base + H * 0.64, -0.05] }),
    0x60ff90,
    1.2,
  );
  b.add(
    'plastic_red',
    pose(cyl(0.035, 0.035, 0.03, 12, false, 1), {
      p: [ex + 0.017, base + H * 0.42, 0.42],
      r: [0, 0, Math.PI / 2],
    }),
    [1.3, 0.6, 0.5],
    { ground: 0 },
  );
  b.add(
    'paint_yellow',
    pose(box(0.004, 0.11, 0.11, 1), { p: [ex, base + H * 0.42, 0.42] }),
    WHITE,
    { ground: 0 },
  );
  // Air inlet end (−x): full-surface louvers
  louvres(b, mat, tint, [-L / 2 - 0.002, base + H * 0.55, 0], 0.7, 0.8, -Math.PI / 2, paint);
  // Exhaust pipe, rain cap and lifting lugs
  const exX = L / 2 - 0.35;
  b.add(
    'steel_rust',
    pose(cyl(0.055, 0.055, 0.35, 12, false, 1), { p: [exX, top + 0.175, -0.2] }),
    WHITE,
    { ground: 0, streaks: 0.6, blotch: 0.6 },
  );
  b.add(
    'steel_rust',
    pose(box(0.14, 0.006, 0.14, 1), { p: [exX + 0.02, top + 0.36, -0.2], r: [0, 0, 0.4] }),
    WHITE,
    { ground: 0 },
  );
  b.add(
    'steel_dark',
    pose(ring(0.06, 0.014, 12, 5), { p: [0, top + 0.116, 0], r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
  b.add('steel_dark', pose(box(0.1, 0.06, 0.1, 1), { p: [0, top + 0.04, 0] }), WHITE, {
    ground: 0,
  });
  // oil filler
  b.add(
    'steel_dark',
    pose(cyl(0.04, 0.04, 0.05, 12, false, 1), {
      p: [-L / 2 - 0.02, base + 0.2, -0.3],
      r: [0, 0, Math.PI / 2],
    }),
    WHITE,
    { ground: 0 },
  );
  b.label(
    `${[40, 60, 30][variant % 3]} KVA`,
    0.08,
    { p: [-0.5, top - 0.2, D / 2 + 0.003] },
    { color: 'black', distress: 0.3 },
  );
  b.label(
    'DIESEL ONLY',
    0.035,
    { p: [-L / 2 - 0.003, base + 0.09, -0.3], r: [0, -Math.PI / 2, 0] },
    { color: 'black', distress: 0.3 },
  );
  b.decal('hazard_voltage', 0.13, {
    p: [ex + 0.003, base + H * 0.9, -0.2],
    r: [0, Math.PI / 2, 0],
  });
  return b.build(
    [L, top + 0.04, D],
    [collider([-L / 2, 0, -D / 2], [L / 2, top + 0.04, D / 2], 'metal')],
  );
};

/**
 * Refrigerated container unit (installed at one end of the container, facing −x): aluminum frame, the lower half is the condenser - the two fan ports with grilles are on the left, and the right side is reserved for the control box;
 * The upper half is composed of two evaporator access panels, followed by an air inlet louver; the control box (with display screen and two indicator lights) is on the right side of the fan, and the power cord is coiled on a hook below it, with the plug hanging down. Thickness 0.5, width and height 2.3 m.
 */
const buildReefer = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 163 + 1),
    T = 0.5,
    S = 2.3,
    face = -T / 2 - 0.003,
    alu = {
      ground: 0.3,
      groundH: 0.3,
      streaks: 0.5,
      blotch: 0.35,
      blotchColor: [0.5, 0.45, 0.38] as RGB,
    },
    yaw = -Math.PI / 2,
    onFace = (z: number, y: number, dx = 0) => ({
      p: [face - dx, y, z] as const,
      r: [0, yaw, 0] as const,
    });
  b.add('aluminium', pose(bevelBox(T, S, S, 0.02), { p: [0, S / 2, 0] }), [0.95, 0.95, 0.95], alu);
  // Frame: One circle of C-shaped aluminum profile
  for (const z of [-S / 2 + 0.04, S / 2 - 0.04]) {
    b.add(
      'aluminium',
      pose(box(0.06, S, 0.08, 0.5), { p: [face + 0.01, S / 2, z] }),
      [0.85, 0.85, 0.85],
      alu,
    );
  }
  for (const y of [0.04, S / 2 + 0.05, S - 0.04]) {
    b.add(
      'aluminium',
      pose(box(0.06, 0.08, S, 0.5), { p: [face + 0.01, y, 0] }),
      [0.85, 0.85, 0.85],
      alu,
    );
  }
  // Condenser area: a dark protective plate in the lower half, with the fan port on top
  b.add(
    'steel_dark',
    pose(box(0.006, 1.0, 2.1, 1), { p: [face - 0.002, 0.68, 0] }),
    [0.5, 0.5, 0.5],
    { ground: 0.2 },
  );
  // Condenser fan: Two φ640 fan ports are arranged on the left; the grille is a concentric circle with a cross, protruding 45 mm from the panel, and the blades are behind the grille
  const fanR = 0.32,
    fanY = 0.68,
    guard = face - 0.045;
  for (const z of [-0.66, 0.06]) {
    b.add(
      'steel_dark',
      pose(cyl(fanR, fanR, 0.01, 24, false, 1), {
        p: [face - 0.006, fanY, z],
        r: [0, 0, Math.PI / 2],
      }),
      [0.22, 0.22, 0.22],
      { ground: 0 },
    );
    for (const rr of [0.09, 0.16, 0.23, 0.3]) {
      b.add(
        'steel_bare',
        pose(ring(rr, 0.004, 24, 3), { p: [guard, fanY, z], r: [0, 0, Math.PI / 2] }),
        [0.8, 0.8, 0.8],
        { ground: 0 },
      );
    }
    for (const a of [Math.PI / 4, -Math.PI / 4]) {
      b.add(
        'steel_bare',
        pose(box(0.007, 2 * fanR, 0.007, 1), { p: [guard - 0.002, fanY, z], r: [a, 0, 0] }),
        [0.8, 0.8, 0.8],
        { ground: 0 },
      );
    }
    // The four legs of the grille support the grille on the panel.
    for (const a of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2]) {
      const yy = fanY + Math.cos(a) * 0.3,
        zz = z + Math.sin(a) * 0.3;
      b.add('steel_bare', rod([face, yy, zz], [guard, yy, zz], 0.004, 4), [0.8, 0.8, 0.8], {
        ground: 0,
      });
    }
    // Hub and four blades: the blades are twisted 20° around their own radial axis, and the thickness direction does not exceed the grille
    b.add(
      'steel_dark',
      pose(cyl(0.06, 0.06, 0.03, 12, false, 1), {
        p: [face - 0.022, fanY, z],
        r: [0, 0, Math.PI / 2],
      }),
      [0.3, 0.3, 0.3],
      { ground: 0 },
    );
    for (let k = 0; k < 4; k += 1) {
      const a = (k / 4) * Math.PI * 2 + variant * 0.4;
      b.add(
        'steel_dark',
        pose(pose(box(0.004, 0.22, 0.1, 1), { r: [0, 0.35, 0] }), {
          p: [face - 0.022, fanY + Math.cos(a) * 0.17, z + Math.sin(a) * 0.17],
          r: [a, 0, 0],
        }),
        [0.32, 0.32, 0.32],
        { ground: 0 },
      );
    }
  }
  // Evaporator access panel and upper louver
  for (const z of [-0.55, 0.55]) {
    b.add(
      'aluminium',
      pose(box(0.01, 0.8, 0.95, 1), { p: [face - 0.006, 1.65, z] }),
      [0.9, 0.9, 0.9],
      alu,
    );
    for (const dz of [-0.4, 0.4]) {
      for (const dy of [-0.35, 0.35]) {
        b.add(
          'steel_bare',
          pose(cyl(0.012, 0.012, 0.01, 6, false, 1), {
            p: [face - 0.013, 1.65 + dy, z + dz],
            r: [0, 0, Math.PI / 2],
          }),
          WHITE,
          { ground: 0 },
        );
      }
    }
  }
  louvres(b, 'aluminium', [0.85, 0.85, 0.85], [face - 0.002, 2.135, 0], 0.9, 0.14, yaw, alu);
  // Control box: right side of the fan, display screen, indicator light
  const cz = 0.78,
    cy = 0.8;
  b.add(
    'paint_white',
    pose(bevelBox(0.12, 0.34, 0.34, 0.01), { p: [face - 0.06, cy, cz] }),
    [0.95, 0.95, 0.95],
    alu,
  );
  b.add(
    'steel_dark',
    pose(box(0.004, 0.08, 0.16, 1), { p: [face - 0.121, cy + 0.06, cz] }),
    [0.3, 0.3, 0.3],
    { ground: 0 },
  );
  b.glow(pose(box(0.002, 0.06, 0.14, 1), { p: [face - 0.124, cy + 0.06, cz] }), 0x7ff0a0, 1.5);
  b.glow(
    pose(cyl(0.012, 0.012, 0.004, 8, false, 1), {
      p: [face - 0.123, cy - 0.06, cz - 0.08],
      r: [0, 0, Math.PI / 2],
    }),
    0x40ff60,
    3,
  );
  b.glow(
    pose(cyl(0.012, 0.012, 0.004, 8, false, 1), {
      p: [face - 0.123, cy - 0.06, cz - 0.04],
      r: [0, 0, Math.PI / 2],
    }),
    0xffa020,
    3,
  );
  // Power cord: Coiled in a circle on the hook under the control box, with the plug hanging down
  b.add('steel_dark', rod([face, 0.56, 0.98], [face - 0.12, 0.56, 0.98], 0.012, 6), WHITE, {
    ground: 0,
  });
  b.add(
    'rubber',
    pose(ring(0.12, 0.018, 18, 6), { p: [face - 0.1, 0.45, 0.98], r: [0, 0, Math.PI / 2] }),
    [0.9, 0.55, 0.15],
    { ground: 0 },
  );
  b.add(
    'rubber',
    rod([face - 0.1, 0.33, 0.98], [face - 0.12, 0.2, 0.92], 0.018, 6),
    [0.9, 0.55, 0.15],
    { ground: 0 },
  );
  b.add(
    'plastic_red',
    pose(cyl(0.04, 0.04, 0.12, 10, false, 1), { p: [face - 0.12, 0.14, 0.92] }),
    [1.2, 0.5, 0.3],
    { ground: 0 },
  );
  b.label(`R-${3100 + variant * 47}`, 0.07, onFace(-0.55, 2.0, 0.014), {
    color: 'navy',
    distress: 0.3,
  });
  b.label('-25 C', 0.06, onFace(0.55, 2.0, 0.014), { color: 'navy', distress: 0.3 });
  return b.build(
    [T, S, S],
    [
      collider([-T / 2, 0, -S / 2], [T / 2, S, S / 2], 'metal'),
      // The control box, hanging power cords and plugs protrude from the unit surface
      collider([face - 0.14, 0.08, 0.6], [-T / 2, cy + 0.18, 1.08], 'metal'),
    ],
  );
};

/**
 * Tarpaulin-covered goods: Two piles of goods of different heights on a pallet (not visible), covered with a tarpaulin - the top surface rises and falls according to the height of the goods below.
 * The two piles collapsed between them, with the four sides hanging down and the bottom poking out; two orange straps were stretched across it, with buckles on the sides; there was a row of metal grommets on the edge of the tarp.
 */
const buildTarpCargo = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 167 + 9),
    L = 2.4,
    D = 1.4,
    // European standard pallet height 144 mm
    deck = 0.144,
    rand = b.rand,
    hA = 1.1 + rand() * 0.25,
    hB = 0.75 + rand() * 0.35,
    split = -0.05 + (rand() - 0.5) * 0.3,
    tarpColors: RGB[] = [
      [0.55, 0.85, 0.6],
      [0.55, 0.7, 1.05],
      [0.95, 0.8, 0.5],
    ];
  // Tray (visible bottom edge)
  b.add(
    'wood_pallet',
    pose(box(L - 0.1, 0.12, D - 0.1, 1), { p: [0, 0.06, 0] }),
    [0.95, 0.88, 0.75],
    { ground: 0.3, groundH: 0.1 },
  );
  // Tarpaulin: a grid that wraps a "goods shape" according to (u, v): the height of the top surface transitions between two stacks with x, and the four sides hang down
  const nx = 28,
    nz = 16,
    pos: number[] = [],
    uv: number[] = [],
    idx: number[] = [],
    hx = L / 2 - 0.04,
    hz = D / 2 - 0.04,
    heightAt = (x: number) => {
      const t = Math.min(1, Math.max(0, (x - split) / 0.25 + 0.5));
      const sag = Math.exp(-((x - split) ** 2) / 0.02) * 0.08;
      return hA + (hB - hA) * (t * t * (3 - 2 * t)) - sag;
    };
  // Grid coordinates: one circle along x (u from −1 to 1), along z from −1 through the top to +1; the side hangs down to the bottom at |z| = hz
  const rows = nz * 2 + 8;
  for (let i = 0; i <= nx; i += 1) {
    const x = -hx + (i / nx) * 2 * hx,
      top = deck + heightAt(x);
    for (let j = 0; j <= rows; j += 1) {
      const t = j / rows;
      let y: number, z: number;
      if (t < 0.2) {
        const k = t / 0.2;
        z = -hz - 0.05 * (1 - k) ** 2;
        y = deck - 0.02 + (top - deck - 0.05) * k;
      } else if (t > 0.8) {
        const k = (1 - t) / 0.2;
        z = hz + 0.05 * (1 - k) ** 2;
        y = deck - 0.02 + (top - deck - 0.05) * k;
      } else {
        const k = (t - 0.2) / 0.6;
        z = -hz + k * 2 * hz;
        y = top + Math.sin(k * Math.PI) * 0.02;
      }
      // Tarpaulin folds: low-frequency undulations
      const wob = Math.sin(x * 7 + j * 0.9 + variant) * 0.012 + Math.sin(x * 2.3 - j * 0.4) * 0.01;
      pos.push(x, y + wob, z + wob * 0.5);
      // uv is calculated in meters: u along the length, v along the circle around the top surface
      uv.push(x + L / 2, t * (2 * (D / 2) + 2 * hA));
    }
  }
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const a = i * (rows + 1) + j,
        c = a + rows + 1;
      idx.push(a, a + 1, c, c, a + 1, c + 1);
    }
  }
  const tarp = makeGeo(pos, uv, idx);
  b.add('tarp', smooth(tarp), tarpColors[variant % tarpColors.length]!, {
    ground: 0.3,
    groundH: 0.4,
    streaks: 0.5,
    blotch: 0.5,
    blotchColor: [0.5, 0.48, 0.42],
  });
  // Cloth at both ends: a vertical piece of cloth at x = ±hx (top edge follows height)
  for (const s of [-1, 1]) {
    const h = heightAt(s * hx);
    b.add(
      'tarp',
      pose(box(0.01, h + 0.03, D - 0.08, 0.3), { p: [s * hx, deck - 0.02 + (h + 0.03) / 2, 0] }),
      tarpColors[variant % tarpColors.length]!,
      {
        ground: 0.3,
        groundH: 0.4,
        streaks: 0.5,
      },
    );
  }
  // Straps: two runs around mesh columns, offset 12 mm outward; buckles on +z side at y = 0.42 m
  const at = (i: number, j: number): [number, number, number] => {
    const k = (i * (rows + 1) + j) * 3;
    return [pos[k]!, pos[k + 1]!, pos[k + 2]!];
  };
  for (const i of [Math.round(nx * 0.22), Math.round(nx * 0.78)]) {
    const path: [number, number, number][] = [];
    for (let j = 0; j <= rows; j += 1) {
      const p = at(i, j),
        q0 = at(i, Math.max(0, j - 1)),
        q1 = at(i, Math.min(rows, j + 1)),
        ty = q1[1] - q0[1],
        tz = q1[2] - q0[2],
        len = Math.hypot(ty, tz) || 1;
      path.push([p[0], p[1] + (tz / len) * 0.012, p[2] - (ty / len) * 0.012]);
    }
    for (let j = 0; j < rows; j += 1) {
      b.add('plastic_red', rod(path[j]!, path[j + 1]!, 0.01, 4), [1.3, 0.7, 0.3], { ground: 0 });
    }
    const buckle = path.reduce((best, p) =>
      p[2] > 0 && Math.abs(p[1] - (deck + 0.42)) < Math.abs(best[1] - (deck + 0.42)) ? p : best,
    );
    b.add(
      'steel_bare',
      pose(bevelBox(0.06, 0.12, 0.035, 0.006), { p: [buckle[0], buckle[1], buckle[2] + 0.012] }),
      WHITE,
      { ground: 0 },
    );
  }
  // Buttonhole: the lower edge of the two long sides
  for (let k = 0; k < 8; k += 1) {
    const x = -hx + 0.15 + k * ((2 * hx - 0.3) / 7);
    for (const s of [-1, 1]) {
      b.add(
        'steel_bare',
        pose(ring(0.012, 0.003, 8, 3), {
          p: [x, deck + 0.05, s * (hz + 0.049)],
          r: [Math.PI / 2, 0, 0],
        }),
        WHITE,
        { ground: 0 },
      );
    }
  }
  const tall = Math.max(hA, hB) + deck;
  return b.build(
    [L, 1.5, D],
    [
      collider([-L / 2, 0, -D / 2], [L / 2, Math.min(hA, hB) + deck, D / 2], 'dirt'),
      // The taller pile (hA, never lower than hB) is on the −x side of split
      collider([-L / 2, deck, -D / 2], [split, tall, D / 2], 'dirt'),
    ],
  );
};

/** vertices, uvs and indices → geometry (normals followed by smooth). */
const makeGeo = (pos: number[], uv: number[], idx: number[]): BufferGeometry => {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.setIndex(idx);
  return geo.toNonIndexed();
};

/**
 * Relay Cabinet (Level Objective: Communications Relay to Cut): An outdoor equipment cabinet (1.0 × 1.85 × 0.7, gray) on a concrete base, two doors on the front
 * (upper and lower blinds, door handles, nameplates), an air conditioning radiator on the side; an antenna pole on the top of the cabinet (two sector plate antennas, a whip antenna) and a signal light;
 * Cables are drilled into the ground from the sides of the base.
 * Status (userData.setState): 'live' the amber light flashes slowly and the front status bar is on; 'cutting' the light flashes quickly; 'cut' all goes off and the cabinet door opens a crack.
 * The parts that change (signal lights, status bars, cabinet doors) are marked as noMerge, and are left when the level merges static meshes.
 */
const buildRelay = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 173 + 4),
    W = 1.0,
    D = 0.7,
    plinth = 0.12,
    H = 1.85,
    grey = {
      ground: 0.35,
      groundH: 0.4,
      streaks: 0.55,
      blotch: 0.35,
      blotchColor: [0.5, 0.42, 0.34] as RGB,
    };
  b.add(
    'concrete',
    pose(bevelBox(W + 0.2, plinth, D + 0.2, 0.01), { p: [0, plinth / 2, 0] }),
    [0.9, 0.88, 0.84],
    { ground: 0.3, groundH: 0.1 },
  );
  b.add(
    'paint_grey',
    pose(bevelBox(W, H, D, 0.012), { p: [0, plinth + H / 2, 0] }),
    [1, 1, 1],
    grey,
  );
  b.add(
    'paint_grey',
    pose(bevelBox(W + 0.08, 0.05, D + 0.1, 0.01), { p: [0, plinth + H + 0.025, 0] }),
    [0.9, 0.9, 0.9],
    grey,
  );
  // Radiator on the side: a row of vertical fins on a base plate
  b.add(
    'aluminium',
    pose(box(0.006, 0.92, 0.5, 1), { p: [W / 2 + 0.003, plinth + 0.95, -0.025] }),
    [0.85, 0.85, 0.85],
    { ground: 0, streaks: 0.4 },
  );
  for (let k = 0; k < 10; k += 1) {
    b.add(
      'aluminium',
      pose(box(0.04, 0.9, 0.006, 1), { p: [W / 2 + 0.02, plinth + 0.95, -0.25 + k * 0.05] }),
      WHITE,
      { ground: 0, streaks: 0.4 },
    );
  }
  // Antenna mast, sector plate antenna, whip antenna
  const topY = plinth + H + 0.05;
  b.add(
    'steel_galv',
    pose(cyl(0.03, 0.03, 0.55, 10, false, 1), { p: [-0.28, topY + 0.275, -0.18] }),
    WHITE,
    { ground: 0, streaks: 0.4 },
  );
  for (const a of [0.4, 0.4 + (2 * Math.PI) / 3]) {
    b.add(
      'paint_white',
      pose(pose(bevelBox(0.12, 0.42, 0.05, 0.01), { p: [0, 0, 0.055] }), {
        p: [-0.28, topY + 0.4, -0.18],
        r: [0, a, 0],
      }),
      [0.95, 0.95, 0.93],
      {
        ground: 0,
        streaks: 0.4,
      },
    );
  }
  b.add('polymer_black', rod([0.3, topY, -0.2], [0.3, topY + 0.38, -0.2], 0.008, 6), WHITE, {
    ground: 0,
  });
  // Cable: drilled into the ground from the side of the base
  for (const z of [-0.15, 0, 0.15]) {
    b.add(
      'rubber',
      rod([-W / 2 - 0.115, plinth * 0.5, z], [-W / 2 - 0.25, 0.0, z + 0.05], 0.022, 6),
      [0.35, 0.35, 0.37],
      { ground: 0.2 },
    );
  }
  const group = b.build(
    [1.2, 2.4, 0.8],
    [collider([-W / 2 - 0.1, 0, -D / 2 - 0.1], [W / 2 + 0.1, topY, D / 2 + 0.1], 'metal')],
  );
  // Parts that will change: two doors (the door panels are built in the coordinates of the respective door axis as the origin, the right door will open after being cut; the number plate is on the right door, and the high-voltage warning is on the left door),
  // Signal lights and status bars. They are placed in a group marked noMerge: the entire group is moved when the level is merged, and the corners of the doors are still relative to the cabinets.
  const mats = matsOf(ctx),
    door = (s: number): Group => {
      const one = new PropBuilder(ctx, variant * 173 + 6 + s),
        cx = -s * (W / 4),
        front = 0.023;
      one.add(
        'paint_grey',
        pose(box(W / 2 - 0.02, H - 0.1, 0.02, 0.4), { p: [cx, 0, 0.01] }),
        WHITE,
        grey,
      );
      for (const y of [0.45, -0.55]) {
        louvres(one, 'paint_grey', [0.85, 0.85, 0.85], [cx, y, 0.02], W / 2 - 0.12, 0.3, 0, grey);
      }
      one.add(
        'steel_bare',
        pose(box(0.02, 0.14, 0.03, 1), { p: [-s * (W / 2 - 0.06), 0, 0.035] }),
        WHITE,
        { ground: 0 },
      );
      if (s > 0) {
        one.label(
          `RLY-${['04', '11', '17'][variant % 3]}`,
          0.07,
          { p: [cx, H / 2 - 0.13, front] },
          { color: 'black', distress: 0.3 },
        );
      } else {
        one.decal('hazard_voltage', 0.13, { p: [cx + 0.06, H / 2 - 0.16, front] });
      }
      const g = one.build([W / 2, H, 0.05], []);
      g.position.set(s * (W / 2), plinth + H / 2, D / 2);
      return g;
    },
    doorLeft = door(-1),
    doorRight = door(1);
  // The signal light and status bar use cloned luminous materials (MeshBasicMaterial: color multiplied by brightness), which are adjusted when the status changes.
  const beaconMat = mats.emissive(0xffa020, 3).clone(),
    barMat = mats.emissive(0x40ff70, 2).clone(),
    beacon = new Mesh(
      pose(cyl(0.05, 0.06, 0.12, 12, false, 1), { p: [0.3, topY + 0.06, 0.15] }),
      beaconMat,
    ),
    // The status bar is on the left door (the left door does not move), on the left side of the door gap
    bar = new Mesh(
      pose(box(0.24, 0.025, 0.006, 1), { p: [-0.2, plinth + H - 0.32, D / 2 + 0.024] }),
      barMat,
    ),
    live = new Group();
  live.add(doorLeft, doorRight, beacon, bar);
  live.traverse((o: Object3D) => {
    o.userData['noMerge'] = true;
  });
  group.add(live);
  const glow = (m: Material, hex: number, k: number): void => {
    (m as unknown as { color: { setHex(h: number): { multiplyScalar(v: number): void } } }).color
      .setHex(hex)
      .multiplyScalar(k);
  };
  let state = 'live',
    time = variant * 0.7;
  const ud = group.userData;
  ud['state'] = state;
  ud['setState'] = (next: string): void => {
    if (next !== 'live' && next !== 'cutting' && next !== 'cut') {
      return;
    }
    state = next;
    ud['state'] = next;
    // After cutting, the right door was pried open a crack.
    doorRight.rotation.y = next === 'cut' ? 0.5 : 0;
  };
  ud['update'] = (dt: number): void => {
    time += Math.min(dt || 0, 0.1);
    if (state === 'live') {
      // Breath every 3 seconds: (1 − cos) / 2 squared again, the bright time is short and the dark time is long
      const breath = (0.5 - 0.5 * Math.cos((time * 2 * Math.PI) / 3)) ** 2;
      glow(beaconMat, 0xffa020, 0.5 + 3.5 * breath);
      glow(barMat, 0x40ff70, 2);
    } else if (state === 'cutting') {
      // When cutting: the signal light flashes red at 5 Hz, and the status bar flashes amber at 2.5 Hz.
      const on = (hz: number) => (time * hz) % 1 < 0.5;
      glow(beaconMat, 0xff4010, on(5) ? 6 : 0.4);
      glow(barMat, 0xffa020, on(2.5) ? 2.5 : 0.3);
    } else {
      glow(beaconMat, 0x301008, 0.1);
      glow(barMat, 0x200808, 0.1);
    }
  };
  ud['update'](0);
  return group;
};

registerPropPhysics('generator', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`generator|${v}`, () => buildGenerator(ctx, v));
});
registerPropPhysics('reefer_unit', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`reefer|${v}`, () => buildReefer(ctx, v));
});
registerPropPhysics('tarp_cargo', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`tarp|${v}`, () => buildTarpCargo(ctx, v));
});
// The relay cabinet has status and animation, each is built separately (the cache cannot be shared)
registerPropPhysics('relay_node', (ctx: GameContext, opts: PropOpts = {}) =>
  buildRelay(ctx, seedOf(opts, 3)),
);

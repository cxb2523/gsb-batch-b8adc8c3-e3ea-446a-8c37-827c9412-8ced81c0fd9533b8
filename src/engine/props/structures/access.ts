/**
 * Access facilities: steel stairs and walkway platforms.
 *
 * Interface (levels and buildings are arranged according to these):
 * - The stairs go up +x: starting from the ground at x = −1.5, with a platform at the top to x = +1.5; the platform height is
 *   opts.height (one floor; default 2.6 m), risers ≈ 0.2 m.
 * - The grating surface of the walkway platform is 1.2 m wide (z ±0.6) and 3 m long at local y = 0.05; rails are only installed on the −z / +z side when the rails are 'left' / 'right'.
 * Railings per OSHA 1910.29: Top rail approximately 1.07 m high, middle rail at half height, baseboards 0.1 m high.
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
const RAIL = 1.07;
const STEEL = {
  ground: 0.35,
  groundH: 0.3,
  streaks: 0.45,
  blotch: 0.4,
  blotchColor: [0.55, 0.38, 0.25] as RGB,
};
const YELLOW = {
  ground: 0.2,
  groundH: 0.3,
  streaks: 0.35,
  blotch: 0.3,
  blotchColor: [0.45, 0.4, 0.3] as RGB,
};

/** A section of grating plate (w × d): an outer frame of flat steel, a row of load-bearing flat steel inside along the d direction, and several horizontal bars in the vertical direction. The face is at y = 0. */
const grating = (b: PropBuilder, cx: number, cy: number, cz: number, w: number, d: number) => {
  const bar = 0.03,
    pitch = 0.04;
  for (const s of [-1, 1]) {
    b.add(
      'steel_galv',
      pose(box(w, bar, 0.005, 1), { p: [cx, cy - bar / 2, cz + s * (d / 2 - 0.0025)] }),
      WHITE,
      STEEL,
    );
    b.add(
      'steel_galv',
      pose(box(0.005, bar, d, 1), { p: [cx + s * (w / 2 - 0.0025), cy - bar / 2, cz] }),
      WHITE,
      STEEL,
    );
  }
  const n = Math.floor(w / pitch);
  for (let k = 1; k < n; k += 1) {
    b.add(
      'steel_galv',
      pose(box(0.003, bar, d - 0.01, 1), { p: [cx - w / 2 + k * (w / n), cy - bar / 2, cz] }),
      [0.9, 0.9, 0.9],
      STEEL,
    );
  }
  for (let k = 1; k < 4; k += 1) {
    b.add(
      'steel_galv',
      pose(box(w - 0.01, 0.006, 0.006, 1), { p: [cx, cy - 0.003, cz - d / 2 + (k * d) / 4] }),
      [0.85, 0.85, 0.85],
      STEEL,
    );
  }
};

/** A section of the railing: from a to b (the point at the bottom of the railing), with upright posts at both ends, and two round tubes at the top and middle rails. */
const railRun = (
  b: PropBuilder,
  a: [number, number, number],
  c: [number, number, number],
  posts: number,
) => {
  for (let k = 0; k <= posts; k += 1) {
    const t = k / posts,
      p: [number, number, number] = [
        a[0] + (c[0] - a[0]) * t,
        a[1] + (c[1] - a[1]) * t,
        a[2] + (c[2] - a[2]) * t,
      ];
    b.add(
      'paint_yellow',
      pose(box(0.04, RAIL, 0.04, 0.4), { p: [p[0], p[1] + RAIL / 2, p[2]] }),
      WHITE,
      YELLOW,
    );
  }
  for (const h of [RAIL, RAIL / 2]) {
    b.add(
      'paint_yellow',
      rod([a[0], a[1] + h, a[2]], [c[0], c[1] + h, c[2]], h === RAIL ? 0.024 : 0.017, 8),
      WHITE,
      YELLOW,
    );
  }
};

/**
 * Steel staircase: steps plus an upper platform at the given height (risers ≈ 0.2 m), step depth 0.18 m, channel steel inclined beams on both sides; the steps are gratings with a yellow anti-slip strip at the front.
 * The top platform (from the last step to x = 1.5) is supported by four square tube columns. The handrails on both sides follow the slope, reach the platform and then walk horizontally to the bottom.
 */
const buildStairs = (ctx: GameContext, top: number) => {
  const b = new PropBuilder(ctx, 17),
    // One floor in risers of about 0.2 m (12 steps for 2.6 m, 14 for 3.0 m); the going stays 0.18 m
    steps = Math.max(2, Math.round(top / 0.2) - 1),
    rise = top / (steps + 1),
    going = 0.18,
    x0 = -1.5,
    w = 1.0,
    landX = x0 + steps * going,
    cols: Collider[] = [];
  for (let i = 0; i < steps; i += 1) {
    const y = (i + 1) * rise,
      x = x0 + (i + 0.5) * going;
    grating(b, x, y, 0, going - 0.01, w - 0.1);
    b.add(
      'paint_yellow',
      pose(box(0.03, 0.006, w - 0.1, 1), { p: [x - going / 2 + 0.02, y + 0.002, 0] }),
      WHITE,
      { ground: 0 },
    );
    cols.push(collider([x - going / 2, 0, -w / 2], [x + going / 2, y, w / 2], 'metal'));
  }
  // platform
  const landW = 1.5 - landX;
  grating(b, landX + landW / 2, top, 0, landW, w);
  cols.push(collider([landX, top - 0.08, -w / 2], [1.5, top, w / 2], 'metal'));
  for (const s of [-1, 1]) {
    // Inclined beam: channel steel (section 0.22 × 0.065) from the ground to the platform, along the slope; each end is retracted 0.1 m, and does not extend out of the ground and platform
    const slopeLen = Math.hypot(landX - x0, top) - 0.2,
      ang = Math.atan2(top, landX - x0);
    b.add(
      'steel_dark',
      pose(bevelBox(slopeLen, 0.22, 0.065, 0.006), {
        p: [(x0 + landX) / 2, top / 2 - 0.02, s * (w / 2 - 0.03)],
        r: [0, 0, ang],
      }),
      WHITE,
      STEEL,
    );
    // Platform edge beams and pillars
    b.add(
      'steel_dark',
      pose(bevelBox(landW, 0.18, 0.05, 0.006), {
        p: [landX + landW / 2, top - 0.1, s * (w / 2 - 0.03)],
      }),
      WHITE,
      STEEL,
    );
    // Platform pillars: set back 0.15 m from the edge of the platform, with the pillars touching the bottom of the side beams
    for (const x of [landX + 0.15, 1.35]) {
      cols.push(
        collider(
          [x - 0.06, 0, s * (w / 2 - 0.09) - 0.06],
          [x + 0.06, top - 0.2, s * (w / 2 - 0.09) + 0.06],
          'metal',
        ),
      );
      b.add(
        'steel_dark',
        pose(bevelBox(0.12, top - 0.2, 0.12, 0.006), {
          p: [x, (top - 0.2) / 2, s * (w / 2 - 0.09)],
        }),
        WHITE,
        STEEL,
      );
      b.add(
        'steel_dark',
        pose(box(0.25, 0.012, 0.25, 1), { p: [x, 0.006, s * (w / 2 - 0.09)] }),
        WHITE,
        STEEL,
      );
    }
    // Handrail: slope section + platform section
    const z = s * (w / 2 + 0.02);
    railRun(b, [x0 + going, rise, z], [landX, top, z], 4);
    railRun(b, [landX, top, z], [1.5, top, z], 1);
    // Collision of handrails: one section per level, from the tread surface to the height of the handrail, going up step by step according to the slope; the platform section is one piece
    for (let i = 1; i < steps; i += 1) {
      const y = (i + 1) * rise,
        x = x0 + i * going;
      cols.push(collider([x, y, z - 0.03], [x + going, y + RAIL, z + 0.03], 'metal'));
    }
    cols.push(collider([landX, top, z - 0.03], [1.5, top + RAIL, z + 0.03], 'metal'));
  }
  // The skirting boards on both sides of the platform (the +x exit end is open and connected to the aisle or floor)
  for (const s of [-1, 1]) {
    b.add(
      'paint_yellow',
      pose(box(1.5 - landX, 0.1, 0.006, 1), {
        p: [(landX + 1.5) / 2, top + 0.05, s * (w / 2 - 0.003)],
      }),
      WHITE,
      YELLOW,
    );
  }
  return b.build([3, top, 1], cols);
};

/**
 * A section of the walkway platform: 3 m long, 1.2 m wide grating surface, channel steel side beams on both sides, and three beams at the bottom;
 * Railings have posts every 1.5 m with skirting boards.
 */
const buildCatwalk = (ctx: GameContext, rails: string, variant: number) => {
  const b = new PropBuilder(ctx, variant * 127 + 9),
    L = 3,
    W = 1.2,
    deck = 0.05,
    // The thickness of the grille plus edge beams is calculated as 6 cm
    cols: Collider[] = [collider([-L / 2, deck - 0.06, -W / 2], [L / 2, deck, W / 2], 'metal')];
  grating(b, 0, deck, 0, L, W - 0.12);
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(bevelBox(L, 0.15, 0.06, 0.006), { p: [0, deck - 0.075 + 0.01, s * (W / 2 - 0.03)] }),
      WHITE,
      STEEL,
    );
  }
  for (const x of [-L / 2 + 0.04, 0, L / 2 - 0.04]) {
    b.add(
      'steel_dark',
      pose(bevelBox(0.06, 0.1, W - 0.12, 0.005), { p: [x, deck - 0.08, 0] }),
      WHITE,
      STEEL,
    );
  }
  const sides = rails === 'both' ? [-1, 1] : rails === 'left' ? [-1] : rails === 'right' ? [1] : [];
  for (const s of sides) {
    const z = s * (W / 2 - 0.02);
    railRun(b, [-L / 2 + 0.02, deck, z], [L / 2 - 0.02, deck, z], 2);
    b.add(
      'paint_yellow',
      pose(box(L, 0.1, 0.006, 1), { p: [0, deck + 0.05, z - s * 0.025] }),
      WHITE,
      YELLOW,
    );
    cols.push(collider([-L / 2, deck, z - 0.03], [L / 2, deck + RAIL, z + 0.03], 'metal'));
  }
  // Bolt plate at the base of the column
  for (const s of sides) {
    for (const x of [-L / 2 + 0.02, 0, L / 2 - 0.02]) {
      b.add(
        'steel_bare',
        pose(cyl(0.008, 0.008, 0.012, 6, false, 1), {
          p: [x + (x > 0 ? -0.03 : 0.03), deck + 0.006, s * (W / 2 - 0.02)],
        }),
        [0.8, 0.8, 0.8],
        { ground: 0 },
      );
    }
  }
  return b.build([L, 1.1, W], cols);
};

registerPropPhysics('stairs_metal', (ctx: GameContext, opts: PropOpts = {}) => {
  const height = typeof opts.height === 'number' && opts.height > 0 ? opts.height : 2.6;
  return cached(`stairs|${height}`, () => buildStairs(ctx, height));
});
registerPropPhysics('catwalk', (ctx: GameContext, opts: PropOpts = {}) => {
  const rails = opts.rails ?? 'both',
    v = Math.abs(opts.seed ?? 0) % 2;
  return cached(`catwalk|${rails}|${v}`, () => buildCatwalk(ctx, rails, v));
});

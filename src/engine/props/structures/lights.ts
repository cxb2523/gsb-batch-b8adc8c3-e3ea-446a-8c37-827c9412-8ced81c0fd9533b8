/**
 * Lighting: Yard high pole lights and mobile work light stands.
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
  lathe,
  pose,
  rod,
  type P2,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const LED = 0xfff2dc;
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;

/** An LED floodlight: a die-cast aluminum flat box (cooling fins on the back), a luminous panel on the front and a U-shaped bracket on both sides. */
const floodHead = (
  b: PropBuilder,
  at: { x: number; y: number; z: number; yaw: number; tilt: number },
  w: number,
  h: number,
) => {
  const t = 0.07,
    place = (geo: ReturnType<typeof box>) =>
      pose(pose(geo, { r: [at.tilt, 0, 0] }), { p: [at.x, at.y, at.z], r: [0, at.yaw, 0] });
  b.add('steel_dark', place(bevelBox(w, h, t, 0.01)), WHITE, { ground: 0, streaks: 0.3 });
  // Cooling fins on the back
  for (let k = 0; k < 6; k += 1) {
    b.add(
      'steel_dark',
      place(
        pose(box(0.006, h * 0.86, 0.03, 1), {
          p: [-w / 2 + ((k + 0.5) * w) / 6, 0, -t / 2 - 0.015],
        }),
      ),
      [0.8, 0.8, 0.8],
      {
        ground: 0,
      },
    );
  }
  b.glow(place(pose(box(w * 0.86, h * 0.8, 0.004, 1), { p: [0, 0, t / 2 + 0.002] })), LED, 9);
  // U-shaped bracket: ear plates on both sides
  for (const s of [-1, 1]) {
    b.add(
      'steel_galv',
      place(pose(box(0.008, 0.12, 0.05, 1), { p: [s * (w / 2 + 0.006), 0, 0] })),
      WHITE,
      { ground: 0 },
    );
  }
};

/**
 * High pole lamp: 14 m octagonal conical galvanized pole (outer diameter at bottom 300 mm, top 140 mm), a base plate, four anchor bolts and nuts at the pole foot,
 * A concrete foundation 0.3 m high below; an access door 0.6 m above the ground. There is a light frame beam on the top of the pole, and four LED floodlights illuminate diagonally downwards in four directions.
 */
const buildLightMast = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 109 + 3),
    H = 14,
    galv = {
      ground: 0.35,
      groundH: 1.2,
      streaks: 0.45,
      blotch: 0.3,
      blotchColor: [0.62, 0.52, 0.42] as RGB,
    };
  b.add('concrete', pose(bevelBox(0.6, 0.3, 0.6, 0.02), { p: [0, 0.15, 0] }), [0.9, 0.88, 0.84], {
    ground: 0.3,
    groundH: 0.1,
  });
  b.add('steel_galv', pose(bevelBox(0.42, 0.025, 0.42, 0.005), { p: [0, 0.3125, 0] }), WHITE, galv);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      b.add(
        'steel_bare',
        pose(cyl(0.016, 0.016, 0.08, 6, false, 1), { p: [sx * 0.16, 0.36, sz * 0.16] }),
        [0.8, 0.78, 0.74],
        { ground: 0 },
      );
      b.add(
        'steel_dark',
        pose(cyl(0.028, 0.028, 0.025, 6, false, 1), { p: [sx * 0.16, 0.34, sz * 0.16] }),
        WHITE,
        { ground: 0 },
      );
    }
  }
  // Shaft: octagonal cross-section body of revolution (8 segments)
  const shaft: P2[] = [
    [0.15, 0.325],
    [0.07, H],
  ];
  b.add('steel_galv', pose(lathe(shaft, 8), { r: [0, Math.PI / 8, 0] }), WHITE, galv);
  b.add('steel_galv', pose(box(0.1, 0.32, 0.01, 1), { p: [0, 0.95, 0.141] }), [0.85, 0.85, 0.85], {
    ground: 0,
  });
  b.add(
    'steel_bare',
    pose(cyl(0.008, 0.008, 0.01, 6, false, 1), { p: [0.03, 0.95, 0.147], r: [Math.PI / 2, 0, 0] }),
    WHITE,
    { ground: 0 },
  );
  // Light stand: a short sleeve on the top of the pole, a cross beam on top, and a light in each of the four directions.
  b.add(
    'steel_galv',
    pose(cyl(0.085, 0.085, 0.3, 8, false, 1), { p: [0, H - 0.1, 0] }),
    WHITE,
    galv,
  );
  for (const a of [0, Math.PI / 2]) {
    b.add(
      'steel_galv',
      pose(box(1.4, 0.08, 0.08, 1), { p: [0, H + 0.05, 0], r: [0, a, 0] }),
      WHITE,
      galv,
    );
  }
  for (let k = 0; k < 4; k += 1) {
    const a = (k * Math.PI) / 2;
    floodHead(
      b,
      { x: Math.sin(a) * 0.66, y: H - 0.16, z: Math.cos(a) * 0.66, yaw: a, tilt: 0.75 },
      0.5,
      0.36,
    );
  }
  // The number is written vertically in two lines on the front side of the octagonal pole (the width of the side is about 0.11 m)
  b.label('LM', 0.045, { p: [0, 2.26, 0.131] }, { color: 'black', distress: 0.3 });
  b.label(`${40 + variant * 3}`, 0.045, { p: [0, 2.2, 0.131] }, { color: 'black', distress: 0.3 });
  return b.build(
    [0.5, H, 0.5],
    [
      collider([-0.3, 0, -0.3], [0.3, 0.33, 0.3], 'concrete'),
      collider([-0.15, 0.33, -0.15], [0.15, H, 0.15], 'metal'),
    ],
  );
};

/**
 * Mobile work light: tripod (three legs spread 120°, a pole between the legs), telescopic pole (two sections, a locking knob at the seam),
 * Two LED lights are hung on the T-shaped crossbar on the top to shine forward and downward; the cable is wrapped around the pole and dragged on the ground to connect to a plug.
 */
const buildFloodlightStand = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 113 + 5),
    top = 2.12,
    paint = {
      ground: 0.35,
      groundH: 0.3,
      streaks: 0.4,
      blotch: 0.35,
      blotchColor: [0.48, 0.4, 0.3] as RGB,
    },
    hub = 0.7,
    spread = 0.55;
  for (let k = 0; k < 3; k += 1) {
    const a = (k * Math.PI * 2) / 3 + 0.3;
    const foot: [number, number, number] = [Math.cos(a) * spread, 0.01, Math.sin(a) * spread];
    b.add('paint_yellow', rod([0, hub, 0], foot, 0.014, 6), WHITE, paint);
    b.add(
      'rubber',
      pose(cyl(0.025, 0.03, 0.02, 8, false, 1), { p: [foot[0], 0.01, foot[2]] }),
      [0.6, 0.6, 0.6],
      { ground: 0 },
    );
    // Pole: midpoint of leg connected to pole
    b.add(
      'paint_yellow',
      rod([foot[0] * 0.5, hub * 0.5, foot[2] * 0.5], [0, hub * 0.62, 0], 0.008, 5),
      WHITE,
      paint,
    );
  }
  b.add(
    'paint_yellow',
    pose(cyl(0.027, 0.027, 1.05, 10, false, 2), { p: [0, 0.32 + 1.05 / 2, 0] }),
    WHITE,
    paint,
  );
  b.add(
    'steel_galv',
    pose(cyl(0.019, 0.019, top - 1.37, 10, false, 2), { p: [0, 1.37 + (top - 1.37) / 2, 0] }),
    WHITE,
    { ground: 0, streaks: 0.3 },
  );
  b.add('steel_dark', pose(cyl(0.032, 0.032, 0.05, 10, false, 1), { p: [0, 1.37, 0] }), WHITE, {
    ground: 0,
  });
  b.add(
    'plastic_red',
    pose(cyl(0.02, 0.02, 0.04, 8, false, 1), { p: [0.047, 1.37, 0], r: [0, 0, Math.PI / 2] }),
    WHITE,
    { ground: 0 },
  );
  // T-bar and two lights
  b.add('steel_galv', pose(box(0.5, 0.04, 0.04, 1), { p: [0, top, 0] }), WHITE, { ground: 0 });
  for (const x of [-0.15, 0.15]) {
    floodHead(b, { x, y: top + 0.03, z: 0.05, yaw: 0, tilt: 0.35 }, 0.28, 0.22);
  }
  // Cable: spiral down the pole and drag to the ground
  const cable: [number, number, number][] = [];
  for (let k = 0; k <= 10; k += 1) {
    const t = k / 10,
      a = t * Math.PI * 3;
    cable.push([Math.cos(a) * 0.035, top - 0.05 - t * (top - 0.9), Math.sin(a) * 0.035]);
  }
  cable.push([0.1, 0.5, 0.05], [0.25, 0.02, 0.1], [0.6, 0.015, 0.3], [0.85, 0.015, 0.2]);
  for (let i = 0; i < cable.length - 1; i += 1) {
    b.add('rubber', rod(cable[i]!, cable[i + 1]!, 0.008, 5), [0.35, 0.35, 0.37], { ground: 0.2 });
  }
  b.add(
    'plastic_grey',
    pose(bevelBox(0.09, 0.05, 0.06, 0.008), { p: [0.9, 0.025, 0.2] }),
    [1.1, 0.6, 0.2],
    { ground: 0.2 },
  );
  b.label('110V', 0.03, { p: [0, 0.85, 0.027] }, { color: 'black', distress: 0.3 }, 0.026);
  // The legs of the tripod extend 0.48 m. The lower half is blocked by the range of the legs, and the upper half only blocks the pole.
  return b.build(
    [1, 2.2, 1],
    [
      collider([-0.42, 0, -0.42], [0.42, 0.55, 0.42], 'metal'),
      collider([-0.04, 0.55, -0.04], [0.04, 2.2, 0.04], 'metal'),
    ],
  );
};

registerPropPhysics('light_mast', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 3);
  return cached(`mast|${v}`, () => buildLightMast(ctx, v));
});
registerPropPhysics('floodlight_stand', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2);
  return cached(`floodstand|${v}`, () => buildFloodlightStand(ctx, v));
});

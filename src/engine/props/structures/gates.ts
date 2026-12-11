/**
 * Venue Gate: Cantilevered sliding door (stopped in the open position) and door posts on either side of the door opening.
 * The dimensions are based on common cantilever sliding doors: door leaf 80 × 80 square tube frame, door opening 6 m plus 0.6 m overlap, tail counterweight section approximately 30% of the door opening,
 * The bottom beam is stuck on two roller trolleys, and the top is supported by a pair of rollers on the guide pillar; the door pillar is a 200 × 200 square tube, with a yellow and black warning cover 1.2 m below.
 */
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import type { PropOpts } from '../runtime';
import { PropBuilder, bevelBox, box, cached, collider, cyl, pose, rod, type RGB } from '../kit';

const WHITE: RGB = [1, 1, 1];
const CONCRETE: RGB = [0.88, 0.86, 0.82];
const seedOf = (opts: PropOpts, n: number) => Math.abs(opts.seed ?? 0) % n;
const GALV = {
  ground: 0.35,
  groundH: 0.3,
  streaks: 0.4,
  blotch: 0.3,
  blotchColor: [0.55, 0.47, 0.38] as RGB,
};

/**
 * The dimensions of the sliding door (local coordinates): the door leaf edge x is from X0 to X1, the counterweight section is at X0..JOINT, and the hanging net section is at JOINT..X1 (the door head is at X1);
 * Bottom beam BEAM width × height, bottom surface at BEAM_Y; frame tube section TUBE; top tube top surface at TOP.
 */
const INFILL = 6.6;
const TAIL = 1.9;
const LEAF_H = 2.1;
const SLIDE_L = INFILL + TAIL;
const X0 = -SLIDE_L / 2;
const JOINT = X0 + TAIL;
const X1 = SLIDE_L / 2;
const BEAM = { w: 0.1, h: 0.13 };
const BEAM_Y = 0.16;
const FRAME_Y = BEAM_Y + BEAM.h;
const TOP = FRAME_Y + LEAF_H;
const TUBE = 0.08;
/** Guide column: distance from the door head, how much to the inside (+z), and height. */
const GUIDE = { x: X1 - 0.95, z: 0.16, h: TOP + 0.08 };

/** The frame of the door leaf: bottom beam, top tube, three vertical tubes, diagonal braces and vertical braces in the counterweight section, and the middle horizontal tube in the net hanging section. */
const leafFrame = (b: PropBuilder) => {
  const galv = (geo: ReturnType<typeof box>) => b.add('steel_galv', geo, WHITE, GALV);
  galv(pose(box(SLIDE_L, BEAM.h, BEAM.w, Infinity), { p: [0, BEAM_Y + BEAM.h / 2, 0] }));
  galv(pose(box(SLIDE_L, TUBE, TUBE, Infinity), { p: [0, TOP - TUBE / 2, 0] }));
  for (const x of [JOINT, JOINT + INFILL / 2, X1 - TUBE / 2]) {
    galv(
      pose(box(TUBE, LEAF_H - TUBE, TUBE, Infinity), { p: [x, FRAME_Y + (LEAF_H - TUBE) / 2, 0] }),
    );
  }
  galv(rod([X0 + 0.05, FRAME_Y, 0], [JOINT, TOP - TUBE, 0], 0.03, 6));
  galv(rod([X0 + 0.05, FRAME_Y, 0], [X0 + 0.05, TOP - TUBE, 0], 0.03, 6));
  galv(
    pose(box(INFILL, 0.05, 0.05, Infinity), { p: [JOINT + INFILL / 2, FRAME_Y + LEAF_H * 0.5, 0] }),
  );
};

/** Hanging net section: two pieces of net on both sides of the neutral pipe; a yellow and black warning board at the door (first to hit the door pillar when closing the door); and a warning sign on the inside. */
const leafInfill = (b: PropBuilder) => {
  const meshH = LEAF_H - TUBE * 1.6;
  for (const [a, c] of [
    [JOINT + TUBE / 2, JOINT + INFILL / 2 - TUBE / 2],
    [JOINT + INFILL / 2 + TUBE / 2, X1 - TUBE],
  ] as const) {
    b.add(
      'chainlink',
      pose(box(c - a, meshH, 0.002, 3), { p: [(a + c) / 2, FRAME_Y + meshH / 2 + 0.01, 0.012] }),
      WHITE,
      { ground: 0.25, groundH: 0.3 },
    );
  }
  b.add(
    'hazard_stripes',
    pose(box(0.03, LEAF_H + BEAM.h, 0.14, Infinity), {
      p: [X1 + 0.015, BEAM_Y + (LEAF_H + BEAM.h) / 2, 0],
    }),
    WHITE,
    { ground: 0.3, streaks: 0.3 },
  );
  const plate = { w: 0.9, h: 0.42, x: JOINT + INFILL * 0.72, y: 1.45 };
  b.add(
    'paint_white',
    pose(bevelBox(plate.w, plate.h, 0.006, 0.002), { p: [plate.x, plate.y, 0.03] }),
    WHITE,
    { ground: 0, streaks: 0.5 },
  );
  b.label('SLIDING GATE', 0.08, { p: [plate.x, plate.y + 0.08, 0.034] }, { color: 'red' });
  b.label('KEEP CLEAR', 0.08, { p: [plate.x, plate.y - 0.08, 0.034] }, { color: 'black' });
};

/** A roller trolley: concrete pier, bottom plate, body, and four wheels (exposed on both sides of the bottom beam). */
const carriage = (b: PropBuilder, x: number) => {
  b.add('concrete', pose(bevelBox(0.62, 0.1, 0.5, 0.012), { p: [x, 0.05, 0] }), CONCRETE, {
    ground: 0.3,
  });
  b.add('steel_dark', pose(box(0.4, 0.012, 0.3, Infinity), { p: [x, 0.106, 0] }), WHITE, {
    ground: 0.2,
  });
  b.add(
    'steel_dark',
    pose(bevelBox(0.3, 0.05, BEAM.w - 0.02, 0.005), { p: [x, 0.137, 0] }),
    WHITE,
    { ground: 0 },
  );
  for (const dx of [-0.09, 0.09]) {
    for (const s of [-1, 1]) {
      b.add(
        'rubber',
        pose(cyl(0.024, 0.024, 0.018, 10, false, 1), {
          p: [x + dx, BEAM_Y + 0.006, s * (BEAM.w / 2 - 0.012)],
          r: [Math.PI / 2, 0, 0],
        }),
        WHITE,
        { ground: 0 },
      );
    }
  }
};

/** Guide column: a square tube stands on the inside (+z), with a cross arm on top, a pair of nylon rollers sandwiching the top tube; a concrete pier at the foot. */
const guidePost = (b: PropBuilder) => {
  const { x, z, h } = GUIDE;
  b.add('steel_galv', pose(box(0.1, h, 0.1, Infinity), { p: [x, h / 2, z] }), WHITE, GALV);
  b.add(
    'steel_galv',
    pose(box(0.1, 0.02, 0.3, Infinity), { p: [x, TOP + 0.07, z / 2 - 0.02] }),
    WHITE,
    GALV,
  );
  for (const s of [-1, 1]) {
    b.add(
      'plastic_grey',
      pose(cyl(0.035, 0.035, 0.06, 12, false, 1), {
        p: [x, TOP - TUBE / 2, s * (TUBE / 2 + 0.036)],
      }),
      WHITE,
      { ground: 0 },
    );
  }
  b.add('concrete', pose(bevelBox(0.3, 0.08, 0.3, 0.01), { p: [x, 0.04, z] }), CONCRETE, {
    ground: 0.3,
  });
};

/**
 * The sliding door is built to be open: the local +x is the direction of the door leaf when closing, and the door head is at the +x end.
 * The roller trolley and the guide column are fixed on the ground next to the door opening. When the door is open, they are near the door head; when the door is closed, the door leaf slides over them and the counterweight section stops on them.
 * Local +z is the inner side of the venue: warning signs and guide posts are all on this side.
 */
const buildSlideGate = (ctx: GameContext, variant: number) => {
  const b = new PropBuilder(ctx, variant * 61 + 13);
  leafFrame(b);
  leafInfill(b);
  for (const x of [X1 - 0.5, X1 - 2.3]) carriage(b, x);
  guidePost(b);
  const { x, z, h } = GUIDE;
  return b.build(
    [SLIDE_L, TOP, 0.4],
    [
      collider([X0, 0, -0.07], [X1 + 0.03, TOP, 0.07], 'metal'),
      collider([x - 0.06, 0, z - 0.06], [x + 0.06, h, z + 0.06], 'metal'),
    ],
  );
};

const POST = { s: 0.2, h: 3.2, sleeve: 1.2 };

/** The feet of the doorpost: concrete feet, base plate, and four anchor bolts. */
const postFoot = (b: PropBuilder) => {
  b.add('concrete', pose(bevelBox(0.6, 0.06, 0.6, 0.01), { p: [0, 0.03, 0] }), [0.86, 0.84, 0.8], {
    ground: 0.3,
  });
  b.add('steel_dark', pose(box(0.38, 0.02, 0.38, Infinity), { p: [0, 0.07, 0] }), WHITE, {
    ground: 0.3,
  });
  for (const dx of [-0.14, 0.14]) {
    for (const dz of [-0.14, 0.14]) {
      b.add(
        'steel_bare',
        pose(cyl(0.014, 0.014, 0.03, 6, false, 1), { p: [dx, 0.095, dz] }),
        WHITE,
        {
          ground: 0,
        },
      );
    }
  }
};

/** Card holder: +x Two vertical plates on one side create a groove, and there is a rubber pad at the bottom of the groove. The door head is pushed in and stuck. */
const postCatch = (b: PropBuilder) => {
  const { s } = POST;
  for (const dz of [-0.07, 0.07]) {
    b.add(
      'steel_dark',
      pose(box(0.12, 0.5, 0.012, Infinity), { p: [s / 2 + 0.06, 1.1, dz] }),
      WHITE,
      {
        ground: 0,
      },
    );
  }
  b.add('rubber', pose(box(0.012, 0.46, 0.12, Infinity), { p: [s / 2 + 0.006, 1.1, 0] }), WHITE, {
    ground: 0,
  });
};

/** Door post: 200 square tube standing on the bottom plate, with sealing plate on the top and warning cover on the bottom; the one connected to the door has an additional card holder (withCatch). */
const buildGatePost = (ctx: GameContext, variant: number, withCatch: boolean) => {
  const b = new PropBuilder(ctx, variant * 37 + 3),
    { s, h, sleeve } = POST;
  postFoot(b);
  b.add(
    'steel_dark',
    pose(box(s, h - 0.08, s, Infinity), { p: [0, 0.08 + (h - 0.08) / 2, 0] }),
    WHITE,
    {
      ground: 0.4,
      groundH: 0.4,
      streaks: 0.45,
    },
  );
  b.add(
    'steel_dark',
    pose(box(s + 0.02, 0.012, s + 0.02, Infinity), { p: [0, h + 0.006, 0] }),
    WHITE,
    {
      ground: 0,
    },
  );
  b.add(
    'hazard_stripes',
    pose(box(s + 0.012, sleeve, s + 0.012, Infinity), { p: [0, 0.08 + sleeve / 2, 0] }),
    WHITE,
    { ground: 0.4, groundH: 0.3, streaks: 0.3 },
  );
  if (withCatch) postCatch(b);
  const reach = withCatch ? 0.12 : 0;
  return b.build(
    [0.6, h, 0.6],
    [collider([-s / 2, 0, -s / 2], [s / 2 + reach, h, s / 2], 'metal')],
  );
};

registerPropPhysics('slide_gate', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2);
  return cached(`slide_gate|${v}`, () => buildSlideGate(ctx, v));
});
registerPropPhysics('gate_post', (ctx: GameContext, opts: PropOpts = {}) => {
  const v = seedOf(opts, 2),
    withCatch = opts.catch !== 0;
  return cached(`gate_post|${v}|${withCatch}`, () => buildGatePost(ctx, v, withCatch));
});

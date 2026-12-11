/**
 * Berthing and assembly of the cargo ship: dock on the starboard side, pull four cables at the bow and stern (head cable, transverse cable, reverse cable, stern cable, with tapered anti-rat plates on the cables) to the biting piles at the pier.
 * (The bollards on the pier are only laid to z −30, and the next few are placed here by yourself). There are four inflatable fenders floating between the ship and the pier, and a gangway on the starboard side is placed on the pier.
 * buildCargoShip combines the hull, deck, superstructure, and markings into one modeling batch, and returns the ship, each frame update (two radars transfer), and collision box;
 * The ship's lights (masthead deck lighting) were lit in a common light batch for the distant view.
 */
import type { GameContext } from '../context';
import { PropBuilder, box, lathe, pose, rod, type V3 } from '../props/kit';
import { matsOf } from '../props/runtime';
import { Euler, Group, Object3D, Quaternion, Vector3, type BufferGeometry } from '../three/binds';
import { FOREMAST, GANGWAY_U, buildDeck, hatchTop, stackCeiling } from './cargo-ship-deck';
import { buildHull, shellPoint } from './cargo-ship-hull';
import { ROOF_Y, buildHouse, houseColliders } from './cargo-ship-house';
import {
  BAYS,
  DECK,
  DECK_LAMP,
  FAIRLEADS,
  HATCH,
  HOUSE,
  KEEL,
  SHIP,
  WATERLINE,
  dark,
  deckAt,
  galv,
  shellTop,
  sternU,
  zOf,
} from './cargo-ship-kit';
import { buildMarks } from './cargo-ship-marks';
import type { Lamps } from './lamps';
import { createMooring, quayEnds, spanPoint, type MooringLine } from './mooring';
import { QUAY } from './quay';

/** Cable radius (64 mm diameter synthetic fiber cable). */
const ROPE_R = 0.032;
/** The quay is paved to z −30 (world/quay.ts); then there are bollards for the cables at the stern of the ship. */
const EXTRA_BOLLARDS = [-100, -116, -136, -142];
const [, , , , bow2, bow1] = QUAY.bollardZ;
const [aftSpring, aftBreast, stern1, stern2] = EXTRA_BOLLARDS;

/** Eight cables: from which fairlead (FAIRLEADS serial number) to go out and to which bitt pile (z). The two head cables at the bow of the ship go forward, and the transverse cable and the inverted cable go aft; the two stern cables go forward (the inverted cable and the transverse cable), and the two stern cables go aft. */
const LINES: ReadonlyArray<{ lead: number; bollard: number }> = [
  { lead: 0, bollard: bow1! },
  { lead: 0, bollard: bow2! },
  { lead: 1, bollard: QUAY.bollardZ[1] },
  { lead: 1, bollard: QUAY.bollardZ[0] },
  { lead: 2, bollard: aftSpring! },
  { lead: 2, bollard: aftBreast! },
  { lead: 3, bollard: stern1! },
  { lead: 3, bollard: stern2! },
];
/** Radar speed (rad/second): About 24 rpm for X-band, slower for S-band (same order as returned by buildHouse). */
const RADAR_SPIN = [2.5, 1.4];

/** The center line of the cable: fairlead → 0.4 m outside the fairlead → hanging down to the edge of the pier → bollard. */
const mooringLines = (): MooringLine[] =>
  LINES.map(({ lead, bollard }) => {
    const { u, dy } = FAIRLEADS[lead]!,
      p = shellPoint(u, deckAt(u) + dy, -1),
      out: V3 = [p[0] - 0.4, p[1] - 0.05, p[2]];
    return { boat: [p, out], ...quayEnds(new Vector3(...out), bollard) };
  });

/** Each cable is placed one-third away from the dock with a tapered anti-rat board (the cone mouth faces the shore), which is placed on the cable and follows the vertical line and direction of the cable. */
const ratGuards = (b: PropBuilder, lines: readonly MooringLine[]) => {
  const cone = [
    [0.04, -0.12],
    [0.5, 0.12],
  ] as const;
  for (const line of lines) {
    const { p, dir } = spanPoint(line, 0.62),
      e = new Euler().setFromQuaternion(
        new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir),
        'XYZ',
      );
    galv(b, pose(lathe(cone, 16), { p: [p.x, p.y, p.z], r: [e.x, e.y, e.z] }));
  }
};

/** Floating inflatable fenders: four black capsules with two hemispheres between the ship and the dock, tied to the shore by a cable. */
const fenders = (b: PropBuilder) => {
  const r = 0.45,
    len = 2.6,
    x = QUAY.x + 0.5;
  for (const u of [34, 50, 66, 82]) {
    const z = zOf(u);
    b.add(
      'rubber',
      pose(lathe(capsule(r, len), 16), { p: [x, WATERLINE + 0.15, z], r: [Math.PI / 2, 0, 0] }),
      [0.5, 0.5, 0.52],
      { ground: 0, streaks: 0.4 },
    );
    dark(
      b,
      rod(
        [x, WATERLINE + 0.25, z + len / 2],
        [QUAY.x - 0.4, QUAY.top + 0.05, z + len / 2 + 0.8],
        0.025,
        4,
      ),
    );
  }
};
/** The capsule's rotational outline: a cylinder in the middle and hemispheres at both ends. */
const capsule = (r: number, len: number) => [
  ...Array.from({ length: 5 }, (_, i) => {
    const a = (i / 4) * (Math.PI / 2);
    return [Math.max(0.01, r * Math.sin(a)), -len / 2 - r * Math.cos(a)] as const;
  }),
  ...Array.from({ length: 5 }, (_, i) => {
    const a = (i / 4) * (Math.PI / 2);
    return [Math.max(0.01, r * Math.cos(a)), len / 2 + r * Math.sin(a)] as const;
  }),
];

/** The position of the turntable at the top of the gangway and the foot of the ladder (on the dock). */
const gangwayEnds = () => {
  const u0 = (GANGWAY_U[0] + GANGWAY_U[1]) / 2,
    y0 = deckAt(u0),
    hull = shellPoint(u0, y0, -1);
  return {
    u0,
    hull,
    top: [hull[0] - 0.55, y0, zOf(u0)] as V3,
    foot: [QUAY.x - 0.6, QUAY.top + 0.32, zOf(u0 - 9.5)] as V3,
  };
};

/** Gangway: In front of the living building on the starboard side, there is a turntable platform on the top. The ladder body slopes down along the hull to the dock; there are ladder beams on both sides, handrails, a column every 1.2 m, pedals, ladder foot rollers, and wires for the hanging ladder. */
const gangway = (b: PropBuilder) => {
  const { u0, hull, top, foot } = gangwayEnds(),
    at = (t: number): V3 => [
      top[0] + (foot[0] - top[0]) * t,
      top[1] + (foot[1] - top[1]) * t,
      top[2] + (foot[2] - top[2]) * t,
    ],
    len = Math.hypot(foot[0] - top[0], foot[1] - top[1], foot[2] - top[2]),
    posts = Math.round(len / 1.2);
  galv(b, pose(box(1.1, 0.08, 1.6, Infinity), { p: [top[0], top[1] - 0.04, top[2]] }));
  for (const s of [-1, 1]) {
    const side = (p: V3): V3 => [p[0] + s * 0.4, p[1], p[2]];
    galv(b, rod(side(top), side(foot), 0.05, 5));
    galv(
      b,
      rod([side(top)[0], top[1] + 1, top[2]], [side(foot)[0], foot[1] + 1, foot[2]], 0.025, 5),
    );
    for (let k = 0; k <= posts; k += 1) {
      const p = side(at(k / posts));
      galv(b, rod(p, [p[0], p[1] + 1, p[2]], 0.02, 4));
    }
  }
  for (let d = 0.28; d < len; d += 0.28)
    galv(b, pose(box(0.8, 0.03, 0.22, Infinity), { p: at(d / len) }));
  dark(b, pose(box(0.9, 0.28, 0.28, Infinity), { p: [foot[0], QUAY.top + 0.14, foot[2]] }));
  dark(b, rod([hull[0] - 0.3, deckAt(u0) + 3.2, zOf(u0 - 3)], at(0.5), 0.012, 3));
  galv(
    b,
    rod(
      [hull[0] + 0.1, deckAt(u0), zOf(u0 - 3)],
      [hull[0] - 0.3, deckAt(u0) + 3.3, zOf(u0 - 3)],
      0.06,
      5,
    ),
  );
};

type Box = { min: number[]; max: number[] };
const box3 = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Box => ({
  min: [x0, y0, z0],
  max: [x1, y1, z1],
});

/**
 * Collision box (world coordinates, all steel): four sections of hull at midship, bow, forecastle, and stern, and the bottom of the ship that is retracted forward under the sealing plate, the living building and the wheelhouse,
 * Stacks of boxes on each cabin (to the maximum height that can be stacked in this cabin). The bollards and gangways beyond the end of the pier are out of reach of players and do not cause collision.
 */
const colliders = () => {
  const x = SHIP.x,
    w = SHIP.half,
    fc = SHIP.forecastle.from;
  return [
    box3(x - w, KEEL, zOf(SHIP.runKeel), x + w, deckAt(84), zOf(96)),
    box3(x - w + 1.5, KEEL, zOf(96), x + w - 1.5, deckAt(fc - 0.1), zOf(fc)),
    box3(x - 6.5, KEEL, zOf(fc), x + 6.5, DECK, zOf(112)),
    box3(x - 8, DECK, zOf(fc), x + 8, shellTop(110), zOf(112)),
    box3(x - 4.5, KEEL + 1, zOf(112), x + 4.5, shellTop(116), zOf(118)),
    box3(x - 6, SHIP.transomY, zOf(0), x + 6, 3, zOf(12)),
    box3(x - 8, 3, zOf(0), x + 8, deckAt(10), zOf(12)),
    box3(x - 9.5, SHIP.transomY, zOf(12), x + 9.5, deckAt(10), zOf(SHIP.runKeel)),
    box3(x - 6, KEEL, zOf(sternU(WATERLINE)), x + 6, SHIP.transomY, zOf(SHIP.runKeel)),
    ...houseColliders(),
    ...BAYS.map(({ u, len, rows }, bay) => {
      const half = (rows * HATCH.pitch) / 2;
      return box3(
        x - half,
        hatchTop(u),
        zOf(u - len / 2),
        x + half,
        stackCeiling(bay),
        zOf(u + len / 2),
      );
    }),
  ];
};

/** An axis-aligned bounding box of a string of points (with pads placed outside), [x0, y0, z0, x1, y1, z1]. */
const around = (pts: readonly (readonly number[])[], pad: number) => [
  ...[0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]!)) - pad),
  ...[0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]!)) + pad),
];

/**
 * The range occupied by the ship (axis-aligned box of world coordinates, [x0, y0, z0, x1, y1, z1]): hull and box stack (to the height of the highest box stack),
 * The superstructure and radar mast (including the lifeboat slide extending from the stern and the boat deck extending to the side of the ship), each cable (from the fairlead to the biting pile), fenders and ramps.
 * Things in the distant view (such as seagulls) should avoid these.
 */
export const shipEnvelope = (): number[][] => {
  const top = Math.max(...BAYS.map((_, bay) => stackCeiling(bay))),
    { top: gTop, foot } = gangwayEnds();
  return [
    [
      SHIP.x - SHIP.half - 0.3,
      KEEL,
      SHIP.sternZ - 0.5,
      SHIP.x + SHIP.half + 0.3,
      top + 0.3,
      zOf(SHIP.length) + 4,
    ],
    [
      SHIP.x - SHIP.half - 0.3,
      deckAt(0),
      SHIP.sternZ - 4,
      SHIP.x + SHIP.half + 0.3,
      ROOF_Y + 8,
      zOf(HOUSE.u1) + 0.5,
    ],
    ...mooringLines().map((l) => around([...l.boat, l.edge, l.bollard], 0.6)),
    around(
      [gTop, foot, [QUAY.x, WATERLINE - 0.5, zOf(30)], [QUAY.x + 1, WATERLINE + 0.8, zOf(86)]],
      0.5,
    ),
  ];
};

/** Build a freighter. update The time (seconds) for transmitting the perspective each frame; colliders leave it to physics. */
export const buildCargoShip = (ctx: GameContext, lamps: Lamps) => {
  const b = new PropBuilder(ctx, 7_120),
    root = new Group();
  root.name = 'ship';
  buildHull(b);
  buildDeck(b);
  const { radars, light } = buildHouse(b, (seed) => new PropBuilder(ctx, 7_200 + seed));
  buildMarks(b);
  const lines = mooringLines();
  ratGuards(b, lines);
  fenders(b);
  gangway(b);
  root.add(b.build([2 * SHIP.half, ROOF_Y - KEEL, SHIP.length], []));
  radars.forEach((r) => root.add(r));
  const props = ctx.props as unknown as { build(name: string, opts: object): Object3D } | undefined;
  for (const z of EXTRA_BOLLARDS) {
    const bollard = props?.build('bollard_mooring', { seed: 31 + Math.abs(z) });
    if (bollard) {
      bollard.position.set(QUAY.bollardX, 0, z);
      root.add(bollard);
    }
  }
  const mooring = createMooring(lines, matsOf(ctx).get('rope'), ROPE_R);
  mooring.update(new Object3D());
  root.add(mooring.mesh);
  // Deck lighting when berthing: a steady white light on each of the two mastheads
  const lamp = (p: V3): BufferGeometry => pose(box(0.22, 0.22, 0.22, Infinity), { p });
  lamps.add(lamp(light), DECK_LAMP);
  lamps.add(lamp([SHIP.x, FOREMAST.top + 0.45, zOf(FOREMAST.u)]), DECK_LAMP);
  const update = (time: number) =>
    radars.forEach((radar, i) => {
      radar.rotation.y = time * RADAR_SPIN[i]!;
    });
  return { root, update, colliders: colliders() };
};

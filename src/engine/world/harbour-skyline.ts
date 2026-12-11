/**
 * View of the port level (LevelDef.base 'berth4' / 'quay' ).
 *
 * Arrange a real container port: terminals run north-south along x 30, with the sea to the east.
 * - Land: a large area behind the pier (aside from the level ground), with the shore wall on the seaside;
 * - Adjacent berth: a container terminal beyond z 250 to the north (four quay cranes, a container ship, a yard behind, tire cranes, and high pole lights),
 * There is a smaller berth beyond z −250 in the south (three quay cranes are parked with their arms tilted upward, and the storage yard); behind the pier in the southwest is the urban area, with bright windows upstairs;
 * - Breakwater: about 350 m offshore, parallel to the pier, with a 200 m entrance facing the site, and a lighthouse on each of the two embankment heads (left hand red, right hand green when entering the port, flashing at 4 seconds);
 * - Anchorage: four different ships (large container ships, bulk carriers, oil tankers, general cargo ships) outside the breakwater, with one anchor light on each bow and stern;
 * - Opposite bank: industrial area separated by water to the southeast (oil tanks, refinery towers, flares, two tall chimneys);
 * - Wind farm: There are three wind turbines in a row outside the anchorage. The blades are rotating and the red lights on the cabin roof flash simultaneously.
 * Everything is within the far clipping plane of the site (MAIN_FAR in render/index.ts, 900 m), checked by harbor-skyline.test.ts.
 * There is no projection or shadow in the distant view (a grid of materials spans more than a thousand meters, and the projection will fall into each level of shadow).
 */
import type { GameContext } from '../context';
import { PropBuilder, box, pose } from '../props/kit';
import { Group, type Mesh, type Object3D } from '../three/binds';
import {
  breakwater,
  building,
  bulkCarrier,
  chimney,
  containerShip,
  flareStack,
  generalCargo,
  lighthouse,
  lightMast,
  refinery,
  tank,
  tanker,
  terminalCrane,
  turbineRotor,
  turbineTower,
  yardBlock,
  type ShipPose,
  type TerminalCrane,
} from './harbour-skyline-parts';
import type { Lamps } from './lamps';
import { QUAY } from './quay';

const SEA = QUAY.sea;
/** The height of the top surface of the land: 10 cm lower than the level floor (y 0), it is not visible where the level floor is covered. */
const LAND_Y = -0.1;
/** Placement of vistas (world x, z): Test how far away from the field these are to check. */
export const SKYLINE = {
  /** Land behind the pier: west to x −320, 560 m north and south. */
  land: { x0: -320, z0: -560, z1: 560 },
  breakwater: { x: 360, gap: [-5, 195] as const, z0: -560, z1: 600 },
  anchorage: {
    big: { p: [520, SEA, 380], heading: 0.35, len: 280, beam: 40 },
    bulk: { p: [600, SEA, -230], heading: 0.3, len: 200, beam: 32 },
    oil: { p: [470, SEA, -420], heading: 0.32, len: 180, beam: 32 },
    small: { p: [560, SEA, 140], heading: 0.28, len: 110, beam: 18 },
  },
  /** The land on the other side (x0..x1, z0..z1) and the height of the ground; the oil tanks above (x, z, radius, height), refining equipment, torches, and chimneys (x, z, height). */
  farShore: {
    x0: 70,
    x1: 300,
    z0: -640,
    z1: -560,
    ground: 1.5,
    tanks: [
      [95, -580, 9, 12],
      [118, -582, 11, 16],
      [104, -606, 8, 10],
      [178, -588, 18, 20],
      [222, -596, 22, 18],
      [196, -624, 12, 9],
    ],
    refinery: [255, -612],
    flare: [285, -585],
    chimneys: [
      [150, -625, 100],
      [245, -630, 85],
    ],
  },
  /** Fans: three in a row, spaced 300 m apart (2.5 times impeller diameter). */
  turbines: { x: 640, zs: [-230, 70, 370] },
  /** Urban area: a building (x0..x1, z0..z1) on the southwest side behind the dock. */
  city: { x0: -300, x1: -180, z0: -540, z1: -340 },
} as const;

/** The land behind the pier: a large platform, with the seaside side being the shore wall (until the shoreline of the pier). */
const land = (b: PropBuilder) => {
  const { x0, z0, z1 } = SKYLINE.land,
    x1 = QUAY.x - 0.02,
    bottom = SEA - 1;
  b.add(
    'concrete_dirty',
    pose(box(x1 - x0, LAND_Y - bottom, z1 - z0, 40), {
      p: [(x0 + x1) / 2, (LAND_Y + bottom) / 2, (z0 + z1) / 2],
    }),
    [0.5, 0.5, 0.5],
    { ground: 0 },
  );
};

const crane = (z: number, paint: TerminalCrane['paint'], boomUp: boolean): TerminalCrane => ({
  z,
  rails: QUAY.rails,
  paint,
  boomUp,
});

/** The container terminal in the north: four orange quay cranes (two are operating with their booms lowered), a berthed container ship, storage yard, tire crane, and high pole lights. */
const northTerminal = (b: PropBuilder, lamps: Lamps) => {
  const orange = { mat: 'paint_red', color: [1.1, 0.75, 0.55] as const };
  for (const [z, up] of [
    [300, false],
    [352, false],
    [412, true],
    [470, true],
  ] as const)
    terminalCrane(b, lamps, crane(z, orange, up), LAND_Y);
  containerShip(
    b,
    lamps,
    { p: [47, SEA, 370], heading: 0 },
    { len: 220, beam: 32, anchored: false },
    5,
  );
  for (const x0 of [-95, -62, -29]) {
    yardBlock(b, x0, 290, 10, 90, LAND_Y);
    yardBlock(b, x0, 400, 10, 100, LAND_Y);
  }
  for (const [x, z] of [
    [-30, 270],
    [-30, 390],
    [-30, 515],
    [-100, 390],
  ] as const)
    lightMast(b, lamps, x, z, LAND_Y);
};

/** South berth: three gray-blue quay cranes parked with their arms raised, yard, high pole lights (one is on the channel in the middle of the two container areas, and one is outside the north end of the container area). */
const southTerminal = (b: PropBuilder, lamps: Lamps) => {
  const grey = { mat: 'paint_blue', color: [0.75, 0.8, 0.9] as const };
  for (const z of [-300, -362, -430]) terminalCrane(b, lamps, crane(z, grey, true), LAND_Y);
  for (const x0 of [-95, -62, -29]) {
    yardBlock(b, x0, -520, 10, 100, LAND_Y);
    yardBlock(b, x0, -405, 10, 110, LAND_Y);
  }
  for (const z of [-280, -412]) lightMast(b, lamps, -30, z, LAND_Y);
};

/** Breakwater (two sections on either side of the entrance) and two jetty head lighthouses (standing on the top of the jetty, 4 m from the jetty head). The North Causeway is on the left hand side of the incoming ship, with a red light. */
const harbourMouth = (b: PropBuilder, lamps: Lamps) => {
  const { x, gap, z0, z1 } = SKYLINE.breakwater;
  breakwater(b, x, z0, gap[0], SEA, gap[0]);
  breakwater(b, x, gap[1], z1, SEA, gap[1]);
  lighthouse(b, lamps, x, gap[1] + 4, SEA, true);
  lighthouse(b, lamps, x, gap[0] - 4, SEA, false);
};

/** Anchorage: There are four boats outside the breakwater, their bows are facing the wind current in the same direction, and their anchor lights are on. */
const anchorage = (b: PropBuilder, lamps: Lamps) => {
  const { big, bulk, oil, small } = SKYLINE.anchorage,
    at = (s: { p: readonly number[]; heading: number }): ShipPose => ({
      p: [s.p[0]!, s.p[1]!, s.p[2]!],
      heading: s.heading,
    }),
    size = (s: { len: number; beam: number }) => ({ len: s.len, beam: s.beam, anchored: true });
  containerShip(b, lamps, at(big), size(big), 6);
  bulkCarrier(b, lamps, at(bulk), size(bulk));
  tanker(b, lamps, at(oil), size(oil));
  generalCargo(b, lamps, at(small), size(small));
};

/** Opposite bank: a piece of land with an industrial area above (two sets of oil tanks, refinery unit, torches, two chimneys). */
const farShore = (b: PropBuilder, lamps: Lamps) => {
  const { x0, x1, z0, z1, ground } = SKYLINE.farShore;
  b.add(
    'concrete_dirty',
    pose(box(x1 - x0, ground - SEA + 1, z1 - z0, 20), {
      p: [(x0 + x1) / 2, (ground + SEA - 1) / 2, (z0 + z1) / 2],
    }),
    [0.45, 0.45, 0.45],
    { ground: 0 },
  );
  // Two groups of oil tanks: a group of three small tanks in the west and a group of three large tanks in the east
  for (const [x, z, r, h] of SKYLINE.farShore.tanks) tank(b, x, z, r, h, ground);
  refinery(b, SKYLINE.farShore.refinery[0], SKYLINE.farShore.refinery[1], ground);
  flareStack(b, lamps, SKYLINE.farShore.flare[0], SKYLINE.farShore.flare[1], ground);
  for (const [x, z, h] of SKYLINE.farShore.chimneys) chimney(b, lamps, x, z, ground, h);
};

/** Urban area: To the southwest behind the pier, there are buildings one after another (they won’t get into each other), with scattered windows on the upper floors. */
const city = (b: PropBuilder, lamps: Lamps) => {
  const { x0, x1, z0, z1 } = SKYLINE.city;
  for (let x = x0 + 12; x < x1; x += 30)
    for (let z = z0 + 12; z < z1; z += 32) {
      const w = 14 + b.rand() * 10,
        d = 12 + b.rand() * 10,
        h = 14 + b.rand() * 46;
      building(b, lamps, x, z, w, d, h, LAND_Y);
    }
};

/** Wind farm: The towers and nacelles go into batches at the same time. Each rotor is in a group (several machines share the same geometry), and the rotor is returned. */
const windFarm = (ctx: GameContext, b: PropBuilder, lamps: Lamps, root: Group) => {
  const rb = new PropBuilder(ctx, 6_311);
  turbineRotor(rb);
  const proto = rb.build([8, 120, 120], []);
  return SKYLINE.turbines.zs.map((z, i) => {
    const rotor = i === 0 ? proto : proto.clone();
    rotor.position.set(...turbineTower(b, lamps, SKYLINE.turbines.x, z, SEA));
    rotor.name = 'skyline-rotor';
    root.add(rotor);
    return rotor;
  });
};

/** 远景的网格都不投影、不受影；静态远景固定矩阵。 */
const noShadows = (root: Object3D, freezeMatrix = false) =>
  root.traverse((obj) => {
    const mesh = obj as Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    if (freezeMatrix) {
      mesh.updateMatrix();
      mesh.matrixAutoUpdate = false;
    }
  });

/** The prospect of building a port. update The time (seconds) for transmitting the vision in each frame, and then convert it to the fan. */
export const buildHarbourSkyline = (ctx: GameContext, lamps: Lamps) => {
  const root = new Group();
  root.name = 'skyline';
  // 按方位拆成 5 个区域合批，避免整圈 1100m×1300m 单一包围球永远无法视锥剔除
  const bLand = new PropBuilder(ctx, 6_301);
  const bNorth = new PropBuilder(ctx, 6_303);
  const bSouth = new PropBuilder(ctx, 6_305);
  const bEast = new PropBuilder(ctx, 6_307);
  const bFarShore = new PropBuilder(ctx, 6_309);
  land(bLand);
  northTerminal(bNorth, lamps);
  southTerminal(bSouth, lamps);
  city(bSouth, lamps);
  harbourMouth(bEast, lamps);
  anchorage(bEast, lamps);
  farShore(bFarShore, lamps);
  const rotors = windFarm(ctx, bEast, lamps, root);
  for (const r of rotors) noShadows(r, false);
  for (const region of [
    bLand.build([360, 20, 1120], []),
    bNorth.build([260, 120, 320], []),
    bSouth.build([320, 120, 320], []),
    bEast.build([360, 160, 1160], []),
    bFarShore.build([260, 120, 120], []),
  ]) {
    noShadows(region, true);
    root.add(region);
  }
  // 风机约 12 转/分，几台错开一点
  const update = (time: number) =>
    rotors.forEach((r, i) => {
      r.rotation.x = time * 1.25 + i * 0.9;
    });
  return { root, update };
};

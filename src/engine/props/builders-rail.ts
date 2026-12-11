/**
 * Parts of the freight station: tracks, boxcars, flatbed cars, tank cars, truck blocks, as well as access control card cabinets and electric sliding gates used in the mission.
 * Dimensions are placed along x (same as container), ground y = 0. all
 */
import type { GameContext } from '../context';
import { type BufferGeometry, Group, Mesh, Vector3 } from '../three/binds';
import { registerPropPhysics } from '../physics';
import { merge } from '../core/geometry-merge';
import { PROP_PI } from './constants';
import {
  attachLod1,
  bevelBox,
  box,
  collider,
  cyl,
  lod1Box,
  pose,
  PropBuilder,
  type RGB,
  type V3,
  type Wear,
} from './kit';
import { matsOf, propNums, type PropOpts } from './runtime';

/** Standard track gauge 1435 mm, the distance between the rail center line and the track center. */
const RAIL_HALF_GAUGE = 0.7175;
/** The length of a section of track. Levels are laid out section by section according to this length. */
export const RAIL_SECTION_M = 12;
/** The wheel radius and the distance between the center of the bogie and the end of the vehicle. */
const WHEEL_R = 0.46;
const BOGIE_INSET = 2.2;

export const WHITE: RGB = [1, 1, 1];
/** These parts were not originally aged, and only a very light texture and grain were added here, so the appearance is close to the original. */
export const LIGHT_WEAR: Wear = { ground: 0.15, groundH: 0.3, grain: 0.03 };
/** Movable parts built in their own coordinates (the origin is not on the ground) cannot be darkened by pressing y. */
export const NO_GROUND: Wear = { ground: 0, grain: 0.03 };

export const seedOf = (opts: PropOpts): number => (typeof opts.seed === 'number' ? opts.seed : 0);

/** Square parts (center at p): If r is not written, press min(0.012, shortest side / 4) to chamfer, r = 0 is a right angle; if rot is present, first turn it according to Euler angle and then place it. */
export const blockAt = (
  w: number,
  h: number,
  d: number,
  p: V3,
  r?: number,
  rot?: V3,
): BufferGeometry =>
  pose(
    // Right-angled squares segmented every 3 m: these parts are lightly distressed and do not require dense vertices
    r === 0 ? box(w, h, d, 3) : bevelBox(w, h, d, r ?? Math.min(0.012, Math.min(w, h, d) / 4)),
    rot ? { p, r: rot } : { p },
  );

/** Cylindrical parts (the center is at p, the axis is vertical by default): with rot, rotate it first and then place it. */
export const cylAt = (
  rTop: number,
  rBottom: number,
  h: number,
  p: V3,
  seg: number,
  rot?: V3,
  open = false,
): BufferGeometry =>
  pose(cyl(rTop, rBottom, h, seg, open, h > 1 ? 2 : 1), rot ? { p, r: rot } : { p });

/** Stretched decal: height h, width w (not according to the aspect ratio of the pattern), with the flat surface facing +z, and then press p / r. */
const stretchedDecal = (
  cx: GameContext,
  b: PropBuilder,
  name: string,
  h: number,
  w: number,
  p: V3,
  r?: V3,
): void => {
  const s: V3 = [w / (h * matsOf(cx).decal(name).aspect), 1, 1];
  b.decal(name, h, r ? { p, r, s } : { p, s });
};

/** The root of the synthesized prop: size, collision box, and the name is the same as the prop name. */
export const finishProp = (
  b: PropBuilder,
  name: string,
  colliders: ReturnType<typeof collider>[],
): Group => {
  const group = b.build(propNums(name), colliders);
  group.name = name;
  return group;
};

/** A 12 m section of track: ballast, sleepers, two rails. When people step on it, it does not block the road and there is no collision. */
const buildRailTrack = function buildRailTrack(cx: GameContext, opts: PropOpts = {}) {
  const b = new PropBuilder(cx, seedOf(opts)),
    half = RAIL_SECTION_M / 2,
    // The whole section is touching the ground, and pressing the height to darken it will make the whole section darken together.
    flat: Wear = { ground: 0, grain: 0.04 },
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, flat);
  add('concrete_dirty', blockAt(RAIL_SECTION_M, 0.08, 3.1, [0, 0.04, 0], 0.03));
  const jitter = seedOf(opts) % 5;
  for (let x = -half + 0.3; x < half; x += 0.62) {
    const skew = (((x * 7.3 + jitter) % 1) - 0.5) * 0.04;
    add('wood_dark', blockAt(0.24, 0.12, 2.6, [x, 0.12, 0], 0.01, [0, skew, 0]));
  }
  for (const side of [-1, 1]) {
    const z = side * RAIL_HALF_GAUGE;
    add('steel_rust', blockAt(RAIL_SECTION_M, 0.02, 0.15, [0, 0.19, z], 0));
    add('steel_rust', blockAt(RAIL_SECTION_M, 0.09, 0.025, [0, 0.245, z], 0));
    add('steel_worn', blockAt(RAIL_SECTION_M, 0.045, 0.07, [0, 0.31, z], 0.006));
  }
  return finishProp(b, 'rail_track', []);
};

/** Bottom of the car: two bogies (side frames, wheels), frame, and couplers at both ends. Returns the height of the top surface of the frame. */
const addUnderframe = function addUnderframe(b: PropBuilder, length: number): number {
  const half = length / 2,
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR),
    axleRot: V3 = [PROP_PI / 2, 0, 0];
  for (const end of [-1, 1]) {
    const bx = end * (half - BOGIE_INSET);
    add('steel_dark', blockAt(2.5, 0.34, 2.1, [bx, 0.62, 0], 0.03));
    for (const side of [-1, 1]) {
      add('steel_rust', blockAt(2.7, 0.3, 0.16, [bx, 0.52, side * 1.0], 0.03));
      for (const axle of [-0.9, 0.9]) {
        const wx = bx + axle;
        add(
          'steel_worn',
          cylAt(WHEEL_R, WHEEL_R, 0.12, [wx, WHEEL_R, side * RAIL_HALF_GAUGE], 16, axleRot),
        );
        add(
          'steel_dark',
          cylAt(0.13, 0.13, 0.2, [wx, WHEEL_R, side * (RAIL_HALF_GAUGE + 0.14)], 10, axleRot),
        );
      }
    }
    add('steel_dark', blockAt(0.5, 0.22, 0.32, [end * (half + 0.15), 1.0, 0], 0.02));
    add('steel_worn', blockAt(0.22, 0.3, 0.36, [end * (half + 0.45), 1.0, 0], 0.03));
  }
  add('steel_dark', blockAt(length, 0.32, 2.7, [0, 1.0, 0], 0.02));
  add('steel_rust', blockAt(length - 0.4, 0.14, 2.86, [0, 0.88, 0], 0.01));
  return 1.16;
};

/** The white markings on the side of the vehicle (vehicle number, load capacity), one group on each side, are fictitious. */
const addMarkings = function addMarkings(
  b: PropBuilder,
  text: string,
  x: number,
  y: number,
  halfWidth: number,
): void {
  const style = { color: 'white', font: 'stencil', distress: 0.5 };
  b.label(text, 0.32, { p: [x, y, halfWidth + 0.012] }, style);
  b.label(text, 0.32, { p: [-x, y, -halfWidth - 0.012], r: [0, PROP_PI, 0] }, style);
};

/** Boxcar: 14 m, rust red carriage, with a sliding door in the middle of the side. opts.color changes the body color (paint_* material name). */
const buildBoxcar = function buildBoxcar(cx: GameContext, opts: PropOpts = {}) {
  const seed = seedOf(opts),
    b = new PropBuilder(cx, seed),
    length = 14,
    half = length / 2,
    width = 2.9,
    bodyH = 3.1,
    paint = typeof opts.color === 'string' ? opts.color : 'paint_red',
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  const deck = addUnderframe(b, length),
    bodyY = deck + bodyH / 2;
  add(paint, blockAt(length, bodyH, width, [0, bodyY, 0], 0.03));
  // The pillars on the outside of the car body are spaced 1 m apart to make the surface less flat.
  for (let x = -half + 0.5; x <= half - 0.5; x += 1) {
    if (Math.abs(x) < 1.7) {
      continue;
    }
    for (const side of [-1, 1]) {
      add(paint, blockAt(0.09, bodyH - 0.1, 0.05, [x, bodyY, side * (width / 2 + 0.02)], 0.01));
    }
  }
  add('steel_worn', blockAt(length + 0.1, 0.14, width + 0.12, [0, deck + bodyH + 0.07, 0], 0.03));
  add('steel_dark', blockAt(length - 0.6, 0.05, 0.5, [0, deck + bodyH + 0.16, 0], 0.01));
  for (const side of [-1, 1]) {
    const z = side * (width / 2 + 0.05);
    add(paint, blockAt(3.0, 2.7, 0.06, [0.4, deck + 1.45, z], 0.015));
    add('steel_dark', blockAt(6.6, 0.08, 0.1, [0.4, deck + 2.86, z], 0.01));
    add('steel_dark', blockAt(6.6, 0.06, 0.1, [0.4, deck + 0.08, z], 0.01));
    add('steel_worn', cylAt(0.025, 0.025, 1.0, [-0.95, deck + 1.4, z + side * 0.04], 6));
    // The escalator at the end of the car
    for (const end of [-1, 1]) {
      for (let y = deck + 0.4; y < deck + bodyH; y += 0.42) {
        add(
          'steel_worn',
          blockAt(0.03, 0.03, 0.4, [end * (half - 0.25), y, side * (width / 2 + 0.12)], 0),
        );
      }
    }
  }
  addMarkings(b, `KRX ${40_100 + (seed % 97) * 3}`, -half + 2.6, deck + 2.5, width / 2 + 0.03);
  addMarkings(b, 'LD LMT 61200 KG', half - 2.4, deck + 0.55, width / 2 + 0.03);
  stretchedDecal(cx, b, 'rust_run', 1.4, 0.5, [3.6, deck + 2.2, width / 2 + 0.03]);
  stretchedDecal(
    cx,
    b,
    'grime_streak',
    2.2,
    0.9,
    [-3.2, deck + 1.6, -width / 2 - 0.03],
    [0, PROP_PI, 0],
  );
  const group = finishProp(b, 'boxcar', [
    collider([-half - 0.6, 0, -width / 2 - 0.1], [half + 0.6, deck, width / 2 + 0.1], 'metal'),
    collider(
      [-half, deck, -width / 2 - 0.1],
      [half, deck + bodyH + 0.14, width / 2 + 0.1],
      'metal',
    ),
  ]);
  return attachLod1(
    group,
    matsOf(cx).get(paint, { vertexColors: true }),
    lod1Box(length, bodyH + 0.14, width, deck, 0.84, 0.98),
  );
};

/** Flatbed truck: 14 m, low platform, additional containers can be placed on it (table height DECK_TOP_M). */
export const FLATCAR_DECK_TOP_M = 1.4;
const buildFlatcar = function buildFlatcar(cx: GameContext, opts: PropOpts = {}) {
  const b = new PropBuilder(cx, seedOf(opts)),
    length = 14,
    half = length / 2,
    width = 2.8,
    paint = typeof opts.color === 'string' ? opts.color : 'paint_grey',
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  const deck = addUnderframe(b, length);
  add(paint, blockAt(length, 0.2, 0.24, [0, deck + 0.04, width / 2 - 0.12], 0.02));
  add(paint, blockAt(length, 0.2, 0.24, [0, deck + 0.04, -width / 2 + 0.12], 0.02));
  add(
    'wood_dark',
    blockAt(length - 0.2, 0.1, width - 0.5, [0, FLATCAR_DECK_TOP_M - 0.05, 0], 0.01),
  );
  for (let x = -half + 0.8; x < half; x += 1.6) {
    for (const side of [-1, 1]) {
      add(
        'steel_dark',
        blockAt(0.14, 0.18, 0.1, [x, deck - 0.02, side * (width / 2 + 0.03)], 0.01),
      );
    }
  }
  addMarkings(
    b,
    `FTX ${71_000 + (seedOf(opts) % 89) * 7}`,
    -half + 2.2,
    deck - 0.02,
    width / 2 + 0.05,
  );
  const group = finishProp(b, 'flatcar', [
    collider([-half - 0.6, 0, -width / 2], [half + 0.6, FLATCAR_DECK_TOP_M, width / 2], 'metal'),
  ]);
  return attachLod1(
    group,
    matsOf(cx).get('steel_dark', { vertexColors: true }),
    lod1Box(length, 0.45, width, FLATCAR_DECK_TOP_M - 0.45, 0.78, 0.94),
  );
};

/** Tank truck: 13 m, horizontal round tank, with a manhole and walkway on the top, and dangerous goods signs on the side. */
const buildTankCar = function buildTankCar(cx: GameContext, opts: PropOpts = {}) {
  const b = new PropBuilder(cx, seedOf(opts)),
    length = 13,
    half = length / 2,
    radius = 1.38,
    tank = typeof opts.color === 'string' ? opts.color : 'paint_white',
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  const deck = addUnderframe(b, length),
    tankY = deck + radius + 0.12,
    tankLen = length - 1.4,
    top = tankY + radius,
    alongX: V3 = [0, 0, PROP_PI / 2];
  add(tank, cylAt(radius, radius, tankLen, [0, tankY, 0], 28, alongX));
  for (const end of [-1, 1]) {
    // The small opening of the head is facing outward
    const out: V3 = [0, 0, (-end * PROP_PI) / 2];
    add(tank, cylAt(radius * 0.82, radius, 0.32, [end * (tankLen / 2 + 0.16), tankY, 0], 28, out));
    add(
      tank,
      cylAt(radius * 0.4, radius * 0.82, 0.18, [end * (tankLen / 2 + 0.41), tankY, 0], 28, out),
    );
    // The strap that holds the tank
    const band = radius + 0.03;
    add(
      'steel_dark',
      cylAt(band, band, 0.08, [end * (tankLen / 2 - 1.6), tankY, 0], 28, alongX, true),
    );
  }
  add('steel_dark', cylAt(0.42, 0.46, 0.3, [0, top + 0.1, 0], 16));
  add('steel_worn', cylAt(0.46, 0.46, 0.06, [0, top + 0.27, 0], 16));
  add('steel_worn', blockAt(2.6, 0.05, 0.9, [0, top + 0.02, 0], 0.01));
  for (const side of [-1, 1]) {
    add('steel_dark', blockAt(0.05, 0.9, 0.05, [1.25, top + 0.48, side * 0.43], 0));
    add('steel_dark', blockAt(0.05, 0.9, 0.05, [-1.25, top + 0.48, side * 0.43], 0));
    add('steel_dark', blockAt(2.55, 0.04, 0.04, [0, top + 0.92, side * 0.43], 0));
  }
  b.decal('hazard_general', 0.55, { p: [3.4, tankY - 0.2, radius + 0.02] });
  b.decal('hazard_general', 0.55, { p: [-3.4, tankY - 0.2, -radius - 0.02], r: [0, PROP_PI, 0] });
  addMarkings(b, `TKX ${23_000 + (seedOf(opts) % 61) * 11}`, -2.4, tankY - 0.3, radius - 0.02);
  stretchedDecal(cx, b, 'grime_streak', 1.6, 2.4, [1.2, tankY - 0.6, radius + 0.025]);
  const group = finishProp(b, 'tank_car', [
    collider([-half - 0.6, 0, -1.45], [half + 0.6, deck, 1.45], 'metal'),
    collider([-half + 0.3, deck, -radius], [half - 0.3, top + 0.3, radius], 'metal'),
  ]);
  return attachLod1(
    group,
    matsOf(cx).get(tank, { vertexColors: true }),
    lod1Box(tankLen + 0.6, radius * 2, radius * 2, tankY - radius, 0.82, 0.98),
  );
};

/** Car stop: steel frame at the end of the track plus buffer head, red and white baffle, and a piece of concrete behind it. */
const buildBufferStop = function buildBufferStop(cx: GameContext) {
  const b = new PropBuilder(cx, 0),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  add('concrete', blockAt(1.2, 0.9, 3.0, [0.5, 0.45, 0], 0.04));
  for (const side of [-1, 1]) {
    add(
      'steel_dark',
      blockAt(1.6, 0.18, 0.16, [-0.2, 0.75, side * RAIL_HALF_GAUGE], 0.01, [0, 0, 0.42]),
    );
    add('steel_dark', cylAt(0.2, 0.2, 0.3, [-0.75, 1.0, side * 0.85], 12, [0, 0, PROP_PI / 2]));
  }
  add('steel_dark', blockAt(0.2, 0.42, 2.6, [-0.62, 1.0, 0], 0.02));
  for (let i = 0; i < 6; i += 1) {
    add(
      i % 2 ? 'paint_white' : 'paint_red',
      blockAt(0.04, 0.36, 0.42, [-0.74, 1.0, -1.05 + i * 0.42], 0),
    );
  }
  return finishProp(b, 'buffer_stop', [collider([-0.9, 0, -1.5], [1.1, 1.25, 1.5], 'metal')]);
};

/**
 * Only make a set of parts into a separate mesh, and do not merge them into static scenes (status lights, movable doors).
 * Wrap a layer of groups outside to facilitate the movement of the whole group.
 */
export const dynamicPart = function dynamicPart(b: PropBuilder, name: string): Group {
  const group = b.build([0, 0, 0], []);
  // Dimensions and collision boxes only belong to the root of the prop and are not left on the parts group
  delete group.userData['size'];
  delete group.userData['colliders'];
  group.name = name;
  group.userData['noMerge'] = true;
  for (const child of group.children) {
    child.userData['noMerge'] = true;
  }
  return group;
};

/** Status light: a small luminous square that changes color and brightness. */
export const makeStatusLamp = function makeStatusLamp(
  cx: GameContext,
  geos: BufferGeometry[],
): { mesh: Mesh; set: (rgb: number, intensity: number) => void } {
  // Each lamp changes its own color, and the material needs to be cloned. You cannot change the shared one in the material library.
  const mat = matsOf(cx).emissive(0xffffff, 1).clone() as unknown as {
    emissive?: { setHex(hex: number): void };
    emissiveIntensity: number;
    color?: { setHex(hex: number): { multiplyScalar(s: number): void } };
  };
  const mesh = new Mesh(merge(geos), mat as never);
  mesh.userData['noMerge'] = true;
  return {
    mesh,
    set: (rgb, intensity): void => {
      if (mat.emissive) {
        mat.emissive.setHex(rgb);
        mat.emissiveIntensity = intensity;
      } else if (mat.color) {
        mat.color.setHex(rgb).multiplyScalar(intensity);
      }
    },
  };
};

export const AMBER = 0xffa62e;
export const GREEN = 0x3cff8a;
export const RED = 0xff3b30;

/**
 * Access card cabinet: A waist-high steel cabinet with an access card under the glass cover and a status light on the side.
 * The status is the same as the relay: 'live' (yellow light breathing), 'cutting' (card being taken out, flashing quickly), 'cut' (card taken away, light off, cover opened).
 */
const buildKeycardCase = function buildKeycardCase(cx: GameContext, opts: PropOpts = {}) {
  const seed = seedOf(opts),
    b = new PropBuilder(cx, seed),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  add('paint_grey', blockAt(0.62, 1.0, 0.46, [0, 0.5, 0], 0.02));
  add('steel_dark', blockAt(0.66, 0.04, 0.5, [0, 1.02, 0], 0.01));
  add('steel_dark', blockAt(0.5, 0.6, 0.012, [0, 0.5, 0.236], 0.004));
  b.decal('no_entry', 0.16, { p: [0.2, 0.84, 0.243] });
  const group = finishProp(b, 'keycard_case', [
    collider([-0.33, 0, -0.25], [0.33, 1.06, 0.25], 'metal'),
  ]);
  // Card: A piece of light-colored plastic that is hidden in one piece when removed
  const card = new PropBuilder(cx, seed + 1);
  card.add('plastic_blue', blockAt(0.086, 0.004, 0.054, [0, 1.045, 0.02], 0.002), WHITE, NO_GROUND);
  card.add('paint_white', blockAt(0.04, 0.0045, 0.03, [-0.015, 1.046, 0.02], 0), WHITE, NO_GROUND);
  const cardGroup = dynamicPart(card, 'keycard');
  // Cover: Open when taking the card (retract the whole piece)
  const lid = new PropBuilder(cx, seed + 2);
  lid.add('steel_dark', blockAt(0.3, 0.02, 0.22, [0, 1.06, 0.01], 0.004), WHITE, NO_GROUND);
  lid.add('aluminium', blockAt(0.26, 0.012, 0.18, [0, 1.072, 0.01], 0.002), WHITE, NO_GROUND);
  const lidGroup = dynamicPart(lid, 'keycard_lid');
  const lamp = makeStatusLamp(cx, [blockAt(0.012, 0.05, 0.05, [0.316, 0.88, 0.1], 0)]);
  group.add(cardGroup, lidGroup, lamp.mesh);
  let state = 'live',
    time = seed * 0.37;
  const userData = group.userData;
  userData['state'] = state;
  userData['beacon'] = [0, 1.25, 0];
  userData['interact'] = [0, 1, 0.4];
  userData['setState'] = (next: string): void => {
    if (next === 'live' || next === 'cutting' || next === 'cut') {
      state = next;
      userData['state'] = next;
      cardGroup.visible = next !== 'cut';
      lidGroup.visible = next === 'live';
    }
  };
  userData['update'] = (dt: number): void => {
    time += Math.min(dt || 0, 0.1);
    if (state === 'live') {
      lamp.set(AMBER, 3 + 2 * Math.sin(time * 2.4));
    } else if (state === 'cutting') {
      lamp.set(AMBER, Math.sin(time * 30) > 0 ? 7 : 0.6);
    } else {
      lamp.set(GREEN, 2.5);
    }
  };
  userData['update'](0);
  return group;
};

/** The width of the door leaf and the distance it slides when opening the door. */
const GATE_LEAF_W = 9;
const GATE_H = 3.2;
const GATE_OPEN_SECONDS = 5;

/**
 * Electric sliding door: a 9 m wide steel framed wire mesh door leaf, two door pillars, and a control cabinet (status light, indicator strip) next to the right door pillar.
 * Status: 'locked' (red light), 'charging' (yellow light, indicator bar lights up with userData.charge 0..1), 'open' (green light, door slides open).
 * The collision body of the door leaf remains in the closed position: after opening the door, before the person exits the door opening, the evacuation point has been reached.
 */
const buildRailGate = function buildRailGate(cx: GameContext) {
  const b = new PropBuilder(cx, 0),
    half = GATE_LEAF_W / 2,
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  // Door pillars and guide rails on the ground (the door leaf opens in the -x direction, and the guide rails should extend to the position behind the door)
  for (const x of [-half - 0.2, half + 0.2]) {
    add('steel_galv', blockAt(0.3, GATE_H + 0.6, 0.3, [x, (GATE_H + 0.6) / 2, 0], 0.02));
    add('paint_yellow', blockAt(0.32, 0.5, 0.32, [x, 0.25, 0], 0.02));
  }
  add('steel_dark', blockAt(GATE_LEAF_W * 2 + 0.6, 0.06, 0.16, [-half, 0.03, 0], 0));
  // control cabinet
  const cabX = half + 1.1;
  add('paint_grey', blockAt(0.7, 1.4, 0.45, [cabX, 0.7, 0], 0.02));
  add('steel_dark', blockAt(0.76, 0.05, 0.5, [cabX, 1.42, 0], 0.01));
  add('steel_dark', blockAt(0.08, 0.9, 0.012, [cabX + 0.2, 0.85, 0.231], 0));
  b.decal('hazard_voltage', 0.2, { p: [cabX - 0.12, 1.05, 0.232] });
  const group = finishProp(b, 'rail_gate', [
    collider([-half - 0.35, 0, -0.15], [-half - 0.05, GATE_H + 0.6, 0.15], 'metal'),
    collider([half + 0.05, 0, -0.15], [half + 0.35, GATE_H + 0.6, 0.15], 'metal'),
    collider([-half, 0, -0.08], [half, GATE_H, 0.08], 'metal'),
    collider([cabX - 0.35, 0, -0.23], [cabX + 0.35, 1.45, 0.23], 'metal'),
  ]);
  // Door leaf: Steel frame plus barbed wire, two rollers below
  const leaf = new PropBuilder(cx, 1),
    leafAdd = (mat: string, geo: BufferGeometry) => leaf.add(mat, geo, WHITE, LIGHT_WEAR);
  leafAdd('steel_galv', blockAt(GATE_LEAF_W, 0.1, 0.1, [0, GATE_H - 0.05, 0], 0.01));
  leafAdd('steel_galv', blockAt(GATE_LEAF_W, 0.1, 0.1, [0, 0.25, 0], 0.01));
  for (let x = -half; x <= half + 0.01; x += GATE_LEAF_W / 4) {
    leafAdd('steel_galv', blockAt(0.08, GATE_H - 0.2, 0.08, [x, GATE_H / 2 + 0.1, 0], 0.01));
  }
  leafAdd('chainlink', blockAt(GATE_LEAF_W, GATE_H - 0.4, 0.02, [0, GATE_H / 2 + 0.1, 0], 0));
  for (const x of [-half + 0.6, half - 0.6]) {
    leafAdd('steel_dark', cylAt(0.12, 0.12, 0.08, [x, 0.14, 0], 10, [PROP_PI / 2, 0, 0]));
  }
  leafAdd('hazard_stripes', blockAt(GATE_LEAF_W, 0.18, 0.03, [0, 0.5, 0.06], 0));
  const leafGroup = dynamicPart(leaf, 'gate_leaf');
  // Status lights and indicator bars
  const lamp = makeStatusLamp(cx, [
    blockAt(0.14, 0.14, 0.04, [cabX - 0.15, 1.22, 0.245], 0.01),
    blockAt(0.12, 0.12, 0.12, [half + 0.2, GATE_H + 0.7, 0], 0.02),
  ]);
  const bar = makeStatusLamp(cx, [blockAt(0.05, 0.86, 0.006, [cabX + 0.2, 0.83, 0.238], 0)]);
  group.add(leafGroup, lamp.mesh, bar.mesh);
  let state = 'locked',
    time = 0,
    openT = 0,
    leafBase: Vector3 | null = null;
  const leafDir = new Vector3();
  const userData = group.userData;
  userData['state'] = state;
  userData['charge'] = 0;
  userData['beacon'] = [cabX, 1.6, 0];
  userData['setState'] = (next: string): void => {
    if (next === 'locked' || next === 'charging' || next === 'open') {
      state = next;
      userData['state'] = next;
      if (next === 'locked') {
        openT = 0;
        userData['charge'] = 0;
      }
    }
  };
  userData['update'] = (dt: number): void => {
    const step = Math.min(dt || 0, 0.1);
    time += step;
    if (state === 'open') {
      openT = Math.min(1, openT + step / GATE_OPEN_SECONDS);
    }
    // When the level is loaded, the moving parts will be moved under the dynamic root of the scene, and the position will become world coordinates:
    // Before moving for the first time, note the position of the door leaf and its own -x direction, and then slide it in this direction.
    if (!leafBase && openT > 0) {
      leafBase = leafGroup.position.clone();
      leafDir.set(-1, 0, 0).applyQuaternion(leafGroup.quaternion);
    }
    if (leafBase) {
      // Open the door first quickly and then slowly, like a motor stopping with the door leaf.
      const eased = 1 - (1 - openT) * (1 - openT);
      leafGroup.position.copy(leafBase).addScaledVector(leafDir, eased * (GATE_LEAF_W + 0.2));
    }
    const charge = Math.max(0, Math.min(1, Number(userData['charge']) || 0));
    bar.mesh.visible = state !== 'locked' || charge > 0;
    bar.set(state === 'open' ? GREEN : state === 'charging' ? AMBER : RED, 2 + 3 * charge);
    if (state === 'locked') {
      lamp.set(RED, 2.5 + 1.5 * Math.sin(time * 1.6));
    } else if (state === 'charging') {
      lamp.set(AMBER, Math.sin(time * 6) > 0 ? 6 : 2);
    } else {
      lamp.set(GREEN, 4);
    }
  };
  userData['update'](0);
  return group;
};

registerPropPhysics('rail_track', buildRailTrack);
registerPropPhysics('boxcar', buildBoxcar);
registerPropPhysics('flatcar', buildFlatcar);
registerPropPhysics('tank_car', buildTankCar);
registerPropPhysics('buffer_stop', buildBufferStop);
registerPropPhysics('keycard_case', buildKeycardCase);
registerPropPhysics('rail_gate', buildRailGate);

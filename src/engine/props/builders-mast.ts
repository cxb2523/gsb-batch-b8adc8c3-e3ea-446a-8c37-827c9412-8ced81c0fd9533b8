/**
 * Parts of the endgame at Pier 9: Power cabinet (two-way power supply, cut off the rear mast guard to open it) and signal mast (the target to be destroyed in the endgame).
 * all
 */
import type { GameContext } from '../context';
import { type BufferGeometry, ConeGeometry, Group, Mesh, Vector3 } from '../three/binds';
import { registerPropPhysics } from '../physics';
import { createTelegraphConeMaterial } from '../materials/telegraph-cone';
import { PROP_PI } from './constants';
import { collider, PropBuilder, rod, type V3 } from './kit';
import { type PropOpts } from './runtime';
import {
  AMBER,
  blockAt,
  cylAt,
  dynamicPart,
  finishProp,
  GREEN,
  LIGHT_WEAR,
  makeStatusLamp,
  NO_GROUND,
  RED,
  seedOf,
  WHITE,
} from './builders-rail';

/**
 * Power supply cabinet: a gray power distribution cabinet on a concrete base, with two wire pipes on the back and a rotary isolation switch on the front.
 * The status is the same as the interaction point: 'live' (green light, power supply), 'cutting' (yellow light flashing), 'cut' (red light, switch turned off).
 */
const buildPowerFeed = function buildPowerFeed(cx: GameContext, opts: PropOpts = {}) {
  const seed = seedOf(opts),
    b = new PropBuilder(cx, seed),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  add('concrete', blockAt(1.1, 0.12, 0.7, [0, 0.06, 0], 0.02));
  add('paint_grey', blockAt(0.9, 1.55, 0.45, [0, 0.12 + 0.775, 0], 0.02));
  add('steel_dark', blockAt(0.96, 0.05, 0.5, [0, 1.69, 0], 0.01));
  // Door gaps, hinges, ventilation louvers
  add('steel_dark', blockAt(0.006, 1.4, 0.006, [0.02, 0.9, 0.226], 0));
  for (const y of [0.45, 1.35]) {
    add('steel_dark', blockAt(0.03, 0.08, 0.02, [-0.44, y, 0.22], 0.004));
  }
  for (let i = 0; i < 5; i += 1) {
    add('steel_dark', blockAt(0.3, 0.012, 0.01, [0.24, 0.36 + i * 0.05, 0.228], 0));
  }
  b.decal('hazard_voltage', 0.18, { p: [-0.22, 1.35, 0.229] });
  // Two wire pipes go into the ground at the back, and there is a junction box on top.
  for (const x of [-0.22, 0.22]) {
    add('steel_galv', cylAt(0.04, 0.04, 1.9, [x, 0.95, -0.28], 10));
  }
  add('paint_grey', blockAt(0.62, 0.22, 0.2, [0, 1.9, -0.28], 0.015));
  const group = finishProp(b, 'power_feed', [
    collider([-0.48, 0, -0.38], [0.48, 1.72, 0.25], 'metal'),
  ]);
  // Isolating switch: round seat + horizontal handle, turn 90° when cutting off
  const handle = new PropBuilder(cx, seed + 1);
  handle.add(
    'paint_yellow',
    cylAt(0.09, 0.09, 0.04, [0, 0, 0], 16, [PROP_PI / 2, 0, 0]),
    WHITE,
    NO_GROUND,
  );
  handle.add('paint_red', blockAt(0.26, 0.05, 0.05, [0, 0, 0.04], 0.012), WHITE, NO_GROUND);
  const handleGroup = dynamicPart(handle, 'feed_handle');
  handleGroup.position.set(-0.18, 0.95, 0.245);
  const lamp = makeStatusLamp(cx, [blockAt(0.07, 0.07, 0.02, [0.24, 1.5, 0.232], 0.006)]);
  group.add(handleGroup, lamp.mesh);
  let state = 'live',
    time = seed * 0.41,
    turn = 0;
  const axis = new Vector3(0, 0, 1);
  let turnBase: typeof handleGroup.quaternion | null = null;
  const userData = group.userData;
  userData['state'] = state;
  userData['beacon'] = [0, 1.95, 0];
  userData['interact'] = [0, 1, 0.45];
  userData['setState'] = (next: string): void => {
    if (next === 'live' || next === 'cutting' || next === 'cut') {
      state = next;
      userData['state'] = next;
      if (next === 'live') {
        turn = 0;
      }
    }
  };
  userData['update'] = (dt: number): void => {
    const step = Math.min(dt || 0, 0.1);
    time += step;
    turn = state === 'cut' ? Math.min(1, turn + step * 4) : turn;
    // The moving part when loading is moved under the dynamic root and replaced with world coordinates (same as the door leaf of rail_gate):
    // Update will also be called once during construction. At that time, it is still the coordinates of the part itself, so the orientation will not be recorded until it is really rotated for the first time.
    if (!turnBase && turn > 0) {
      turnBase = handleGroup.quaternion.clone();
      axis.set(0, 0, 1).applyQuaternion(turnBase);
    }
    if (turnBase) {
      handleGroup.quaternion.setFromAxisAngle(axis, (-turn * PROP_PI) / 2).multiply(turnBase);
    }
    if (state === 'live') {
      lamp.set(GREEN, 3);
    } else if (state === 'cutting') {
      lamp.set(AMBER, Math.sin(time * 30) > 0 ? 7 : 0.6);
    } else {
      lamp.set(RED, 2 + Math.sin(time * 1.4));
    }
  };
  userData['update'](0);
  return group;
};

/** Dimensions of the mast: bottom width, top width, height of the tower, height of the equipment platform and core, and height of the searchlight. */
const MAST = {
  baseHalf: 0.95,
  topHalf: 0.38,
  height: 13,
  deckY: 5,
  coreY: 5.95,
  coreR: 0.24,
  headY: 13.45,
} as const;

/**
 * The location of the three cores (the coordinates of the part itself): one on each of the front, left, and right sides of the equipment platform, half embedded in the hatch of the armored cabin,
 * Stretching outside the tower collision body (tower center line ±0.55 m), bullets can hit it; outside the hatch are two guards.
 */
export const SIGNAL_MAST_CORES: readonly (readonly [number, number, number])[] = [
  [0, MAST.coreY, 0.9],
  [-0.9, MAST.coreY, 0],
  [0.9, MAST.coreY, 0],
];
/** The position of the searchlight (the part's own coordinates). */
export const SIGNAL_MAST_HEAD: readonly [number, number, number] = [0, MAST.headY, 0];

/**
 * Signal mast: a four-legged steel lattice tower on a concrete base, a circle of equipment platform at 5 m, and an armored cabin on each side of the platform. Inside the cabin is a luminous core.
 * There is a set of plate antennas, a rotatable searchlight and red aviation obstruction lights on the top of the tower.
 * Status: 'armed' (the shield is closed, the core is dark), 'exposed' (the shield slides open, the core is on, and the searchlight shines on userData.aim), 'down' (all off, the lamp head hangs down).
 * userData.setCore(i, alive) destroys a core; userData.aim = [yaw, pitch] (world direction, positive pitch number is downward).
 */
const buildSignalMast = function buildSignalMast(cx: GameContext) {
  const b = new PropBuilder(cx, 0),
    add = (mat: string, geo: BufferGeometry) => b.add(mat, geo, WHITE, LIGHT_WEAR);
  // Base: Concrete platform plus a warning strip
  add('concrete', blockAt(2.8, 0.5, 2.8, [0, 0.25, 0], 0.04));
  add('hazard_stripes', blockAt(2.82, 0.14, 2.82, [0, 0.42, 0], 0));
  // Tower body: four legs from bottom width to top width, with a set of cross braces every 2.6 m
  const half = (y: number): number =>
    MAST.baseHalf + (MAST.topHalf - MAST.baseHalf) * ((y - 0.5) / (MAST.height - 0.5));
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      add(
        'steel_galv',
        rod(
          [sx * MAST.baseHalf, 0.5, sz * MAST.baseHalf],
          [sx * MAST.topHalf, MAST.height, sz * MAST.topHalf],
          0.055,
          8,
        ),
      );
    }
  }
  for (let y0 = 0.5; y0 < MAST.height - 0.5; y0 += 2.6) {
    const y1 = Math.min(MAST.height, y0 + 2.6),
      h0 = half(y0),
      h1 = half(y1);
    for (const [ax, az, bx, bz] of [
      [-1, 1, 1, 1],
      [1, -1, -1, -1],
      [-1, -1, -1, 1],
      [1, 1, 1, -1],
    ] as const) {
      add('steel_galv', rod([ax * h0, y0, az * h0], [bx * h1, y1, bz * h1], 0.022, 5));
      add('steel_galv', rod([bx * h0, y0, bz * h0], [ax * h1, y1, az * h1], 0.022, 5));
    }
  }
  // Equipment platform and railings (no ladder: players shoot the exposed cores from the ground)
  add('steel_dark', blockAt(2.7, 0.12, 2.7, [0, MAST.deckY, 0], 0.02));
  for (const [x, z, w, d] of [
    [0, 1.33, 2.7, 0.04],
    [0, -1.33, 2.7, 0.04],
    [1.33, 0, 0.04, 2.7],
    [-1.33, 0, 0.04, 2.7],
  ] as const) {
    add('steel_galv', blockAt(w, 0.04, d, [x, MAST.deckY + 1.05, z], 0));
    add('steel_galv', blockAt(w, 0.03, d, [x, MAST.deckY + 0.55, z], 0));
  }
  // Armored cabin: one on each side, hatch outwards, core in the hatch
  for (const [x, , z] of SIGNAL_MAST_CORES) {
    const yaw = Math.atan2(x, z),
      ox = Math.sin(yaw),
      oz = Math.cos(yaw),
      rot: V3 = [0, yaw, 0];
    add('paint_grey', blockAt(0.95, 1.5, 0.5, [ox * 0.72, MAST.coreY, oz * 0.72], 0.03, rot));
    add(
      'steel_dark',
      blockAt(0.99, 0.08, 0.54, [ox * 0.72, MAST.coreY + 0.78, oz * 0.72], 0.01, rot),
    );
    add(
      'paint_orange',
      blockAt(0.97, 0.06, 0.02, [ox * 0.98, MAST.coreY - 0.68, oz * 0.98], 0, rot),
    );
  }
  // Top of the tower: a circle of plate antennas and a thin pole
  for (let i = 0; i < 3; i += 1) {
    const a = (i / 3) * PROP_PI * 2 + 0.5;
    add(
      'paint_white',
      blockAt(0.26, 1.3, 0.08, [Math.sin(a) * 0.5, MAST.height - 0.4, Math.cos(a) * 0.5], 0.02, [
        0,
        a,
        0,
      ]),
    );
  }
  add('steel_dark', blockAt(1.0, 0.1, 1.0, [0, MAST.height + 0.05, 0], 0.01));
  add('steel_galv', cylAt(0.03, 0.045, 2.4, [0.3, MAST.height + 1.2, 0.3], 8));
  b.decal('hazard_voltage', 0.4, { p: [0, 0.9, 1.405] });
  const group = finishProp(b, 'signal_mast', [
    collider([-1.4, 0, -1.4], [1.4, 0.5, 1.4], 'concrete'),
    collider([-0.55, 0.5, -0.55], [0.55, MAST.height, 0.55], 'metal'),
  ]);

  // Guards: Two per hatch, slide sideways when 'exposed'
  const shutters: { group: Group; side: number; dir: Vector3; base: Vector3 | null }[] = [];
  SIGNAL_MAST_CORES.forEach(([x, , z], i) => {
    const yaw = Math.atan2(x, z);
    for (const side of [-1, 1]) {
      const plate = new PropBuilder(cx, i * 2 + side);
      plate.add('steel_dark', blockAt(0.44, 1.1, 0.05, [0, 0, 0], 0.01), WHITE, NO_GROUND);
      plate.add('hazard_stripes', blockAt(0.44, 0.1, 0.055, [0, -0.42, 0], 0), WHITE, NO_GROUND);
      const shutter = dynamicPart(plate, `mast_shutter_${i}_${side}`);
      shutter.position.set(
        Math.sin(yaw) * 1.18 + Math.cos(yaw) * side * 0.22,
        MAST.coreY,
        Math.cos(yaw) * 1.18 - Math.sin(yaw) * side * 0.22,
      );
      shutter.rotation.y = yaw;
      shutters.push({ group: shutter, side, dir: new Vector3(), base: null });
    }
  });
  // Core: A glowing pillar in the hatch, each with a light (change color and brightness individually)
  const cores = SIGNAL_MAST_CORES.map(([x, y, z]) =>
    makeStatusLamp(cx, [cylAt(MAST.coreR, MAST.coreR, 0.8, [x, y, z], 18)]),
  );
  // Searchlight: yoke plus lamp tube, lamp surface emits light, and a light cone in front
  const head = new PropBuilder(cx, 7),
    headAdd = (mat: string, geo: BufferGeometry) => head.add(mat, geo, WHITE, NO_GROUND),
    facing: V3 = [PROP_PI / 2, 0, 0];
  headAdd('steel_dark', blockAt(0.9, 0.12, 0.4, [0, -0.32, 0], 0.02));
  for (const x of [-0.4, 0.4]) {
    headAdd('steel_dark', blockAt(0.08, 0.55, 0.16, [x, -0.05, 0], 0.01));
  }
  headAdd('paint_grey', cylAt(0.3, 0.34, 0.7, [0, 0, -0.05], 20, facing));
  headAdd('steel_dark', cylAt(0.35, 0.35, 0.06, [0, 0, 0.3], 20, facing));
  const headGroup = dynamicPart(head, 'mast_head');
  const lens = makeStatusLamp(cx, [cylAt(0.3, 0.3, 0.02, [0, 0, 0.335], 20, facing)]);
  const beamMat = createTelegraphConeMaterial({ color: [1, 0.93, 0.8], gain: 0.5 }),
    beamGeo = new ConeGeometry(3.2, 32, 24, 6, true);
  beamGeo.translate(0, -16, 0);
  beamGeo.rotateX(-PROP_PI / 2);
  beamGeo.translate(0, 0, 0.34);
  const beam = new Mesh(beamGeo, beamMat);
  beam.userData['noMerge'] = true;
  beam.castShadow = false;
  headGroup.add(lens.mesh, beam);
  headGroup.position.set(...SIGNAL_MAST_HEAD);
  // Aviation obstruction lights: one on the top of the tower and one on the platform
  const aviation = makeStatusLamp(cx, [
    blockAt(0.12, 0.12, 0.12, [0.3, MAST.height + 2.45, 0.3], 0.03),
    blockAt(0.1, 0.1, 0.1, [1.3, MAST.deckY + 1.15, 1.3], 0.02),
  ]);

  group.add(headGroup, aviation.mesh, ...cores.map((core) => core.mesh));
  for (const shutter of shutters) {
    group.add(shutter.group);
  }
  let state = 'armed',
    time = 0,
    open = 0,
    droop = 0;
  const alive = SIGNAL_MAST_CORES.map(() => true);
  const userData = group.userData;
  userData['state'] = state;
  userData['aim'] = [0, 0.35];
  userData['setState'] = (next: string): void => {
    if (next === 'armed' || next === 'exposed' || next === 'down') {
      state = next;
      userData['state'] = next;
      if (next === 'armed') {
        open = 0;
        droop = 0;
        alive.fill(true);
      }
    }
  };
  userData['setCore'] = (index: number, isAlive: boolean): void => {
    if (index >= 0 && index < alive.length) {
      alive[index] = isAlive;
    }
  };
  userData['update'] = (dt: number): void => {
    const step = Math.min(dt || 0, 0.1);
    time += step;
    open = state === 'armed' ? 0 : Math.min(1, open + step / 1.6);
    // When loading, the guard is moved under the dynamic root and replaced with world coordinates (same as the door leaf of rail_gate): update will also be called when building.
    // At that time, the coordinates of the part were still its own, so I didn’t write down the position and the direction of sliding outward until the first time it actually slid away.
    const eased = 1 - (1 - open) * (1 - open);
    for (const shutter of shutters) {
      if (!shutter.base && open > 0) {
        shutter.base = shutter.group.position.clone();
        shutter.dir.set(shutter.side, 0, 0).applyQuaternion(shutter.group.quaternion);
      }
      if (shutter.base) {
        shutter.group.position.copy(shutter.base).addScaledVector(shutter.dir, eased * 0.46);
      }
    }
    cores.forEach((core, i) => {
      if (state === 'armed') {
        core.set(RED, 0.6);
      } else if (!alive[i] || state === 'down') {
        core.set(RED, 0.05);
      } else {
        core.set(RED, 5 + 2.5 * Math.sin(time * 5 + i * 2.1));
      }
    });
    const aim = (userData['aim'] as [number, number] | undefined) ?? [0, 0.35];
    droop = state === 'down' ? Math.min(1, droop + step / 2.5) : 0;
    headGroup.rotation.set(aim[1] + droop * (1.2 - aim[1]), aim[0], 0, 'YXZ');
    const lit = state === 'exposed';
    beam.visible = lit;
    lens.set(lit ? 0xfff1d6 : 0x202020, lit ? 9 : 0.2);
    aviation.set(RED, state === 'down' ? 0.05 : Math.sin(time * 3.1) > 0.2 ? 8 : 0.4);
  };
  userData['update'](0);
  return group;
};

registerPropPhysics('power_feed', buildPowerFeed);
registerPropPhysics('signal_mast', buildSignalMast);

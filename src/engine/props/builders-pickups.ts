/**
 * Models of picked up items: ammunition box (military green iron ammunition can) and medical kit (white hard shell box, red cross). There is no collision body, placed by systems/pickups.ts.
 */
import type { GameContext } from '../context';
import type { BufferGeometry, Group } from '../three/binds';
import { registerPropPhysics } from '../physics';
import { bevelBox, box, pose, PropBuilder, type RGB, type V3, type Wear } from './kit';
import { matsOf, propNums, type PropOpts } from './runtime';

/** Military green: paint_green is dark and yellowish, closer to the color of ammunition cans than the default olive in the material library. */
const OLIVE: RGB = [0.5, 0.52, 0.3];
/** Lid: OLIVE × 0.85. */
const OLIVE_LID: RGB = [0.425, 0.442, 0.255];
const grey = (k: number): RGB => [k, k, k];
/** The entire small piece should be at a height that is close to the ground and should be pressed lightly; the particles should be slightly heavier to replace the original dirt caused by noise. */
const PICKUP_WEAR: Wear = { ground: 0.25, groundH: 0.2, grain: 0.1 };
const LABEL_STYLE = { color: 'yellow', font: 'stencil', distress: 0.4 };

const buildAmmoCan = (ctx: GameContext, opts: PropOpts): Group => {
  const b = new PropBuilder(ctx, opts.seed || 0),
    // The character height is 35 mm. If it is too long, press 0.2 m to reduce the width.
    labelH = Math.min(0.035, 0.2 / matsOf(ctx).label('7.62 MM', LABEL_STYLE).aspect);
  // Two ammunition cans are side by side and one is placed horizontally on top. They can be recognized at a glance from a distance.
  for (const [x, y, z, yaw] of [
    [-0.09, 0, 0, 0],
    [0.11, 0, 0.02, 0.08],
    [0.01, 0.19, -0.01, 1.45],
  ] as const) {
    const at = (geo: BufferGeometry, p: V3): BufferGeometry =>
      pose(pose(geo, { p }), { p: [x, y, z], r: [0, yaw, 0] });
    b.add('paint_green', at(bevelBox(0.16, 0.18, 0.29, 0.008), [0, 0.09, 0]), OLIVE, PICKUP_WEAR);
    // The lid is a little wider than the jar body and has a handle
    b.add(
      'paint_green',
      at(bevelBox(0.17, 0.025, 0.3, 0.006), [0, 0.19, 0]),
      OLIVE_LID,
      PICKUP_WEAR,
    );
    b.add('steel_dark', at(box(0.02, 0.012, 0.12), [0, 0.208, 0]), grey(0.6), PICKUP_WEAR);
    b.add('steel_dark', at(box(0.03, 0.05, 0.02), [0.085, 0.16, 0.12]), grey(0.5), PICKUP_WEAR);
    // The words on the side: The jar's own coordinates are at (0.081, 0.1, 0), facing +x, change to the prop coordinates
    const c = Math.cos(yaw),
      s = Math.sin(yaw);
    b.label(
      '7.62 MM',
      labelH,
      { p: [x + 0.081 * c, y + 0.1, z - 0.081 * s], r: [0, yaw + Math.PI / 2, 0] },
      LABEL_STYLE,
    );
  }
  return b.build(propNums('pickup_ammo'), []);
};

const buildMedkit = (ctx: GameContext, opts: PropOpts): Group => {
  const b = new PropBuilder(ctx, opts.seed || 0),
    add = (mat: string, geo: BufferGeometry, k: number) => b.add(mat, geo, grey(k), PICKUP_WEAR);
  add('paint_white', pose(bevelBox(0.42, 0.13, 0.3, 0.02), { p: [0, 0.065, 0] }), 0.92);
  // Seams and two buckles
  add('steel_dark', pose(box(0.425, 0.008, 0.305), { p: [0, 0.085, 0] }), 0.4);
  for (const x of [-0.12, 0.12]) {
    add('steel_dark', pose(box(0.04, 0.03, 0.012), { p: [x, 0.085, 0.152] }), 0.55);
  }
  add('steel_dark', pose(box(0.12, 0.014, 0.02), { p: [0, 0.07, 0.158] }), 0.45);
  // Red cross on lid and front
  for (const [w, d] of [
    [0.16, 0.05],
    [0.05, 0.16],
  ] as const) {
    add('paint_red', pose(box(w, 0.004, d), { p: [0, 0.131, 0] }), 1);
  }
  for (const [w, h] of [
    [0.07, 0.022],
    [0.022, 0.07],
  ] as const) {
    add('paint_red', pose(box(w, h, 0.004), { p: [-0.13, 0.04, 0.151] }), 1);
  }
  return b.build(propNums('pickup_med'), []);
};

registerPropPhysics('pickup_ammo', buildAmmoCan);
registerPropPhysics('pickup_med', buildMedkit);

/**
 * This group of spreaders for the quay crane (will shake).
 * The origin is at the bottom of the trolley frame (height of the wheel axle) and between the two main beams: four lifting wire ropes hang vertically from the bottom of the frame, cutting the two pulleys of the upper frame; the upper frame sits on the middle main beam of the telescopic spreader;
 * The spreader is a main beam in the middle, with telescopic beams extending from both ends. The end of the beam is a cross beam, and the four corners are twist-lock boxes. Four guide plates open downward to cover the corners of the box; it holds a 40-foot box (placed along the coastline).
 */
import type { GameContext } from '../context';
import { PropBuilder, bevelBox, box, cyl, pose, rod } from '../props/kit';
import { Group, type Object3D } from '../three/binds';
import { BOX, CLEAN, CRANE, SPREADER, TROLLEY, UNTINTED, YELLOW } from './quay-crane-kit';

/** The radius of the upper pulley (the wire rope hangs vertically and cuts the outer edge of the pulley). */
const SHEAVE_R = 0.32;

const yellow = (b: PropBuilder, geo: Parameters<PropBuilder['add']>[1]) =>
  b.add('paint_yellow', geo, YELLOW, CLEAN);

/** Telescopic spreader (extended to 40 feet, the distance between the twist locks is the box length): middle main beam and telescopic beam, beam end beam, twist lock box (bottom is at frame − SPREADER.lock), guide plate (open outward and downward at both ends of the box). frame is the height of the center of the main beam (coordinates within the group). */
const spreaderFrame = (b: PropBuilder, frame: number) => {
  const half = BOX.len / 2 - 0.15;
  yellow(b, pose(bevelBox(1.2, 0.55, 5.2, 0.05), { p: [0, frame, 0] }));
  for (const s of [-1, 1]) {
    yellow(
      b,
      pose(box(0.5, 0.32, half - 2.4, Infinity), {
        p: [0, frame - 0.05, s * (2.6 + (half - 2.6) / 2)],
      }),
    );
    yellow(b, pose(box(BOX.w, 0.36, 0.35, Infinity), { p: [0, frame - 0.05, s * half] }));
    for (const t of [-1, 1]) {
      yellow(
        b,
        pose(box(0.35, 0.22, 0.35, Infinity), {
          p: [t * (BOX.w / 2 - 0.15), frame - 0.32, s * half],
        }),
      );
      yellow(
        b,
        pose(box(0.45, 0.6, 0.04, Infinity), {
          p: [t * (BOX.w / 2 - 0.25), frame - 0.62, s * (BOX.len / 2 + 0.1)],
          r: [-s * 0.35, 0, 0],
        }),
      );
    }
  }
};

/** The spreader is put on the shelf: a steel box with two pulleys exposed on it, sitting on the main beam in the middle of the spreader. base is the height of the bottom of the shelf. */
const headblock = (b: PropBuilder, base: number) => {
  yellow(b, pose(bevelBox(1.6, 0.7, 2.6, 0.05), { p: [0, base + 0.35, 0] }));
  for (const s of [-1, 1]) {
    b.add(
      'steel_dark',
      pose(cyl(SHEAVE_R, SHEAVE_R, 0.2, 14, false, 1), {
        p: [0, base + SPREADER.sheave, s * 0.9],
        r: [Math.PI / 2, 0, 0],
      }),
      UNTINTED,
      CLEAN,
    );
  }
};

/** Build a crane's spreader group (zc is z at the center of the crane). */
export const buildSpreader = (ctx: GameContext, zc: number): Group => {
  const b = new PropBuilder(ctx, 9_403),
    boxTop = CRANE.boxTop - TROLLEY.axle,
    // The bottom of the twist lock box is close to the top of the box
    frame = boxTop + SPREADER.lock,
    base = frame + SPREADER.head,
    sheave = base + SPREADER.sheave;
  spreaderFrame(b, frame);
  headblock(b, base);
  for (const rx of [-SHEAVE_R, SHEAVE_R])
    for (const rz of [-0.9, 0.9])
      b.add('steel_dark', rod([rx, 0, rz], [rx, sheave, rz], 0.025, 4), UNTINTED, CLEAN);
  const g = new Group();
  g.add(b.build([3, -boxTop, BOX.len], []));
  const props = ctx.props as unknown as { build(name: string, opts: object): Object3D } | undefined,
    box40 = props?.build('container40', { color: 'teal', seed: Math.abs(zc) });
  if (box40) {
    box40.position.set(0, boxTop - BOX.h, 0);
    box40.rotation.y = Math.PI / 2;
    g.add(box40);
  }
  g.name = 'crane-spreader';
  g.position.set(CRANE.trolleyX, TROLLEY.axle, zc);
  g.userData['noMerge'] = true;
  return g;
};

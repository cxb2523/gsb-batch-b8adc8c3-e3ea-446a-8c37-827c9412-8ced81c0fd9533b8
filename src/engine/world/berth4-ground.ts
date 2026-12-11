/**
 * Berth 4 yard floor: heights of puddles and ruts, ground markings map.
 * Ruts, puddles, lane lines, bins, warning areas, tire marks and oil stains are obtained from the yard data (lanes, puddles, bins, props in levels/berth4-yard.ts),
 * The door of the warehouse (berth4-shed-kit.ts) and the quay (quay.ts) were calculated, and the layout of the yard was changed. The ground also changed; only a few locations of the fonts were determined by hand.
 *
 * The height is given to the height field of world/apron-field.ts (negative numbers are concave downwards, the lower it is, the easier it is to accumulate water); the reticle is drawn in the reticle map of world/apron.ts,
 * Texture channels: R yellow paint, G white paint, B tire tracks and oil stains (gpu/wgsl/water/apron.wgsl).
 */
import { createRng } from '../core/prelude';
import { DOOR_E, DOOR_N, SHED } from './berth4-shed-kit';
import { QUAY } from './quay';
import {
  YARD_LANES,
  YARD_PROPS,
  YARD_PUDDLES,
  YARD_STACKS,
  YARD_STAIRS,
  onStack,
  stackFootprint,
  stackLen,
  type YardLane,
  type YardStack,
} from './levels/berth4-yard';

const YELLOW = '#ff0000';
const WHITE = '#00ff00';
const grime = (a: number) => `rgba(0,0,255,${a.toFixed(3)})`;
/** Ruts: Two wheel tracks are each 0.9 m from the center line (about half the wheel track of trucks and forklifts), and one wheel track is about 0.7 m wide. */
const WHEEL = 0.9;
const RUT = 0.3;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Position of the point on the lane: scale t (0..1) along the lane and lateral distance s from the center line. */
const onLane = (lane: YardLane, x: number, z: number) => {
  const [ax, az] = lane.from,
    dx = lane.to[0] - ax,
    dz = lane.to[1] - az,
    len = Math.hypot(dx, dz),
    t = ((x - ax) * dx + (z - az) * dz) / (len * len),
    s = ((x - ax) * dz - (z - az) * dx) / len;
  return { t, s, len };
};

/**
 * The height change caused by the stockyard (negative numbers are concave downwards): the puddle is an elliptical shallow pit, and the edges are disturbed with noise;
 * The ruts are along each side of the lane center line, the depth is intermittent according to the noise, and gradually becomes shallower within 3 m from both ends of the lane.
 * noise(x, z) returns smooth noise of 0..1.
 */
export const yardHeight = (x: number, z: number, noise: (x: number, z: number) => number) => {
  let h = 0;
  for (const [px, pz, rx, rz, depth] of YARD_PUDDLES) {
    const dx = (x - px) / rx,
      dz = (z - pz) / rz,
      d2 = dx * dx + dz * dz;
    // First, rough screen: the pit bottoms out at r = 1.45, and the maximum disturbance is extrapolated to 0.25. There is no need to count noise beyond 1.7² (every pixel of the height map must be counted, and noise is expensive)
    if (d2 > 2.9) continue;
    const r = Math.sqrt(d2) + (noise(x / 1.6, z / 1.6) - 0.5) * 0.5;
    h -= depth * (1 - smooth(0.35, 1.45, r));
  }
  for (const lane of Object.values(YARD_LANES)) {
    const { t, s, len } = onLane(lane, x, z),
      across = (Math.abs(s) - WHEEL) / RUT;
    if (t < 0 || t > 1 || Math.abs(across) > 3) continue;
    const ends = smooth(0, 3 / len, t) * smooth(0, 3 / len, 1 - t),
      broken = smooth(0.38, 0.6, noise(x / 7 + 3.3, z / 7 - 1.7));
    h -= 0.12 * ends * broken * Math.exp(-across * across);
  }
  return h;
};

interface Painter {
  g: CanvasRenderingContext2D;
  font: string;
  rand: () => number;
}

const line = (
  { g }: Painter,
  [x0, z0]: readonly [number, number],
  [x1, z1]: readonly [number, number],
  w: number,
  c: string,
  dash: number[] = [],
) => {
  g.strokeStyle = c;
  g.lineWidth = w;
  g.lineCap = 'butt';
  g.setLineDash(dash);
  g.beginPath();
  g.moveTo(x0, z0);
  g.lineTo(x1, z1);
  g.stroke();
  g.setLineDash([]);
};

/**
 * Words sprayed on the ground. The canvas is x-right and z-down: angle 0 is positive when viewed from north to south, π/2 is positive when viewed from west to east, and π is positive when viewed from south to north.
 */
const text = (
  { g, font }: Painter,
  s: string,
  [x, z]: readonly [number, number],
  size: number,
  angle: number,
  c: string,
  maxWidth?: number,
) => {
  g.save();
  g.translate(x, z);
  g.rotate(angle);
  g.scale(size / 100, size / 100);
  g.font = `800 100px ${font}`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = c;
  g.fillText(s, 0, 0, maxWidth === undefined ? undefined : (maxWidth * 100) / size);
  g.restore();
};

/** Diagonal warning area: 45° diagonal line, plus a border. */
const hatch = (p: Painter, x0: number, z0: number, x1: number, z1: number, step: number) => {
  const { g } = p,
    h = z1 - z0;
  g.save();
  g.beginPath();
  g.rect(x0, z0, x1 - x0, h);
  g.clip();
  for (let o = -h; o < x1 - x0; o += step) line(p, [x0 + o, z1], [x0 + o + h, z0], 0.16, YELLOW);
  g.restore();
  g.strokeStyle = YELLOW;
  g.lineWidth = 0.14;
  g.strokeRect(x0, z0, x1 - x0, h);
};

/** In the twill area outside the north gate of the warehouse, 1.4 m further north is the word "KEEP CLEAR"; the markings of the lane in front of the door start from the north of the word. */
const NORTH_HATCH = {
  x0: DOOR_N.x0 - 0.5,
  x1: DOOR_N.x1 + 0.5,
  z0: SHED.z1 + 0.4,
  z1: SHED.z1 + 2.6,
} as const;

/** Lanes along z (north gate lane, in front of the warehouse gate): two white edges, yellow dotted center line. */
const laneAlongZ = (p: Painter, lane: YardLane, z0: number, z1: number) => {
  const x = lane.from[0],
    h = lane.width / 2 - 0.15;
  for (const side of [-h, h]) line(p, [x + side, z0], [x + side, z1], 0.15, WHITE);
  line(p, [x, z0 + 0.8], [x, z1 - 0.8], 0.12, YELLOW, [2.4, 3.6]);
};

/** Lane markings: edge line, dotted center line (broken at the intersection), dotted yield line before entering the main lane, and the words "West Gate Come In". */
const paintLanes = (p: Painter) => {
  const { main, north, spur } = YARD_LANES,
    mz = main.from[1],
    mh = main.width / 2,
    n0 = north.from[0] - north.width / 2,
    n1 = north.from[0] + north.width / 2,
    s0 = spur.from[0] - spur.width / 2,
    s1 = spur.from[0] + spur.width / 2;
  // The north line of the main lane is disconnected where the north gate lane comes in, and the south line is disconnected where it comes in in front of the warehouse door; the center line is disconnected by the union of the two.
  for (const [z, g0, g1] of [
    [mz + mh - 0.15, n0, n1],
    [mz - mh + 0.15, s0, s1],
  ] as const) {
    line(p, [main.from[0] + 0.6, z], [g0, z], 0.15, WHITE);
    line(p, [g1, z], [main.to[0] - 0.6, z], 0.15, WHITE);
  }
  const c0 = Math.min(n0, s0) - 0.5,
    c1 = Math.max(n1, s1) + 0.5;
  // There are words on the ground in Ximen Lane, and the center line starts from behind the words.
  line(p, [main.from[0] + 14, mz], [c0, mz], 0.12, YELLOW, [2.4, 3.6]);
  line(p, [c1, mz], [main.to[0] - 1, mz], 0.12, YELLOW, [2.4, 3.6]);
  laneAlongZ(p, north, mz + mh, north.from[1] - 0.6);
  laneAlongZ(p, spur, NORTH_HATCH.z1 + 1.4, mz - mh);
  line(p, [n0, mz + mh + 0.5], [n1, mz + mh + 0.5], 0.3, WHITE, [0.6, 0.45]);
  line(p, [s0, mz - mh - 0.5], [s1, mz - mh - 0.5], 0.3, WHITE, [0.6, 0.45]);
  text(p, 'BERTH 4', [main.from[0] + 4.4, mz], 1.9, Math.PI / 2, YELLOW, main.width - 1);
  text(p, 'NO PARKING', [main.from[0] + 11, mz], 0.9, Math.PI / 2, WHITE, main.width - 1);
};

/** The stairs occupy a rectangle [x0, z0, x1, z1] on the ground (YARD_STAIRS climbs north, 3 m long, 1 m wide). */
const STAIRS_RECT = [
  YARD_STAIRS[0] - 0.5,
  YARD_STAIRS[1] - 1.5,
  YARD_STAIRS[0] + 0.5,
  YARD_STAIRS[1] + 1.5,
] as const;
const blocked = (x: number, z: number) =>
  onStack(x, z, 0.3) ||
  (x > STAIRS_RECT[0] - 0.6 &&
    x < STAIRS_RECT[2] + 0.6 &&
    z > STAIRS_RECT[1] - 0.6 &&
    z < STAIRS_RECT[3] + 0.6);

/** The candidate position of the box number [x, z, corner of the word]: the north-south box first starts from the south and then the north, and the east-west box starts from the north and then the south. */
const bayLabelSpots = (s: YardStack, [, z0, , z1]: readonly number[]) =>
  Math.abs(Math.sin(s.yaw)) > 0.5
    ? ([
        [s.at[0], z0! - 0.75, Math.PI],
        [s.at[0], z1! + 0.75, 0],
      ] as const)
    : ([
        [s.at[0], z1! + 0.75, 0],
        [s.at[0], z0! - 0.75, Math.PI],
      ] as const);

/**
 * Box location: Draw a white frame on the axis-aligned box location, and spray the number on the empty end or side (if it is occupied by other boxes or stairs, change it; if it is occupied by other boxes or stairs, do not spray it).
 * The direction is correct to the person standing on that side.
 */
const paintBays = (p: Painter) => {
  const count = new Map<string, number>();
  for (const s of YARD_STACKS) {
    const along = Math.abs(Math.sin(s.yaw));
    if (!s.row || (along > 0.01 && along < 0.99)) continue;
    const rect = stackFootprint(s),
      [x0, z0, x1, z1] = rect,
      n = (count.get(s.row) ?? 0) + 1;
    count.set(s.row, n);
    p.g.strokeStyle = WHITE;
    p.g.lineWidth = 0.1;
    p.g.strokeRect(x0 - 0.2, z0 - 0.2, x1 - x0 + 0.4, z1 - z0 + 0.4);
    const spot = bayLabelSpots(s, rect).find(([x, z]) => !blocked(x, z));
    if (spot) {
      text(p, `${s.row}-${String(n).padStart(2, '0')}`, [spot[0], spot[1]], 0.62, spot[2], YELLOW);
    }
  }
};

/** Warning area: outside the north and east doors of the warehouse, in front of the stairs, at the ladder entrance of the pier; the name of the berth at the front of the pier. */
const paintHazards = (p: Painter) => {
  const n = NORTH_HATCH;
  hatch(p, n.x0, n.z0, n.x1, n.z1, 0.7);
  text(p, 'KEEP CLEAR', [(n.x0 + n.x1) / 2, n.z1 + 0.7], 0.6, 0, WHITE, n.x1 - n.x0);
  hatch(p, SHED.x1 + 0.4, DOOR_E.z0 - 0.5, SHED.x1 + 3.4, DOOR_E.z1 + 0.5, 0.75);
  // In front of the foot of the stairs: from the north edge of the main lane to the foot of the stairs, without touching the edge.
  const laneEdge = YARD_LANES.main.from[1] + YARD_LANES.main.width / 2 + 0.1;
  hatch(p, STAIRS_RECT[0] - 0.2, laneEdge, STAIRS_RECT[2] + 0.2, STAIRS_RECT[1] - 0.1, 0.6);
  // Dock ladder entrance: 1.6 m on each side of the ladder, 2 m inward from the crane track inside
  const ladderX0 = QUAY.rails[1] - 2.3;
  hatch(p, ladderX0, QUAY.ladderZ - 1.6, QUAY.rails[1] - 0.3, QUAY.ladderZ + 1.6, 0.65);
  text(p, 'LADDER', [ladderX0 - 0.8, QUAY.ladderZ], 0.7, Math.PI / 2, WHITE);
  // Berth name: Pier front Q1 North, open space between water pits
  text(p, 'BERTH 4', [21.4, 0.8], 2.1, Math.PI / 2, WHITE, 6.4);
};

/**
 * Two tire marks left by a car passing by: divided into small sections of about 1.5 m along a→b, and a random walk laterally (the car will not drive straight),
 * Each section has a slightly different shade; the front and back ends fade out.
 */
const tyreRun = (p: Painter, a: readonly number[], b: readonly number[], alpha: number) => {
  const { g, rand } = p,
    dx = b[0]! - a[0]!,
    dz = b[1]! - a[1]!,
    len = Math.hypot(dx, dz) || 1,
    nx = -dz / len,
    nz = dx / len,
    steps = Math.max(2, Math.round(len / 1.5)),
    drift: number[] = [0];
  for (let i = 1; i <= steps; i += 1) drift.push(drift[i - 1]! * 0.85 + (rand() - 0.5) * 0.18);
  g.lineCap = 'round';
  g.lineWidth = 0.3;
  for (const side of [-WHEEL, WHEEL]) {
    for (let i = 0; i < steps; i += 1) {
      const fade = Math.min(1, (i + 0.5) / 2, (steps - i - 0.5) / 2),
        o0 = side + drift[i]!,
        o1 = side + drift[i + 1]!,
        t0 = i / steps,
        t1 = (i + 1) / steps;
      g.strokeStyle = grime(alpha * fade * (0.75 + rand() * 0.5));
      g.beginPath();
      g.moveTo(a[0]! + dx * t0 + nx * o0, a[1]! + dz * t0 + nz * o0);
      g.lineTo(a[0]! + dx * t1 + nx * o1, a[1]! + dz * t1 + nz * o1);
      g.stroke();
    }
  }
};

/**
 * A car turns from the main lane into the north-south lane: two concentric quarter arcs inside and outside are tangent to the center line of the main lane and the center line of that lane.
 * fromWest means the car is coming from the west, and north means turning north (otherwise, turn south and enter in front of the shed door).
 */
const tyreTurn = (
  p: Painter,
  laneX: number,
  fromWest: boolean,
  north: boolean,
  r: number,
  alpha: number,
) => {
  const { g } = p,
    mz = YARD_LANES.main.from[1],
    cx = laneX + (fromWest ? -r : r),
    cz = mz + (north ? r : -r),
    // The starting point is on the center line of the main lane (due north or south relative to the center of the circle), and the end point is on the center line of that lane (due east or west relative to the center of the circle)
    a0 = north ? -Math.PI / 2 : Math.PI / 2,
    a1 = fromWest ? 0 : Math.PI,
    ccw = (a1 - a0 + 2 * Math.PI) % (2 * Math.PI) > Math.PI;
  g.lineCap = 'round';
  g.lineWidth = 0.3;
  g.strokeStyle = grime(alpha);
  for (const side of [-WHEEL, WHEEL]) {
    g.beginPath();
    g.arc(cx, cz, r + side, a0, a1, ccw);
    g.stroke();
  }
};

/** Tire prints: Each lane is assigned several vehicles according to its length, and several turning arcs at intersections. */
const paintTyres = (p: Painter) => {
  const { rand } = p;
  for (const lane of Object.values(YARD_LANES)) {
    const dx = lane.to[0] - lane.from[0],
      dz = lane.to[1] - lane.from[1],
      len = Math.hypot(dx, dz),
      nx = -dz / len,
      nz = dx / len;
    for (let i = 0, runs = Math.round(len / 2.2); i < runs; i += 1) {
      const t0 = rand() * 0.8,
        t1 = Math.min(1, t0 + 0.15 + rand() * 0.5),
        off = (rand() - 0.5) * Math.max(0, lane.width - 2 * WHEEL - 0.4);
      tyreRun(
        p,
        [lane.from[0] + dx * t0 + nx * off, lane.from[1] + dz * t0 + nz * off],
        [lane.from[0] + dx * t1 + nx * off, lane.from[1] + dz * t1 + nz * off],
        0.1 + rand() * 0.16,
      );
    }
  }
  for (let i = 0; i < 8; i += 1) {
    const north = i % 2 === 0,
      lane = north ? YARD_LANES.north : YARD_LANES.spur;
    tyreTurn(p, lane.from[0], rand() < 0.5, north, 3.4 + rand() * 1.4, 0.08 + rand() * 0.12);
  }
};

/** Oil stains and scratches: stains on forklifts, where generators are parked, and under refrigeration units, and scattered scratches in driveways. */
const paintGrime = (p: Painter) => {
  const { g, rand } = p,
    stain = (x: number, z: number, r: number, a: number) => {
      const grad = g.createRadialGradient(x, z, 0, x, z, r);
      grad.addColorStop(0, grime(a));
      grad.addColorStop(0.6, grime(a * 0.5));
      grad.addColorStop(1, grime(0));
      g.fillStyle = grad;
      g.beginPath();
      g.ellipse(x, z, r, r * (0.6 + rand() * 0.4), rand() * Math.PI, 0, Math.PI * 2);
      g.fill();
    };
  for (const s of YARD_STACKS) {
    if (!s.items.some(([, , o]) => o?.['reefer'])) continue;
    // The refrigeration unit is hung at the end of the box part −x and extends 0.25 m (the stack of world/stage.ts)
    const d = stackLen(s) / 2 + 0.25;
    stain(s.at[0] - d * Math.cos(s.yaw), s.at[1] + d * Math.sin(s.yaw), 0.9, 0.32);
  }
  for (const [name, x, z] of YARD_PROPS) {
    if (name !== 'forklift' && name !== 'generator') continue;
    stain(x + (rand() - 0.5), z + (rand() - 0.5), 1 + rand() * 0.8, 0.28 + rand() * 0.14);
  }
  g.lineCap = 'round';
  const lanes = Object.values(YARD_LANES);
  for (let i = 0; i < 45; i += 1) {
    const lane = lanes[Math.floor(rand() * lanes.length)]!,
      t = rand(),
      off = (rand() - 0.5) * lane.width,
      dx = lane.to[0] - lane.from[0],
      dz = lane.to[1] - lane.from[1],
      len = Math.hypot(dx, dz),
      x = lane.from[0] + dx * t - (dz / len) * off,
      z = lane.from[1] + dz * t + (dx / len) * off,
      a = rand() * Math.PI,
      l = 0.4 + rand() * 1.6;
    g.strokeStyle = grime(0.07 + rand() * 0.18);
    g.lineWidth = 0.06 + rand() * 0.12;
    g.beginPath();
    g.moveTo(x, z);
    g.lineTo(x + Math.cos(a) * l, z + Math.sin(a) * l);
    g.stroke();
  }
};

/**
 * Draw yard markings, box positions, warning areas, tire marks and oil stains on the marking map. g has been changed to world coordinates (x to the right, z to the downward),
 * The blending mode is 'lighter' (channels are additive). The random number starts from the same seed every time, and the texture is the same every game.
 */
export const paintYard = (g: CanvasRenderingContext2D, font: string) => {
  const p: Painter = { g, font, rand: createRng(4417) };
  paintLanes(p);
  paintBays(p);
  paintHazards(p);
  paintTyres(p);
  paintGrime(p);
};

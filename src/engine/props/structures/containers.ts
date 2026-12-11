/**
 * Dry cargo containers: 20ft, 40ft, 40ft high boxes.
 *
 * Dimensions and components are according to the standard: appearance ISO 668 (length 6.058 / 12.192 m, width 2.438 m, height 2.591 / 2.896 m, here we take the physics dimension table
 * value), corner parts ISO 1161 (178 × 162 × 118 mm), box number ISO 6346 (three-letter box owner code + U, six-digit serial number, one-digit check code,
 * The check code is calculated according to the standard), the size type code is 22G1 / 42G1 / 45G1, and the center distance of the fork grooves on the side beams of the 20-foot box bottom is 2050 mm.
 *
 * Interface (levels are arranged according to these, see stack in world/stage.ts):
 * - The long edge x, the door is at the +x end, and −x is the front wall (the refrigeration unit is hung at this end).
 * - opts: seed (variant and box number), color (8 paint colors in the physics palette), wear (0..1, rounded to 0.25),
 * doors (0..1, how much the door is opened). userData.color / userData.doors Note the actual values used.
 * - When the door is open (doors > 0.02), the box can enter: the front wall, both sides of the wall, the roof, the floor, the door frame column, the door lintel and the open door have collisions. The thickness of the wall is calculated according to the inside of the board;
 * When closed, the whole box comes in one piece.
 */
import { BufferAttribute, BufferGeometry } from '../../three/binds';
import type { Mesh } from '../../three/binds';
import type { GameContext } from '../../context';
import { registerPropPhysics } from '../../physics';
import { matsOf, propSpec, type PropOpts } from '../runtime';
import {
  PropBuilder,
  bevelBox,
  box,
  cached,
  collider,
  cyl,
  pose,
  type Collider,
  type Fold,
  type RGB,
} from '../kit';

const WHITE: RGB = [1, 1, 1];
const COLORS = ['teal', 'grey', 'orange', 'white', 'blue', 'yellow', 'green', 'red'] as const;
const LIGHT = new Set(['white', 'yellow']);
/** ISO 1161 corner piece: flange length 178, flange width 162, height 118 mm. */
const CAST: [number, number, number] = [0.178, 0.118, 0.162];
/** The bottom side beams are high, the top side beams are high (to the top of the box), and the wall panels are from the top of the bottom beam to the bottom of the top beam. */
const SILL = 0.16;
/** The top of the side beams at the bottom of the box (the bottom edge of the refrigeration unit is flush with it, see stack in world/stage.ts). */
export const CONTAINER_SILL = SILL;
const HEAD = 0.1;
const KINDS = {
  container20: { type: '22G1', inside: [5.898, 2.352, 2.393] },
  container40: { type: '42G1', inside: [12.032, 2.352, 2.393] },
  container40hc: { type: '45G1', inside: [12.032, 2.352, 2.698] },
} as const;
type Kind = keyof typeof KINDS;

/**
 * The cross-section of a trapezoidal corrugated corrugated sheet: periodic pitch, the outer plane is at 0, the inner plane is at −depth, and the two hypotenuses each occupy (pitch − outer plane − inner plane) / 2.
 * The side walls are made of common 1.6 mm weathering steel side panels: period 278 mm, depth 36 mm.
 */
export interface Wave {
  pitch: number;
  depth: number;
  outer: number;
  inner: number;
}
export const SIDE: Wave = { pitch: 0.278, depth: 0.036, outer: 0.07, inner: 0.074 };
const ROOF: Wave = { pitch: 0.23, depth: 0.018, outer: 0.1, inner: 0.08 };
const FRONT: Wave = { pitch: 0.33, depth: 0.045, outer: 0.09, inner: 0.1 };

/** z of the section at position s on the plate (the plate starts at a, initially as the inside plane). */
const waveZ = (w: Wave, a: number) => (s: number) => {
  const slope = (w.pitch - w.outer - w.inner) / 2,
    t = (((s - a) % w.pitch) + w.pitch) % w.pitch;
  if (t < w.inner) {
    return -w.depth;
  }
  if (t < w.inner + slope) {
    return -w.depth + ((t - w.inner) / slope) * w.depth;
  }
  if (t < w.inner + slope + w.outer) {
    return 0;
  }
  return -((t - w.inner - slope - w.outer) / slope) * w.depth;
};

/** Vertices of the cross section (phase from a0) in [lo, hi]: four per period, two ends added. */
const waveBreaks = (w: Wave, a0: number, lo: number, hi: number): number[] => {
  const slope = (w.pitch - w.outer - w.inner) / 2,
    marks = [0, w.inner, w.inner + slope, w.inner + slope + w.outer],
    out = [lo];
  for (let base = a0 + Math.floor((lo - a0) / w.pitch) * w.pitch; base < hi; base += w.pitch) {
    for (const m of marks) {
      const s = base + m;
      if (s > lo + 1e-4 && s < hi - 1e-4) {
        out.push(s);
      }
    }
  }
  out.push(hi);
  return out;
};

/** The decal affixed to the board at s0 follows the corrugation (the x of the decal is in the same direction as the x of the board). */
const onWave = (w: Wave, a0: number, s0: number): Fold => {
  const z = waveZ(w, a0);
  return {
    z: (dx) => z(s0 + dx),
    breaks: (lo, hi) => waveBreaks(w, a0, s0 + lo, s0 + hi).map((s) => s - s0),
  };
};

/**
 * A piece of corrugated board (local coordinates of the board: x along the board, y upward, z outward): the cross section is along x, divided into rows (more rows, the old up and down gradient will be smooth).
 * When back is true, the side facing inward (−z) makes it thicker (the visible inner wall of the box).
 * phase is the starting point of the section (the default is a): when a wall is cut into several pieces, they all have the same phase, and the ripples between the blocks can be connected.
 */
export const sheet = (
  w: Wave,
  a: number,
  b: number,
  rows: number[],
  back = false,
  thick = 0.002,
  phase = a,
) => {
  const xs = waveBreaks(w, phase, a, b),
    z = waveZ(w, phase),
    pos: number[] = [],
    uv: number[] = [];
  const put = (x: number, y: number) => {
    pos.push(x, y, z(x) - (back ? thick : 0));
    uv.push(x, y);
  };
  for (let i = 0; i < xs.length - 1; i += 1) {
    const x0 = xs[i]!,
      x1 = xs[i + 1]!;
    for (let j = 0; j < rows.length - 1; j += 1) {
      const y0 = rows[j]!,
        y1 = rows[j + 1]!;
      const quad: [number, number][] = back
        ? [
            [x0, y0],
            [x1, y1],
            [x1, y0],
            [x0, y0],
            [x0, y1],
            [x1, y1],
          ]
        : [
            [x0, y0],
            [x1, y0],
            [x1, y1],
            [x0, y0],
            [x1, y1],
            [x0, y1],
          ];
      for (const [x, y] of quad) {
        put(x, y);
      }
    }
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2));
  geo.computeVertexNormals();
  return geo;
};

/** ISO 6346 check code: letters start from A=10, skip multiples of 11, multiply the i-th digit by 2^i, and modulo 11 and then modulo 10. */
export const checkDigit = (code: string): number => {
  const letter = (c: string) => {
    let v = 10;
    for (let k = 65; k < c.charCodeAt(0); k += 1) {
      v += 1;
      if (v % 11 === 0) {
        v += 1;
      }
    }
    return v;
  };
  let sum = 0;
  for (let i = 0; i < 10; i += 1) {
    const c = code[i]!,
      v = c >= 'A' && c <= 'Z' ? letter(c) : Number(c);
    sum += v * 2 ** i;
  }
  return (sum % 11) % 10;
};

/** Fictitious container owner code (the fourth letter U indicates the freight container). */
const OWNERS = ['CRDU', 'PNRU', 'HLXU', 'KSTU', 'MRVU', 'ATBU', 'GWYU', 'DLNU'];

const fmt = (n: number) => n.toLocaleString('en-US');

/**
 * Box door (the hinge is on the door frame column on the side): The door panel is built in the coordinates of "with the hinge axis as the origin, when it is closed", and then rotates open (radian) around the hinge axis to swing out.
 * The outward facing surface of the door panel is at x = 0 (the hinge axis is on this surface), and the door edge −side·z extends to the middle seam; the door with true seal has a sealing strip on the free edge.
 * The hardware on the outside of the door should protrude 75 mm at most, the hinge axis should be placed 85 mm inward from the box end, and the hardware should not exceed the length of the box.
 */
const door = (
  b: PropBuilder,
  hinge: [number, number],
  side: number,
  open: number,
  dw: number,
  y0: number,
  y1: number,
  paint: string,
  wearP: object,
  seal: boolean,
): ((
  u: number,
  y: number,
  n: number,
) => { p: [number, number, number]; r: [number, number, number] }) => {
  const yaw = -side * open,
    c = Math.cos(yaw),
    s = Math.sin(yaw),
    put = (geo: BufferGeometry) =>
      pose(pose(geo, { r: [0, yaw, 0] }), { p: [hinge[0], 0, hinge[1]] }),
    // A point on the door: u is measured from the hinge to the middle seam, n is measured outward.
    at = (u: number, y: number, n: number) => {
      const lx = n,
        lz = -side * u;
      return {
        p: [hinge[0] + lx * c + lz * s, y, hinge[1] - lx * s + lz * c] as [number, number, number],
        r: [0, Math.PI / 2 + yaw, 0] as [number, number, number],
      };
    },
    h = y1 - y0,
    ym = (y0 + y1) / 2;
  b.add(
    paint,
    put(pose(bevelBox(0.04, h, dw, 0.006), { p: [-0.02, ym, -side * (dw / 2)] })),
    WHITE,
    wearP,
  );
  // Four transverse reinforcement grooves on the door panel (pressed box-shaped grooves, protruding 18 mm)
  for (let k = 0; k < 4; k += 1) {
    const y = y0 + h * (0.17 + k * 0.22);
    b.add(
      paint,
      put(pose(bevelBox(0.018, 0.1, dw - 0.12, 0.006), { p: [0.009, y, -side * (dw / 2)] })),
      [0.94, 0.94, 0.94],
      wearP,
    );
  }
  if (seal) {
    b.add(
      'rubber',
      put(pose(box(0.03, h - 0.04, 0.01, 1), { p: [-0.02, ym, -side * (dw + 0.005)] })),
      [0.5, 0.5, 0.52],
      { ground: 0 },
    );
  }
  // Four hinges: the barrel placed on the hinge shaft, and the hinge plate pressed against the door panel
  for (const y of HINGES(y0, y1)) {
    b.add('steel_dark', put(pose(cyl(0.02, 0.02, 0.12, 8, false, 1), { p: [0, y, 0] })), WHITE, {
      ground: 0,
      streaks: 0.4,
    });
    b.add(
      paint,
      put(pose(box(0.008, 0.07, 0.16, 1), { p: [0.004, y, -side * 0.08] })),
      WHITE,
      wearP,
    );
  }
  // Two lock rods: lock seats inserted up and down into the door frame; guide seats at the bottom of the door, the second reinforced groove and the top of the door;
  // The handles are laid flat toward the free edge of the door, and the ends are buckled into the handle seats.
  for (const u of [dw * 0.3, dw * 0.71]) {
    const z = -side * u;
    b.add(
      'steel_galv',
      put(pose(cyl(0.016, 0.016, h + 0.06, 8, false, 1), { p: [0.04, ym, z] })),
      [0.72, 0.72, 0.72],
      { ground: 0.1, streaks: 0.5 },
    );
    for (const y of [y0 + 0.1, y0 + h * 0.39, y1 - 0.03]) {
      b.add('steel_galv', put(pose(box(0.035, 0.06, 0.06, 1), { p: [0.03, y, z] })), WHITE, {
        ground: 0,
      });
    }
    const hy = y0 + 0.92;
    b.add(
      'steel_galv',
      put(pose(box(0.024, 0.028, 0.27, 1), { p: [0.064, hy, -side * (u + 0.135)] })),
      WHITE,
      { ground: 0 },
    );
    b.add(
      paint,
      put(pose(box(0.04, 0.1, 0.06, 1), { p: [0.032, hy, -side * (u + 0.28)] })),
      [0.9, 0.9, 0.9],
      wearP,
    );
  }
  return at;
};

/** Height of four hinges per door. */
const HINGES = (y0: number, y1: number) => [
  y0 + 0.22,
  y0 + (y1 - y0) * 0.37,
  y0 + (y1 - y0) * 0.63,
  y1 - 0.22,
];

const buildContainer = (
  ctx: GameContext,
  kind: Kind,
  variant: number,
  color: string,
  doors: number,
  wear: number,
) => {
  const spec = propSpec(kind),
    L = spec[0],
    H = spec[1],
    W = spec[2],
    info = KINDS[kind],
    b = new PropBuilder(ctx, variant * 211 + L * 10 + H),
    paint = `paint_${color}`,
    ink = LIGHT.has(color) ? 'black' : 'white',
    wearP = {
      ground: 0.25 + 0.25 * wear,
      groundH: 0.6,
      streaks: 0.15 + 0.55 * wear,
      blotch: 0.1 + 0.45 * wear,
      blotchColor: [0.46, 0.27, 0.16] as RGB,
    },
    frameP = { ...wearP, blotch: wearP.blotch + 0.15, streaks: wearP.streaks * 0.6 },
    open = doors > 0.02,
    floorY = SILL + 0.03,
    zOut = W / 2 - 0.009,
    // Door end: The outside of the door frame pillar, door lintel, and threshold are at the rear; the hinge axis (outside of the door panel) is 85 mm inward from the box end.
    rear = L / 2 - 0.125,
    hx = L / 2 - 0.085,
    x0 = -L / 2 + 0.05,
    x1 = L / 2 - 0.21,
    // Side siding from front corner post to door frame post
    wallA = -L / 2 + 0.15,
    wallB = rear - 0.11,
    rows = [SILL, 0.5, H - HEAD - 0.6, H - HEAD],
    cols: Collider[] = [];
  // Corner pieces: eight, one oblong hole on the outer side and end surface, and one hole on the top
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      for (const y of [CAST[1] / 2, H - CAST[1] / 2]) {
        const cx = sx * (L / 2 - CAST[0] / 2),
          cz = sz * (W / 2 - CAST[2] / 2);
        b.add(
          paint,
          pose(bevelBox(CAST[0], CAST[1], CAST[2], 0.008), { p: [cx, y, cz] }),
          [0.85, 0.85, 0.85],
          frameP,
        );
        b.add(
          'polymer_black',
          pose(box(0.1, 0.05, 0.004, 1), { p: [cx, y, sz * (W / 2 + 0.001)] }),
          WHITE,
          { ground: 0 },
        );
        b.add(
          'polymer_black',
          pose(box(0.004, 0.05, 0.065, 1), { p: [sx * (L / 2 + 0.001), y, cz] }),
          WHITE,
          { ground: 0 },
        );
        if (y > H / 2) {
          b.add(
            'polymer_black',
            pose(box(0.11, 0.004, 0.065, 1), { p: [cx, H + 0.001, cz] }),
            WHITE,
            { ground: 0 },
          );
        }
      }
    }
  }
  // Corner columns: two cold-formed square columns at the front end; the two door frame columns at the door end are retracted behind the door panel, and the hinge seats are welded on the outside of them.
  for (const sz of [-1, 1]) {
    const postH = H - 2 * CAST[1],
      z = sz * (W / 2 - 0.075);
    b.add(
      paint,
      pose(bevelBox(0.15, postH, 0.15, 0.01), { p: [-L / 2 + 0.075, H / 2, z] }),
      [0.92, 0.92, 0.92],
      frameP,
    );
    b.add(
      paint,
      pose(bevelBox(0.13, postH, 0.15, 0.01), { p: [rear - 0.065, H / 2, z] }),
      [0.92, 0.92, 0.92],
      frameP,
    );
  }
  // Bottom side beam, top side beam
  for (const sz of [-1, 1]) {
    b.add(
      paint,
      pose(bevelBox(L - 0.3, SILL, 0.055, 0.008), { p: [0, SILL / 2, sz * (W / 2 - 0.0325)] }),
      [0.88, 0.88, 0.88],
      frameP,
    );
    b.add(
      paint,
      pose(bevelBox(L - 0.3, HEAD, 0.09, 0.008), {
        p: [0, H - HEAD / 2, sz * (W / 2 - 0.05)],
      }),
      [0.92, 0.92, 0.92],
      frameP,
    );
  }
  // Front end: bottom beam, top beam; door end: threshold and lintel
  // Insert both ends of the end beam into the corner posts (no gaps left)
  const inW = W - 0.28,
    // The top end beams and door lintels are as wide as the inside of the top side beams, leaving no openings at the four top corners.
    topW = W - 0.19;
  b.add(
    paint,
    pose(bevelBox(0.075, SILL, inW, 0.008), { p: [-L / 2 + 0.0375, SILL / 2, 0] }),
    [0.88, 0.88, 0.88],
    frameP,
  );
  b.add(
    paint,
    pose(bevelBox(0.08, HEAD, topW, 0.008), { p: [-L / 2 + 0.04, H - HEAD / 2, 0] }),
    [0.92, 0.92, 0.92],
    frameP,
  );
  b.add(
    paint,
    pose(bevelBox(0.14, SILL + 0.01, inW, 0.008), { p: [rear - 0.07, (SILL + 0.01) / 2, 0] }),
    [0.88, 0.88, 0.88],
    frameP,
  );
  b.add(
    paint,
    pose(bevelBox(0.14, 0.16, topW, 0.008), { p: [rear - 0.07, H - 0.08, 0] }),
    [0.92, 0.92, 0.92],
    frameP,
  );
  // Side walls: one corrugated board on each side (the −z side is +z and the side is turned half a turn, so its range on the board is reversed)
  const span = (s: number): [number, number] => (s > 0 ? [wallA, wallB] : [-wallB, -wallA]);
  for (const s of [1, -1]) {
    const yaw = s > 0 ? 0 : Math.PI;
    b.add(
      paint,
      pose(sheet(SIDE, ...span(s), rows), { p: [0, 0, s * zOut], r: [0, yaw, 0] }),
      WHITE,
      wearP,
    );
  }
  // Top board: corrugated across the width of the box, 1 cm lower than the top and side beams
  b.add(
    paint,
    pose(sheet(ROOF, x0, x1, [-(W / 2 - 0.075), 0, W / 2 - 0.075]), {
      p: [0, H - 0.012, 0],
      r: [-Math.PI / 2, 0, 0],
    }),
    [0.95, 0.95, 0.95],
    { ...wearP, ground: 0, streaks: 0 },
  );
  // Front wall: vertical corrugated
  b.add(
    paint,
    pose(sheet(FRONT, -(W / 2 - 0.15), W / 2 - 0.15, rows), {
      p: [-L / 2 + 0.02, 0, 0],
      r: [0, -Math.PI / 2, 0],
    }),
    WHITE,
    wearP,
  );
  // Fork slots for 20-foot boxes: two openings in the bottom side beams (minimum openings per ISO 1496 355 × 115 mm), centered 2050 mm apart;
  // There is a dark groove in the opening, and a vertical groove board on each side.
  if (kind === 'container20') {
    for (const sz of [-1, 1]) {
      for (const x of [-1.025, 1.025]) {
        b.add(
          'polymer_black',
          pose(box(0.355, 0.115, 0.004, 1), { p: [x, 0.0675, sz * (W / 2 - 0.002)] }),
          WHITE,
          { ground: 0 },
        );
        for (const dx of [-0.1835, 0.1835]) {
          b.add(
            paint,
            pose(box(0.012, 0.13, 0.006, 1), { p: [x + dx, 0.07, sz * (W / 2 - 0.003)] }),
            [0.85, 0.85, 0.85],
            frameP,
          );
        }
      }
    }
  }
  // High box: yellow and black height warning strips on the four top corners
  if (kind === 'container40hc') {
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.add(
          'hazard_stripes',
          pose(box(0.5, 0.06, 0.004, 1), {
            p: [sx * (L / 2 - CAST[0] - 0.27), H - HEAD / 2, sz * (W / 2 - 0.002)],
          }),
          WHITE,
          { ground: 0, streaks: 0.3 },
        );
      }
    }
  }
  // box door
  // The two doors are each wide to the middle seam (leave 1 cm in the middle), and the hinge axis is 45 mm outside the door frame column.
  const hingeZ = W / 2 - 0.1,
    dw = hingeZ - 0.005,
    dy0 = SILL + 0.01,
    dy1 = H - 0.16,
    right = door(b, [hx, -hingeZ], -1, doors * 2.1, dw, dy0, dy1, paint, wearP, true),
    left = door(b, [hx, hingeZ], 1, doors * doors * 1.95, dw, dy0, dy1, paint, wearP, false),
    // The lock seat on the door frame: extends from the outside of the door lintel and threshold to the lock rod (the position when the door is closed)
    keep = (side: number, u: number, y: number) => {
      b.add(
        'steel_galv',
        pose(box(hx + 0.06 - rear, 0.06, 0.06, 1), {
          p: [(rear + hx + 0.06) / 2, y, side * (hingeZ - u)],
        }),
        WHITE,
        { ground: 0 },
      );
    };
  for (const side of [-1, 1]) {
    for (const u of [dw * 0.3, dw * 0.71]) {
      keep(side, u, dy0 - 0.03);
      keep(side, u, dy1 + 0.035);
    }
    // The hinge seat on the door frame column: extends from the column surface to the hinge axis
    for (const y of HINGES(dy0, dy1)) {
      b.add(
        paint,
        pose(box(hx - rear + 0.01, 0.08, 0.05, 1), {
          p: [(rear + hx) / 2, y, side * (hingeZ + 0.02)],
        }),
        [0.9, 0.9, 0.9],
        frameP,
      );
    }
  }
  // Box number, type code, load mark, CSC plate
  const owner = OWNERS[variant % OWNERS.length]!,
    serial = String(100000 + ((variant * 48271 + L * 1000) % 899999)).padStart(6, '0'),
    id = `${owner} ${serial} ${checkDigit(owner + serial)}`,
    tare = Math.round(
      (kind === 'container20' ? 2180 : kind === 'container40' ? 3700 : 3880) + (variant % 4) * 30,
    ),
    gross = kind === 'container20' ? 30480 : 32500,
    cube = info.inside[0] * info.inside[1] * info.inside[2],
    text = { color: ink, distress: 0.25 + 0.4 * wear };
  // The words on the door are all between the top reinforced groove and the guide seat on the top of the door, close to the door panel (the lock rod passes vertically in front of the words, just like the real box)
  b.label(id, 0.13, right(dw * 0.5, dy1 - 0.14, 0.004), text);
  b.label(info.type, 0.09, right(dw * 0.5, dy1 - 0.27, 0.004), text);
  const plate = [
    `MAX GROSS ${fmt(gross)} KG`,
    `TARE ${fmt(tare)} KG`,
    `PAYLOAD ${fmt(gross - tare)} KG`,
    `CUBE ${cube.toFixed(1)} M3`,
  ];
  plate.forEach((line, k) => {
    // Between the second and third reinforcement grooves (0.44–0.56 of the door height)
    b.label(line, 0.05, left(dw * 0.5, dy0 + (dy1 - dy0) * 0.5 + 0.105 - k * 0.07, 0.004), text);
  });
  b.decal('csc_plate', 0.12, left(dw * 0.9, dy0 + 0.6, 0.004));
  // Both sides: the box number is in the upper corner of the door, and the box owner's logo is in the middle; the logo and box number rise and fall with the corrugation.
  const logo = (['logo_a', 'logo_b', 'logo_c', 'logo_d'] as const)[variant % 4]!,
    logoH = Math.min(0.92, H * 0.34);
  for (const s of [1, -1]) {
    const yaw = s > 0 ? 0 : Math.PI,
      // Local x of the plate: +z side equals world x, −z side is world −x
      sAt = (x: number) => s * x,
      // The distance between the decals and the board is staggered: stains are on the innermost side, logos and words are on the outermost side (all are transparent to avoid flipping the front and rear order depending on the viewing angle)
      place = (x: number, y: number, off: number) => ({
        p: [x, y, s * (zOut + off)] as [number, number, number],
        r: [0, yaw, 0] as [number, number, number],
      }),
      along = (x: number) => onWave(SIDE, span(s)[0], sAt(x));
    const idX = L / 2 - 1.2,
      logoX = kind === 'container20' ? -0.3 : -1.2;
    b.label(id, 0.13, place(idX, H - HEAD - 0.3, 0.004), text, along(idX));
    b.label(info.type, 0.1, place(idX, H - HEAD - 0.48, 0.004), text, along(idX));
    b.decal(logo, logoH, place(logoX, H * 0.5, 0.0033), along(logoX));
    // Stains and rust stains run down from the roof beam: there are grids along the length of the box, one per grid, with random positions on the grid
    const n = Math.max(1, Math.round(L * (0.1 + 0.2 * wear))),
      cell = (L - 1.4) / n;
    for (let k = 0; k < n; k += 1) {
      const x = -L / 2 + 0.7 + (k + 0.15 + 0.7 * b.rand()) * cell,
        hgt = 0.35 + b.rand() * 0.85;
      b.decal(
        b.rand() < 0.3 + 0.5 * wear ? 'rust_run' : 'grime_streak',
        hgt,
        place(x, H - HEAD - hgt / 2 - 0.01, 0.0025),
        along(x),
      );
    }
  }
  // Box number on the front wall
  b.label(
    id,
    0.1,
    { p: [-L / 2 + 0.017, H - HEAD - 0.3, 0], r: [0, -Math.PI / 2, 0] },
    text,
    onWave(FRONT, -(W / 2 - 0.15), 0),
  );
  // The door is open: the floor, inner walls, and ceiling of the box
  if (open) {
    b.add(
      'wood_dark',
      pose(box(rear - 0.14 - (-L / 2 + 0.07), 0.028, W - 0.09, 0.6), {
        p: [(rear - 0.14 + (-L / 2 + 0.07)) / 2, floorY - 0.014, 0],
      }),
      [0.8, 0.72, 0.62],
      {
        ground: 0,
        streaks: 0.2,
        blotch: 0.4,
        blotchColor: [0.3, 0.24, 0.18],
      },
    );
    const inner: RGB = [0.4, 0.39, 0.36],
      dim = {
        ground: 0.3,
        groundH: 0.4,
        streaks: 0.1,
        blotch: 0.2,
        blotchColor: [0.4, 0.36, 0.3] as RGB,
      };
    for (const s of [1, -1]) {
      const yaw = s > 0 ? 0 : Math.PI;
      b.add(
        'paint_white',
        pose(sheet(SIDE, ...span(s), [floorY, 1.2, H - HEAD], true), {
          p: [0, 0, s * zOut],
          r: [0, yaw, 0],
        }),
        inner,
        dim,
      );
    }
    b.add(
      'paint_white',
      pose(sheet(ROOF, x0, x1, [-(W / 2 - 0.075), W / 2 - 0.075], true), {
        p: [0, H - 0.012, 0],
        r: [-Math.PI / 2, 0, 0],
      }),
      [0.3, 0.29, 0.27],
      { ground: 0 },
    );
    b.add(
      'paint_white',
      pose(sheet(FRONT, -(W / 2 - 0.15), W / 2 - 0.15, [floorY, H - HEAD], true), {
        p: [-L / 2 + 0.02, 0, 0],
        r: [0, -Math.PI / 2, 0],
      }),
      [0.24, 0.23, 0.21],
      dim,
    );
    // The wall reaches the inside of the board: the side wall zOut is one corrugated depth inward, the same is true for the front wall, the top board reaches the lower edge of the corrugations
    const sideIn = W / 2 - zOut + SIDE.depth + 0.002,
      frontIn = 0.02 + FRONT.depth + 0.002,
      roofIn = 0.012 + ROOF.depth + 0.002;
    cols.push(collider([-L / 2, 0, -W / 2], [-L / 2 + frontIn, H, W / 2], 'metal'));
    for (const s of [-1, 1]) {
      cols.push(
        collider(
          [-L / 2, 0, s > 0 ? W / 2 - sideIn : -W / 2],
          [L / 2, H, s > 0 ? W / 2 : -W / 2 + sideIn],
          'metal',
        ),
        // door frame column
        collider(
          [rear - 0.13, 0, s > 0 ? W / 2 - 0.15 : -W / 2],
          [rear, H, s > 0 ? W / 2 : -W / 2 + 0.15],
          'metal',
        ),
      );
    }
    cols.push(
      collider([-L / 2, H - roofIn, -W / 2], [L / 2, H, W / 2], 'metal'),
      collider([rear - 0.14, dy1, -W / 2], [rear, H, W / 2], 'metal'),
      collider([-L / 2, 0, -W / 2], [L / 2, floorY, W / 2], 'wood'),
    );
    // Open door: Each door is divided into six sections along the door panel, each with a box (the sections are short, and the external box will not be much wider than the door panel when tilted)
    for (const [side, angle] of [
      [-1, doors * 2.1],
      [1, doors * doors * 1.95],
    ] as const) {
      const yaw = -side * angle,
        dirX = Math.sin(yaw) * -side,
        dirZ = Math.cos(yaw) * -side,
        hz = side * hingeZ;
      for (let k = 0; k < 6; k += 1) {
        const a = (dw * k) / 6,
          c = (dw * (k + 1)) / 6,
          xa = hx + dirX * a,
          xc = hx + dirX * c,
          za = hz + dirZ * a,
          zc = hz + dirZ * c;
        cols.push(
          collider(
            [Math.min(xa, xc) - 0.025, dy0, Math.min(za, zc) - 0.025],
            [Math.max(xa, xc) + 0.025, dy1, Math.max(za, zc) + 0.025],
            'metal',
          ),
        );
      }
    }
  } else {
    cols.push(collider([-L / 2, 0, -W / 2], [L / 2, H, W / 2], 'metal'));
  }
  return b.build([L, H, W], cols);
};

/** When neither color nor seed is given, the paint color in the physics size table is used. */
const DEFAULT: Record<Kind, string> = {
  container20: 'red',
  container40: 'blue',
  container40hc: 'green',
};
/**
 * When modeling, first use one of these two paint colors (grey for dark boxes with white letters, yellow for light boxes with black letters), and change it to the desired color when you use it:
 * The geometry is shared according to the depth of the characters, and there is one copy for each one if not according to the color. The inside walls of the box are paint_white and will not be replaced.
 */
const BASE = { dark: 'grey', light: 'yellow' } as const;
const lod1Cache = new Map<Kind, BufferGeometry>();
const containerLod1Box = (kind: Kind): BufferGeometry => {
  let g = lod1Cache.get(kind);
  if (g) return g;
  const [L, H, W] = propSpec(kind);
  g = pose(box(L, H, W, Infinity), { p: [0, H / 2, 0] });
  const pos = g.getAttribute('position');
  if (pos) {
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i += 1) {
      // Keep the bottom slight darkening gradient consistent with high poly (y=0 → 0.86, y=H → 1.0)
      const t = Math.min(1, Math.max(0, pos.getY(i) / H));
      const v = 0.86 + 0.14 * t;
      col[i * 3] = v;
      col[i * 3 + 1] = v;
      col[i * 3 + 2] = v;
    }
    g.setAttribute('color', new BufferAttribute(col, 3));
  }
  lod1Cache.set(kind, g);
  return g;
};

for (const kind of Object.keys(KINDS) as Kind[]) {
  registerPropPhysics(kind, (ctx: GameContext, opts: PropOpts = {}) => {
    const seed = Math.abs(Math.floor(opts.seed ?? 0)),
      variant = seed % 8,
      color = COLORS.includes(opts.color as (typeof COLORS)[number])
        ? (opts.color as string)
        : opts.seed === undefined
          ? DEFAULT[kind]
          : COLORS[
              (seed * 3 + (kind === 'container20' ? 1 : kind === 'container40' ? 4 : 6)) %
                COLORS.length
            ]!,
      doors = Math.round(Math.min(1, Math.max(0, opts.doors ?? 0)) * 20) / 20,
      wear = Math.round(Math.min(1, Math.max(0, opts.wear ?? 0.5)) * 4) / 4,
      dark = !LIGHT.has(color),
      group = cached(`${kind}|${variant}|${doors}|${wear}|${dark ? 'w' : 'k'}`, () =>
        buildContainer(ctx, kind, variant, dark ? BASE.dark : BASE.light, doors, wear),
      ),
      mats = matsOf(ctx),
      from = mats.get(`paint_${dark ? BASE.dark : BASE.light}`, { vertexColors: true }),
      to = mats.get(`paint_${color}`, { vertexColors: true });
    const closed = doors <= 0.02;
    const lodBox = closed ? containerLod1Box(kind) : null;
    group.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      if (from !== to && mesh.material === from) {
        mesh.material = to;
      }
      if (lodBox) {
        if (mesh.material === to) {
          mesh.userData['lod1Geometry'] = lodBox;
        } else {
          mesh.userData['lod1Omit'] = true;
        }
      }
    });
    group.userData['color'] = color;
    group.userData['doors'] = doors;
    return group;
  });
}

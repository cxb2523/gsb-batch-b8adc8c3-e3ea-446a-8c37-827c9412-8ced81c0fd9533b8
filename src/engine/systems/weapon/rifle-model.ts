/**
 * First-person model of the slot-1 assault rifle: a milled-receiver Kalashnikov-pattern rifle (AK-47 / AKM silhouette).
 * Only geometry (grouped by material channel, coloured with vertex colours) and its anchors (RIFLE, MAG); animation,
 * hands, muzzle flash, shells and sights read the anchors.
 *
 * Coordinates: metres, barrel toward -z, +y up, bore axis on y = 0. The helpers work in u = -z (distance forward).
 * Layout along u: butt plate -0.166, receiver 0 … 0.222 (rear trunnion, pistol grip, trigger group, magazine opening,
 * front trunnion), rear sight block 0.219 … 0.268, wooden handguards and gas tube to 0.452, gas block, front sight
 * 0.55 … 0.588, slant muzzle brake to 0.628. Wood (stock, grip, handguards) is the 'poly' channel with a warm tint.
 */
import type { Marking } from './markings';
import {
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Shape,
  Path,
  Vector2,
  Vector3,
} from '../../three/binds';
import {
  merge,
  paint,
  type RGB,
  EDGE_SOFTEN,
  EDGE_SEGMENTS,
  filletOutline,
  creaseNormals,
} from './model-kit';

type P2 = readonly [number, number];

/** Anchors: hands, animation, effects and sights. */
export const RIFLE = {
  name: 'TR-4 Linesman',
  /** Bore exit at the slant brake (centre of the slanted cut). */
  muzzle: [0, 0, -0.62],
  /** Spent cases leave the right-side ejection port. */
  eject: [0.017, 0.004, -0.138],
  /** Iron-sight line: top of the rear notch blade and of the front post. ADS puts this height on the camera axis. */
  sightY: 0.044,
  /** Placeholder window (the rear notch) kept for the optional reflex lens contract; iron sights do not use it. */
  window: [
    [-0.0012, 0.0405],
    [0.0012, 0.0405],
    [0.0012, 0.044],
    [-0.0012, 0.044],
  ],
  /** Magazine group origin: centre of the magazine top (front lug at MAG.lug relative to it). */
  magPos: [0, -0.019, -0.179],
  /** Bolt carrier and charging handle stroke toward +z. */
  boltTravel: 0.085,
  /** Trigger-hand anchor on the pistol grip (trigger blade 0.047 ahead and 0.05 above it). */
  grip: [0, -0.1, -0.035],
  /** Support-hand hold under the lower handguard. */
  foregrip: [-0.017, -0.03, -0.3],
  /** Charging handle knob on the right side of the bolt carrier (moves +z with the rack). */
  handlePos: [0.027, 0.0085, -0.1955],
  /** Right-side safety / selector lever (separate mesh from buildRifleSelector), rotated about +x at `pivot`. */
  selector: {
    pivot: [0.0152, 0.002, -0.012],
    /** rotation.x per mode: safe is the lever up over the carrier slot, auto the middle notch, semi the bottom one. */
    angle: { safe: 0, auto: -0.22, semi: -0.42 },
  },
  /** Rear notch and front post, both on the sight line. */
  rearSight: [0, 0.044, -0.208],
  frontSight: [0, 0.044, -0.567],
} as const;

/**
 * Markings (decals): [label, x, y, u, height, face]. Labels live in markings.ts; positions sit on the model surface,
 * u is forward distance (not z), face 'L' / 'R' toward ∓x, 'T' up.
 */
export const RIFLE_MARKINGS: readonly Marking[] = [
  // Selector positions next to the lever tip (right side): auto (middle), single (bottom).
  ['av', 0.0153, -0.0128, 0.0985, 0.0032, 'R'],
  ['od', 0.0153, -0.0276, 0.0945, 0.0032, 'R'],
  // Left side of the receiver: serial line, arsenal proof, serial repeated on the dust cover.
  ['serial', -0.0153, -0.02, 0.036, 0.0026, 'L'],
  ['proof', -0.0153, -0.0205, 0.064, 0.0046, 'L'],
  ['cover', -0.0156, 0.0128, 0.03, 0.0022, 'L'],
  // Tangent leaf range scale, battle setting at the hinge end.
  ['lp', 0, 0.0327, 0.243, 0.0022, 'T'],
  ['l2', 0, 0.0327, 0.236, 0.002, 'T'],
  ['l4', 0, 0.0327, 0.229, 0.002, 'T'],
  ['l6', 0, 0.0327, 0.222, 0.002, 'T'],
  ['l8', 0, 0.0327, 0.215, 0.002, 'T'],
];

/** Geometry per material channel: ano black receiver steel (receiver, dust cover), gun blued steel (barrel, sights,
 * small parts), poly wood (stock, grip, handguards; warm vertex tint), plain matte (dark cavities), bolt the bolt
 * carrier (own mesh, recoils on fire), mag the magazine, round the top cartridge, handle the charging handle (own
 * mesh, pulled during the rack). */
export type RifleGeometries = Record<
  'ano' | 'gun' | 'poly' | 'plain' | 'bolt' | 'mag' | 'round' | 'handle',
  BufferGeometry
>;

// ---------------------------------------------------------------------------------------------
// Geometry helpers

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

/** Place local geometry with three axes and an origin (the axes must form a right-handed basis so faces keep their winding). */
const place = (
  geo: BufferGeometry,
  ex: Vector3,
  ey: Vector3,
  ez: Vector3,
  origin: Vector3,
): BufferGeometry => geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(origin));

const toShape = (outline: readonly P2[], holes: readonly (readonly P2[])[] = []): Shape => {
  const shape = new Shape(outline.map(([a, b]) => new Vector2(a, b)));
  for (const hole of holes) {
    shape.holes.push(new Path(hole.map(([a, b]) => new Vector2(a, b))));
  }
  return shape;
};

/** Extrude an outline to depth with a small bevel; geometry z in [0, depth]. */
const extrude = (
  outline: readonly P2[],
  depth: number,
  bevel: number,
  holes: readonly (readonly P2[])[] = [],
) => {
  // Parts with holes keep the authored bevel: a wider one grows them outward and can close thin walls over the holes
  const b = Math.min(holes.length ? bevel : bevel * EDGE_SOFTEN, depth / 3);
  const geo = new ExtrudeGeometry(
    toShape(
      filletOutline(outline, 2 * b),
      holes.map((h) => filletOutline(h, 2 * b)),
    ),
    {
      depth: Math.max(1e-5, depth - 2 * b),
      bevelEnabled: b > 0,
      bevelThickness: b,
      bevelSize: b,
      // Keep the bevelled silhouette on the outline; with holes the offset stays 0 so cap and hole rims do not overlap.
      bevelOffset: holes.length ? 0 : -b,
      bevelSegments: EDGE_SEGMENTS,
      curveSegments: 6,
    },
  );
  return creaseNormals(geo.translate(0, 0, b));
};

/** Side outline (u forward, y up) extruded along x from x0 to x1. */
const side = (
  outline: readonly P2[],
  x0: number,
  x1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, x1 - x0, bevel, holes), FWD, Y, X, new Vector3(x0, 0, 0));

/** Cross-section outline (x, y) extruded from u0 to u1. */
const section = (
  outline: readonly P2[],
  u0: number,
  u1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, u1 - u0, bevel, holes), X, Y, Z, new Vector3(0, 0, -u1));

/** Plan outline (x right, u forward) extruded vertically from y0 to y1. */
const plan = (
  outline: readonly P2[],
  y0: number,
  y1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, y1 - y0, bevel, holes), X, FWD, Y, new Vector3(0, y0, 0));

/** Lathe: profile [radius, u] revolved about an axis parallel to the barrel through (x, y). Outer surfaces run with increasing u. */
const lathe = (profile: readonly P2[], x = 0, y = 0, segments = 20) =>
  place(
    new LatheGeometry(
      profile.map(([r, u]) => new Vector2(r, u)),
      segments,
    ),
    X,
    FWD,
    Y,
    new Vector3(x, y, 0),
  );

/** Box centred at (x, y, u): w along x, h along y, d along the barrel. */
const block = (w: number, h: number, d: number, x: number, y: number, u: number, bevel = 0.0006) =>
  section(
    [
      [x - w / 2, y - h / 2],
      [x + w / 2, y - h / 2],
      [x + w / 2, y + h / 2],
      [x - w / 2, y + h / 2],
    ],
    u - d / 2,
    u + d / 2,
    bevel,
  );

/** Short cylinder along x (pin, rivet): centre (x, y, u). */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 8) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** Thin rod along the barrel from u0 to u1 on axis (x, y). */
const rodZ = (r: number, u0: number, u1: number, x: number, y: number, seg = 6) =>
  new CylinderGeometry(r, r, u1 - u0, seg).rotateX(Math.PI / 2).translate(x, y, -(u0 + u1) / 2);

/** Axis-aligned rectangle outline. */
const rect = (a0: number, b0: number, a1: number, b1: number): P2[] => [
  [a0, b0],
  [a1, b0],
  [a1, b1],
  [a0, b1],
];

/** Arc points around (cx, cy) with radii (rx, ry) from angle a0 to a1, n segments. */
const arc = (cx: number, cy: number, rx: number, ry: number, a0: number, a1: number, n: number) => {
  const pts: P2[] = [];
  for (let i = 0; i <= n; i += 1) {
    const a = a0 + ((a1 - a0) * i) / n;
    pts.push([cx + Math.cos(a) * rx, cy + Math.sin(a) * ry]);
  }
  return pts;
};

/** Scale x of every vertex by a factor of its u (taper), then recompute flat normals. */
const taperX = (geo: BufferGeometry, factor: (u: number) => number) => {
  const pos = geo.getAttribute('position')!;
  for (let i = 0; i < pos.count; i += 1) {
    pos.setX(i, pos.getX(i) * factor(-pos.getZ(i)));
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  return geo;
};

// ---------------------------------------------------------------------------------------------
// Model

/** Vertex tones: multiplied with the channel material colour (dark for ano / gun / poly, white for plain). */
const TONE = {
  base: [1, 1, 1],
  edge: [3.2, 3.2, 3.4],
  dim: [0.6, 0.6, 0.62],
  steel: [0.8, 0.8, 0.84],
  bright: [3.6, 3.6, 3.8],
  /** Warm walnut-red on the dark polymer material (linear ≈ 0.21, 0.065, 0.02). */
  wood: [5.2, 1.6, 0.48],
  woodWarm: [5.8, 1.75, 0.5],
  /** Plain (white) material: absolute colours. */
  dark: [0.02, 0.02, 0.022],
  groove: [0.11, 0.035, 0.012],
  brass: [1, 1, 1],
  copper: [1.3, 0.62, 0.38],
} as const satisfies Record<string, RGB>;
const WOOD_GRAIN = 0.2;

/** Receiver half width, wall thickness, bottom and top of the side walls (the dust cover sits on top). */
const RX = 0.0152,
  WALL = 0.0015,
  RB = -0.04,
  RT = 0.0095,
  /** Front of the receiver (front trunnion face). */
  RF = 0.222;
/** Magazine opening in the receiver floor (u range). */
const OPEN_U0 = 0.141,
  OPEN_U1 = 0.214,
  OPEN_HALF = 0.0133;
/** Milled lightening cut above the magazine (both sides). */
const CUT: P2[] = rect(0.15, -0.03, 0.198, -0.013);

/**
 * Receiver: two milled side walls (right one with the ejection port and the charging-handle slot, both with the
 * lightening cut and its recessed floor), floor with the magazine opening, rear and front trunnions, rivets and pins,
 * dark interior so the port and the opening read as cavities.
 */
const receiver = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const left: P2[] = rect(0, RB, RF, RT);
  // Port 0.105 … 0.172 down to y -0.004; slot for the handle stem 0.172 … 0.205 above y 0.003.
  const right: P2[] = [
    [0, RB],
    [RF, RB],
    [RF, RT],
    [0.205, RT],
    [0.205, 0.003],
    [0.172, 0.003],
    [0.172, -0.004],
    [0.105, -0.004],
    [0.105, RT],
    [0, RT],
  ];
  ano.push(paint(side(left, -RX, -RX + WALL, 0.0005, [CUT]), TONE.base));
  ano.push(paint(side(right, RX - WALL, RX, 0.0005, [CUT]), TONE.base));
  // Recessed floor of the lightening cuts (inner half of each wall).
  const floor = rect(0.149, -0.031, 0.199, -0.012);
  ano.push(paint(side(floor, -RX + WALL * 0.5, -RX + WALL, 0), TONE.dim));
  ano.push(paint(side(floor, RX - WALL, RX - WALL * 0.5, 0), TONE.dim));
  // Floor with the magazine opening.
  ano.push(
    paint(
      plan(rect(-RX, 0.004, RX, RF), RB, RB + 0.0016, 0.0004, [
        rect(-OPEN_HALF, OPEN_U0, OPEN_HALF, OPEN_U1),
      ]),
      TONE.base,
    ),
  );
  // Rear trunnion, front trunnion above the opening, front face below it.
  ano.push(paint(block(2 * RX, RT - RB, 0.012, 0, (RT + RB) / 2, 0.006, 0.0008), TONE.base));
  ano.push(
    paint(block(2 * RX - 0.0004, RT + 0.012, 0.022, 0, (RT - 0.012) / 2, 0.211, 0.0004), TONE.base),
  );
  ano.push(paint(block(2 * RX, 0.028, 0.003, 0, RB + 0.014, RF - 0.0015, 0.0004), TONE.base));
  // Bright wear on the long edges.
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0005, 0.002, RF - 0.002, sx * (RX - 0.0002), RB + 0.0004), TONE.edge));
  }
  // Dark interior: left wall liner, roof above the magazine opening, liner below the port.
  plain.push(
    paint(
      block(0.0004, RT - RB - 0.003, 0.2, -(RX - WALL - 0.0003), (RT + RB) / 2, 0.11, 0),
      TONE.dark,
    ),
  );
  plain.push(
    paint(
      block(2 * OPEN_HALF + 0.001, 0.001, OPEN_U1 - OPEN_U0 + 0.002, 0, -0.0115, 0.1775, 0),
      TONE.dark,
    ),
  );
  plain.push(paint(block(0.0004, 0.026, 0.07, RX - WALL - 0.0003, -0.019, 0.1385, 0), TONE.dark));
  // Rivets at both trunnions, trigger and hammer pins, the selector axle end on the left.
  for (const sx of [-1, 1]) {
    const x = sx * (RX + 0.0003);
    for (const [u, y] of [
      [0.006, -0.01],
      [0.006, -0.029],
      [0.205, -0.005],
      [0.216, -0.005],
      [0.205, -0.034],
      [0.216, -0.034],
    ] as const) {
      gun.push(paint(pin(0.0018, 0.0008, x, y, u, 6), TONE.steel));
    }
    gun.push(paint(pin(0.0024, 0.0008, x, -0.029, 0.096, 8), TONE.bright));
    gun.push(paint(pin(0.0024, 0.0008, x, -0.031, 0.074, 8), TONE.bright));
  }
  gun.push(paint(pin(0.003, 0.0009, -(RX + 0.0004), 0.002, 0.012, 10), TONE.steel));
};

/** Dust cover: rounded sheet-steel lid from the rear trunnion to the rear sight, recoil-spring guide button at the back. */
const dustCover = (ano: BufferGeometry[], gun: BufferGeometry[]) => {
  const w = RX + 0.0003;
  const profile: P2[] = [[-w, RT], [w, RT], ...arc(0, 0.0165, w, 0.0095, 0, Math.PI, 12)];
  ano.push(paint(section(profile, 0.004, 0.207, 0.0008), TONE.base));
  // Rear lip: the cover bends down at its rear edge.
  ano.push(paint(block(2 * w - 0.001, 0.004, 0.003, 0, RT + 0.002, 0.0055, 0.0005), TONE.base));
  gun.push(paint(block(0.007, 0.005, 0.006, 0, 0.0175, 0.002, 0.0012), TONE.bright));
  for (const sx of [-1, 1]) {
    ano.push(paint(rodZ(0.0005, 0.006, 0.205, sx * w, RT + 0.0004), TONE.edge));
  }
};

/** Rear sight: block on the barrel, tangent leaf over the dust cover with its notch blade and range slider, handguard latch. */
const rearSight = (gun: BufferGeometry[]) => {
  const sy = RIFLE.sightY;
  gun.push(
    paint(
      side(
        [
          [0.219, -0.006],
          [0.268, -0.006],
          [0.268, 0.02],
          [0.262, 0.027],
          [0.236, 0.029],
          [0.224, 0.0285],
          [0.219, 0.024],
        ],
        -0.0115,
        0.0115,
        0.0008,
      ),
      TONE.base,
    ),
  );
  gun.push(
    paint(
      lathe(
        [
          [0.0094, 0.219],
          [0.0118, 0.221],
          [0.0118, 0.266],
          [0.0094, 0.268],
        ],
        0,
        0,
        16,
      ),
      TONE.base,
    ),
  );
  // Tangent leaf and the wide notch plate at its rear end (shoulders = sight line, U notch for the post).
  gun.push(paint(section(rect(-0.0062, 0.0295, 0.0062, 0.0325), 0.209, 0.258, 0.0003), TONE.steel));
  gun.push(
    paint(
      section(
        [
          [-0.0095, 0.0295],
          [0.0095, 0.0295],
          [0.0095, sy - 0.003],
          [0.0078, sy],
          [0.0016, sy],
          [0.0016, sy - 0.0045],
          [-0.0016, sy - 0.0045],
          [-0.0016, sy],
          [-0.0078, sy],
          [-0.0095, sy - 0.003],
        ],
        0.205,
        0.2105,
        0.0002,
      ),
      TONE.steel,
    ),
  );
  // Range slider with its two catch buttons.
  gun.push(paint(block(0.0145, 0.0055, 0.006, 0, 0.0328, 0.25, 0.0008), TONE.base));
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0012, 0.002, sx * 0.008, 0.0328, 0.25, 8), TONE.bright));
  }
  // Leaf spring housing behind the hinge and the handguard latch lever on the right.
  gun.push(paint(block(0.009, 0.004, 0.01, 0, 0.0305, 0.262, 0.0008), TONE.base));
  gun.push(paint(block(0.002, 0.0045, 0.016, 0.0125, 0.012, 0.262, 0.0005), TONE.steel));
  gun.push(paint(pin(0.0026, 0.002, 0.0135, 0.012, 0.271, 10), TONE.steel));
};

/** Barrel, gas tube, gas block with its piston housing, cleaning rod, front sight with post and ears, slant brake. */
const barrelGroup = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const sy = RIFLE.sightY;
  gun.push(
    paint(
      lathe(
        [
          [0, 0.218],
          [0.0092, 0.218],
          [0.0092, 0.272],
          [0.0082, 0.276],
          [0.0082, 0.452],
          [0.0078, 0.46],
          [0.0078, 0.592],
          [0, 0.592],
        ],
        0,
        0,
        16,
      ),
      TONE.base,
    ),
  );
  // Gas tube above the barrel, its front ring and vent holes ahead of the upper handguard.
  const gy = 0.0185;
  gun.push(
    paint(
      lathe(
        [
          [0, 0.262],
          [0.0085, 0.262],
          [0.0085, 0.453],
          [0, 0.453],
        ],
        0,
        gy,
        16,
      ),
      TONE.base,
    ),
  );
  gun.push(
    paint(
      lathe(
        [
          [0.0084, 0.395],
          [0.0095, 0.396],
          [0.0095, 0.401],
          [0.0084, 0.402],
        ],
        0,
        gy,
        16,
      ),
      TONE.steel,
    ),
  );
  for (const sx of [-1, 1]) {
    for (const u of [0.41, 0.42, 0.43]) {
      plain.push(paint(pin(0.0018, 0.0006, sx * 0.0083, gy, u, 8), TONE.dark));
    }
  }
  // Gas block: ring on the barrel, piston housing with a chamfered nose, web between, rod lug underneath.
  gun.push(
    paint(
      lathe(
        [
          [0.008, 0.452],
          [0.0112, 0.454],
          [0.0112, 0.485],
          [0.008, 0.487],
        ],
        0,
        0,
        16,
      ),
      TONE.base,
    ),
  );
  gun.push(
    paint(
      lathe(
        [
          [0, 0.451],
          [0.0098, 0.452],
          [0.0098, 0.474],
          [0.0062, 0.482],
          [0, 0.482],
        ],
        0,
        gy,
        16,
      ),
      TONE.base,
    ),
  );
  gun.push(paint(block(0.013, 0.013, 0.03, 0, 0.0095, 0.468, 0.0012), TONE.base));
  gun.push(paint(block(0.008, 0.007, 0.014, 0, -0.0125, 0.469, 0.001), TONE.base));
  // Front sling swivel loop on the left of the gas block.
  gun.push(
    paint(
      side(rect(0.461, -0.0075, 0.479, 0.004), -0.0132, -0.0116, 0.0003, [
        rect(0.4645, -0.0045, 0.4755, 0.001),
      ]),
      TONE.steel,
    ),
  );
  // Cleaning rod under the barrel with its flared head at the front sight.
  gun.push(paint(rodZ(0.0024, 0.424, 0.584, 0, -0.0138, 8), TONE.steel));
  gun.push(
    paint(
      lathe(
        [
          [0, 0.582],
          [0.0034, 0.583],
          [0.0034, 0.589],
          [0, 0.59],
        ],
        0,
        -0.0138,
        8,
      ),
      TONE.steel,
    ),
  );
  // Front sight base: ring, column, bayonet lug, ears, drum and post (post top = sight line).
  gun.push(
    paint(
      lathe(
        [
          [0.0078, 0.55],
          [0.011, 0.551],
          [0.011, 0.587],
          [0.0078, 0.588],
        ],
        0,
        0,
        16,
      ),
      TONE.base,
    ),
  );
  gun.push(
    paint(
      side(
        [
          [0.551, 0.004],
          [0.587, 0.004],
          [0.587, 0.012],
          [0.582, 0.0195],
          [0.557, 0.0195],
          [0.551, 0.012],
        ],
        -0.0078,
        0.0078,
        0.0008,
      ),
      TONE.base,
    ),
  );
  gun.push(paint(block(0.0075, 0.0065, 0.018, 0, -0.0135, 0.575, 0.001), TONE.base));
  const ear: P2[] = [
    [0.553, 0.015],
    [0.584, 0.015],
    [0.576, sy + 0.0025],
    [0.568, sy + 0.0035],
    [0.56, sy + 0.0025],
  ];
  gun.push(paint(side(ear, -0.0092, -0.0072, 0.0004), TONE.base));
  gun.push(paint(side(ear, 0.0072, 0.0092, 0.0004), TONE.base));
  gun.push(
    paint(new CylinderGeometry(0.0034, 0.0034, 0.005, 12).translate(0, 0.0215, -0.567), TONE.steel),
  );
  gun.push(
    paint(
      new CylinderGeometry(0.0011, 0.0013, sy - 0.024, 8).translate(0, (sy + 0.024) / 2, -0.567),
      TONE.steel,
    ),
  );
  // Slant brake: a tube whose front is cut on a slope (top short, bottom lip long).
  const brake = lathe(
    [
      [0.0052, 0.5895],
      [0.0088, 0.5895],
      [0.0102, 0.5915],
      [0.0102, 0.6285],
      [0.0052, 0.6285],
      [0.0052, 0.5895],
    ],
    0,
    0,
    16,
  );
  const pos = brake.getAttribute('position')!;
  for (let i = 0; i < pos.count; i += 1) {
    const u = -pos.getZ(i);
    if (u > 0.62) {
      const t = Math.min(1, Math.max(0, (0.0102 - pos.getY(i)) / 0.0204));
      pos.setZ(i, -(0.604 + 0.0245 * t));
    }
  }
  pos.needsUpdate = true;
  gun.push(paint(brake, TONE.base));
  // Detent on the brake's right side and a dark disc down the bore.
  gun.push(paint(pin(0.0016, 0.002, 0.0104, 0, 0.596, 8), TONE.bright));
  plain.push(
    paint(
      lathe(
        [
          [0.0052, 0.598],
          [0, 0.598],
        ],
        0,
        0,
        12,
      ),
      TONE.dark,
    ),
  );
};

/** Wooden handguards: lower one around the barrel with finger grooves and steel retainers, upper one over the gas tube. */
const handguards = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const lower: P2[] = [
    [0.0158, 0.0075],
    [-0.0158, 0.0075],
    [-0.0164, -0.004],
    ...arc(0, -0.012, 0.0157, 0.0135, Math.PI, 2 * Math.PI, 10),
    [0.0164, -0.004],
  ];
  poly.push(paint(section(lower, 0.272, 0.419, 0.002), TONE.woodWarm, WOOD_GRAIN));
  // Finger grooves: two raised wooden ribs per side framing a darker channel.
  for (const sx of [-1, 1]) {
    for (const y of [0.0005, -0.0105]) {
      poly.push(paint(rodZ(0.0011, 0.29, 0.405, sx * 0.0162, y, 6), TONE.woodWarm, WOOD_GRAIN));
    }
    plain.push(paint(block(0.0004, 0.0092, 0.112, sx * 0.0164, -0.005, 0.348, 0), TONE.groove));
  }
  // Steel retainers at both ends of the lower handguard.
  const band = lower.map(([x, y]) => [x * 1.07, -0.001 + (y + 0.001) * 1.07] as const);
  gun.push(paint(section(band, 0.266, 0.273, 0.0006), TONE.base));
  gun.push(paint(section(band, 0.418, 0.43, 0.0006), TONE.base));
  // Upper handguard over the gas tube.
  const upper: P2[] = [
    [-0.0128, 0.0086],
    [0.0128, 0.0086],
    ...arc(0, 0.0205, 0.0128, 0.0112, 0, Math.PI, 10),
  ];
  poly.push(paint(section(upper, 0.27, 0.395, 0.0016), TONE.woodWarm, WOOD_GRAIN));
};

/** Pistol grip (wood, raked back) with its bottom screw. */
const pistolGrip = (poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const outline: P2[] = [
    [0.063, -0.038],
    [0.056, -0.07],
    [0.048, -0.1],
    [0.043, -0.124],
    [0.039, -0.1355],
    [0.012, -0.1355],
    [0.008, -0.128],
    [0.014, -0.096],
    [0.019, -0.062],
    [0.02, -0.038],
  ];
  poly.push(paint(side(outline, -0.0118, 0.0118, 0.0034), TONE.wood, WOOD_GRAIN));
  plain.push(paint(block(0.0055, 0.0006, 0.0055, 0, -0.1358, 0.025, 0), TONE.dark));
};

/** Trigger guard (stamped U strip), trigger blade, magazine release paddle just behind the magazine. */
const triggerGroup = (gun: BufferGeometry[]) => {
  const guard: P2[] = [
    [0.054, RB],
    [0.054, -0.0545],
    [0.059, -0.0585],
    [0.129, -0.0585],
    [0.134, -0.0545],
    [0.134, RB],
    [0.1305, RB],
    [0.1305, -0.0525],
    [0.1275, -0.055],
    [0.0605, -0.055],
    [0.0575, -0.0525],
    [0.0575, RB],
  ];
  gun.push(paint(side(guard, -0.0052, 0.0052, 0.0006), TONE.base));
  gun.push(
    paint(
      side(
        [
          [0.08, RB],
          [0.086, RB],
          [0.0855, -0.045],
          [0.083, -0.051],
          [0.0785, -0.0525],
          [0.0805, -0.046],
        ],
        -0.0032,
        0.0032,
        0.0004,
      ),
      TONE.steel,
    ),
  );
  // Release lever down the magazine's rear edge, wide paddle at its foot.
  gun.push(
    paint(
      side(
        [
          [0.135, RB],
          [0.1405, RB],
          [0.1405, -0.044],
          [0.1385, -0.0565],
          [0.1345, -0.057],
          [0.1355, -0.044],
        ],
        -0.0038,
        0.0038,
        0.0004,
      ),
      TONE.steel,
    ),
  );
  gun.push(paint(block(0.016, 0.0018, 0.0075, 0, -0.0575, 0.1365, 0.0006), TONE.steel));
};

/** Wooden buttstock with the classic drop (cut short for the view model), steel butt plate, tangs and sling loop. */
const buttstock = (poly: BufferGeometry[], gun: BufferGeometry[]) => {
  const outline: P2[] = [
    // Comb: drops steeply off the receiver so at ADS it stays below the sight picture (cheek weld line).
    [0.002, 0.0062],
    [-0.008, 0.0015],
    [-0.035, -0.0135],
    [-0.1605, -0.036],
    [-0.1605, -0.0955],
    [-0.15, -0.0945],
    [-0.06, -0.0705],
    [-0.02, -0.0565],
    [0.002, -0.0465],
  ];
  const wood = side(outline, -0.0146, 0.0146, 0.003);
  poly.push(
    paint(
      taperX(wood, (u) => 1 + 0.26 * Math.min(1, Math.max(0, -u / 0.16))),
      TONE.wood,
      WOOD_GRAIN,
    ),
  );
  gun.push(
    paint(
      side(
        [
          [-0.1598, -0.0352],
          [-0.1665, -0.0358],
          [-0.1665, -0.0952],
          [-0.1598, -0.0962],
        ],
        -0.0189,
        0.0189,
        0.0012,
      ),
      TONE.base,
    ),
  );
  // Upper and lower tangs with their screws.
  gun.push(
    paint(
      side(
        [
          [0.004, 0.0064],
          [0.004, 0.0088],
          [-0.008, 0.0041],
          [-0.03, -0.0081],
          [-0.03, -0.0104],
          [-0.008, 0.0017],
        ],
        -0.0055,
        0.0055,
        0.0005,
      ),
      TONE.base,
    ),
  );
  gun.push(paint(block(0.011, 0.0024, 0.03, 0, -0.0475, -0.011, 0.0006), TONE.base));
  for (const [y, u] of [
    [-0.0017, -0.019],
    [-0.0488, -0.02],
  ] as const) {
    gun.push(
      paint(new CylinderGeometry(0.0022, 0.0022, 0.001, 8).translate(0, y, -u), TONE.bright),
    );
  }
  // Rear sling loop on the left flank.
  gun.push(
    paint(
      side(rect(-0.136, -0.08, -0.12, -0.071), -0.0198, -0.0182, 0.0003, [
        rect(-0.133, -0.0775, -0.123, -0.0735),
      ]),
      TONE.steel,
    ),
  );
};

/**
 * Bolt carrier group seen through the ejection port: carrier block, rotating bolt with the extractor on its right.
 * At rest it closes the chamber; on fire the whole mesh recoils +z by up to RIFLE.boltTravel.
 */
const bolt = (parts: BufferGeometry[]) => {
  parts.push(paint(block(0.022, 0.0088, 0.115, 0, 0.0046, 0.1475, 0.001), TONE.bright));
  parts.push(paint(rodZ(0.0072, 0.125, 0.205, 0, -0.003, 16), TONE.steel));
  parts.push(paint(block(0.002, 0.003, 0.02, 0.0072, -0.001, 0.19, 0.0004), TONE.steel));
  // Cam slot shadow on the carrier's flank.
  parts.push(paint(block(0.0004, 0.0024, 0.03, 0.0111, 0.0045, 0.16, 0), TONE.dim));
};

/** Charging handle: stem through the right-side slot, rounded upturned knob (own mesh, pulled with the rack). */
const chargingHandle = (parts: BufferGeometry[]) => {
  const [hx, hy, hz] = RIFLE.handlePos,
    u = -hz;
  parts.push(paint(block(0.016, 0.004, 0.007, 0.0185, 0.0065, u, 0.0008), TONE.steel));
  parts.push(paint(block(0.004, 0.006, 0.006, hx - 0.0035, hy - 0.0005, u, 0.0012), TONE.steel));
  parts.push(
    paint(
      new CylinderGeometry(0.0038, 0.0043, 0.0072, 12).translate(hx, hy + 0.0005, hz),
      TONE.steel,
    ),
  );
};

// ---------------------------------------------------------------------------------------------
// Magazine

/**
 * Magazine (group-local, origin at the centre of its top, y down along it): the classic curved 30-round box.
 * MAG.upper is the straight top inside the receiver; below it the body bends forward (tangent angle up to
 * MAG.bend at the floor plate); MAG.rake is the chord angle of the bent part that the hand grip uses.
 * MAG.lug is the front locking lug, the pivot an AK magazine rocks about when it is inserted or released.
 */
export const MAG = {
  len: 0.2,
  upper: 0.03,
  rake: 0.14,
  half: 0.0128,
  front: 0.033,
  rear: 0.031,
  bend: 0.72,
  lug: [0, -0.001, -0.036],
} as const;

/** Centreline sample at distance s down the magazine: point (u, y) and tangent angle (0 = straight down, + leans forward). */
const magSpine = (() => {
  const steps = 200,
    ds = MAG.len / steps,
    out: { u: number; y: number; a: number }[] = [{ u: 0, y: 0, a: 0 }];
  const angle = (s: number) =>
    s <= MAG.upper ? 0 : MAG.bend * ((s - MAG.upper) / (MAG.len - MAG.upper)) ** 1.2;
  let u = 0,
    y = 0;
  for (let i = 1; i <= steps; i += 1) {
    const a = angle((i - 0.5) * ds);
    u += Math.sin(a) * ds;
    y -= Math.cos(a) * ds;
    out.push({ u, y, a: angle(i * ds) });
  }
  return (s: number) => out[Math.round((Math.min(MAG.len, Math.max(0, s)) / MAG.len) * steps)]!;
})();

/** Point at distance s down the spine, offset `n` along its forward normal (positive = toward the muzzle). */
const magAt = (s: number, n: number): P2 => {
  const { u, y, a } = magSpine(s);
  return [u + Math.cos(a) * n, y + Math.sin(a) * n];
};

/** Band along the spine from s0 to s1 between normal offsets n0 < n1. */
const magBand = (s0: number, s1: number, n0: number, n1: number, steps: number): P2[] => {
  const pts: P2[] = [];
  for (let i = 0; i <= steps; i += 1) pts.push(magAt(s0 + ((s1 - s0) * i) / steps, n1));
  for (let i = steps; i >= 0; i -= 1) pts.push(magAt(s0 + ((s1 - s0) * i) / steps, n0));
  return pts;
};

const magazine = (parts: BufferGeometry[]) => {
  const h = MAG.half;
  // Body: curved slab, its top flat at y 0.
  parts.push(
    paint(side(magBand(0, MAG.len, -MAG.rear, MAG.front, 14), -h, h, 0.0016), TONE.base, 0.06),
  );
  // Stamped ribs: two along the curve on each side, plus the front and rear spines.
  for (const sx of [-1, 1]) {
    const x0 = sx > 0 ? h - 0.0002 : -h - 0.0007,
      x1 = sx > 0 ? h + 0.0007 : -h + 0.0002;
    for (const [n0, n1] of [
      [-0.016, -0.0115],
      [0.006, 0.0105],
    ] as const) {
      parts.push(paint(side(magBand(0.04, 0.178, n0, n1, 10), x0, x1, 0), TONE.base, 0.06));
    }
  }
  for (const [n0, n1] of [
    [-MAG.rear - 0.0012, -MAG.rear + 0.002],
    [MAG.front - 0.002, MAG.front + 0.0012],
  ] as const) {
    parts.push(
      paint(side(magBand(0.026, 0.192, n0, n1, 10), -h + 0.003, h - 0.003, 0), TONE.base, 0.06),
    );
  }
  // Floor plate with its rear tab.
  const s = MAG.len;
  const plate: P2[] = [
    magAt(s - 0.002, -MAG.rear - 0.004),
    magAt(s - 0.002, MAG.front + 0.002),
    magAt(s + 0.0045, MAG.front + 0.002),
    magAt(s + 0.0055, MAG.front - 0.004),
    magAt(s + 0.0055, -MAG.rear - 0.002),
    magAt(s + 0.0035, -MAG.rear - 0.0075),
  ];
  parts.push(paint(side(plate, -h - 0.0012, h + 0.0012, 0.0012), TONE.dim));
  // Front locking lug and rear catch lug.
  parts.push(
    paint(
      block(0.012, 0.005, 0.005, 0, MAG.lug[1] - 0.0015, MAG.front + 0.0025, 0.0006),
      TONE.base,
    ),
  );
  parts.push(paint(block(0.009, 0.004, 0.004, 0, -0.021, -MAG.rear - 0.0015, 0.0005), TONE.base));
  // Feed lips curling in over the top round.
  for (const sx of [-1, 1]) {
    parts.push(
      paint(
        section(
          [
            [sx * h, 0.0],
            [sx * 0.0068, 0.0],
            [sx * 0.0068, 0.0034],
            [sx * 0.0082, 0.0058],
            [sx * h, 0.0058],
          ] as P2[],
          -0.03,
          0.014,
          0.0005,
        ),
        TONE.base,
      ),
    );
  }
};

/** Top cartridge (7.62×39-style, tapered case, pointed bullet), nose forward, lying between the feed lips. */
const cartridgeProfile = (): { brass: P2[]; copper: P2[] } => {
  const base = -0.028,
    rim = 0.0056,
    groove = 0.0046,
    body0 = 0.0056,
    body1 = 0.005,
    shoulder = base + 0.031,
    neckR = 0.0043,
    neckEnd = base + 0.0386,
    tip = 0.028,
    bulletR = 0.0039;
  const brass: P2[] = [
    [0, base],
    [rim, base],
    [rim, base + 0.0014],
    [groove, base + 0.0018],
    [groove, base + 0.0032],
    [body0, base + 0.0038],
    [body1, shoulder - 0.0018],
    [neckR, shoulder + 0.0012],
    [neckR, neckEnd],
  ];
  // Ogive: arc of radius R meeting the bullet radius at the case mouth and closing at the tip.
  const len = tip - neckEnd,
    R = (bulletR ** 2 + len ** 2) / (2 * bulletR),
    copper: P2[] = [];
  for (let k = 0; k <= 8; k += 1) {
    const t = (k / 8) * len,
      r = Math.max(0, Math.sqrt(Math.max(0, R * R - t * t)) - (R - bulletR));
    copper.push([r, neckEnd + t]);
  }
  return { brass, copper };
};
const round = (parts: BufferGeometry[]) => {
  const { brass, copper } = cartridgeProfile();
  parts.push(paint(lathe(brass, -0.0025, 0.0042, 12), TONE.brass));
  parts.push(paint(lathe(copper, -0.0025, 0.0042, 12), TONE.copper));
};

// ---------------------------------------------------------------------------------------------

/**
 * Right-side safety / selector lever in coordinates relative to RIFLE.selector.pivot (a long flat plate pointing
 * forward along the top of the right wall, finger tab at its front, round hub over the axle). Rotate about +x by
 * RIFLE.selector.angle[mode]; negative angles swing the tab down (safe → auto → semi).
 */
export function buildRifleSelector(): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const outline: P2[] = [
    ...arc(0, 0, 0.0056, 0.0056, Math.PI / 2, (3 * Math.PI) / 2, 8),
    [0.07, -0.0026],
    [0.0775, -0.0045],
    [0.083, -0.0045],
    [0.083, 0.0068],
    [0.07, 0.0074],
  ];
  parts.push(paint(side(outline, 0.0004, 0.002, 0.0004), TONE.base));
  parts.push(paint(block(0.0045, 0.0075, 0.006, 0.0042, 0.0006, 0.0795, 0.0012), TONE.base));
  parts.push(paint(pin(0.0034, 0.0022, 0.0013, 0, 0, 12), TONE.steel));
  return merge(parts);
}

/** Geometry of the whole rifle (new buffers every call). */
export function buildRifleModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [],
    boltParts: BufferGeometry[] = [],
    magParts: BufferGeometry[] = [],
    roundParts: BufferGeometry[] = [],
    handleParts: BufferGeometry[] = [];
  receiver(ano, gun, plain);
  dustCover(ano, gun);
  rearSight(gun);
  barrelGroup(gun, plain);
  handguards(poly, gun, plain);
  pistolGrip(poly, plain);
  triggerGroup(gun);
  buttstock(poly, gun);
  bolt(boltParts);
  chargingHandle(handleParts);
  magazine(magParts);
  round(roundParts);
  return {
    ano: merge(ano),
    gun: merge(gun),
    poly: merge(poly),
    plain: merge(plain),
    bolt: merge(boltParts),
    mag: merge(magParts),
    round: merge(roundParts),
    handle: merge(handleParts),
  };
}

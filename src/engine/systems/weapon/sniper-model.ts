/**
 * Procedural first-person model for the KR-338 Warden bolt-action sniper rifle (an Arctic-Warfare-style magnum rifle).
 *
 * Same material-channel contract (`RifleGeometries`) and conventions as `rifle-model.ts`: metres, barrel toward -Z,
 * +Y up, bore axis at y = 0, maxZ < 0.17 m (VIEW_NEAR clearance). Helpers below work in u = -z (distance forward).
 *
 * Look: an olive-drab thumbhole chassis stock (adjustable cheek piece, butt spacers, left-folding hinge), flat-sided
 * action on a rail, long fluted heavy barrel with a big ported brake, a 30 mm / 56 mm scope with turrets, a bipod
 * folded under the forend, a 5-round box magazine and a large bolt knob on the right.
 */
import {
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Path,
  Shape,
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
import type { RifleGeometries } from './rifle-model';

type P2 = readonly [number, number];

/** Scope eyepiece lens: a 16-gon just inside the eyepiece's rear rim. */
const EYE_R = 0.0164;
const SIGHT_Y = 0.058;

export const SNIPER = {
  name: 'KR-338 Warden',
  muzzle: [0, 0, -1.04] as const,
  eject: [0.018, 0.002, -0.285] as const,
  /** Scope optical axis height. */
  sightY: SIGHT_Y,
  /** Eyepiece glass plane (between the rear rim at u 0.045 and the dark glass face at u 0.05). */
  lensZ: -0.0485,
  window: Array.from({ length: 16 }, (_, k) => {
    const a = (k / 16) * Math.PI * 2;
    return [EYE_R * Math.cos(a), SIGHT_Y + EYE_R * Math.sin(a)] as const;
  }) as readonly (readonly [number, number])[],
  magPos: [0, -0.012, -0.255] as const,
  magLen: 0.08,
  magUpper: 0.05,
  magHalf: 0.0105,
  magRake: 0,
  boltTravel: 0.1,
  grip: [0, -0.09, -0.096] as const,
  foregrip: [-0.012, -0.058, -0.46] as const,
  /** Bolt knob centre (right side). The handle channel pivots about the bore axis (x = 0, y = 0). */
  handlePos: [0.056, -0.017, -0.115] as const,
} as const;

/** Vertex tints, multiplied with each channel's dark base colour (create.ts); > 1 lightens. `plain` tints are absolute. */
const T = {
  base: [1, 1, 1],
  /** Olive-drab stock polymer (poly channel). */
  od: [2.25, 2.55, 1.2],
  odDark: [1.75, 1.95, 0.95],
  /** Olive drab on the white matte channel. */
  odPlain: [0.085, 0.095, 0.045],
  dim: [0.6, 0.6, 0.62],
  dark: [0.02, 0.02, 0.022],
  rubber: [0.06, 0.06, 0.062],
  steel: [0.75, 0.75, 0.78],
  bright: [4.5, 4.5, 4.7],
  red: [0.5, 0.05, 0.04],
  white: [0.62, 0.62, 0.6],
  glass: [0.012, 0.016, 0.03],
  brass: [1, 1, 1],
  copper: [1.3, 0.62, 0.38],
  rib: [1.3, 1.3, 1.35],
} as const satisfies Record<string, RGB>;

// ---------------------------------------------------------------------------------------------
// Geometry helpers (ported from rifle-model.ts, which keeps them private)

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

const place = (geo: BufferGeometry, ex: Vector3, ey: Vector3, ez: Vector3, origin: Vector3) =>
  geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(origin));

const toShape = (outline: readonly P2[], holes: readonly (readonly P2[])[] = []): Shape => {
  const shape = new Shape(outline.map(([a, b]) => new Vector2(a, b)));
  for (const hole of holes) {
    shape.holes.push(new Path(hole.map(([a, b]) => new Vector2(a, b))));
  }
  return shape;
};

/** Extrude an outline to `depth` with a one-segment bevel; z in [0, depth]. */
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
      // Without holes the bevel stays inside the outline; with holes it grows outward (holes shrink by b).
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

/** Cross-section outline (x, y) extruded along the bore from u0 to u1. */
const section = (
  outline: readonly P2[],
  u0: number,
  u1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, u1 - u0, bevel, holes), X, Y, Z, new Vector3(0, 0, -u1));

/** Revolve a [radius, u] profile around an axis parallel to the bore through (x, y). */
const lathe = (profile: readonly P2[], x = 0, y = 0, segments = 16, phiStart = 0) =>
  place(
    new LatheGeometry(
      profile.map(([r, u]) => new Vector2(r, u)),
      segments,
      phiStart,
    ),
    X,
    FWD,
    Y,
    new Vector3(x, y, 0),
  );

/** Bevelled box: centre (x, y, u), size w (x), h (y), d (along the bore). */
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

/** Short cylinder along x (pin, screw head, knob): centre (x, y, u). */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 10) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** Vertical cylinder (turret, hinge knuckle): centre (x, y, u). */
const post = (r: number, h: number, x: number, y: number, u: number, seg = 10) =>
  new CylinderGeometry(r, r, h, seg).translate(x, y, -u);

/** Thin rod along the bore from u0 to u1 through (x, y). */
const rodZ = (r: number, u0: number, u1: number, x: number, y: number, seg = 8) =>
  new CylinderGeometry(r, r, u1 - u0, seg).rotateX(Math.PI / 2).translate(x, y, -(u0 + u1) / 2);

/** Stadium outline (long axis along u, optionally tilted), centre (cu, cv). */
const slot = (cu: number, cv: number, len: number, w: number, tilt = 0, n = 12): P2[] => {
  const r = w / 2,
    reach = Math.max(0, len / 2 - r),
    pts: P2[] = [];
  for (let k = 0; k < n; k += 1) {
    const a = ((k + 0.5) / n) * Math.PI * 2,
      dx = Math.cos(a),
      dy = Math.sin(a),
      along = Math.sign(dx) * reach + dx * r,
      across = dy * r;
    pts.push([
      cu + along * Math.cos(tilt) - across * Math.sin(tilt),
      cv + along * Math.sin(tilt) + across * Math.cos(tilt),
    ]);
  }
  return pts;
};

/** x range of a skin `thick` thick standing on the side face at |x| = face, on side sx (-1 left, +1 right). */
const skin = (sx: number, face: number, thick: number): [number, number] =>
  sx > 0 ? [face, face + thick] : [-face - thick, -face];

/** A moulded line on a side face: a thin band from (u0, y0) to (u1, y1) on the face at x (sign = side). */
const line = (u0: number, y0: number, u1: number, y1: number, x: number, w = 0.0008) => {
  const len = Math.hypot(u1 - u0, y1 - y0),
    nu = (-(y1 - y0) / len) * (w / 2),
    ny = ((u1 - u0) / len) * (w / 2);
  const outline: P2[] = [
    [u0 - nu, y0 - ny],
    [u1 - nu, y1 - ny],
    [u1 + nu, y1 + ny],
    [u0 + nu, y0 + ny],
  ];
  return side(outline, ...skin(Math.sign(x), Math.abs(x), 0.0004), 0);
};

/** Orient a Y-axis geometry so its +Y runs along `dir`, its origin moved to `from`. */
const along = (geo: BufferGeometry, from: Vector3, dir: Vector3) => {
  const ey = dir.clone().normalize(),
    ex = Z.clone().cross(ey).normalize(),
    ez = ex.clone().cross(ey);
  return place(geo, ex, ey, ez, from);
};

// ---------------------------------------------------------------------------------------------
// Parts

const STOCK_HALF = 0.02;
const CHASSIS_HALF = 0.024;
const RECV_HALF = 0.016;
/** Magwell: matches the magazine (SNIPER.magPos, magHalf, ±0.05 along the bore) with clearance. */
const WELL = { half: 0.0115, u0: 0.204, u1: 0.306, top: -0.012, bottom: -0.054 } as const;

/**
 * Thumbhole stock: one moulding from the chassis back to the spacers. The comb stays low behind the action so the
 * bolt can run back; the grip stands between the trigger guard and the thumbhole.
 */
const rearStock = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const outline: P2[] = [
    [0.136, -0.012],
    [0.136, -0.042],
    [0.126, -0.05],
    [0.116, -0.09],
    [0.11, -0.125],
    [0.1, -0.137],
    [0.06, -0.14],
    [-0.02, -0.133],
    [-0.138, -0.128],
    [-0.138, 0.004],
    [-0.13, 0.008],
    [-0.046, 0.008],
    [-0.032, -0.004],
    [-0.02, -0.014],
    [0.08, -0.014],
    [0.1, -0.012],
  ];
  const thumbhole: P2[] = [
    [0.09, -0.036],
    [0.05, -0.034],
    [-0.004, -0.034],
    [-0.016, -0.05],
    [-0.014, -0.104],
    [0.0, -0.114],
    [0.066, -0.116],
    [0.078, -0.108],
  ];
  poly.push(paint(side(outline, -STOCK_HALF, STOCK_HALF, 0.0026, [thumbhole]), T.od, 0.06));

  for (const sx of [-1, 1]) {
    const face = sx * STOCK_HALF;
    // Fold hinge seam behind the grip, across both struts
    plain.push(paint(line(-0.018, -0.0145, -0.012, -0.034, face), T.dark));
    plain.push(paint(line(-0.016, -0.115, -0.022, -0.133, face), T.dark));
    // Raised grip panels
    poly.push(
      paint(
        side(
          [
            [0.118, -0.06],
            [0.11, -0.1],
            [0.106, -0.122],
            [0.086, -0.122],
            [0.086, -0.06],
          ],
          ...skin(sx, STOCK_HALF, 0.0012),
          0.0005,
        ),
        T.odDark,
        0.25,
      ),
    );
    // Panel screws on the butt
    for (const [u, y] of [
      [-0.06, -0.02],
      [-0.11, -0.02],
      [-0.06, -0.1],
      [-0.11, -0.1],
    ] as const) {
      gun.push(paint(pin(0.0022, 0.001, face + sx * 0.0004, y, u, 6), T.steel));
    }
    // Rear sling QD cup low on the butt
    gun.push(paint(pin(0.0045, 0.0024, face + sx * 0.0011, -0.115, -0.115, 8), T.steel));
    plain.push(paint(pin(0.0022, 0.0028, face + sx * 0.0012, -0.115, -0.115, 6), T.dark));
  }

  // Folding hinge on the left: knuckles on a vertical pin at both struts, latch button on the right
  for (const [y0, y1] of [
    [-0.033, -0.015],
    [-0.133, -0.116],
  ] as const) {
    for (let k = 0; k < 3; k += 1) {
      const h = (y1 - y0) / 3;
      gun.push(
        paint(
          post(0.0048, h - 0.0006, -STOCK_HALF - 0.0028, y0 + h * (k + 0.5), -0.016, 8),
          k % 2 ? T.steel : T.base,
        ),
      );
    }
    gun.push(
      paint(
        post(0.0018, y1 - y0 + 0.004, -STOCK_HALF - 0.0028, (y0 + y1) / 2, -0.016, 6),
        T.bright,
      ),
    );
  }
  gun.push(paint(block(0.003, 0.009, 0.012, STOCK_HALF + 0.0012, -0.024, -0.012, 0.0008), T.steel));

  // Adjustable cheek piece on two posts, a thumbwheel on the left to lock its height
  const cheekLift = 0.006;
  poly.push(
    paint(
      side(
        [
          [-0.03, 0.008 + cheekLift],
          [-0.044, 0.02 + cheekLift],
          [-0.052, 0.025 + cheekLift],
          [-0.134, 0.025 + cheekLift],
          [-0.137, 0.022 + cheekLift],
          [-0.137, 0.008 + cheekLift],
        ],
        -STOCK_HALF + 0.0015,
        STOCK_HALF - 0.0015,
        0.0028,
      ),
      T.odDark,
      0.08,
    ),
  );
  for (const u of [-0.07, -0.115]) {
    gun.push(paint(post(0.0035, cheekLift + 0.006, 0, 0.008 + cheekLift / 2, u, 8), T.bright));
  }
  gun.push(paint(pin(0.0065, 0.004, -STOCK_HALF - 0.0018, 0.004, -0.092, 14), T.base));
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2;
    gun.push(
      paint(
        block(
          0.0042,
          0.0012,
          0.0012,
          -STOCK_HALF - 0.0018,
          0.004 + Math.sin(a) * 0.0064,
          -0.092 + Math.cos(a) * 0.0064,
          0,
        ),
        T.dim,
      ),
    );
  }

  // Butt spacers: three plates with dark gaps, then the rubber pad (rear face at z = 0.165)
  const buttProfile = (u0: number, u1: number): P2[] => [
    [u1, -0.128],
    [u0, -0.128],
    [u0, 0.004],
    [u0 + 0.0005, 0.008],
    [u1 - 0.0005, 0.008],
    [u1, 0.004],
  ];
  for (let k = 0; k < 3; k += 1) {
    const u1 = -0.1385 - k * 0.004;
    poly.push(
      paint(
        side(buttProfile(u1 - 0.0034, u1), -STOCK_HALF + 0.0004, STOCK_HALF - 0.0004, 0.0006),
        T.odDark,
      ),
    );
  }
  plain.push(paint(block(STOCK_HALF * 2 - 0.003, 0.13, 0.012, 0, -0.06, -0.1445, 0), T.dark));
  plain.push(
    paint(
      side(
        [
          [-0.1505, 0.009],
          [-0.163, 0.008],
          [-0.165, 0.002],
          [-0.165, -0.124],
          [-0.163, -0.13],
          [-0.1505, -0.131],
        ],
        -STOCK_HALF - 0.001,
        STOCK_HALF + 0.001,
        0.0016,
      ),
      T.rubber,
      0.2,
    ),
  );
  for (let k = 0; k < 8; k += 1) {
    plain.push(
      paint(
        block(STOCK_HALF * 2 - 0.004, 0.0012, 0.0006, 0, -0.005 - k * 0.0155, -0.1652, 0),
        T.dark,
      ),
    );
  }
  // Rear monopod housing under the butt
  poly.push(paint(block(0.016, 0.01, 0.03, 0, -0.131, -0.115, 0.0016), T.odDark));
  gun.push(paint(post(0.0045, 0.012, 0, -0.14, -0.115, 10), T.base));
};

/** Aluminium chassis centre under the action, magwell and side walls, and the U-channel forend with vents. */
const chassis = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const { half, u0, u1, top, bottom } = WELL;
  poly.push(
    paint(
      side(
        [
          [0.13, -0.004],
          [0.385, -0.004],
          [0.385, -0.052],
          [u1, -0.052],
          [u1, top],
          [u0, top],
          [u0, -0.046],
          [0.13, -0.044],
        ],
        -CHASSIS_HALF,
        CHASSIS_HALF,
        0.0016,
      ),
      T.od,
      0.06,
    ),
  );
  // Magwell walls with a flared lip, dark cavity
  const wall: P2[] = [
    [u0 - 0.002, bottom],
    [u1 + 0.002, bottom],
    [u1 + 0.002, top],
    [u0 - 0.002, top],
  ];
  poly.push(paint(side(wall, -CHASSIS_HALF, -half, 0.0008), T.od));
  poly.push(paint(side(wall, half, CHASSIS_HALF, 0.0008), T.od));
  const wellU = (u0 + u1) / 2,
    wellLen = u1 - u0;
  plain.push(paint(block(half * 2, 0.0015, wellLen, 0, top + 0.0008, wellU, 0), T.dark));
  for (const sx of [-1, 1]) {
    plain.push(
      paint(
        block(0.0004, bottom - top, wellLen, sx * (half - 0.0002), (top + bottom) / 2, wellU, 0),
        T.dark,
      ),
    );
  }
  plain.push(
    paint(block(half * 2, top - bottom, 0.0004, 0, (top + bottom) / 2, u0 + 0.0002, 0), T.dark),
  );
  plain.push(
    paint(block(half * 2, top - bottom, 0.0004, 0, (top + bottom) / 2, u1 - 0.0002, 0), T.dark),
  );

  // Forend: a U channel the barrel floats in
  const channel: P2[] = [
    [-0.024, -0.048],
    [-0.02, -0.052],
    [0.02, -0.052],
    [0.024, -0.048],
    [0.024, -0.002],
    [0.022, 0.0],
    [0.0155, 0.0],
    [0.0145, -0.002],
    [0.0145, -0.02],
    [-0.0145, -0.02],
    [-0.0145, -0.002],
    [-0.0155, 0.0],
    [-0.022, 0.0],
    [-0.024, -0.002],
  ];
  poly.push(paint(section(channel, 0.384, 0.716, 0.0022), T.od, 0.06));
  plain.push(paint(block(0.028, 0.0006, 0.33, 0, -0.0197, 0.55, 0), T.dark));

  for (const sx of [-1, 1]) {
    const face = sx * CHASSIS_HALF;
    // Vent slots along the forend, a seam where the forend meets the centre
    for (const u of [0.43, 0.49, 0.55, 0.61]) {
      plain.push(
        paint(
          side(slot(u, -0.022, 0.044, 0.009, 0, 8), ...skin(sx, CHASSIS_HALF, 0.0004), 0),
          T.dark,
        ),
      );
    }
    plain.push(paint(line(0.386, -0.003, 0.386, -0.05, face), T.dark));
    // Action screws and front sling QD cup
    for (const u of [0.15, 0.36]) {
      gun.push(paint(pin(0.0026, 0.001, face + sx * 0.0004, -0.03, u, 8), T.steel));
    }
    gun.push(paint(pin(0.0046, 0.0024, face + sx * 0.0011, -0.034, 0.665, 8), T.steel));
    plain.push(paint(pin(0.0022, 0.0028, face + sx * 0.0012, -0.034, 0.665, 6), T.dark));
  }

  // Trigger guard loop, trigger blade, magazine release paddle at the front of the guard
  gun.push(
    paint(
      side(
        [
          [0.13, -0.041],
          [0.204, -0.043],
          [0.204, -0.05],
          [0.19, -0.075],
          [0.142, -0.077],
          [0.122, -0.062],
        ],
        -0.0055,
        0.0055,
        0.0009,
        [
          [
            [0.136, -0.047],
            [0.138, -0.059],
            [0.146, -0.07],
            [0.186, -0.069],
            [0.198, -0.049],
          ],
        ],
      ),
      T.base,
    ),
  );
  gun.push(
    paint(
      side(
        [
          [0.158, -0.041],
          [0.164, -0.041],
          [0.161, -0.052],
          [0.152, -0.064],
          [0.148, -0.062],
          [0.155, -0.052],
        ],
        -0.003,
        0.003,
        0.0004,
      ),
      T.steel,
    ),
  );
  gun.push(paint(block(0.012, 0.014, 0.004, 0, -0.054, 0.197, 0.0008), T.steel));
  // Safety lever on the right of the tang
  gun.push(paint(block(0.003, 0.006, 0.016, STOCK_HALF - 0.004, -0.009, 0.098, 0.0008), T.steel));
  plain.push(paint(block(0.0004, 0.002, 0.002, STOCK_HALF - 0.0024, -0.0115, 0.088, 0), T.white));
  plain.push(paint(block(0.0004, 0.002, 0.002, STOCK_HALF - 0.0024, -0.0115, 0.11, 0), T.red));
};

/** Flat-sided receiver split at x = 0 (the right half has the ejection port), recoil lug and top rail. */
const receiver = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const profile: P2[] = [
    [0.13, -0.012],
    [0.372, -0.012],
    [0.372, 0.01],
    [0.368, 0.014],
    [0.134, 0.014],
    [0.13, 0.01],
  ];
  const port = slot(-SNIPER.eject[2], 0.0015, 0.1, 0.0165);
  gun.push(paint(side(profile, 0, RECV_HALF, 0.0012, [port]), T.base, 0.05));
  gun.push(paint(side(profile, -RECV_HALF, 0, 0.0012), T.base, 0.05));
  // Bolt release on the left rear, recoil lug under the front
  gun.push(paint(block(0.003, 0.007, 0.018, -RECV_HALF - 0.0012, 0.004, 0.15, 0.0006), T.steel));
  gun.push(paint(block(0.03, 0.006, 0.01, 0, -0.012, 0.36, 0.0008), T.base));
  for (const sx of [-1, 1]) {
    plain.push(paint(line(0.14, -0.006, 0.36, -0.006, sx * RECV_HALF, 0.0006), T.dark));
  }

  // Rail
  const r0 = 0.122,
    r1 = 0.402;
  ano.push(
    paint(
      section(
        [
          [-0.011, 0.0138],
          [0.011, 0.0138],
          [0.011, 0.018],
          [0.0105, 0.02],
          [0.0105, 0.0225],
          [-0.0105, 0.0225],
          [-0.0105, 0.02],
          [-0.011, 0.018],
        ],
        r0,
        r1,
        0.0005,
      ),
      T.base,
    ),
  );
  for (let u = r0 + 0.006; u < r1 - 0.003; u += 0.01) {
    if (Math.abs(u - 0.17) < 0.012 || Math.abs(u - 0.32) < 0.012) continue;
    ano.push(paint(block(0.021, 0.003, 0.0052, 0, 0.0238, u, 0), T.base));
  }
};

/** Fluted heavy barrel and a ported brake whose crown ends at SNIPER.muzzle. */
const barrel = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const tip = -SNIPER.muzzle[2],
    r = 0.0123;
  gun.push(
    paint(
      lathe(
        [
          [0, 0.37],
          [0.0158, 0.37],
          [0.0158, 0.405],
          [0.0128, 0.45],
          [r, 0.5],
          [r, 0.946],
          [0, 0.946],
        ],
        0,
        0,
        16,
      ),
      T.steel,
    ),
  );
  for (let k = 0; k < 8; k += 1) {
    const a = ((k + 0.5) / 8) * Math.PI * 2;
    gun.push(paint(block(0.0034, 0.0006, 0.38, 0, r - 0.0001, 0.715, 0).rotateZ(a), T.dim));
  }
  // Brake: 12 facets turned so one faces each side, three big ports per side
  gun.push(
    paint(
      lathe(
        [
          [0, 0.94],
          [0.0135, 0.94],
          [0.0135, 0.952],
          [0.0172, 0.955],
          [0.0178, 0.958],
          [0.0178, tip - 0.006],
          [0.0168, tip],
          [0.006, tip],
          [0.0055, tip - 0.02],
          [0, tip - 0.02],
        ],
        0,
        0,
        12,
        Math.PI / 12,
      ),
      T.base,
    ),
  );
  const flat = 0.0178 * Math.cos(Math.PI / 12);
  for (const sx of [-1, 1]) {
    for (const u of [0.972, 0.994, 1.016]) {
      plain.push(paint(block(0.0008, 0.0074, 0.013, sx * (flat + 0.0002), 0, u, 0), T.dark));
    }
  }
};

/** Folded bipod: clamp under the forend nose, two legs lying back along the belly, rubber feet. */
const bipod = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  gun.push(paint(block(0.032, 0.008, 0.032, 0, -0.0565, 0.67, 0.0012), T.base));
  gun.push(paint(pin(0.0034, 0.04, 0, -0.064, 0.66, 10), T.steel));
  for (const sx of [-1, 1]) {
    const x = sx * 0.0115,
      y = -0.0665;
    gun.push(paint(block(0.011, 0.011, 0.014, x, -0.064, 0.66, 0.0012), T.base));
    gun.push(paint(rodZ(0.0058, 0.56, 0.655, x, y, 8), T.base));
    gun.push(paint(rodZ(0.0044, 0.478, 0.562, x, y, 8), T.steel));
    gun.push(paint(rodZ(0.0064, 0.55, 0.56, x, y, 8), T.dim));
    plain.push(
      paint(
        lathe(
          [
            [0, 0.462],
            [0.0035, 0.462],
            [0.0062, 0.47],
            [0.0058, 0.48],
            [0, 0.48],
          ],
          x,
          y,
          8,
        ),
        T.rubber,
      ),
    );
  }
};

/** Scope rings clamped on the rail. */
const rings = (ano: BufferGeometry[], gun: BufferGeometry[]) => {
  for (const u of [0.17, 0.32]) {
    ano.push(
      paint(
        lathe(
          [
            [0.0151, u - 0.008],
            [0.0182, u - 0.008],
            [0.0186, u - 0.0065],
            [0.0186, u + 0.0065],
            [0.0182, u + 0.008],
            [0.0151, u + 0.008],
          ],
          0,
          SIGHT_Y,
          16,
        ),
        T.base,
      ),
    );
    ano.push(
      paint(
        block(0.02, SIGHT_Y - 0.016 - 0.0225, 0.016, 0, (SIGHT_Y - 0.016 + 0.0225) / 2, u, 0.0008),
        T.base,
      ),
    );
    ano.push(paint(block(0.026, 0.006, 0.02, 0, 0.0255, u, 0.0008), T.base));
    gun.push(paint(pin(0.0038, 0.005, -0.0145, 0.0255, u, 6), T.steel));
    for (const sx of [-1, 1]) {
      gun.push(paint(pin(0.0018, 0.001, sx * 0.0188, SIGHT_Y + 0.0105, u, 6), T.steel));
    }
  }
};

/** Scope: eyepiece with rubber cup, power ring, 30 mm tube, turret saddle, 56 mm objective bell, dark glass. */
const scope = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const y = SIGHT_Y;
  ano.push(
    paint(
      lathe(
        [
          [EYE_R + 0.0002, 0.05],
          [EYE_R + 0.0002, 0.046],
          [0.0205, 0.046],
          [0.021, 0.05],
          [0.021, 0.084],
          [0.0195, 0.09],
          [0.0185, 0.092],
          [0.0185, 0.116],
          [0.0162, 0.124],
          [0.015, 0.13],
          [0.015, 0.36],
          [0.0165, 0.372],
          [0.0285, 0.418],
          [0.0298, 0.424],
          [0.0298, 0.462],
          [0.0286, 0.466],
          [0.0262, 0.466],
          [0.0262, 0.46],
        ],
        0,
        y,
        20,
      ),
      T.base,
    ),
  );
  plain.push(
    paint(
      lathe(
        [
          [0, 0.0502],
          [EYE_R + 0.0004, 0.0502],
          [EYE_R + 0.0004, 0.051],
          [0, 0.051],
        ],
        0,
        y,
        16,
      ),
      T.glass,
    ),
  );
  plain.push(
    paint(
      lathe(
        [
          [0, 0.459],
          [0.0264, 0.459],
          [0.0264, 0.4598],
          [0, 0.4598],
        ],
        0,
        y,
        24,
      ),
      T.glass,
    ),
  );
  // Rubber eyecup
  plain.push(
    paint(
      lathe(
        [
          [0.0172, 0.035],
          [0.0212, 0.036],
          [0.0218, 0.04],
          [0.0216, 0.047],
          [0.0175, 0.047],
        ],
        0,
        y,
        20,
      ),
      T.rubber,
    ),
  );
  // Power ring ribs and throw lever
  for (let k = 0; k < 12; k += 1) {
    const a = (k / 12) * Math.PI * 2;
    plain.push(
      paint(block(0.003, 0.0012, 0.02, 0, 0.0186, 0.104, 0).rotateZ(a).translate(0, y, 0), T.dark),
    );
  }
  ano.push(paint(block(0.004, 0.006, 0.012, 0.021, y + 0.004, 0.104, 0.0008), T.base));

  // Turret saddle: elevation on top, windage right, parallax left
  const tu = 0.245;
  ano.push(paint(block(0.036, 0.036, 0.052, 0, y, tu, 0.004), T.base));
  const turret = (geo: BufferGeometry) => paint(geo, T.base);
  ano.push(turret(post(0.0105, 0.006, 0, y + 0.021, tu, 16)));
  ano.push(turret(post(0.013, 0.014, 0, y + 0.031, tu, 16)));
  plain.push(paint(post(0.0095, 0.0012, 0, y + 0.0385, tu, 16), T.dark));
  plain.push(paint(block(0.0008, 0.0006, 0.006, 0, y + 0.0392, tu + 0.004, 0), T.white));
  ano.push(turret(pin(0.0105, 0.006, 0.021, y, tu, 16)));
  ano.push(turret(pin(0.012, 0.012, 0.03, y, tu, 16)));
  plain.push(paint(pin(0.009, 0.0012, 0.0365, y, tu, 16), T.dark));
  ano.push(turret(pin(0.0115, 0.01, -0.023, y, tu, 14)));
  for (let k = 0; k < 10; k += 1) {
    const a = (k / 10) * Math.PI * 2;
    // Windage graduations around the cap's outer face
    plain.push(
      paint(
        block(
          0.0004,
          0.0016,
          0.0014,
          0.0362,
          y + 0.0105 * Math.cos(a),
          tu + 0.0105 * Math.sin(a),
          0,
        ),
        T.white,
      ),
    );
  }
  // Illumination knob on the left of the eyepiece and the objective's thread ring
  ano.push(paint(pin(0.0075, 0.008, -0.022, y, 0.105, 14), T.base));
  gun.push(
    paint(
      lathe(
        [
          [0.0298, 0.458],
          [0.0302, 0.459],
          [0.0302, 0.465],
          [0.0298, 0.466],
        ],
        0,
        y,
        24,
      ),
      T.steel,
    ),
  );
};

/** Bolt body (slides along +z): fluted body seen through the port, front lugs, extractor, shroud with indicator. */
const bolt = (parts: BufferGeometry[]) => {
  parts.push(paint(rodZ(0.0094, 0.12, 0.33, 0, 0, 12), T.bright));
  parts.push(paint(rodZ(0.0098, 0.33, 0.342, 0, 0, 12), T.steel));
  for (const a of [-0.55, 0, 0.55]) {
    parts.push(paint(block(0.0007, 0.003, 0.15, 0.0093, 0, 0.24, 0).rotateZ(a), T.dim));
  }
  parts.push(paint(block(0.002, 0.0026, 0.014, 0.0094, 0.0035, 0.334, 0.0003), T.steel));
  parts.push(
    paint(
      lathe(
        [
          [0, 0.088],
          [0.0085, 0.088],
          [0.0112, 0.092],
          [0.0115, 0.1],
          [0.0115, 0.121],
          [0, 0.121],
        ],
        0,
        0,
        16,
      ),
      T.base,
    ),
  );
  parts.push(paint(rodZ(0.0022, 0.082, 0.09, 0, 0, 8), T.red));
};

/** Bolt handle (pivots about the bore axis): collar on the bolt, swept arm, big tapered knob at SNIPER.handlePos. */
const handle = (parts: BufferGeometry[]) => {
  const root = new Vector3(0.006, -0.001, -0.123),
    knob = new Vector3(...SNIPER.handlePos),
    dir = knob.clone().sub(root),
    armLen = dir.length() - 0.012;
  parts.push(
    paint(
      lathe(
        [
          [0.0096, 0.117],
          [0.0114, 0.118],
          [0.0114, 0.128],
          [0.0096, 0.129],
        ],
        0,
        0,
        16,
      ),
      T.steel,
    ),
  );
  parts.push(
    paint(
      along(
        new CylinderGeometry(0.0028, 0.0036, armLen, 10).translate(0, armLen / 2, 0),
        root,
        dir,
      ),
      T.steel,
    ),
  );
  const knobProfile: P2[] = [
    [0, -0.002],
    [0.0045, -0.002],
    [0.0085, 0.002],
    [0.011, 0.008],
    [0.0112, 0.016],
    [0.0098, 0.021],
    [0.006, 0.0235],
    [0, 0.024],
  ];
  const knobStart = root.clone().add(dir.clone().normalize().multiplyScalar(armLen));
  parts.push(
    paint(
      along(
        new LatheGeometry(
          knobProfile.map(([r, t]) => new Vector2(r, t)),
          12,
        ),
        knobStart,
        dir,
      ),
      T.base,
    ),
  );
};

/** 5-round box magazine (local to SNIPER.magPos): steel body with pressed ribs, feed lips and a floorplate. */
const magazine = (parts: BufferGeometry[]) => {
  const d = 0.05,
    half = SNIPER.magHalf,
    len = SNIPER.magLen;
  parts.push(
    paint(
      side(
        [
          [-d, -len + 0.006],
          [d, -len + 0.006],
          [d, 0.002],
          [-d, 0.002],
        ],
        -half,
        half,
        0.0012,
      ),
      T.base,
      0.06,
    ),
  );
  for (const sx of [-1, 1]) {
    const [x0, x1] = skin(sx, half, 0.0009);
    for (const y of [-0.06, -0.068]) {
      parts.push(paint(side(slot(0, y, 0.084, 0.0034, 0, 8), x0, x1, 0), T.rib));
    }
  }
  parts.push(
    paint(
      side(
        [
          [-d - 0.002, -len - 0.002],
          [d + 0.002, -len - 0.002],
          [d + 0.003, -len + 0.002],
          [d + 0.002, -len + 0.007],
          [-d - 0.002, -len + 0.007],
        ],
        -half - 0.0016,
        half + 0.0016,
        0.0012,
      ),
      T.dim,
    ),
  );
  for (const sx of [-1, 1]) {
    const lip: P2[] = [
      [sx * half, 0.0],
      [sx * 0.0056, 0.0],
      [sx * 0.0056, 0.003],
      [sx * 0.0068, 0.005],
      [sx * half, 0.005],
    ];
    parts.push(paint(section(sx > 0 ? lip.reverse() : lip, -0.045, 0.03, 0.0004), T.base));
  }
};

/** .338 magnum cartridge at the feed lips: rimless bottleneck case and a long boat-tail bullet. */
const round = (parts: BufferGeometry[]) => {
  const y = -0.0035,
    base = -0.047,
    brass: P2[] = [
      [0, base],
      [0.0074, base],
      [0.0074, base + 0.0015],
      [0.0063, base + 0.0022],
      [0.0063, base + 0.0034],
      [0.0074, base + 0.0042],
      [0.0071, 0.008],
      [0.0049, 0.0135],
      [0.0049, 0.0225],
    ],
    copper: P2[] = [[0.0043, 0.0225]];
  for (let k = 1; k <= 5; k += 1) {
    const t = k / 5;
    copper.push([k === 5 ? 0 : 0.0043 * Math.sqrt(1 - t * t) * (1 - 0.15 * t), 0.03 + 0.0165 * t]);
  }
  parts.push(paint(lathe(brass, 0, y, 10), T.brass));
  parts.push(paint(lathe(copper, 0, y, 10), T.copper));
};

export function buildSniperModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [],
    boltParts: BufferGeometry[] = [],
    magParts: BufferGeometry[] = [],
    roundParts: BufferGeometry[] = [],
    handleParts: BufferGeometry[] = [];
  rearStock(poly, gun, plain);
  chassis(poly, gun, plain);
  receiver(ano, gun, plain);
  barrel(gun, plain);
  bipod(gun, plain);
  rings(ano, gun);
  scope(ano, gun, plain);
  bolt(boltParts);
  handle(handleParts);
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

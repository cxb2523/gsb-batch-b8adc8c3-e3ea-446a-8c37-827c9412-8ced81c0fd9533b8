/**
 * Procedural first-person model for the VX-9 Kestrel, modelled on the classic roller-delayed 9 mm SMG of the
 * MP5A3 / A5 pattern (fictional name, no real markings).
 *
 * Same material-channel contract (`RifleGeometries`) and conventions as `rifle-model.ts`: metres, barrel toward -Z,
 * +Y up, maxZ < 0.17 m (VIEW_NEAR clearance). Helpers below work in u = -z (distance forward), as the rifle's do.
 *
 * Look: a black stamped-steel receiver with the claw-mount ridges on top, a rotary drum rear sight and a hooded front
 * post (iron sights only), the cocking tube over the barrel with the folding charging handle in its left slot, a slim
 * polymer handguard, a short barrel with three lugs, a curved 30-round magazine, a paddle release behind the well, a
 * polymer "navy" trigger group with the selector on the left, and a collapsed A3 stock: twin rails and a buttplate.
 *
 * Channels: `ano` the painted steel (receiver, tube, sights, magwell, buttplate), `gun` bare steel parts (barrel,
 * pins, trigger, rails), `poly` the polymer (trigger group, grip, handguard, end cap), `plain` dark openings and
 * rubber; `bolt`, `mag` + `round` (local to magPos) and `handle` move.
 */
import {
  BufferAttribute,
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

export const SMG = {
  name: 'VX-9 Kestrel',
  muzzle: [0, 0, -0.372] as const,
  eject: [0.02, 0.005, -0.02] as const,
  /** Iron-sight line: the drum aperture's centre and the front post's tip. */
  sightY: 0.047,
  /** Placeholder: this gun has iron sights; kept so `reflex` stays typed while the catalog still passes it. */
  lensZ: -0.028,
  /** Placeholder (see lensZ): the drum aperture's outline. */
  window: [
    [-0.0024, 0.0446],
    [0.0024, 0.0446],
    [0.0024, 0.0494],
    [-0.0024, 0.0494],
  ] as readonly (readonly [number, number])[],
  magPos: [0, -0.022, -0.062] as const,
  magLen: 0.195,
  magUpper: 0.052,
  magHalf: 0.011,
  magRake: 0.09,
  boltTravel: 0.048,
  grip: [0, -0.092, 0.068] as const,
  /** Support hand cupping the slim handguard from below (its belly is at y = -0.025). */
  foregrip: [-0.016, -0.032, -0.215] as const,
  handlePos: [-0.023, 0.012, -0.135] as const,
} as const;

/** Vertex tints, multiplied with each channel's dark base colour (create.ts); > 1 lightens. */
const T = {
  base: [1, 1, 1],
  dim: [0.6, 0.6, 0.62],
  dark: [0.02, 0.02, 0.022],
  rubber: [0.06, 0.06, 0.062],
  steel: [0.75, 0.75, 0.78],
  bright: [4.5, 4.5, 4.7],
  /** Paint rubbed through on the edges that the hands and holster wear. */
  wear: [1.9, 1.9, 2],
  red: [0.5, 0.05, 0.04],
  white: [0.62, 0.62, 0.6],
  brass: [1, 1, 1],
  copper: [1.3, 0.62, 0.38],
  rib: [1.25, 1.25, 1.3],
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

/** Plan outline (x right, u forward) extruded vertically from y0 to y1. */
const plan = (
  outline: readonly P2[],
  y0: number,
  y1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(outline, y1 - y0, bevel, holes), X, FWD, Y, new Vector3(0, y0, 0));

/** Revolve a [radius, u] profile around an axis parallel to the bore through (x, y). */
const lathe = (profile: readonly P2[], x = 0, y = 0, segments = 16) =>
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

/** Short cylinder along x (pin, screw head, button): centre (x, y, u). */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 10) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** Thin rod along the bore from u0 to u1 through (x, y): sharpened edges, hinge rods. */
const rodZ = (r: number, u0: number, u1: number, x: number, y: number, seg = 6) =>
  new CylinderGeometry(r, r, u1 - u0, seg).rotateX(Math.PI / 2).translate(x, y, -(u0 + u1) / 2);

/** Stadium outline (long axis along u, optionally tilted), centre (cu, cv). */
const slot = (cu: number, cv: number, len: number, w: number, tilt = 0, n = 16): P2[] => {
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

/** Three-sided relief pyramid standing on the side face at x = sx·face (one stippling bump). */
const bump = (sx: number, face: number, y: number, u: number, b: number, h: number) => {
  const z = -u,
    x0 = sx * face,
    apex = [x0 + sx * h, y, z] as const,
    corners = [0, 1, 2].map((k) => {
      const t = Math.PI / 2 + (k * 2 * Math.PI) / 3;
      return [x0, y + Math.sin(t) * b, z + Math.cos(t) * b] as const;
    });
  const pos: number[] = [];
  for (let k = 0; k < 3; k += 1) {
    const a = corners[k]!,
      c = corners[(k + 1) % 3]!;
    // Wind each face so its normal points away from the panel (+sx).
    const ey = [c[1] - a[1], apex[1] - a[1]],
      ez = [c[2] - a[2], apex[2] - a[2]],
      nx = ey[0]! * ez[1]! - ez[0]! * ey[1]!;
    const tri = nx * sx >= 0 ? [a, c, apex] : [c, a, apex];
    for (const p of tri) pos.push(p[0], p[1], p[2]);
  }
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.computeVertexNormals();
  return geo;
};

const inside = (pt: P2, poly: readonly P2[]): boolean => {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i, i += 1) {
    const [ui, yi] = poly[i]!,
      [uj, yj] = poly[j]!;
    if (yi > pt[1] !== yj > pt[1] && pt[0] < ((uj - ui) * (pt[1] - yi)) / (yj - yi) + ui) {
      hit = !hit;
    }
  }
  return hit;
};

/** Superellipse outline (x, y) centred on (cx, cy): p = 2 is an ellipse, larger p squarer. Counter-clockwise. */
const rounded = (cx: number, cy: number, a: number, b: number, p = 3, n = 20): P2[] => {
  const pts: P2[] = [];
  for (let k = 0; k < n; k += 1) {
    const t = ((k + 0.5) / n) * Math.PI * 2,
      c = Math.cos(t),
      s = Math.sin(t);
    pts.push([
      cx + a * Math.sign(c) * Math.abs(c) ** (2 / p),
      cy + b * Math.sign(s) * Math.abs(s) ** (2 / p),
    ]);
  }
  return pts;
};

/** Half width of `rounded(0, cy, a, b, p)` at height y. */
const roundedHalf = (cy: number, a: number, b: number, p: number, y: number) =>
  a * Math.max(0, 1 - Math.abs((y - cy) / b) ** p) ** (1 / p);

/** Tube along the bore from u0 to u1 through (x, y): a sight ring, a diopter. */
const ring = (rIn: number, rOut: number, u0: number, u1: number, x: number, y: number, seg = 14) =>
  lathe(
    [
      [rIn, u0],
      [rOut, u0],
      [rOut, u1],
      [rIn, u1],
      [rIn, u0],
    ],
    x,
    y,
    seg,
  );

// ---------------------------------------------------------------------------------------------
// Parts

/** Receiver tube: the stamped shell's size, and the cocking tube's axis above the bore. */
const REC = { half: 0.016, bottom: -0.0115, top: 0.026, rear: -0.095, front: 0.104 } as const;
const TUBE = { y: 0.0125, r: 0.0095 } as const;
/** Slim handguard section. */
const GUARD = { cy: -0.008, a: 0.0168, b: 0.0172, p: 3.2 } as const;
/** Magwell cavity: matches the magazine (SMG.magPos, magHalf) with a little clearance. */
const WELL = { half: 0.0112, outer: 0.0145, u0: 0.0475, u1: 0.0785, bottom: -0.049 } as const;

/**
 * Receiver: flat stamped sides split at x = 0 so the right half carries the ejection port and the left the rear of the
 * charging-handle slot, a rounded top with the claw-mount ridges, the pressed grooves the stock rails ride in, a
 * flange bead along the bottom and rubbed-through paint on the top corners.
 */
const receiver = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const { half, bottom, rear, front } = REC;
  const profile: P2[] = [
    [rear, bottom],
    [front, bottom],
    [front, 0.0175],
    [rear, 0.0175],
  ];
  const port = slot(0.019, 0.0048, 0.046, 0.0165, 0, 12);
  const handleSlot = slot(0.0905, TUBE.y, 0.023, 0.005, 0, 8);
  ano.push(paint(side(profile, 0, half, 0.0008, [port]), T.base, 0.07));
  ano.push(paint(side(profile, -half, 0, 0.0008, [handleSlot]), T.base, 0.07));
  // Dark liners at x = 0 behind the openings
  plain.push(paint(block(0.0006, 0.019, 0.05, 0, 0.0048, 0.019, 0), T.dark));
  plain.push(paint(block(0.0006, 0.007, 0.026, 0, TUBE.y, 0.0905, 0), T.dark));
  // Rounded top
  const topCap: P2[] = [
    [-half, 0.016],
    [half, 0.016],
    [half, 0.021],
    [0.0148, 0.0242],
    [0.0122, 0.0256],
    [0.009, REC.top],
    [-0.009, REC.top],
    [-0.0122, 0.0256],
    [-0.0148, 0.0242],
    [-half, 0.021],
  ];
  ano.push(paint(section(topCap, rear, front, 0.0008), T.base, 0.07));
  // Claw-mount ridges: two rows of raised pads with the recesses between them
  for (const x of [-0.0072, 0.0072]) {
    for (const [u0, u1] of [
      [-0.046, -0.022],
      [-0.014, 0.016],
      [0.024, 0.054],
      [0.062, 0.092],
    ] as const) {
      ano.push(
        paint(block(0.0036, 0.0024, u1 - u0, x, REC.top + 0.0008, (u0 + u1) / 2, 0), T.base),
      );
    }
  }
  for (const sx of [-1, 1]) {
    const face = sx * half;
    // Pressed grooves the stock rails slide in, stopping short of the port
    const grooveEnd = -0.007;
    plain.push(paint(line(rear + 0.002, 0.0127, grooveEnd, 0.0127, face, 0.0007), T.dark));
    plain.push(paint(line(rear + 0.002, 0.0197, grooveEnd, 0.0197, face, 0.0007), T.dark));
    // Bottom flange bead where the trigger group hangs, and worn top corners
    ano.push(
      paint(
        rodZ(0.0011, rear + 0.001, front - 0.001, sx * (half + 0.0001), bottom + 0.0012),
        T.base,
      ),
    );
    ano.push(
      paint(rodZ(0.00055, rear + 0.003, front - 0.003, sx * 0.0148, 0.0243, 4), T.wear, 0.3),
    );
    // Spot welds of the front trunnion
    for (const u of [0.088, 0.097]) {
      gun.push(paint(pin(0.0014, 0.0006, face + sx * 0.0002, -0.004, u, 6), T.steel));
    }
  }
};

/** Cocking tube over the barrel, the open front of the charging-handle slot, and its worn top line. */
const cockingTube = (ano: BufferGeometry[], plain: BufferGeometry[]) => {
  ano.push(
    paint(
      lathe(
        [
          [0, 0.1],
          [TUBE.r, 0.1],
          [TUBE.r, 0.292],
          [0, 0.292],
        ],
        0,
        TUBE.y,
        16,
      ),
      T.base,
      0.07,
    ),
  );
  plain.push(paint(block(0.0012, 0.0038, 0.043, -TUBE.r + 0.0003, TUBE.y, 0.1215, 0), T.dark));
  ano.push(paint(rodZ(0.0005, 0.106, 0.288, 0, TUBE.y + TUBE.r - 0.0002, 4), T.wear, 0.3));
};

/** Rotary drum rear sight: base, drum, the raised diopter on top (the sight line) and three more around the rim. */
const rearSight = (ano: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const u = -0.06,
    cy = 0.036,
    r = 0.0082;
  ano.push(paint(block(0.02, 0.0055, 0.024, 0, REC.top + 0.0025, u, 0.0008), T.base));
  ano.push(paint(block(0.009, 0.006, 0.012, 0, cy - 0.004, u, 0.0006), T.base));
  ano.push(
    paint(
      lathe(
        [
          [0, u - 0.007],
          [r - 0.0003, u - 0.007],
          [r, u - 0.0058],
          [r, u + 0.0058],
          [r - 0.0003, u + 0.007],
          [0, u + 0.007],
        ],
        0,
        cy,
        14,
      ),
      T.base,
    ),
  );
  // Diopter in use, its hole on the sight line, and the three others around the drum
  gun.push(paint(ring(0.0024, 0.0048, u - 0.0045, u + 0.0045, 0, SMG.sightY, 12), T.steel));
  for (const sx of [-1, 1]) {
    ano.push(paint(ring(0.0012, 0.0032, u - 0.004, u + 0.004, sx * (r + 0.0012), cy, 8), T.base));
  }
  // Click marks on the drum's rear face, windage screw on the right of the base
  for (let k = 0; k < 6; k += 1) {
    const a = (k / 6) * Math.PI * 2 + 0.3;
    plain.push(
      paint(
        block(
          0.0008,
          0.0026,
          0.0004,
          Math.cos(a) * 0.0058,
          cy + Math.sin(a) * 0.0058,
          u - 0.0071,
          0,
        ),
        T.dark,
      ),
    );
  }
  gun.push(paint(pin(0.0022, 0.003, 0.0112, REC.top + 0.0025, u, 8), T.steel));
  plain.push(paint(block(0.0004, 0.0032, 0.0007, 0.0128, REC.top + 0.0025, u, 0), T.dark));
};

/** Front sight block clamping barrel and tube, the hood ring and its post whose tip is the sight line. */
const frontSight = (ano: BufferGeometry[], gun: BufferGeometry[]) => {
  ano.push(
    paint(section(rounded(0, 0.0065, 0.0108, 0.0165, 3, 20), 0.29, 0.318, 0.0008), T.base, 0.07),
  );
  ano.push(paint(block(0.007, 0.018, 0.013, 0, 0.031, 0.302, 0.0006), T.base));
  ano.push(paint(ring(0.0066, 0.0084, 0.295, 0.309, 0, 0.046, 16), T.base));
  gun.push(
    paint(
      block(0.0016, SMG.sightY - 0.039, 0.0025, 0, (SMG.sightY + 0.039) / 2, 0.303, 0.0002),
      T.steel,
    ),
  );
  // Clamp screws on the block's sides
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0018, 0.0008, sx * 0.0111, 0.0005, 0.304, 6), T.steel));
  }
};

/** Barrel: plain tube under the handguard, a collar with three lugs, and a thread-protector crown at SMG.muzzle. */
const barrel = (gun: BufferGeometry[]) => {
  const tip = -SMG.muzzle[2];
  gun.push(
    paint(
      lathe(
        [
          [0, 0.104],
          [0.0074, 0.104],
          [0.0074, 0.34],
          [0, 0.34],
        ],
        0,
        0,
        14,
      ),
      T.steel,
    ),
  );
  gun.push(
    paint(
      lathe(
        [
          [0, 0.318],
          [0.0088, 0.318],
          [0.0088, 0.359],
          [0.0081, 0.3598],
          [0.0084, 0.3606],
          [0.0084, tip - 0.0012],
          [0.0074, tip],
          [0.0046, tip],
          [0.0044, tip - 0.008],
          [0, tip - 0.008],
        ],
        0,
        0,
        12,
      ),
      T.steel,
    ),
  );
  // Three lugs, 120 degrees apart, one on top
  for (let k = 0; k < 3; k += 1) {
    gun.push(
      paint(
        block(0.0054, 0.0028, 0.012, 0, 0.0099, 0.345, 0.0004).rotateZ((k * 2 * Math.PI) / 3),
        T.steel,
      ),
    );
  }
};

/** Slim polymer handguard under the tube: a flared front lip, finger grooves, and the retaining pin. */
const handguard = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const { cy, a, b, p } = GUARD;
  poly.push(paint(section(rounded(0, cy, a, b, p, 24), 0.108, 0.275, 0.0015), T.base, 0.06));
  poly.push(
    paint(
      section(rounded(0, cy - 0.0006, a * 1.07, b * 1.06, p, 24), 0.274, 0.285, 0.0012),
      T.base,
      0.06,
    ),
  );
  for (const sx of [-1, 1]) {
    for (const y of [-0.0025, -0.0075, -0.0125, -0.0175]) {
      plain.push(
        paint(
          line(0.124, y, 0.266, y, sx * (roundedHalf(cy, a, b, p, y) - 0.0002), 0.0011),
          T.dark,
        ),
      );
    }
  }
  gun.push(paint(pin(0.0017, 2 * a + 0.0006, 0, -0.011, 0.117, 8), T.steel));
};

/** Steel magwell under the receiver: walls, stamped side ribs, flared lip and a dark cavity. */
const magwell = (ano: BufferGeometry[], plain: BufferGeometry[]) => {
  const { half, outer, u0, u1, bottom } = WELL,
    top = REC.bottom,
    wall: P2[] = [
      [u0 - 0.0035, top],
      [u1 + 0.0035, top],
      [u1 + 0.0035, bottom + 0.003],
      [u1, bottom],
      [u0 - 0.0035, bottom],
    ];
  ano.push(paint(side(wall, -outer, -half, 0.0007), T.base, 0.07));
  ano.push(paint(side(wall, half, outer, 0.0007), T.base, 0.07));
  const h = top - bottom;
  ano.push(paint(block(2 * half, h, 0.0035, 0, (top + bottom) / 2, u0 - 0.00175, 0.0004), T.base));
  ano.push(
    paint(
      block(2 * half, h - 0.003, 0.0035, 0, (top + bottom + 0.003) / 2, u1 + 0.00175, 0.0004),
      T.base,
    ),
  );
  // Flared lip
  const lb = 0.0008;
  ano.push(
    paint(
      plan(
        [
          [-0.0158 + lb, u0 - 0.006 + lb],
          [0.0158 - lb, u0 - 0.006 + lb],
          [0.0158 - lb, u1 + 0.006 - lb],
          [-0.0158 + lb, u1 + 0.006 - lb],
        ],
        bottom - 0.0035,
        bottom + 0.0005,
        lb,
        [
          [
            [-half - lb, u0 - lb],
            [-half - lb, u1 + lb],
            [half + lb, u1 + lb],
            [half + lb, u0 - lb],
          ],
        ],
      ),
      T.base,
    ),
  );
  for (const sx of [-1, 1]) {
    // Vertical stamped rib, and worn paint along the lip
    ano.push(
      paint(
        new CylinderGeometry(0.0013, 0.0013, 0.026, 6).translate(sx * outer, -0.03, -(u0 + u1) / 2),
        T.base,
      ),
    );
    ano.push(
      paint(rodZ(0.0005, u0 - 0.004, u1 + 0.004, sx * 0.0152, bottom - 0.0034, 4), T.wear, 0.3),
    );
  }
  // Dark cavity
  const wellU = (u0 + u1) / 2,
    wellLen = u1 - u0;
  plain.push(paint(block(half * 2, 0.002, wellLen, 0, top - 0.002, wellU, 0), T.dark));
  for (const sx of [-1, 1]) {
    plain.push(
      paint(block(0.0004, h, wellLen, sx * (half - 0.0002), (top + bottom) / 2, wellU, 0), T.dark),
    );
  }
  plain.push(paint(block(half * 2, h, 0.0004, 0, (top + bottom) / 2, u0 + 0.0002, 0), T.dark));
  plain.push(paint(block(half * 2, h, 0.0004, 0, (top + bottom) / 2, u1 - 0.0002, 0), T.dark));
};

/**
 * Polymer "navy" trigger group: housing with its push pins, the integral guard, a steel trigger, the selector on the
 * left with its safe / semi / auto marks, the paddle release behind the well and the push button on the right.
 */
const triggerGroup = (poly: BufferGeometry[], gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const half = 0.0142;
  poly.push(
    paint(
      side(
        [
          [-0.1, -0.011],
          [0.044, -0.011],
          [0.044, -0.028],
          [0.034, -0.032],
          [-0.045, -0.034],
          [-0.088, -0.034],
          [-0.1, -0.025],
        ],
        -half,
        half,
        0.0012,
      ),
      T.base,
      0.06,
    ),
  );
  poly.push(
    paint(
      side(
        [
          [-0.046, -0.031],
          [0.036, -0.031],
          [0.036, -0.046],
          [0.024, -0.064],
          [-0.032, -0.064],
          [-0.047, -0.054],
        ],
        -0.0055,
        0.0055,
        0.0009,
        [
          [
            [-0.036, -0.038],
            [-0.04, -0.05],
            [-0.028, -0.058],
            [0.02, -0.058],
            [0.029, -0.045],
            [0.029, -0.038],
          ],
        ],
      ),
      T.base,
      0.06,
    ),
  );
  gun.push(
    paint(
      side(
        [
          [-0.0135, -0.033],
          [-0.0085, -0.033],
          [-0.0102, -0.043],
          [-0.0152, -0.0525],
          [-0.0195, -0.0515],
          [-0.0155, -0.043],
        ],
        -0.003,
        0.003,
        0.0004,
      ),
      T.steel,
    ),
  );
  // Paddle release behind the well, ridged on its rear face
  gun.push(
    paint(
      side(
        [
          [0.0375, -0.03],
          [0.0438, -0.03],
          [0.0442, -0.047],
          [0.0415, -0.0555],
          [0.0368, -0.0548],
          [0.038, -0.047],
        ],
        -0.007,
        0.007,
        0.0006,
      ),
      T.steel,
    ),
  );
  for (const y of [-0.05, -0.0525]) {
    gun.push(paint(block(0.012, 0.0008, 0.0008, 0, y, 0.0372, 0), T.bright));
  }
  for (const sx of [-1, 1]) {
    const face = sx * half;
    for (const [u, y] of [
      [-0.092, -0.019],
      [0.028, -0.021],
    ] as const) {
      gun.push(paint(pin(0.0023, 0.0012, face + sx * 0.0005, y, u, 8), T.steel));
      plain.push(paint(pin(0.0008, 0.0014, face + sx * 0.0006, y, u, 5), T.dark));
    }
  }
  // Push button on the right, behind the well
  gun.push(paint(pin(0.0026, 0.002, half + 0.0009, -0.0165, 0.04, 10), T.steel));
  // Selector on the left: hub and lever, pointing at fully automatic
  const hu = -0.03,
    hy = -0.021,
    lf = -half - 0.0009;
  gun.push(paint(pin(0.0042, 0.0018, lf, hy, hu, 10), T.steel));
  gun.push(
    paint(
      side(
        [
          [hu - 0.002, hy - 0.0025],
          [hu + 0.0145, hy + 0.0018],
          [hu + 0.0158, hy + 0.0045],
          [hu + 0.0146, hy + 0.0058],
          [hu - 0.002, hy + 0.0025],
        ],
        lf - 0.0026,
        lf - 0.0008,
        0.0004,
      ),
      T.steel,
    ),
  );
  for (const [a, tone] of [
    [1.75, T.white],
    [0.95, T.red],
    [0.42, T.red],
    [0.3, T.red],
  ] as const) {
    plain.push(
      paint(
        block(
          0.0004,
          0.0018,
          0.0018,
          -half - 0.0002,
          hy + Math.sin(a) * 0.0095,
          hu + Math.cos(a) * 0.0095,
          0,
        ),
        tone,
      ),
    );
  }
};

/** Pistol grip of the trigger group: finger grooves down the front strap, a palm swell and stippled side panels. */
const grip = (poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const half = 0.0135,
    outline: P2[] = [];
  for (let i = 0; i <= 12; i += 1) {
    const t = i / 12,
      groove = t > 0.12 && t < 0.92 ? 0.0028 * Math.sin(((t - 0.12) / 0.8) * Math.PI * 3) ** 2 : 0;
    outline.push([-0.042 - 0.022 * t - groove, -0.033 - 0.085 * t]);
  }
  outline.push(
    [-0.066, -0.124],
    [-0.071, -0.127],
    [-0.097, -0.127],
    [-0.102, -0.12],
    [-0.099, -0.1],
    [-0.093, -0.07],
    [-0.09, -0.05],
    [-0.089, -0.033],
  );
  poly.push(paint(side(outline, -half, half, 0.0024), T.base, 0.05));
  const panel: P2[] = [
    [-0.058, -0.05],
    [-0.062, -0.08],
    [-0.068, -0.11],
    [-0.092, -0.11],
    [-0.089, -0.08],
    [-0.086, -0.05],
  ];
  for (const sx of [-1, 1]) {
    plain.push(paint(side(panel, ...skin(sx, half - 0.0004, 0.0008), 0.0003), T.rubber, 0.3));
    let row = 0;
    for (let y = -0.053; y > -0.108; y -= 0.0048, row += 1) {
      for (let u = -0.09 + (row % 2) * 0.0025; u < -0.056; u += 0.005) {
        if (inside([u + 0.0016, y], panel) && inside([u - 0.0016, y], panel)) {
          plain.push(paint(bump(sx, half + 0.0004, y, u, 0.0016, 0.0008), T.rubber, 0.4));
        }
      }
    }
  }
};

/** Collapsed A3 stock: polymer end cap with its latch, twin steel rails in the receiver grooves, buttplate and pad. */
const stock = (
  ano: BufferGeometry[],
  gun: BufferGeometry[],
  poly: BufferGeometry[],
  plain: BufferGeometry[],
) => {
  poly.push(
    paint(section(rounded(0, 0.0075, 0.0178, 0.0205, 3.5, 20), -0.106, -0.094, 0.0012), T.base),
  );
  poly.push(paint(block(0.009, 0.004, 0.013, 0, 0.0295, -0.099, 0.0008), T.base));
  plain.push(paint(block(0.0094, 0.0006, 0.002, 0, 0.0316, -0.103, 0), T.dark));
  const railY = 0.0162,
    buttU = -0.153;
  for (const sx of [-1, 1]) {
    const [x0, x1] = skin(sx, REC.half - 0.0002, 0.0028),
      railFront = -0.006;
    gun.push(
      paint(
        block(
          x1 - x0,
          0.0055,
          railFront + 0.106,
          (x0 + x1) / 2,
          railY,
          (railFront - 0.106) / 2,
          0.0005,
        ),
        T.steel,
      ),
    );
    // Behind the cap the rails bend down to the buttplate's yoke
    gun.push(
      paint(
        side(
          [
            [-0.105, railY - 0.00275],
            [-0.105, railY + 0.00275],
            [buttU, 0.0068],
            [buttU, 0.0013],
          ],
          x0,
          x1,
          0.0005,
        ),
        T.steel,
      ),
    );
    gun.push(
      paint(
        rodZ(0.0004, -0.104, railFront - 0.002, sx * (x1 + 0.0001), railY + 0.0024, 4),
        T.wear,
        0.3,
      ),
    );
  }
  // Buttplate: steel frame with a yoke, rubber pad (rear face at z = 0.1645) with grooves
  ano.push(paint(block(0.04, 0.008, 0.006, 0, 0.004, buttU + 0.001, 0.0008), T.base));
  ano.push(
    paint(
      side(
        [
          [buttU + 0.001, 0.031],
          [buttU - 0.002, 0.0355],
          [-0.1605, 0.0355],
          [-0.1605, -0.0585],
          [-0.157, -0.062],
          [buttU + 0.001, -0.057],
        ],
        -0.0185,
        0.0185,
        0.0012,
      ),
      T.base,
      0.07,
    ),
  );
  plain.push(
    paint(
      side(
        [
          [-0.16, 0.0345],
          [-0.1645, 0.0335],
          [-0.1645, -0.0595],
          [-0.16, -0.061],
        ],
        -0.0178,
        0.0178,
        0.0009,
      ),
      T.rubber,
    ),
  );
  for (let i = 0; i < 8; i += 1) {
    plain.push(paint(block(0.031, 0.0008, 0.0004, 0, 0.027 - i * 0.011, -0.1647, 0), T.dark));
  }
  for (const sx of [-1, 1]) {
    gun.push(paint(pin(0.0018, 0.0008, sx * 0.0186, 0.004, -0.157, 6), T.steel));
    ano.push(paint(rodZ(0.0006, -0.16, -0.153, sx * 0.0178, 0.0345, 4), T.wear, 0.3));
  }
};

/** Charging handle (moves on reload): a stem out of the slot and the folded paddle with its knob and knurling. */
const chargingHandle = (parts: BufferGeometry[]) => {
  const [hx, hy, hz] = SMG.handlePos,
    u = -hz;
  parts.push(paint(block(0.0075, 0.0042, 0.0062, -0.0128, hy, u, 0.0005), T.steel));
  parts.push(
    paint(
      side(
        [
          [u - 0.004, hy - 0.004],
          [u + 0.019, hy - 0.0032],
          [u + 0.0235, hy - 0.0016],
          [u + 0.025, hy + 0.0004],
          [u + 0.0235, hy + 0.0024],
          [u + 0.019, hy + 0.0036],
          [u - 0.004, hy + 0.004],
        ],
        hx - 0.0006,
        hx + 0.0066,
        0.0008,
      ),
      T.steel,
    ),
  );
  parts.push(paint(pin(0.0036, 0.0034, hx - 0.0016, hy + 0.0004, u + 0.021, 10), T.steel));
  for (let i = 0; i < 5; i += 1) {
    parts.push(
      paint(block(0.0008, 0.0064, 0.0009, hx - 0.0008, hy, u + 0.001 + i * 0.0028, 0), T.bright),
    );
  }
};

/** Bolt carrier seen through the port: bevelled body, bright face, extractor and rear serrations. */
const bolt = (parts: BufferGeometry[]) => {
  const y = SMG.eject[1];
  parts.push(paint(block(0.0072, 0.012, 0.04, 0.0118, y, 0.02, 0.0007), T.bright));
  parts.push(paint(block(0.0026, 0.0028, 0.01, 0.0158, y + 0.0028, 0.034, 0.0003), T.steel));
  parts.push(paint(block(0.0074, 0.0052, 0.0016, 0.0118, y, 0.0405, 0.0003), T.steel));
  for (let i = 0; i < 4; i += 1) {
    parts.push(paint(block(0.0006, 0.0096, 0.0012, 0.0157, y, 0.003 + i * 0.0026, 0), T.steel));
  }
};

/**
 * Curved 30-round magazine (local to SMG.magPos): straight for SMG.magUpper, then an arc bending forward (its rake at
 * the floorplate about twice SMG.magRake, whose chord it follows), one side outline, a pressed rib down each side, a
 * floorplate with a toe and the feed lips.
 */
const magazine = (parts: BufferGeometry[]) => {
  const d = 0.013,
    half = SMG.magHalf,
    straight = 0.002 + SMG.magUpper,
    end = 0.002 + SMG.magLen,
    bend = 0.46,
    radius = (end - straight) / bend;
  /** Point at length s down the centreline, offset n toward the rear (n < 0 toward the front). */
  const at = (s: number, n: number): P2 => {
    if (s <= straight) return [-n, 0.002 - s];
    const th = Math.min(s - straight, end - straight) / radius,
      over = Math.max(0, s - end),
      c = Math.cos(th),
      sn = Math.sin(th);
    return [radius * (1 - c) + over * sn - n * c, -SMG.magUpper - radius * sn - over * c - n * sn];
  };
  const steps = [
    0,
    straight,
    ...Array.from({ length: 7 }, (_, k) => straight + ((k + 1) / 7) * (end - straight)),
  ];
  const body: P2[] = [...steps.map((s) => at(s, d)), ...[...steps].reverse().map((s) => at(s, -d))];
  parts.push(paint(side(body, -half, half, 0.0014), T.base, 0.06));
  // Pressed rib down each side, following the curve
  const ribSteps = steps.filter((s) => s > 0.012 && s < end - 0.014);
  ribSteps.unshift(0.012);
  ribSteps.push(end - 0.014);
  const rib: P2[] = [
    ...ribSteps.map((s) => at(s, 0.0028)),
    ...[...ribSteps].reverse().map((s) => at(s, -0.0028)),
  ];
  for (const sx of [-1, 1]) {
    parts.push(paint(side(rib, ...skin(sx, half, 0.0008), 0.0003), T.rib, 0.08));
  }
  // Floorplate with a forward toe to pull on
  parts.push(
    paint(
      side(
        [
          at(end - 0.006, d + 0.0012),
          at(end + 0.0025, d + 0.0012),
          at(end + 0.0025, -d - 0.003),
          at(end - 0.002, -d - 0.0045),
          at(end - 0.006, -d - 0.0045),
        ],
        -half - 0.0012,
        half + 0.0012,
        0.001,
      ),
      T.dim,
    ),
  );
  // Feed lips
  for (const sx of [-1, 1]) {
    const lip: P2[] = [
      [sx * half, 0.0],
      [sx * 0.0052, 0.0],
      [sx * 0.0052, 0.003],
      [sx * 0.0064, 0.005],
      [sx * half, 0.005],
    ];
    parts.push(paint(section(sx > 0 ? lip.reverse() : lip, -0.012, 0.011, 0.0004), T.base));
  }
};

/** 9 mm cartridge at the feed lips: straight brass case and a round-nose copper bullet. */
const round = (parts: BufferGeometry[]) => {
  const base = -0.0105,
    caseEnd = 0.0045,
    tip = 0.0135,
    r = 0.0049,
    br = 0.0045,
    brass: P2[] = [
      [0, base],
      [r, base],
      [r, base + 0.0009],
      [0.0042, base + 0.0013],
      [0.0042, base + 0.0021],
      [r, base + 0.0026],
      [r, caseEnd],
    ],
    copper: P2[] = [[br, caseEnd]];
  for (let k = 1; k <= 4; k += 1) {
    const a = (k / 4) * (Math.PI / 2);
    copper.push([
      k === 4 ? 0 : br * Math.cos(a),
      caseEnd + 0.0035 + (tip - caseEnd - 0.0035) * Math.sin(a),
    ]);
  }
  parts.push(paint(lathe(brass, 0, -0.0045, 10), T.brass));
  parts.push(paint(lathe(copper, 0, -0.0045, 10), T.copper));
};

export function buildSmgModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [],
    boltParts: BufferGeometry[] = [],
    magParts: BufferGeometry[] = [],
    roundParts: BufferGeometry[] = [],
    handleParts: BufferGeometry[] = [];
  receiver(ano, gun, plain);
  cockingTube(ano, plain);
  rearSight(ano, gun, plain);
  frontSight(ano, gun);
  barrel(gun);
  handguard(poly, gun, plain);
  magwell(ano, plain);
  triggerGroup(poly, gun, plain);
  grip(poly, plain);
  stock(ano, gun, poly, plain);
  chargingHandle(handleParts);
  bolt(boltParts);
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

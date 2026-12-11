/**
 * Procedural first-person model for the M87 Breacher, modelled on a classic police pump gun of the 870 pattern
 * (tactical black furniture, extended magazine tube).
 *
 * Silhouette: a smooth machined steel receiver with a rounded crown, ejection port right and loading port below,
 * a round ribbed pump on the magazine tube, a plain 18.5" barrel whose ring clamps the tube, a tube extension with
 * a barrel clamp, a receiver-mounted ghost ring and a front ramp with a bead, a side saddle of shells, a cross-bolt
 * safety and slide release in the trigger plate, and a solid pistol-grip buttstock with a recoil pad.
 *
 * Uses `RifleGeometries` material channels:
 * - `gun` blued / phosphated steel (receiver, barrel, tube, sights, pins, brass bead and shell heads via a strong tint);
 * - `ano` black coated parts (side-saddle plate);
 * - `poly` black synthetic furniture (pistol-grip stock, trigger guard, saddle strap);
 * - `plain` matte (dark cavities, rubber, coloured shell hulls);
 * - `handle` the sliding pump forend + action bars (travels along +Z by `boltTravel` on every pump cycle);
 * - `bolt` the breech bolt visible inside the right ejection port;
 * - `mag` + `round` a single 12-gauge shell fed into the bottom loading port during tube reload
 *   (local to `SHOTGUN.magPos`, hull forward / brass rearward).
 *
 * Coordinates: metres, barrel toward −Z, +Y up; `u` below is the distance forward (u = −z).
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

export const SHOTGUN = {
  name: 'M87 Breacher',
  muzzle: [0, 0.008, -0.578] as const,
  eject: [0.022, 0.008, -0.035] as const,
  sightY: 0.048,
  magPos: [0, -0.032, -0.055] as const,
  boltTravel: 0.088,
  grip: [0, -0.095, 0.072] as const,
  foregrip: [-0.018, -0.044, -0.305] as const,
  handlePos: [-0.024, -0.018, -0.305] as const,
} as const;

type P2 = readonly [number, number];

// ---------------------------------------------------------------------------------------------
// Geometry helpers (same conventions as rifle-model.ts, whose copies are private to that file)

const X = new Vector3(1, 0, 0),
  Y = new Vector3(0, 1, 0),
  Z = new Vector3(0, 0, 1),
  FWD = new Vector3(0, 0, -1);

const place = (geo: BufferGeometry, ex: Vector3, ey: Vector3, ez: Vector3, o: Vector3) =>
  geo.applyMatrix4(new Matrix4().makeBasis(ex, ey, ez).setPosition(o));

const extrude = (
  outline: readonly P2[],
  depth: number,
  bevel: number,
  holes: readonly (readonly P2[])[] = [],
) => {
  // Parts with holes keep the authored bevel: a wider one grows them outward and can close thin walls over the holes
  const b = Math.min(holes.length ? bevel : bevel * EDGE_SOFTEN, depth / 3);
  const shape = new Shape(filletOutline(outline, 2 * b).map(([x, y]) => new Vector2(x, y)));
  for (const h of holes)
    shape.holes.push(new Path(filletOutline(h, 2 * b).map(([x, y]) => new Vector2(x, y))));
  const geo = new ExtrudeGeometry(shape, {
    depth: Math.max(1e-5, depth - 2 * b),
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelOffset: holes.length ? 0 : -b,
    bevelSegments: EDGE_SEGMENTS,
    curveSegments: 4,
  });
  return creaseNormals(geo.translate(0, 0, b));
};

/** Side profile (u forward, y up) extruded across x0..x1. */
const side = (
  o: readonly P2[],
  x0: number,
  x1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(o, x1 - x0, bevel, holes), FWD, Y, X, new Vector3(x0, 0, 0));

/** Cross-section (x, y) extruded along the barrel from u0 to u1. */
const section = (
  o: readonly P2[],
  u0: number,
  u1: number,
  bevel = 0.0008,
  holes: readonly (readonly P2[])[] = [],
) => place(extrude(o, u1 - u0, bevel, holes), X, Y, Z, new Vector3(0, 0, -u1));

/** Lathe of [radius, u] around an axis parallel to the barrel through (x, y); a profile in increasing u faces outward. */
const lathe = (profile: readonly P2[], x = 0, y = 0, segs = 16) =>
  place(
    new LatheGeometry(
      profile.map(([r, u]) => new Vector2(r, u)),
      segs,
    ),
    X,
    FWD,
    Y,
    new Vector3(x, y, 0),
  );

/** Rounded rectangle outline; r = 0 gives a plain rectangle. */
const rrect = (a0: number, a1: number, b0: number, b1: number, r: number): P2[] => {
  if (r <= 0) {
    return [
      [a0, b0],
      [a1, b0],
      [a1, b1],
      [a0, b1],
    ];
  }
  const pts: P2[] = [];
  const corners: readonly (readonly [number, number, number])[] = [
    [a1 - r, b0 + r, -Math.PI / 2],
    [a1 - r, b1 - r, 0],
    [a0 + r, b1 - r, Math.PI / 2],
    [a0 + r, b0 + r, Math.PI],
  ];
  for (const [ca, cb, start] of corners) {
    for (let k = 0; k <= 2; k += 1) {
      const t = start + (k / 2) * (Math.PI / 2);
      pts.push([ca + Math.cos(t) * r, cb + Math.sin(t) * r]);
    }
  }
  return pts;
};

/** Bevelled box centred at (x, y, u). */
const block = (w: number, h: number, d: number, x: number, y: number, u: number, bevel = 0.0006) =>
  section(rrect(x - w / 2, x + w / 2, y - h / 2, y + h / 2, 0), u - d / 2, u + d / 2, bevel);

/** Short cylinder along x (pin, screw, cross-bolt) centred at (x, y, u). */
const pin = (r: number, len: number, x: number, y: number, u: number, seg = 8) =>
  new CylinderGeometry(r, r, len, seg).rotateZ(Math.PI / 2).translate(x, y, -u);

/** Flat [a0, b0, a1, b1, ...] to outline points. */
const pts = (v: readonly number[]): P2[] =>
  Array.from({ length: v.length / 2 }, (_, k) => [v[2 * k]!, v[2 * k + 1]!] as P2);

const circle = (cx: number, cy: number, r: number, n: number): P2[] =>
  Array.from({ length: n }, (_, k) => {
    const t = (k / n) * Math.PI * 2;
    return [cx + Math.cos(t) * r, cy + Math.sin(t) * r] as P2;
  });

/** Swivel loop: a thin ring in the side plane centred at (u, y). */
const loop = (u: number, y: number) =>
  side(circle(u, y, 0.0058, 10), -0.0012, 0.0012, 0, [circle(u, y, 0.0036, 10)]);

// ---------------------------------------------------------------------------------------------
// Finish: the vertex tint multiplies the dark material colour (create.ts), so > 1 brightens.
// `plain` is a white matte material: its tints are real colours.

const TONE = {
  steel: [1.55, 1.57, 1.66],
  barrel: [1.2, 1.2, 1.26],
  dark: [0.8, 0.8, 0.84],
  bright: [4.2, 4.2, 4.4],
  rail: [2.4, 2.4, 2.5],
  coat: [1.05, 1.07, 1.12],
  poly: [1.0, 1.0, 1.02],
  brass: [13, 9.6, 4.6],
  hole: [0.018, 0.018, 0.02],
  rubber: [0.05, 0.05, 0.053],
  hullRed: [0.5, 0.06, 0.045],
  hullGreen: [0.1, 0.24, 0.1],
  hullOrange: [0.8, 0.3, 0.05],
  safetyRed: [0.62, 0.05, 0.04],
  shell: [1, 1, 1],
} as const satisfies Record<string, RGB>;

/** Multiply the vertex colours of `geo` by `k(i)`. */
const tintBy = (geo: BufferGeometry, k: (i: number) => number) => {
  const col = geo.getAttribute('color');
  if (!col) return geo;
  const arr = col.array as Float32Array;
  for (let i = 0; i < col.count; i += 1) {
    const f = k(i);
    arr[i * 3] = arr[i * 3]! * f;
    arr[i * 3 + 1] = arr[i * 3 + 1]! * f;
    arr[i * 3 + 2] = arr[i * 3 + 2]! * f;
  }
  return geo;
};

/**
 * Paint plus wear: faces whose normal lies between the extrusion axis and the sides (bevels, lathe step corners)
 * are where steel gets handled and rubbed, so they are lifted by `edge`; a slow mottle breaks up big flats.
 */
const finish = (geo: BufferGeometry, base: RGB, axis: 0 | 1 | 2, edge = 2.3, grain = 0.07) => {
  paint(geo, base, grain);
  const n = geo.getAttribute('normal'),
    p = geo.getAttribute('position');
  if (!n || !p) return geo;
  return tintBy(geo, (i) => {
    const c = Math.abs(axis === 0 ? n.getX(i) : axis === 1 ? n.getY(i) : n.getZ(i));
    const mottle =
      1 +
      0.1 * Math.sin(p.getX(i) * 61 + p.getZ(i) * 23) * Math.sin(p.getY(i) * 83 - p.getZ(i) * 37);
    return (c > 0.14 && c < 0.93 ? edge : 1) * mottle;
  });
};

// ---------------------------------------------------------------------------------------------
// Parts

/** Receiver half width. */
const W = 0.019;
/** Loading port half width (x); catalog.test.ts casts rays up this cavity. */
const PORT = 0.0115;

/** Top corners of a cross-section rounded with radius r (bottom corners square). */
const crown = (x: number, y0: number, y1: number, r: number): P2[] => {
  const out: P2[] = [
    [x, y0],
    [x, y1 - r],
  ];
  for (let k = 1; k <= 4; k += 1) {
    const t = (k / 5) * (Math.PI / 2);
    out.push([x - r + Math.cos(t) * r, y1 - r + Math.sin(t) * r]);
  }
  for (let k = 0; k <= 5; k += 1) {
    const t = Math.PI / 2 + (k / 5) * (Math.PI / 2);
    out.push([-x + r + Math.cos(t) * r, y1 - r + Math.sin(t) * r]);
  }
  out.push([-x, y0]);
  return out;
};

/**
 * Machined steel receiver: two flat walls (the right one with the ejection port) around a core notched for the
 * loading port, under a crown whose rounded shoulders run the full length; the flat front face meets the barrel.
 */
const receiver = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const top = 0.034,
    shoulder = 0.022,
    bot = -0.026;
  // The lower front steps back to u = 0.128 so the pump clears it at full travel.
  const wall: P2[] = [
    [-0.088, bot],
    [0.128, bot],
    [0.128, 0.002],
    [0.136, 0.005],
    [0.142, 0.009],
    [0.142, shoulder + 0.002],
    [-0.088, shoulder + 0.002],
  ];
  const core: P2[] = [
    [-0.088, bot],
    [0.022, bot],
    [0.022, -0.004],
    [0.088, -0.004],
    [0.088, bot],
    ...wall.slice(1),
  ];
  const ejection = rrect(0.003, 0.067, -0.0015, 0.0175, 0.003);
  gun.push(finish(side(wall, PORT, W, 0.0012, [ejection]), TONE.steel, 0, 2.4));
  gun.push(finish(side(wall, -W, -PORT, 0.0012), TONE.steel, 0, 2.4));
  gun.push(finish(side(core, -PORT - 0.0002, PORT + 0.0002, 0), TONE.steel, 0));
  gun.push(
    finish(section(crown(W, shoulder, top, 0.0085), -0.088, 0.142, 0.0014), TONE.steel, 2, 2.4),
  );
  // Dark interiors: ejection port backing, loading port roof and liners
  plain.push(paint(block(0.0008, 0.019, 0.064, PORT - 0.0002, 0.008, 0.035, 0), TONE.hole));
  plain.push(paint(block(0.023, 0.0012, 0.066, 0, -0.0048, 0.055, 0), TONE.hole));
  for (const sx of [-1, 1]) {
    plain.push(
      paint(block(0.0004, 0.019, 0.066, sx * (PORT - 0.0002), -0.0145, 0.055, 0), TONE.hole),
    );
  }
  plain.push(paint(block(0.023, 0.019, 0.0004, 0, -0.0145, 0.0878, 0), TONE.hole));
  plain.push(paint(block(0.023, 0.019, 0.0004, 0, -0.0145, 0.0222, 0), TONE.hole));
  // Spring-loaded shell lifter tongue deep in the loading port
  gun.push(
    paint(
      block(0.015, 0.0022, 0.044, 0, 0, 0, 0.0004).rotateX(-0.1).translate(0, -0.0095, -0.048),
      TONE.dark,
    ),
  );
  // The two trigger-plate pins through both walls, ahead of and behind the trigger guard
  for (const [y, u] of pts([-0.019, 0.016, -0.019, -0.06])) {
    gun.push(paint(pin(0.0021, 2 * W + 0.0014, 0, y, u), TONE.bright, 0.1));
    for (const sx of [-1, 1]) {
      plain.push(paint(block(0.0003, 0.0028, 0.0006, sx * (W + 0.0007), y, u, 0), TONE.hole));
    }
  }
};

/** Receiver-mounted ghost-ring rear sight with protective ears, and a front ramp with a bead near the muzzle. */
const sights = (gun: BufferGeometry[]) => {
  const y = SHOTGUN.sightY;
  gun.push(finish(block(0.026, 0.005, 0.028, 0, 0.0365, -0.05, 0.0008), TONE.steel, 2, 2.6));
  const ear = pts([
    -0.064, 0.035, -0.036, 0.035, -0.04, 0.045, -0.046, 0.057, -0.054, 0.057, -0.06, 0.046,
  ]);
  for (const x0 of [-0.0128, 0.0086]) {
    gun.push(finish(side(ear, x0, x0 + 0.0042, 0.0008), TONE.steel, 0, 2.8));
  }
  gun.push(
    finish(
      section(circle(0, y, 0.0058, 14), -0.0525, -0.0475, 0.0007, [circle(0, y, 0.0033, 14)]),
      TONE.steel,
      2,
      2.8,
    ),
  );
  gun.push(paint(block(0.0035, 0.004, 0.004, 0, 0.0405, -0.05, 0.0004), TONE.steel));
  // Front ramp brazed to a band on the barrel near the muzzle: a sloped blade with a brass bead on top
  const by = SHOTGUN.muzzle[1];
  gun.push(finish(lathe(pts([0.0124, 0.544, 0.0124, 0.566]), 0, by, 14), TONE.steel, 2, 2.6));
  const ramp = pts([0.545, 0.019, 0.566, 0.019, 0.566, 0.024, 0.5545, 0.024]);
  gun.push(finish(side(ramp, -0.0042, 0.0042, 0.0006), TONE.steel, 0, 2.4));
  const blade = pts([
    0.547,
    0.023,
    0.565,
    0.023,
    0.5645,
    0.03,
    0.562,
    y - 0.0015,
    0.5575,
    y - 0.0015,
    0.552,
    0.03,
  ]);
  gun.push(finish(side(blade, -0.0014, 0.0014, 0.0004), TONE.steel, 0, 2.6));
  gun.push(
    finish(
      lathe(pts([0, 0.5575, 0.0021, 0.5585, 0.0021, 0.5612, 0, 0.5622]), 0, y - 0.0012, 8),
      TONE.brass,
      2,
      1.3,
      0.05,
    ),
  );
};

/** Plain cylinder-bore barrel: a stepped breech section ahead of the receiver and a crowned, hollow muzzle. */
const barrel = (gun: BufferGeometry[], plain: BufferGeometry[]) => {
  const by = SHOTGUN.muzzle[1];
  gun.push(
    finish(
      lathe(
        pts([
          0.0145, 0.13, 0.0145, 0.148, 0.0136, 0.151, 0.0128, 0.152, 0.0128, 0.165, 0.0121, 0.17,
          0.0116, 0.2, 0.0116, 0.5745, 0.0109, 0.578, 0.0094, 0.578, 0.0094, 0.568,
        ]),
        0,
        by,
        18,
      ),
      TONE.barrel,
      2,
      2.2,
    ),
  );
  plain.push(paint(lathe(pts([0.0094, 0.568, 0, 0.568]), 0, by, 14), TONE.hole, 0));
};

/**
 * Magazine tube: the factory tube held by the barrel ring forged under the barrel, an extension coupled ahead of it,
 * a two-piece barrel clamp near the muzzle and the extension cap with the front sling swivel.
 */
const tube = (gun: BufferGeometry[]) => {
  const by = SHOTGUN.muzzle[1],
    ty = -0.018;
  gun.push(finish(lathe(pts([0.0115, 0.12, 0.0115, 0.55]), 0, ty, 16), TONE.barrel, 2));
  // Barrel ring: a web hanging from the barrel that wraps the tube
  const ring: P2[] = [
    [0.0066, by],
    [-0.0066, by],
  ];
  const a0 = Math.acos(-0.0066 / 0.0138);
  for (let k = 0; k <= 10; k += 1) {
    const t = a0 + (k / 10) * (3 * Math.PI - 2 * a0);
    ring.push([Math.cos(t) * 0.0138, ty + Math.sin(t) * 0.0138]);
  }
  gun.push(finish(section(ring, 0.398, 0.413, 0.0012), TONE.barrel, 2, 2.4));
  // Extension coupling (where the factory cap was) with a knurl groove
  gun.push(
    finish(
      lathe(
        pts([
          0.0115, 0.413, 0.0128, 0.4135, 0.0128, 0.418, 0.0121, 0.419, 0.0128, 0.42, 0.0128, 0.425,
          0.0115, 0.4258,
        ]),
        0,
        ty,
        14,
      ),
      TONE.steel,
      2,
      2.6,
    ),
  );
  // Barrel clamp: a capsule band around barrel and tube, with a cross screw
  const clamp: P2[] = [];
  for (let k = 0; k <= 6; k += 1) {
    const t = (k / 6) * Math.PI;
    clamp.push([Math.cos(t) * 0.0146, by + Math.sin(t) * 0.0146]);
  }
  for (let k = 0; k <= 6; k += 1) {
    const t = Math.PI + (k / 6) * Math.PI;
    clamp.push([Math.cos(t) * 0.0146, ty + Math.sin(t) * 0.0146]);
  }
  gun.push(finish(section(clamp, 0.505, 0.519, 0.001), TONE.dark, 2, 2.8));
  gun.push(paint(pin(0.0024, 0.0322, 0, -0.005, 0.512), TONE.bright, 0.1));
  // Extension cap with a swivel stud underneath
  gun.push(
    finish(
      lathe(pts([0.0115, 0.549, 0.0127, 0.55, 0.0127, 0.566, 0.0112, 0.569, 0, 0.5695]), 0, ty, 12),
      TONE.steel,
      2,
      2.6,
    ),
  );
  gun.push(paint(block(0.005, 0.005, 0.008, 0, ty - 0.0145, 0.558, 0.0005), TONE.steel));
  gun.push(finish(loop(0.558, ty - 0.0225), TONE.steel, 0, 1, 0.1));
};

/** Pistol grip of the stock with stippled panels, the trigger plate's guard, trigger and cross-bolt safety. */
const gripGroup = (gun: BufferGeometry[], poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const rake = 0.34,
    o: P2 = [-0.026, -0.024],
    d: P2 = [-Math.sin(rake), -Math.cos(rake)],
    n: P2 = [-Math.cos(rake), Math.sin(rake)];
  // s runs down the rake, t from the front strap back
  const g = (s: number, t: number): P2 => [o[0] + s * d[0] + t * n[0], o[1] + s * d[1] + t * n[1]];
  const outline: P2[] = [
    g(-0.003, 0),
    g(0.02, -0.0015),
    g(0.045, 0.0012),
    g(0.07, -0.0012),
    g(0.092, -0.0022),
    g(0.1, 0.002),
    g(0.1, 0.046),
    g(0.07, 0.047),
    g(0.035, 0.0445),
    g(0.012, 0.049),
    g(-0.003, 0.051),
  ];
  poly.push(finish(side(outline, -0.0145, 0.0145, 0.0022), TONE.poly, 0, 1.7));
  const panel: P2[] = [g(0.02, 0.008), g(0.088, 0.008), g(0.088, 0.039), g(0.02, 0.039)];
  for (const x0 of [-0.0154, 0.0142]) {
    plain.push(finish(side(panel, x0, x0 + 0.0012, 0.0004), TONE.rubber, 0, 1.6, 0.3));
  }
  const cap: P2[] = [g(0.094, 0.003), g(0.101, 0.003), g(0.101, 0.044), g(0.094, 0.044)];
  plain.push(finish(side(cap, -0.015, 0.015, 0.0006), TONE.rubber, 0, 1.4));
  const guard = pts([
    0.018, -0.0255, 0.017, -0.036, 0.011, -0.046, 0.0, -0.0505, -0.031, -0.0505, -0.031, -0.0255,
  ]);
  const guardHole = pts([
    -0.02, -0.029, -0.02, -0.0465, -0.0005, -0.0465, 0.008, -0.043, 0.0125, -0.0365, 0.0135, -0.029,
  ]);
  poly.push(finish(side(guard, -0.0058, 0.0058, 0.0012, [guardHole]), TONE.poly, 0, 1.8));
  const trigger = pts([
    -0.001, -0.028, 0.0045, -0.028, 0.0052, -0.034, 0.0042, -0.0395, 0.0012, -0.0435, -0.0022,
    -0.044, -0.0002, -0.0395, 0.0006, -0.034,
  ]);
  gun.push(finish(side(trigger, -0.0028, 0.0028, 0.0006), TONE.steel, 0, 2.6));
  // Cross-bolt safety through the guard's rear web, red band on the left (fire) side
  gun.push(paint(pin(0.0026, 0.0186, 0, -0.0335, -0.0255, 10), TONE.steel, 0.08));
  plain.push(paint(pin(0.00265, 0.0016, -0.0082, -0.0335, -0.0255, 10), TONE.safetyRed, 0.04));
};

/** Solid synthetic buttstock flowing into the pistol grip, recoil pad with spacer and rear sling swivel stud. */
const stock = (gun: BufferGeometry[], poly: BufferGeometry[], plain: BufferGeometry[]) => {
  const outline = pts([
    -0.084, -0.026, -0.084, 0.024, -0.1, 0.0252, -0.1575, 0.0232, -0.1575, -0.05, -0.14, -0.0512,
    -0.112, -0.048, -0.094, -0.043, -0.08, -0.037, -0.072, -0.026,
  ]);
  poly.push(finish(side(outline, -0.0168, 0.0168, 0.0028), TONE.poly, 0, 1.7));
  // Comb line: a shallow raised cheek ridge along the top
  poly.push(finish(block(0.022, 0.003, 0.06, 0, 0.0245, -0.128, 0.0012), TONE.poly, 1, 1.5));
  const padOutline = (inset: number): P2[] => {
    const x = 0.0172 - inset,
      y0 = -0.0515 + inset,
      y1 = 0.0245 - inset,
      c = 0.005;
    return [
      [-x + c, y0],
      [x - c, y0],
      [x, y0 + c],
      [x, y1 - c],
      [x - c, y1],
      [-x + c, y1],
      [-x, y1 - c],
      [-x, y0 + c],
    ];
  };
  // Spacer, pad body, then a slightly inset butt face (maxZ stays < 0.17)
  plain.push(paint(section(padOutline(0.0004), -0.1595, -0.1575, 0), [0.03, 0.03, 0.032], 0.1));
  plain.push(paint(section(padOutline(0), -0.1662, -0.1595, 0.0008), TONE.rubber, 0.2));
  plain.push(paint(section(padOutline(0.0018), -0.1672, -0.1662, 0), [0.04, 0.04, 0.043], 0.2));
  gun.push(paint(block(0.006, 0.005, 0.009, 0, -0.053, -0.138, 0.0005), TONE.steel));
  gun.push(finish(loop(-0.138, -0.0612), TONE.steel, 0, 1, 0.1));
};

/** Slide (action bar lock) release lever on the left of the trigger plate, just ahead of the guard. */
const slideRelease = (gun: BufferGeometry[]) => {
  const lever = pts([
    0.012, -0.0262, 0.024, -0.0262, 0.0235, -0.0292, 0.017, -0.0335, 0.012, -0.0335,
  ]);
  gun.push(finish(side(lever, -0.0068, -0.0048, 0.0004), TONE.steel, 0, 2.6));
};

/**
 * 12-gauge shell profile: brass head (rim, tapered head) at low u and a crimped plastic hull ahead of it;
 * u runs from the brass base (-0.0265) to the crimp (0.0325), which is z 0.0265 .. -0.0325 when unrotated.
 */
const shellProfile = (r: number): { brass: P2[]; hull: P2[] } => {
  const hr = r * 0.955;
  return {
    brass: [
      [0, -0.0265],
      [r + 0.0007, -0.0265],
      [r + 0.0007, -0.0246],
      [r, -0.0132],
    ],
    hull: [
      [hr, -0.0134],
      [hr, 0.029],
      [hr * 0.62, 0.0322],
      [0, 0.0322],
    ],
  };
};

/** Side saddle on the left wall: coated plate, five lathed shells (brass up) and a polymer retaining strap. */
const sideSaddle = (
  ano: BufferGeometry[],
  gun: BufferGeometry[],
  poly: BufferGeometry[],
  plain: BufferGeometry[],
) => {
  const plateX = -W - 0.0032;
  ano.push(
    finish(side(rrect(-0.006, 0.112, -0.025, 0.031, 0.004), plateX, -W, 0.0008), TONE.coat, 0, 2.6),
  );
  for (const u of [0.006, 0.1]) {
    gun.push(paint(pin(0.0024, 0.0012, plateX - 0.0005, 0.024, u), TONE.bright, 0.1));
  }
  const r = 0.0088,
    sx = plateX - r,
    hulls = [TONE.hullRed, TONE.hullRed, TONE.hullRed, TONE.hullGreen, TONE.hullOrange];
  const { brass, hull } = shellProfile(r);
  hulls.forEach((tone, i) => {
    const u = 0.0085 + i * 0.0215;
    const stand = (geo: BufferGeometry) => geo.rotateX(-Math.PI / 2).translate(sx, 0.0025, -u);
    gun.push(finish(stand(lathe(brass, 0, 0, 10)), TONE.brass, 1, 1.25, 0.06));
    plain.push(finish(stand(lathe(hull, 0, 0, 10)), tone, 1, 1, 0.1));
  });
  const front = plateX - 2 * r;
  poly.push(
    finish(
      side(rrect(-0.006, 0.112, -0.007, 0.004, 0.0015), front - 0.0016, front, 0.0005),
      TONE.poly,
      0,
      1.8,
    ),
  );
  for (const u of [-0.0045, 0.1105]) {
    poly.push(
      paint(
        block(2 * r + 0.0016, 0.011, 0.003, plateX - r - 0.0008, -0.0015, u, 0.0005),
        TONE.poly,
      ),
    );
  }
};

/** Round ribbed synthetic forend on the magazine tube with its tube nut; twin action bars run back into the receiver. */
const pump = (): BufferGeometry => {
  const ri = 0.0118,
    ty = -0.018,
    ridge = 0.0218,
    groove = 0.0196,
    lip = 0.0229;
  const prof: P2[] = [
    [ri, 0.223],
    [0.0196, 0.223],
    [0.0222, 0.2248],
    [lip, 0.229],
    [lip, 0.236],
    [ridge, 0.2395],
  ];
  for (let k = 0; k < 9; k += 1) {
    const s = 0.2415 + k * 0.0145;
    prof.push([ridge, s + 0.002], [ridge, s + 0.0085], [groove, s + 0.0102], [groove, s + 0.0128]);
  }
  prof.push(
    [ridge, 0.3735],
    [lip - 0.0004, 0.377],
    [lip - 0.0004, 0.3825],
    [0.0208, 0.3862],
    [0.0172, 0.387],
    [ri, 0.387],
  );
  const body = paint(lathe(prof, 0, 0, 16).scale(1.03, 1, 1).translate(0, ty, 0), TONE.poly, 0.1);
  // Ridge tops and lips rubbed lighter, groove floors in shadow
  const pos = body.getAttribute('position');
  if (pos) {
    tintBy(body, (i) => {
      const rr = Math.hypot(pos.getX(i) / 1.03, pos.getY(i) - ty);
      const t = Math.min(1, Math.max(0, (rr - groove) / (lip - groove)));
      return 0.5 + t * t * 1.3;
    });
  }
  const parts = [
    body,
    finish(
      lathe(
        pts([ri, 0.3868, 0.0136, 0.387, 0.0136, 0.3915, 0.0124, 0.3925, ri, 0.3925]),
        0,
        ty,
        12,
      ),
      TONE.steel,
      2,
      2.6,
    ),
  ];
  for (const s of [-1, 1]) {
    parts.push(
      finish(block(0.0016, 0.0036, 0.104, s * 0.0124, -0.0075, 0.172, 0.0003), TONE.rail, 2, 1.6),
    );
  }
  return merge(parts);
};

/** Breech bolt seen through the ejection port, with extractor claw and a firing-pin channel. */
const bolt = (): BufferGeometry =>
  merge([
    finish(block(0.0085, 0.0145, 0.06, 0.0145, 0.008, 0.035, 0.0008), TONE.steel, 2, 2.8),
    paint(block(0.0018, 0.004, 0.012, 0.0183, 0.0128, 0.058, 0.0003), TONE.bright, 0.1),
    paint(block(0.0004, 0.0016, 0.044, 0.0188, 0.0035, 0.03, 0), TONE.dark, 0.05),
  ]);

export function buildShotgunModel(): RifleGeometries {
  const ano: BufferGeometry[] = [],
    gun: BufferGeometry[] = [],
    poly: BufferGeometry[] = [],
    plain: BufferGeometry[] = [];
  receiver(gun, plain);
  sights(gun);
  barrel(gun, plain);
  tube(gun);
  slideRelease(gun);
  gripGroup(gun, poly, plain);
  stock(gun, poly, plain);
  sideSaddle(ano, gun, poly, plain);

  // Loading shell local to SHOTGUN.magPos: hull forward (z down to -0.0325), brass rearward (z up to 0.0265).
  const { brass, hull } = shellProfile(0.0083);
  return {
    ano: merge(ano),
    gun: merge(gun),
    poly: merge(poly),
    plain: merge(plain),
    bolt: bolt(),
    mag: paint(lathe(hull, 0, 0, 12), TONE.shell, 0.06),
    round: paint(lathe(brass, 0, 0, 12), TONE.shell, 0.04),
    handle: pump(),
  };
}

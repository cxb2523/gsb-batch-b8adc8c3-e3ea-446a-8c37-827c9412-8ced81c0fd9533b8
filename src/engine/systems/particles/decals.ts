/**
 * Bullet holes and focal marks: small squares placed on walls, on the ground, one grid, top of the CAP, always Accountability.
 *
 * Atlas program generation (4 x 4 g) each grid is a trace of a height field, by which colour, XIX, ML, roughness and metal degree are calculated and light is given to:
 * - Concrete: the bullet drops a conical shallow pit from the surface (5.56 mm), which is about 4-8 cm deep, 1-2 cm) and reveals a light that is not fertilized.
 *   (b) Concrete Publication, blackening of the area where the pitheads entered, a thin piece of the pit falling out, and several radioactive cracks;
 * - thin steel plate (blank plate of container 1.6-2 mm): piercing a small hole, which is torn to a few petals, and lead and gunpowder TOTAL from a hole-blank warhead
 *   (b) Blackened "striped rings" EDUCATIONAL CLASSS OF STELLOW OUT OF THE OUTSIDE
 * - Thick steel plate: unbreakable, a shallow pit, Consultancy of the pit ' s bottom, laceration of the pit along a circle, and a fall of paint around it;
 * - • Wood: Fibres at the edge of the hole are torn by a Attachment line, long, with GLOBAL PUTS;
 * - Rubber, plastics: small mouths, a round of drums; tarp, rope: a small mouth torn;
 * - Glasses: a small piece of Employee White, with a radiometric crack with a concentric crack (the shape of a bullet in a flat IGO);
 * - Soil: a dark pit; focal marks: a large piece of blast black; smoke smoke: a small circle.
 * It's full of "far away" old ones.
 */
import {
  BufferAttribute,
  BufferGeometry,
  DataTexture,
  DynamicDrawUsage,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  MeshStandardMaterial,
  NoColorSpace,
  RGBAFormat,
  SRGBColorSpace,
  Sphere,
  UnsignedByteType,
  Vector2,
  Vector3,
} from '../../three/binds';
import { saturate, smoothstep } from '../../core/prelude';
import { byte, hash01, layered } from '../../world/noise';
import { TAU, logBetween } from './sample';

type Vec = { x: number; y: number; z: number };

/**
 * Each trace: the size of the size of the world (m, square Generic).
 * The bullet hole was applied to the physical Accounting scale above; the glass: 4-6 mm flat glass was hit by a rifle, and the radiation crack reached 10-15 cm;
 * Scatter marks: grenade load (approximately 0.2 kg TNT), ground-burned approximately 2 m in diameter (shrunk with charge at blast); fumigation: a small circle of gun, vent black.
 */
export const DECALS = {
  bullet_concrete: { tiles: [0, 1], size: 0.16 },
  bullet_metal: { tiles: [2], size: 0.1 },
  bullet_metal_thick: { tiles: [3], size: 0.1 },
  bullet_wood: { tiles: [4, 5], size: 0.1 },
  bullet_soft: { tiles: [6], size: 0.035 },
  bullet_fabric: { tiles: [7], size: 0.06 },
  bullet_glass: { tiles: [8, 9], size: 0.28 },
  bullet_dirt: { tiles: [10], size: 0.14 },
  scorch: { tiles: [11, 12], size: 2 },
  soot: { tiles: [13], size: 0.25 },
} as const;
export type DecalKind = keyof typeof DECALS;

const COLS = 4;
const TILE = 128;
/** How many are left at most?*/
const CAP = 500;
/**
 * How far is it from the wall (m), with a slight slope shift: depth is 24-bit fixture, 50 m with a difference of about 1 mm between two depths,
 * Just looking at 2 mm. Enough.
 */
const LIFT = 0.002;
const SLOPE_BIAS = -1;
/**
 * The same trace is of different sizes: the warhead's speed, angle, and bone on the wall, which is equal to a logarithmic size of 20%.
 */
const SIZE_SPREAD = 1.2;
/** Put it in front of the other translucent things (glass, 163 effects): put it on the wall, then cover it.*/
const RENDER_ORDER = -1;

/** One pixel: height (m, relative to the wall, negative inward), coverage, colour, roughness, metal.*/
interface Px {
  h: number;
  a: number;
  r: number;
  g: number;
  b: number;
  rough: number;
  metal: number;
}
/** Position of IG: u, v in −1.1 (v up), (17) Radius r and angles ang, slightly grain. The size below is half wide.*/
interface At {
  u: number;
  v: number;
  r: number;
  ang: number;
  grain: number;
  tile: number;
}
const gray = (out: Px, c: number) => {
  out.r = out.g = out.b = c;
};
/** A radius of up and down a circle: base x (1 + mp x noise (angular)), at the end summaries of the angle.zz*/
const ragged = (base: number, amp: number, ang: number, seed: number) =>
  base * (1 + amp * layered(Math.cos(ang) * 2 + 5, Math.sin(ang) * 2 + 5, seed, 3) * 2);
/** Radial cracks: n, each in the vicinity of an angle ang, long Len, thinner. Returns the crack strength of 0-1.*/
const cracks = (r: number, ang: number, n: number, len: number, seed: number) => {
  let best = 0;
  for (let k = 0; k < n; k += 1) {
    const a0 = hash01(k, seed, 11) * TAU,
      reach = len * (0.5 + 0.5 * hash01(k, seed, 13)),
      // The cracks are not straight: the angles are shaking a little.
      a = a0 + 0.25 * layered(r * 4, k, seed + 7, 2),
      d = Math.abs(Math.atan2(Math.sin(ang - a), Math.cos(ang - a))) * r,
      width = 0.022 * (1 - r / reach);
    if (r < reach && width > 0) best = Math.max(best, 1 - smoothstep(0, width, d));
  }
  return best;
};

/** Concrete Orientation: The crater has a radius of about 0.4 μg wide, with margin differentials; the fragments that fall outside the pit reach about 0.6; and the radioactive Constitution.*/
const concrete = ({ r, ang, u, v, grain, tile }: At, out: Px) => {
  const rim = ragged(0.4, 0.18, ang, tile * 7 + 1),
    spall = ragged(0.58, 0.25, ang, tile * 7 + 2);
  if (r < rim) {
    const t = r / rim,
      // It's fresh light concrete; it's deep and dark in its own shadow.
      fresh = 0.62 + 0.12 * grain;
    out.h = -0.015 * (1 - t) ** 1.3 + 0.002 * grain;
    out.a = 1;
    out.r = fresh;
    out.g = fresh * 0.98;
    out.b = fresh * 0.93;
    if (t < 0.35) gray(out, fresh * (1 - 0.85 * smoothstep(0.35, 0.1, t)));
  } else if (r < spall) {
    // Fragmentation: Split by noise, light, lower, transparent.
    const chip = layered(u * 9 + 3, v * 9, 50 + tile, 2) + 0.15 * (1 - (r - rim) / (spall - rim));
    if (chip > 0.02) {
      out.a = smoothstep(0.02, 0.08, chip) * 0.9;
      out.h = -0.002;
      gray(out, 0.55 + 0.1 * grain);
    }
  }
  const c = cracks(r, ang, 5, 0.95, tile + 3);
  if (c > 0 && out.a < c) {
    out.a = Math.max(out.a, c * 0.8);
    out.h = Math.min(out.h, -0.001 * c);
    gray(out, 0.18);
  }
};

/** Blank steel plate: The hole is about Delivered 0.07 μg (7 mm) and the larders are Absenced with scar Problems, and a circle of collapsed paint shows the light steel to about 0.55.*/
const sheet = ({ r, ang }: At, out: Px) => {
  const hole = ragged(0.07, 0.15, ang, 21),
    petal = 0.07 + 0.07 * Math.max(0, Math.cos(ang * 4 + 0.7)),
    flake = ragged(0.55, 0.3, ang, 22);
  if (r < hole) {
    out.a = 1;
    out.h = -0.004;
    gray(out, 0.02);
    out.rough = 1;
  } else if (r < hole + petal) {
    out.a = 1;
    out.h = -0.003 * (1 - (r - hole) / petal);
    gray(out, 0.12);
    out.rough = 0.6;
    out.metal = 0.5;
  } else if (r < flake) {
    // Light steel, a little rusty and yellow.
    const t = (r - hole) / (flake - hole);
    out.a = smoothstep(flake, flake - 0.05, r);
    out.h = -0.0003;
    out.r = 0.75 - 0.15 * t;
    out.g = 0.73 - 0.2 * t;
    out.b = 0.7 - 0.27 * t;
    out.rough = 0.3 + 0.3 * t;
    out.metal = 1;
  }
};

/** Thick steel plate: Pocket radius 0.16, half- Pilates, pit bottom polished, pit rinsed along, surrounding paints falling to about 0.55.*/
const plate = ({ r, ang }: At, out: Px) => {
  const dent = 0.16,
    flake = ragged(0.55, 0.3, ang, 31);
  if (r < dent) {
    const t = r / dent;
    out.a = 1;
    out.h = -0.003 * (1 - t * t);
    gray(out, t > 0.75 ? 0.12 : 0.75);
    out.rough = 0.2 + 0.2 * t;
    out.metal = 1;
  } else if (r < flake) {
    out.a = smoothstep(flake, flake - 0.05, r);
    out.h = 0.0005 * (1 - (r - dent) / (flake - dent));
    gray(out, 0.5);
    out.rough = 0.45;
    out.metal = 1;
  }
};

/** Wood: Wood stripes along v, porosine torn growing (half-wide 0.12 and half-long 0.3 half-gauge), two-head stings of wood, dark hole.*/
const wood = ({ u, v, tile }: At, out: Px) => {
  const e = Math.hypot(u / 0.12, v / (0.3 + 0.08 * (tile - 4))),
    fibers = layered(u * 40, v * 3, 60 + tile, 2);
  if (e < 1 + 0.35 * fibers) {
    const t = Math.min(1, e);
    out.a = 1;
    out.h = -0.008 * (1 - t);
    // Fresh wood is lighter and yellower than the weathered surface.
    out.r = 0.62;
    out.g = 0.48;
    out.b = 0.3;
    if (t < 0.45) gray(out, 0.05);
    out.rough = 0.85;
  } else if (Math.abs(u) < 0.25 && Math.abs(v) < 0.75 && fibers > 0.12) {
    out.a = 0.9;
    out.h = 0.002;
    out.r = 0.58;
    out.g = 0.45;
    out.b = 0.28;
  }
};

/** Rubber, plastics: mouth radius 0.28 half-gauge, round to 0.5.*/
const soft = ({ r }: At, out: Px) => {
  if (r < 0.28) {
    out.a = 1;
    out.h = -0.003;
    gray(out, 0.03);
  } else if (r < 0.5) {
    out.a = smoothstep(0.5, 0.4, r);
    out.h = 0.0008 * Math.sin(((r - 0.28) / 0.22) * Math.PI);
    gray(out, 0.25);
    out.rough = 0.7;
  }
};

/** Garbage, rope: tear a little I-shaped mouth, hairy at the mouth Terminus.*/
const fabric = ({ u, v }: At, out: Px) => {
  const fray = 0.04 * layered(u * 30, v * 30, 70, 2);
  if (
    (Math.abs(v) < 0.06 + fray && u > -0.45 && u < 0.2) ||
    (Math.abs(u - 0.2) < 0.06 + fray && v > -0.35 && v < 0.06)
  ) {
    out.a = 1;
    out.h = -0.002;
    gray(out, 0.04);
  }
};

/** Glass: a small piece of crushed (white, rough, approximately 0.1 half-gauge) with a long fracture of a radioactive form plus three concentric cracks (only between a period).*/
const glass = ({ r, ang, tile }: At, out: Px) => {
  const crush = ragged(0.1, 0.3, ang, 80 + tile);
  if (r < crush) {
    out.a = 0.95;
    gray(out, 0.85);
    out.rough = 0.6;
    out.h = -0.001;
    return;
  }
  let ring = 0;
  for (const rr of [0.18, 0.33, 0.52]) {
    const rad = ragged(rr, 0.12, ang, 100 + tile + rr * 10);
    if (layered(ang * 3, rr * 10, 110 + tile, 2) > -0.05)
      ring = Math.max(ring, 1 - smoothstep(0, 0.01, Math.abs(r - rad)));
  }
  const c = Math.max(cracks(r, ang, 9, 0.98, 90 + tile), ring * 0.8);
  if (c > 0) {
    out.a = c * 0.85;
    gray(out, 0.9);
    out.rough = 0.15;
    // The glass on both sides of the crack is staggered.
    out.h = 0.0006 * c;
  }
};

/** Land: Dark pits (approximately 0.38 half-gauge) with wet soil turned around.*/
const dirt = ({ r, ang, grain }: At, out: Px) => {
  const rim = ragged(0.38, 0.2, ang, 120);
  if (r < rim) {
    out.a = 1;
    out.h = -0.02 * (1 - r / rim);
    out.r = 0.16;
    out.g = 0.12;
    out.b = 0.09;
    out.rough = 0.95;
  } else if (r < rim + 0.25) {
    const k = smoothstep(rim + 0.25, rim, r) * saturate(0.6 + grain * 2);
    out.a = k * 0.9;
    out.h = 0.004 * k;
    out.r = 0.22;
    out.g = 0.17;
    out.b = 0.12;
  }
};

/** Focal marks: The blackest in the middle, the edge fading by a piece of noise and several stripes sprayed from the centre; the sides of the grid (not cutting out the straight side).*/
const scorch = ({ r, ang, grain, tile }: At, out: Px) => {
  const edge = ragged(0.8, 0.25, ang, 130 + tile),
    streak = 0.5 + 0.5 * layered(ang * 6, 1, 140 + tile, 2);
  if (r < edge) {
    const t = r / edge;
    out.a =
      saturate((1 - t ** 1.5) * (0.75 + 0.5 * streak)) *
      saturate(0.7 + grain * 2) *
      smoothstep(1, 0.9, r);
    gray(out, 0.03 + 0.05 * t);
    out.rough = 0.95;
  }
};

/** Smoke: A little black.*/
const soot = ({ r, grain }: At, out: Px) => {
  out.a = saturate((1 - r) * 0.8 * (0.8 + grain));
  gray(out, 0.05);
  out.rough = 0.95;
};

/** Which pattern is used for each grid (by the grid in the DECALS).*/
const PAINTERS: readonly ((at: At, out: Px) => void)[] = [
  concrete,
  concrete,
  sheet,
  plate,
  wood,
  wood,
  soft,
  fabric,
  glass,
  glass,
  dirt,
  scorch,
  scorch,
  soot,
];

/** The size of a cell in the first tile gre is how wide it is.*/
const tileSize = (tile: number) =>
  Object.values(DECALS).find((d) => (d.tiles as readonly number[]).includes(tile))?.size ?? 0.1;

/** Draw a grid: Colour, ORM into an atlas, highEAR.*/
const paintTile = (tile: number, color: Uint8Array, orm: Uint8Array, height: Float32Array) => {
  const w = TILE * COLS,
    ox = (tile % COLS) * TILE,
    oy = Math.floor(tile / COLS) * TILE,
    painter = PAINTERS[tile],
    px: Px = { h: 0, a: 0, r: 0, g: 0, b: 0, rough: 0, metal: 0 },
    at: At = { u: 0, v: 0, r: 0, ang: 0, grain: 0, tile },
    // Mean color of pixels drawn from transparent pixels: do not mix colours when filtering, dropping mip
    sum = new Float64Array(4);
  for (let y = 0; y < TILE; y += 1)
    for (let x = 0; x < TILE; x += 1) {
      at.u = ((x + 0.5) / TILE) * 2 - 1;
      at.v = ((y + 0.5) / TILE) * 2 - 1;
      at.r = Math.hypot(at.u, at.v);
      at.ang = Math.atan2(at.v, at.u);
      at.grain = layered(at.u * 6, at.v * 6, 40 + tile, 3);
      px.h = px.a = px.metal = 0;
      gray(px, 0);
      px.rough = 0.9;
      painter?.(at, px);
      height[y * TILE + x] = px.h;
      const i = ((oy + y) * w + ox + x) * 4;
      color.set([byte(px.r), byte(px.g), byte(px.b), byte(px.a)], i);
      // Shade: The deeper the pit, the darker it Acceptance.
      orm.set([byte(1 + px.h * 30), byte(px.rough), byte(px.metal), 255], i);
      if (px.a > 0) {
        sum[0]! += px.r * px.a;
        sum[1]! += px.g * px.a;
        sum[2]! += px.b * px.a;
        sum[3]! += px.a;
      }
    }
  const fill = sum[3]! > 0 ? [0, 1, 2].map((k) => byte(sum[k]! / sum[3]!)) : [128, 128, 128];
  for (let y = 0; y < TILE; y += 1)
    for (let x = 0; x < TILE; x += 1) {
      const i = ((oy + y) * w + ox + x) * 4;
      if (color[i + 3] === 0) color.set(fill, i);
    }
};

/** A height algorithm by one cell (cutting line space: x along u, y along v, outward z; slope to +u and legal to -u).*/
const normalTile = (tile: number, normal: Uint8Array, height: Float32Array) => {
  const w = TILE * COLS,
    ox = (tile % COLS) * TILE,
    oy = Math.floor(tile / COLS) * TILE,
    metre = tileSize(tile) / TILE,
    at = (x: number, y: number) =>
      height[Math.min(TILE - 1, Math.max(0, y)) * TILE + Math.min(TILE - 1, Math.max(0, x))]!;
  for (let y = 0; y < TILE; y += 1)
    for (let x = 0; x < TILE; x += 1) {
      const dx = (at(x + 1, y) - at(x - 1, y)) / (2 * metre),
        dy = (at(x, y + 1) - at(x, y - 1)) / (2 * metre),
        len = Math.hypot(dx, dy, 1);
      normal.set(
        [byte(0.5 - (0.5 * dx) / len), byte(0.5 - (0.5 * dy) / len), byte(0.5 + 0.5 / len), 255],
        ((oy + y) * w + ox + x) * 4,
      );
    }
};

/** Three graphs: colour and cover (sRGB), ORM (R mask, G roughness, B metal degree), legal line.*/
const makeAtlas = () => {
  const w = TILE * COLS,
    color = new Uint8Array(w * w * 4),
    orm = new Uint8Array(w * w * 4),
    normal = new Uint8Array(w * w * 4),
    height = new Float32Array(TILE * TILE);
  for (let tile = 0; tile < COLS * COLS; tile += 1) {
    paintTile(tile, color, orm, height);
    normalTile(tile, normal, height);
  }
  const tex = (data: Uint8Array, srgb: boolean) => {
    const t = new DataTexture(data, w, w, RGBAFormat, UnsignedByteType);
    t.magFilter = LinearFilter;
    t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.colorSpace = srgb ? SRGBColorSpace : NoColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: tex(color, true), orm: tex(orm, false), normal: tex(normal, false) };
};

/**
 * Two directions in the wall, written in t, b (n is unit law): v t, u b = t x n, (b, t, n) is right hand.
 * The diamonds are facing outwards and the cleavage space of the French line is not mirrored.
 * - Gives direction to the bullet: t is a projection of it on the surface of the wall (extension of the marks while wiping) and returns the multiple length (1/ cos entry angle, maximum 2.5);
 * - Wood: the wood lines follow the long edges of the planks, and the planks in the scene (trays, shelf boards) are horizontally laid, and t takes the horizontal direction of the walls (the floor Raising any direction);
 * - The rest: 104., t.
 */
const frame = (
  n: Vec,
  dir: Vec | null,
  grain: boolean,
  rand: () => number,
  t: Vector3,
  b: Vector3,
) => {
  let stretch = 1;
  if (dir) {
    const dn = dir.x * n.x + dir.y * n.y + dir.z * n.z;
    t.set(dir.x - dn * n.x, dir.y - dn * n.y, dir.z - dn * n.z);
    stretch = Math.min(2.5, 1 / Math.max(0.4, Math.abs(dn)));
  } else t.set(0, 0, 0);
  if (grain && Math.abs(n.y) < 0.9) {
    // Walls: Horizontal direction = vertical x legal line
    t.set(n.z, 0, -n.x);
    stretch = 1;
  } else if (grain || t.lengthSq() < 1e-6) {
    const spin = rand() * TAU,
      // Any two vertical directions in the wall, spin the spin
      ref = Math.abs(n.y) < 0.9 ? b.set(0, 1, 0) : b.set(1, 0, 0),
      e1 = t
        .copy(ref)
        .cross(n as Vector3)
        .normalize(),
      e2x = n.y * e1.z - n.z * e1.y,
      e2y = n.z * e1.x - n.x * e1.z,
      e2z = n.x * e1.y - n.y * e1.x,
      c = Math.cos(spin),
      s = Math.sin(spin);
    t.set(e1.x * c + e2x * s, e1.y * c + e2y * s, e1.z * c + e2z * s);
    stretch = grain ? 1 : stretch;
  }
  t.normalize();
  b.set(t.y * n.z - t.z * n.y, t.z * n.x - t.x * n.z, t.x * n.y - t.y * n.x);
  return stretch;
};

export interface DecalOptions {
  /** The size of the mark (m, width Practice); it is not applied.*/
  size?: number | null;
  /** Direction (in Projects) from which the bullet came: the marks of the beating followed its length.*/
  dir?: Vec | null;
  /** Multiply on the colour DRC (walls dim when in the shadow).*/
  shade?: number;
  rand: () => number;
}

export const createDecals = (camera: () => Vec | null) => {
  const atlas = makeAtlas(),
    geo = new BufferGeometry(),
    attr = (n: number) => {
      const a = new BufferAttribute(new Float32Array(CAP * 4 * n), n);
      a.setUsage(DynamicDrawUsage);
      return a;
    },
    pos = attr(3),
    nor = attr(3),
    uv = attr(2),
    col = attr(3),
    index = new Uint16Array(CAP * 6),
    centers = new Float32Array(CAP * 3),
    born = new Float64Array(CAP),
    tan = new Vector3(),
    bit = new Vector3(),
    unit = new Vector3();
  // Four angles by (-,-) (-, ) (+, +) (+, −) rows, two triangles 0-2-1, 0-3-2 are counterclockwise Outside
  for (let i = 0; i < CAP; i += 1)
    index.set(
      [0, 2, 1, 0, 3, 2].map((k) => i * 4 + k),
      i * 6,
    );
  geo.setAttribute('position', pos);
  geo.setAttribute('normal', nor);
  geo.setAttribute('uv', uv);
  geo.setAttribute('color', col);
  geo.setIndex(new BufferAttribute(index, 1));
  geo.setDrawRange(0, 0);
  // It's full of scenes, and the ball is big enough: it doesn't have to be recalculated every time.
  geo.boundingSphere = new Sphere(new Vector3(), 1e4);
  const material = new MeshStandardMaterial({
    map: atlas.map,
    normalMap: atlas.normal,
    normalScale: new Vector2(1, 1),
    // A map of ORM: R mask, G roughness, B metal degree (the mass roughness, metalness is multiplied by the figure)
    aoMap: atlas.orm,
    roughnessMap: atlas.orm,
    metalnessMap: atlas.orm,
    roughness: 1,
    metalness: 1,
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: SLOPE_BIAS,
    polygonOffsetUnits: SLOPE_BIAS,
  });
  material.name = 'impact-marks';
  const mesh = Object.assign(new Mesh(geo, material), {
    name: 'impact-marks',
    renderOrder: RENDER_ORDER,
    frustumCulled: false,
    castShadow: false,
    receiveShadow: true,
    matrixAutoUpdate: false,
    visible: false,
  });
  let count = 0,
    added = 0;

  /** Which one: Not full at the end; full of two-by-two, and then how many of the biggest ones?*/
  const slot = () => {
    if (count < CAP) return count++;
    const c = camera() ?? { x: 0, y: 0, z: 0 };
    let pick = 0,
      worst = -1;
    for (let i = 0; i < CAP; i += 1) {
      const d =
          (centers[i * 3]! - c.x) ** 2 +
          (centers[i * 3 + 1]! - c.y) ** 2 +
          (centers[i * 3 + 2]! - c.z) ** 2,
        score = (d + 1) * (added - born[i]!);
      if (score > worst) {
        worst = score;
        pick = i;
      }
    }
    return pick;
  };

  const CORNERS = [
    [-1, -1],
    [-1, 1],
    [1, 1],
    [1, -1],
  ] as const;

  return {
    mesh,
    /** Paste one: p on the wall, n is the line on the wall;kind is what.*/
    add(p: Vec, n: Vec, kind: DecalKind, o: DecalOptions) {
      const spec = DECALS[kind],
        tile = spec.tiles[Math.floor(o.rand() * spec.tiles.length)]!,
        half = ((o.size ?? spec.size) * logBetween(o.rand, 1 / SIZE_SPREAD, SIZE_SPREAD)) / 2,
        unitN = unit.set(n.x, n.y, n.z).normalize(),
        stretch = frame(unitN, o.dir ?? null, kind === 'bullet_wood', o.rand, tan, bit),
        i = slot(),
        cx = p.x + unitN.x * LIFT,
        cy = p.y + unitN.y * LIFT,
        cz = p.z + unitN.z * LIFT,
        lu = half,
        lv = half * stretch,
        u0 = (tile % COLS) / COLS,
        v0 = Math.floor(tile / COLS) / COLS,
        // Half a pixel down to Grieves. Linear filters don't mix in.
        inset = 0.5 / (TILE * COLS),
        shade = o.shade ?? 1;
      centers[i * 3] = cx;
      centers[i * 3 + 1] = cy;
      centers[i * 3 + 2] = cz;
      born[i] = added++;
      for (let k = 0; k < 4; k += 1) {
        const [su, sv] = CORNERS[k]!,
          vtx = i * 4 + k;
        pos.setXYZ(
          vtx,
          cx + bit.x * su * lu + tan.x * sv * lv,
          cy + bit.y * su * lu + tan.y * sv * lv,
          cz + bit.z * su * lu + tan.z * sv * lv,
        );
        nor.setXYZ(vtx, unitN.x, unitN.y, unitN.z);
        uv.setXY(
          vtx,
          u0 + (su > 0 ? 1 / COLS - inset : inset),
          v0 + (sv > 0 ? 1 / COLS - inset : inset),
        );
        col.setXYZ(vtx, shade, shade, shade);
      }
      pos.needsUpdate = nor.needsUpdate = uv.needsUpdate = col.needsUpdate = true;
      geo.setDrawRange(0, count * 6);
      mesh.visible = true;
    },
    clear() {
      count = 0;
      geo.setDrawRange(0, 0);
      mesh.visible = false;
    },
    get count() {
      return count;
    },
  };
};

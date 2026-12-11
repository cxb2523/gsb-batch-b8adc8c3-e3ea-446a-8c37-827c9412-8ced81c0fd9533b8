/**
 * Two hands (tactical gloves) for the first person.
 *
 * Local coordinates of hands: original point on the wrist, finger to -z, hand to +y, hand to hand, hand to hand -y; right hand ( thumb to x), left hand mirror.
 * (a) The geometry of the fabric (hand, finger, wristband, sleeves) and of the armour per hand (the dome, hand backboard, rubber material);
 * The index finger that pulls the trigger has the same geometry of the two vertexes, the value of which is inserted between them.
 * Gloves: Wolves brown cloth, a deeper skin on the tip of the finger, the root of the finger and the back of the hand is a black emulsor, a cushion on the back of each finger,
 * A circle of magic wristbands and orange salad rings in the wrists; the sleeves are deep blue and the wrists are threaded.
 */
import {
  BufferAttribute,
  BufferGeometry,
  CylinderGeometry,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Shape,
  SphereGeometry,
  Vector2,
  Vector3,
} from '../../three/binds';
import { merge, paint, type RGB } from './model-kit';

/** The bends of the three joints of a single finger (radians, bending straight to the palm) and the roots of the finger open. */
export interface FingerCurl {
  base: number;
  mid: number;
  tip: number;
  spread: number;
}

export interface HandSpec {
  /** 'lift' is the mirror of the right hand. */
  side: 'right' | 'left';
  /** An index finger, middle finger, no name, small finger; null indicates that the finger is removed (the index finger of the trigger). */
  fingers: readonly (FingerCurl | null)[];
  /** The direction Compilation of the thumbs of each of the three sections (local coordinates of the right hand, not necessarily unified). */
  thumb: readonly (readonly [number, number, number])[];
  /** Length (m, 0 = no sleeve) and direction (local coordinates of right hand). */
  sleeve: number;
  forearm?: readonly [number, number, number];
}

export interface HandModel {
  fabric: BufferGeometry;
  armor: BufferGeometry;
  /** The index finger of the trigger: [Stand straight, pull down], corresponding to the vertex. */
  index?: [BufferGeometry, BufferGeometry];
}

/** Glove fabric's base colour (materials/decals.ts, 0x344332) is replaced by a linear value; the vertex colour is multiplied by it. */
const FABRIC_BASE = [0x34, 0x34, 0x32].map((c) => srgbToLinear(c / 255));
function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}
/** The desired screen colour (sRGB he Consultations Modification) times the vertex color on the base colour of Glove fabric. */
const tint = (hex: number): RGB => {
  const rgb = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255].map((c) => srgbToLinear(c / 255));
  return [rgb[0]! / FABRIC_BASE[0]!, rgb[1]! / FABRIC_BASE[1]!, rgb[2]! / FABRIC_BASE[2]!];
};

/** Glove colours: charcoal fabric, dark leather palm and fingertips, black pads, gray straps, a muted pull tab, navy sleeves. */
const TINT = {
  fabric: tint(0x4a4b4d),
  suede: tint(0x2f2c29),
  pad: tint(0x3a3a3c),
  strap: tint(0x6e6a64),
  tab: tint(0x8a5a32),
  sleeve: tint(0x2a3346),
  cuff: tint(0x1d2330),
  groove: tint(0x1c1c1d),
  /** Armored rubber material, vertex only slightly. */
  armor: [1, 1, 1.05],
} satisfies Record<string, RGB>;

/**
 * The size of the hand is measured by the ratio of the hand: the hand length PALM LEN, the medium finger length MDDDLE LEN;
 * Each finger length is equal to the middle finger of REL, with three sections at 0.49 / 0.29 / 0.22; each section is fine by 9 per cent with a factor of 0.98 cm thick.
 * Point root lined from left to right by the width of each finger (2.2 radius); drops back and forth on an arc with a radius of 6 cm (circle by thumb in the middle of hand),
 * The middle finger is the one that leans forward.
 */
const PALM_LEN = 0.095;
const MIDDLE_LEN = 0.098;
const REL = [0.92, 1, 0.94, 0.74];
const SPLIT = [0.49, 0.29, 0.22];
const BASE_R = [0.97, 1, 0.95, 0.85].map((k) => 0.0098 * k);
const BASE_X = (() => {
  const widths = BASE_R.map((r) => 2.2 * r),
    xs: number[] = [];
  let at = -widths.reduce((a, b) => a + b, 0) / 2;
  for (const w of widths) {
    xs.push(at + w / 2 + 0.001);
    at += w;
  }
  return xs;
})();
const FINGERS = REL.map((rel, i) => ({
  x: BASE_X[i]!,
  z: -0.04 - Math.sqrt(0.06 ** 2 - (BASE_X[i]! + 0.006) ** 2),
  lens: SPLIT.map((f) => MIDDLE_LEN * rel * f),
  r: [0, 1, 2].map((j) => BASE_R[i]! * (1 - 0.09 * j)),
}));
/** Thumb: The root is on the side of the palm, at 0.3, the three sections are 0.43/0.32 / 0.27 in the medium finger length and 1.25 / 1.15 / 1.05 times. */
const THUMB = {
  base: [-0.3 * 0.082, -0.011, -0.2 * PALM_LEN] as const,
  lens: [0.43, 0.32, 0.27].map((f) => MIDDLE_LEN * f),
  r: [1.25, 1.15, 1.05].map((k) => 0.0098 * k),
};

// ---------------------------------------------------------------------------------------------
// Geometry

/** Ellipse: Centre, three radiuss, press (side, dir, up) set (or direction of the Source axis). */
const ellipsoid = (
  c: Vector3,
  rx: number,
  ry: number,
  rz: number,
  basis?: [Vector3, Vector3, Vector3],
  seg: readonly [number, number] = [12, 8],
) => {
  const geo = new SphereGeometry(1, seg[0], seg[1]).scale(rx, ry, rz);
  return basis
    ? geo.applyMatrix4(new Matrix4().makeBasis(...basis).setPosition(c))
    : geo.translate(c.x, c.y, c.z);
};

/** Palm loft: superellipse cross-sections (center cx, cy; semi-axes a, b), capped ends. */
const loft = (
  sections: readonly { z: number; cx: number; cy: number; a: number; b: number }[],
  n = 2.1,
  seg = 28,
) => {
  const pos: number[] = [],
    idx: number[] = [];
  for (const s of sections) {
    for (let k = 0; k < seg; k += 1) {
      const t = (k / seg) * Math.PI * 2,
        c = Math.cos(t),
        si = Math.sin(t);
      pos.push(
        s.cx + s.a * Math.sign(c) * Math.abs(c) ** (2 / n),
        s.cy + s.b * Math.sign(si) * Math.abs(si) ** (2 / n),
        s.z,
      );
    }
  }
  for (let i = 0; i < sections.length - 1; i += 1) {
    for (let k = 0; k < seg; k += 1) {
      const a = i * seg + k,
        b = i * seg + ((k + 1) % seg),
        c = a + seg,
        d = b + seg;
      idx.push(a, c, b, b, c, d);
    }
  }
  // Two ports: one centre each
  for (const [i, flip] of [
    [0, false],
    [sections.length - 1, true],
  ] as const) {
    const s = sections[i]!,
      center = pos.length / 3;
    pos.push(s.cx, s.cy, s.z);
    for (let k = 0; k < seg; k += 1) {
      const a = i * seg + k,
        b = i * seg + ((k + 1) % seg);
      if (flip) {
        idx.push(center, b, a);
      } else {
        idx.push(center, a, b);
      }
    }
  }
  return indexed(pos, idx);
};

/** An arc tape attached to the wrist: t0 to t1, z from z0 to z1, thick tin. */
const band = (
  z0: number,
  z1: number,
  cx: number,
  cy: number,
  a: number,
  b: number,
  thick: number,
  t0: number,
  t1: number,
  n = 2.4,
  seg = 18,
) => {
  const ring = (grow: number, z: number) => {
    const pts: number[] = [];
    for (let k = 0; k <= seg; k += 1) {
      const t = t0 + ((t1 - t0) * k) / seg,
        c = Math.cos(t),
        si = Math.sin(t);
      pts.push(
        cx + (a + grow) * Math.sign(c) * Math.abs(c) ** (2 / n),
        cy + (b + grow) * Math.sign(si) * Math.abs(si) ** (2 / n),
        z,
      );
    }
    return pts;
  };
  const rings = [ring(0, z0), ring(thick, z0), ring(thick, z1), ring(0, z1)],
    pos = rings.flat(),
    idx: number[] = [],
    w = seg + 1;
  for (let r = 0; r < 4; r += 1) {
    const r2 = (r + 1) % 4;
    for (let k = 0; k < seg; k += 1) {
      const a = r * w + k,
        b = r * w + k + 1,
        c = r2 * w + k,
        d = r2 * w + k + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  return indexed(pos, idx);
};

/** Place arrays plus triangle indexes, good method lines. */
const indexed = (pos: number[], idx: number[]): BufferGeometry => {
  const geo = new BufferGeometry();
  geo.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
};

/**
 * (a) A mimolec plate attached to the back of the hand: outward outline (x, z), thick thick, a soft back corner on the edge;
 * Molded back plate: outline in xz, thickness thick, soft bevel on the rim;
 * extruded bottom at y0 (bevel extends 0.45·thick below), bent down along hand curvature (sag curve·x² from centerline).
 */
const backPlate = (
  outline: readonly (readonly [number, number])[],
  y0: number,
  thick: number,
  curve: number,
) => {
  const shape = new Shape(outline.map(([x, z]) => new Vector2(x, z)));
  const geo = new ExtrudeGeometry(shape, {
    depth: thick,
    bevelEnabled: true,
    bevelThickness: thick * 0.45,
    bevelSize: thick * 0.45,
    bevelSegments: 2,
    curveSegments: 4,
  }).rotateX(Math.PI / 2);
  const pos = geo.getAttribute('position')!;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    // Turn around and squeeze out the direction -y: the whole piece lifts a thickness up and the bottom drops at y0
    pos.setY(i, pos.getY(i) + y0 + thick - curve * x * x);
  }
  geo.computeVertexNormals();
  return geo;
};

// ---------------------------------------------------------------------------------------------
// Finger.

interface Segment {
  p0: Vector3;
  dir: Vector3;
  up: Vector3;
  len: number;
  r0: number;
  r1: number;
}

/** Three sections of a finger from the root: each joint, in the direction and back of the hand, to the point of the hand. */
const fingerChain = (
  base: Vector3,
  lens: readonly number[],
  radii: readonly number[],
  curl: FingerCurl,
): Segment[] => {
  const up = new Vector3(0, 1, 0),
    dir = new Vector3(0, 0, -1).applyAxisAngle(up, curl.spread),
    segs: Segment[] = [],
    p = base.clone();
  [curl.base, curl.mid, curl.tip].forEach((angle, j) => {
    const side = dir.clone().cross(up).normalize();
    dir.applyAxisAngle(side, -angle);
    up.applyAxisAngle(side, -angle);
    const len = lens[j]!,
      r0 = radii[j]!,
      r1 = j < 2 ? radii[j + 1]! : radii[j]! * 0.92;
    segs.push({ p0: p.clone(), dir: dir.clone(), up: up.clone(), len, r0, r1 });
    p.addScaledVector(dir, len);
  });
  return segs;
};

const TUBE_RADIAL = 16;
const TUBE_STEPS = 6;
const TIP_RINGS = 4;

/** Hash 0..1 from a position, for the fabric's vertex shade (the same idea as model-kit's paint grain). */
const grain = (x: number, y: number, z: number): number => {
  const v = Math.sin(
    Math.round(x * 900) * 127.1 + Math.round(y * 900) * 311.7 + Math.round(z * 900) * 74.7,
  );
  return (v * 43_758.545_3) % 1;
};

/**
 * One finger as a single swept surface: no seams between the phalanges. The cross-section is a superellipse wider
 * than thick, flatter on the palm side; the glove bulges over the knuckles and wrinkles on the back of each joint;
 * the tip closes round. The topology depends only on the segment count, so the trigger finger's two poses morph.
 */
const fingerTube = (segs: Segment[]): BufferGeometry => {
  const pos: number[] = [],
    col: number[] = [],
    idx: number[] = [],
    last = segs.length - 1,
    p = new Vector3(),
    dir = new Vector3(),
    up = new Vector3(),
    side = new Vector3();
  let rings = 0;
  const ring = (
    center: Vector3,
    d: Vector3,
    u: Vector3,
    w: number,
    h: number,
    knuckle: number,
    crease: number,
    color: RGB,
    seam: boolean,
  ): void => {
    side.copy(d).cross(u).normalize();
    for (let k = 0; k < TUBE_RADIAL; k += 1) {
      const t = (k / TUBE_RADIAL) * Math.PI * 2,
        c = Math.cos(t),
        si = Math.sin(t),
        back = Math.max(0, si);
      const x = w * Math.sign(c) * Math.abs(c) ** (2 / 2.5);
      let y = h * Math.sign(si) * Math.abs(si) ** (2 / 2.5);
      // Palm pads flatter, knuckles proud, folds of fabric across the back of a bent joint
      y *= si < 0 ? 0.97 : 1 + 0.1 * knuckle;
      y += h * 0.05 * crease * back * Math.sin(t * 3 + crease * 4);
      const vx = center.x + side.x * x + u.x * y,
        vy = center.y + side.y * x + u.y * y,
        vz = center.z + side.z * x + u.z * y;
      pos.push(vx, vy, vz);
      // The stitched seam down the back of the middle phalanx is painted, not modelled: a raised bead pokes through the
      // stock where a curled finger wraps it
      const stitch = seam ? 0.3 * Math.exp(-(((t - Math.PI / 2) / 0.2) ** 2)) : 0,
        shade = (0.94 + 0.12 * Math.abs(grain(vx, vy, vz)) - 0.08 * crease * back) * (1 - stitch);
      col.push(color[0] * shade, color[1] * shade, color[2] * shade);
    }
    rings += 1;
  };
  segs.forEach((s, j) => {
    const prev = segs[j - 1],
      next = segs[j + 1];
    for (let i = j === 0 ? 0 : 1; i <= TUBE_STEPS; i += 1) {
      const t = i / TUBE_STEPS;
      p.copy(s.p0).addScaledVector(s.dir, s.len * t);
      dir.copy(s.dir);
      up.copy(s.up);
      // At a joint both phalanges share one averaged frame, so the surface turns the corner without a seam
      if (t < 0.34 && prev) {
        const k = 0.5 * (1 - t / 0.34);
        dir.lerp(prev.dir, k);
        up.lerp(prev.up, k);
      } else if (t > 0.66 && next) {
        const k = 0.5 * ((t - 0.66) / 0.34);
        dir.lerp(next.dir, k);
        up.lerp(next.up, k);
      }
      dir.normalize();
      up.addScaledVector(dir, -up.dot(dir)).normalize();
      const r = s.r0 + (s.r1 - s.r0) * t,
        nearStart = prev ? Math.exp(-((t / 0.2) ** 2)) : j === 0 ? Math.exp(-((t / 0.25) ** 2)) : 0,
        nearEnd = next ? Math.exp(-(((1 - t) / 0.2) ** 2)) : 0,
        knuckle = Math.max(nearStart, nearEnd),
        crease = prev ? nearStart : 0;
      const suede = j === last ? Math.min(1, Math.max(0, (t - 0.1) / 0.25)) : 0,
        color: RGB = [
          TINT.fabric[0] + (TINT.suede[0] - TINT.fabric[0]) * suede,
          TINT.fabric[1] + (TINT.suede[1] - TINT.fabric[1]) * suede,
          TINT.fabric[2] + (TINT.suede[2] - TINT.fabric[2]) * suede,
        ];
      ring(p, dir, up, r * 1.08, r * 0.92, knuckle, crease, color, j === 1);
    }
  });
  // Round tip: rings shrinking on a quarter circle, then the apex
  const tip = segs[last]!,
    end = tip.p0.clone().addScaledVector(tip.dir, tip.len),
    rTip = tip.r1;
  for (let k = 1; k <= TIP_RINGS; k += 1) {
    const a = (k / (TIP_RINGS + 1)) * (Math.PI / 2),
      c = end.clone().addScaledVector(tip.dir, rTip * Math.sin(a) * 0.9);
    ring(
      c,
      tip.dir,
      tip.up,
      rTip * 1.08 * Math.cos(a),
      rTip * 0.92 * Math.cos(a),
      0,
      0,
      TINT.suede,
      false,
    );
  }
  const apex = end.clone().addScaledVector(tip.dir, rTip * 0.9);
  pos.push(apex.x, apex.y, apex.z);
  col.push(TINT.suede[0], TINT.suede[1], TINT.suede[2]);
  // Root: closed with a centre vertex (it sits inside the palm)
  const root = segs[0]!.p0;
  pos.push(root.x, root.y, root.z);
  col.push(TINT.fabric[0], TINT.fabric[1], TINT.fabric[2]);
  const apexI = rings * TUBE_RADIAL,
    rootI = apexI + 1;
  for (let r = 0; r < rings - 1; r += 1) {
    for (let k = 0; k < TUBE_RADIAL; k += 1) {
      const a = r * TUBE_RADIAL + k,
        b = r * TUBE_RADIAL + ((k + 1) % TUBE_RADIAL),
        c = a + TUBE_RADIAL,
        d = b + TUBE_RADIAL;
      idx.push(a, c, b, b, c, d);
    }
  }
  const lastRing = (rings - 1) * TUBE_RADIAL;
  for (let k = 0; k < TUBE_RADIAL; k += 1) {
    const k1 = (k + 1) % TUBE_RADIAL;
    idx.push(lastRing + k1, lastRing + k, apexI);
    idx.push(k, k1, rootI);
  }
  const geo = indexed(pos, idx);
  geo.setAttribute('color', new BufferAttribute(new Float32Array(col), 3));
  return geo;
};

/** The geometry of a finger: one swept glove surface and a black pad on the back of the first phalanx. */
const fingerGeometry = (segs: Segment[]): BufferGeometry => {
  const parts: BufferGeometry[] = [fingerTube(segs)];
  segs.forEach((s, j) => {
    const side = s.dir.clone().cross(s.up).normalize(),
      basis: [Vector3, Vector3, Vector3] = [side, s.dir, s.up];
    if (j === 0) {
      const c = s.p0
        .clone()
        .addScaledVector(s.dir, s.len * 0.55)
        .addScaledVector(s.up, s.r0 * 0.8);
      parts.push(
        paint(ellipsoid(c, s.r0 * 0.88, s.len * 0.33, s.r0 * 0.34, basis, [14, 8]), TINT.pad, 0.05),
      );
    }
  });
  return merge(parts);
};

const segmentsAlong = (
  base: readonly number[],
  dirs: readonly (readonly number[])[],
  lens: readonly number[],
  radii: readonly number[],
) => {
  const p = new Vector3(base[0], base[1], base[2]),
    segs: Segment[] = [];
  dirs.forEach((d, j) => {
    const dir = new Vector3(d[0], d[1], d[2]).normalize(),
      // The thumbnail is roughly between -x nomenclature and +y Investigator.
      up = new Vector3(-0.6, 0.8, 0)
        .addScaledVector(dir, -dir.dot(new Vector3(-0.6, 0.8, 0)))
        .normalize(),
      len = lens[j]!,
      r0 = radii[j]!,
      r1 = j < 2 ? radii[j + 1]! : radii[j]! * 0.92;
    segs.push({ p0: p.clone(), dir, up, len, r0, r1 });
    p.addScaledVector(dir, len);
  });
  return segs;
};

// ---------------------------------------------------------------------------------------------
// Programming.

const PALM = [
  { z: 0.006, cx: -0.002, cy: -0.002, a: 0.029, b: 0.018 },
  { z: -0.018, cx: -0.003, cy: -0.002, a: 0.034, b: 0.0205 },
  { z: -0.05, cx: -0.001, cy: -0.002, a: 0.039, b: 0.0215 },
  { z: -0.078, cx: 0, cy: -0.001, a: 0.041, b: 0.019 },
  { z: -0.094, cx: 0, cy: 0, a: 0.0395, b: 0.014 },
  { z: -0.101, cx: 0, cy: 0.001, a: 0.033, b: 0.0085 },
] as const;

/** Mirror to left hand: x to reverse, triangle to reverse. */
const mirrorX = (geo: BufferGeometry): BufferGeometry => {
  const pos = geo.getAttribute('position')!,
    nrm = geo.getAttribute('normal'),
    col = geo.getAttribute('color'),
    uv = geo.getAttribute('uv');
  for (let i = 0; i < pos.count; i += 1) {
    pos.setX(i, -pos.getX(i));
    nrm?.setX(i, -nrm.getX(i));
  }
  const idx = geo.index;
  if (idx) {
    const arr = idx.array as Uint16Array | Uint32Array;
    for (let t = 0; t + 2 < idx.count; t += 3) {
      const a = arr[t + 1]!;
      arr[t + 1] = arr[t + 2]!;
      arr[t + 2] = a;
    }
  } else {
    // 非索引几何：每个三角形交换后两个顶点
    for (const attr of [pos, nrm, col, uv]) {
      if (!attr) {
        continue;
      }
      for (let t = 0; t + 2 < attr.count; t += 3) {
        for (let c = 0; c < attr.itemSize; c += 1) {
          const a = attr.array[(t + 1) * attr.itemSize + c]!;
          (attr.array as Float32Array)[(t + 1) * attr.itemSize + c] =
            attr.array[(t + 2) * attr.itemSize + c]!;
          (attr.array as Float32Array)[(t + 2) * attr.itemSize + c] = a;
        }
      }
    }
  }
  geo.computeBoundingSphere();
  return geo;
};

/** Build a hand. Optional indexPoses emits open/curled trigger finger; includeSleeve=false detaches sleeve for 2-bone arm IK. */
export function buildHand(
  spec: HandSpec,
  indexPoses?: readonly [FingerCurl, FingerCurl],
  includeSleeve = true,
): HandModel {
  const fabric: BufferGeometry[] = [],
    armor: BufferGeometry[] = [];
  // A 06: The rise of the muscles of the hands, the thumbs and the little fingers.
  fabric.push(paint(loft(PALM), TINT.fabric, 0.12));
  fabric.push(
    paint(ellipsoid(new Vector3(-0.026, -0.012, -0.032), 0.015, 0.014, 0.03), TINT.fabric, 0.12),
  );
  fabric.push(
    paint(ellipsoid(new Vector3(0.026, -0.013, -0.03), 0.012, 0.012, 0.03), TINT.fabric, 0.12),
  );
  // Four fingers.
  spec.fingers.forEach((curl, i) => {
    if (!curl) {
      return;
    }
    const f = FINGERS[i]!;
    fabric.push(fingerGeometry(fingerChain(new Vector3(f.x, 0.001, f.z), f.lens, f.r, curl)));
  });
  // Thumb
  fabric.push(fingerGeometry(segmentsAlong(THUMB.base, spec.thumb, THUMB.lens, THUMB.r)));
  // On the back: a row of domes, a connected Stifler, a three-season panel on the back.
  FINGERS.forEach((f, i) => {
    const s = i === 3 ? 0.85 : 1;
    armor.push(
      paint(
        ellipsoid(new Vector3(f.x, 0.0118, f.z + 0.007), 0.0094 * s, 0.0039 * s, 0.0112 * s),
        TINT.armor,
        0.04,
      ),
    );
  });
  armor.push(
    paint(ellipsoid(new Vector3(-0.001, 0.0128, -0.085), 0.041, 0.0052, 0.0125), TINT.armor, 0.04),
  );
  // He's got a hexagonal pressure plate on his hands, and he splits it into four pieces in the middle of two troughs.
  armor.push(
    paint(
      backPlate(
        [
          [-0.02, -0.024],
          [0.02, -0.024],
          [0.028, -0.038],
          [0.026, -0.066],
          [0.012, -0.074],
          [-0.012, -0.074],
          [-0.026, -0.066],
          [-0.028, -0.038],
        ],
        0.0168,
        0.0032,
        5.2,
      ),
      TINT.armor,
      0.04,
    ),
  );
  // A two-way trough on the plate: the top of the plate, which sank down on Taskforce rad.
  const plateTop = (x: number): number => 0.0168 + 0.0032 + 0.0014 - 5.2 * x * x + 0.0002;
  fabric.push(
    paint(ellipsoid(new Vector3(0, plateTop(0), -0.049), 0.0011, 0.0006, 0.022), TINT.groove, 0),
  );
  for (let k = -4; k <= 4; k += 1) {
    const x = k * 0.0055;
    fabric.push(
      paint(ellipsoid(new Vector3(x, plateTop(x), -0.049), 0.0032, 0.0006, 0.0011), TINT.groove, 0),
    );
  }
  // Wrestling: A magic wristband with an orange zipper on the side of the finger.
  fabric.push(
    paint(
      band(0.0, 0.016, -0.002, -0.002, 0.0315, 0.019, 0.0028, -0.45, Math.PI + 0.45),
      TINT.strap,
      0.05,
    ),
  );
  fabric.push(
    paint(
      new CylinderGeometry(0.0034, 0.0034, 0.012, 10)
        .rotateX(Math.PI / 2)
        .translate(0.036, 0.004, 0.008),
      TINT.tab,
      0.05,
    ),
  );
  // Sleeves: Deep blue drums, threads of the wrist (omitted when 2-bone arm IK drives detached sleeves).
  if (includeSleeve && spec.sleeve > 0) {
    const f = new Vector3(...(spec.forearm ?? [0, 0, 1])).normalize(),
      side = new Vector3(0, 1, 0).cross(f).normalize(),
      back = side.clone().cross(f).normalize(),
      origin = new Vector3(-0.002, -0.002, 0.012),
      L = spec.sleeve,
      prof: Vector2[] = [new Vector2(0.0001, -0.004)];
    for (let k = 0; k <= 10; k += 1) {
      const t = k / 10;
      prof.push(new Vector2(0.036 + 0.006 * t + 0.0018 * Math.sin(t * 19), L * t));
    }
    prof.push(new Vector2(0.0001, L + 0.004));
    const tube = new LatheGeometry(prof, 22);
    fabric.push(
      paint(
        tube.applyMatrix4(new Matrix4().makeBasis(side, f, back).setPosition(origin)),
        TINT.sleeve,
        0.15,
      ),
    );
    const knit: Vector2[] = [];
    for (let k = 0; k <= 12; k += 1) {
      knit.push(new Vector2(0.0355 + 0.0011 * (k % 2), -0.004 + (0.02 * k) / 12));
    }
    fabric.push(
      paint(
        new LatheGeometry(knit, 20).applyMatrix4(
          new Matrix4().makeBasis(side, f, back).setPosition(origin),
        ),
        TINT.cuff,
        0.1,
      ),
    );
  }
  const model: HandModel = { fabric: merge(fabric), armor: merge(armor) };
  if (indexPoses) {
    const f = FINGERS[0]!,
      base = new Vector3(f.x, 0.001, f.z);
    model.index = [
      fingerGeometry(fingerChain(base, f.lens, f.r, indexPoses[0])),
      fingerGeometry(fingerChain(base, f.lens, f.r, indexPoses[1])),
    ];
  }
  if (spec.side === 'left') {
    mirrorX(model.fabric);
    mirrorX(model.armor);
    model.index?.forEach(mirrorX);
  }
  return model;
}

/** Local wrist cuff anchor where the 2-bone IK forearm joins the glove (right hand; left hand mirrors X). */
export const WRIST_ANCHOR_RIGHT: readonly [number, number, number] = [-0.002, -0.002, 0.012];
export const WRIST_ANCHOR_LEFT: readonly [number, number, number] = [0.002, -0.002, 0.012];

/**
 * Build a detached sleeve segment along local +Y from 0 (proximal joint) to `length` (distal joint)
 * for the analytic 2-bone arm IK rig. `withCuff` adds the ribbed cuff near the wrist end (`y ≈ length`).
 */
export function buildArmSegment(
  length: number,
  radiusStart: number,
  radiusEnd: number,
  withCuff = false,
): BufferGeometry {
  const parts: BufferGeometry[] = [];
  const prof: Vector2[] = [new Vector2(0.0001, -0.006)];
  const steps = 12;
  for (let k = 0; k <= steps; k += 1) {
    const t = k / steps;
    const r =
      radiusStart +
      (radiusEnd - radiusStart) * t +
      0.002 * Math.sin(t * 21) * Math.sin(t * Math.PI);
    prof.push(new Vector2(r, length * t));
  }
  prof.push(new Vector2(0.0001, length + 0.004));
  parts.push(paint(new LatheGeometry(prof, 22), TINT.sleeve, 0.14));

  if (withCuff) {
    const knit: Vector2[] = [];
    const cuffLen = 0.024;
    const y0 = Math.max(0, length - cuffLen + 0.004);
    for (let k = 0; k <= 12; k += 1) {
      knit.push(new Vector2(radiusEnd + 0.0012 + 0.001 * (k % 2), y0 + (cuffLen * k) / 12));
    }
    parts.push(paint(new LatheGeometry(knit, 20), TINT.cuff, 0.1));
  }
  return merge(parts);
}

/**
 * The positions of the two hands are solved.
 * On the handle of the rifle / holding the handle / down the receiver / wrench geometry, searching the three joints of each finger in a grid,
 * Distance Juridically to the surface of the section fingers is equal to the radius of the finger and does not penetrate it with as small an angle as possible. The direction of the forearms is the direction of the wrist towards the elbow (the elbow is behind the wrist, leaning outside).
 */

/** The right hand of the grip: the middle finger, the unnamed finger, the small finger bypasses the handle; the index finger comes out (TRIGER INDEX); a short sleeve cap breaks the wrist. */
export const TRIGGER_HAND: HandSpec = {
  side: 'right',
  fingers: [
    null,
    { base: 1.35, mid: 1.35, tip: 0.6, spread: 0 },
    { base: 1.2, mid: 1.35, tip: 0.6, spread: -0.04 },
    { base: 0.8, mid: 1.1, tip: 0.3, spread: -0.12 },
  ],
  thumb: [
    [-0.55, -0.45, -0.7],
    [-0.2, -0.65, -0.73],
    [0.15, -0.6, -0.79],
  ],
  forearm: [0.78, 0.516, 0.355],
  sleeve: 0.06,
};

/** The index finger of the trigger: the right side of the box is attached when it is stretched straight and the first section is in front of the trigger. */
export const TRIGGER_INDEX: readonly [FingerCurl, FingerCurl] = [
  { base: 0.12, mid: 0, tip: 0, spread: 0.03 },
  { base: 0.14, mid: 1.82, tip: 0.86, spread: 0 },
];

/** The left hand of the front hand (right hand writing, mirror): the upper hand of the handle with four fingers in front, the thumb against the upper left Standardization (Thumb-Break tactical hold). */
export const SUPPORT_HAND: HandSpec = {
  side: 'left',
  fingers: [
    { base: 0.78, mid: 1.28, tip: 0.62, spread: 0.03 },
    { base: 0.96, mid: 1.38, tip: 0.65, spread: 0 },
    { base: 0.92, mid: 1.3, tip: 0.6, spread: -0.03 },
    { base: 0.72, mid: 0.95, tip: 0.52, spread: -0.07 },
  ],
  thumb: [
    [-0.36, -0.44, -0.82],
    [-0.08, -0.36, -0.93],
    [0.08, -0.24, -0.96],
  ],
  forearm: [0.87, 0.109, 0.481],
  sleeve: 0.12,
};

/** Switching to the left hand (Beer-Can Grip, right handwritten, mirror): a four-finger parallel to the front ridge and right side of the rectangular cartridge, with Asia's thumb on the left side of the cartridge. */
export const SUPPORT_MAG_HAND: HandSpec = {
  side: 'left',
  fingers: [
    { base: 0.46, mid: 1.42, tip: 0.82, spread: 0.02 },
    { base: 0.48, mid: 1.44, tip: 0.84, spread: 0 },
    { base: 0.48, mid: 1.42, tip: 0.82, spread: -0.02 },
    { base: 0.44, mid: 1.34, tip: 0.76, spread: -0.05 },
  ],
  thumb: [
    [-0.24, -0.46, -0.85],
    [-0.06, -0.52, -0.85],
    [0.08, -0.54, -0.84],
  ],
  forearm: [0.87, 0.109, 0.481],
  sleeve: 0.12,
};

/** Open palm-heel strike pose for slapping the magazine floorplate home (identical topology to SUPPORT_HAND). */
export const SUPPORT_SLAP_HAND: HandSpec = {
  side: 'left',
  fingers: [
    { base: 0.18, mid: 0.16, tip: 0.1, spread: 0.08 },
    { base: 0.16, mid: 0.14, tip: 0.08, spread: 0.02 },
    { base: 0.2, mid: 0.18, tip: 0.1, spread: -0.04 },
    { base: 0.26, mid: 0.22, tip: 0.12, spread: -0.1 },
  ],
  thumb: [
    [-0.58, -0.18, -0.79],
    [-0.48, -0.12, -0.87],
    [-0.36, -0.06, -0.93],
  ],
  forearm: [0.87, 0.109, 0.481],
  sleeve: 0.12,
};

/** Index/middle hook pose for racking the left-side charging handle (identical topology to SUPPORT_HAND). */
export const SUPPORT_RACK_HAND: HandSpec = {
  side: 'left',
  fingers: [
    { base: 0.56, mid: 1.24, tip: 0.88, spread: 0.04 },
    { base: 0.68, mid: 1.34, tip: 0.92, spread: -0.01 },
    { base: 1.18, mid: 1.48, tip: 0.92, spread: -0.04 },
    { base: 1.24, mid: 1.52, tip: 0.94, spread: -0.08 },
  ],
  thumb: [
    [-0.42, -0.35, -0.84],
    [-0.18, -0.42, -0.89],
    [0.02, -0.38, -0.92],
  ],
  forearm: [0.87, 0.109, 0.481],
  sleeve: 0.12,
};

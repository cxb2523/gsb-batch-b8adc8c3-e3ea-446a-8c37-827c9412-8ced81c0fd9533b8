/**
 * Data on particles and simulations.
 *
 * Each particle in clusters (several long arrays by field, living particles lined up in front of the count, dead to get the last to add). Each frame:
 * - Resilient: air resistance (time constant 1 / drag, pull particles 45 % to wind speed) The last two together are:
 *   Wind speed - (0, fall / Drag, 0) with an index of precise speed to the end (no matter how big dt); and vortex added;
 * - Facing the ground (floorY) by floor: disappearing, ejecting (on a vertical basis by a recovery factor at a level of cologne) or stopping on the ground;
 * - Hot particles (ramp = Ember) drop from Tempo to ambient temperature by Newton cooling, and colour and brightness by Planck Law (emberColor).
 * When it's full, squeeze out the one who walks most of his life.
 */

/**
 * How to draw: the squares of the camera, the strips stretching at speed, the flats attached to the plane, the two ends of the line (nx, ny, nz) are the vectors from one end to the other.
 * The particle position is the mid-point; the shape of Tracer, the water vapour on the ballistics, is well calculated COMMISSION).
 */
export const Mode = { Billboard: 0, Streak: 1, Flat: 2, Segment: 3 } as const;
/** After landing: no matter, no matter, no matter, no matter what. */
export const Floor = { None: 0, Die: 1, Bounce: 2, Rest: 3 } as const;
/** How the color changes: constant, hot particles cool. */
export const Ramp = { None: 0, Ember: 1 } as const;
/** S Focal colourers calculate light by material: dispersed fumes, liquids (Feñel and high light). */
export const Kind = { Haze: 0, Liquid: 1 } as const;

const FLOAT_FIELDS = [
  'px',
  'py',
  'pz',
  'vx',
  'vy',
  'vz',
  'age',
  'life',
  'size0',
  'size1',
  'thin',
  'r',
  'g',
  'b',
  'a',
  'drag',
  'fall',
  'swirl',
  'rot',
  'spin',
  'floorY',
  'bounce',
  'temp0',
  'cool',
  'blur',
  'nx',
  'ny',
  'nz',
  'fadeIn',
] as const;
const BYTE_FIELDS = ['frame', 'mode', 'floor', 'ramp', 'kind'] as const;
type FloatField = (typeof FLOAT_FIELDS)[number];
type ByteField = (typeof BYTE_FIELDS)[number];

/** Default faded time (s): emerges in a Expansion. Only one or two frames of flash (mazzle flash, impact IPTF) is set to 0. 387. */
export const FADE_IN_S = 0.05;
/** Gravity acceleration (m/s2). */
export const G = 9.81;
/** The hot stuff cools below this temperature (K) and the red light is so weak that it is invisible (one in a million at Allocation of 2,000 K). */
export const VISIBLE_K = 900;
/**
 * Brightness in bold light: Brightness at prescribe temperature (2,000 K). The scene is a linear high-dynamic range with about 1; 2,000 K in bold.
 * Approximately 105 cd/m2 of concrete in the sun is about 104, taking 60 (about as bright as the ground at 1,500 K). Spark, muzzle flash, fire, explosion.
 */
export const RADIANCE = 60;
/** Temperature of the environment (K): The hot and incandescent particles are cold enough to stay light in the vicinity. */
export const AMBIENT_K = 300;
/** Cologne friction coefficient at impact (steal crumbs, sand particles on concrete approximately 0.4). */
const FRICTION = 0.4;

export class ParticleStore {
  readonly cap: number;
  count = 0;
  readonly f: Record<FloatField, Float32Array>;
  readonly u: Record<ByteField, Uint8Array>;

  constructor(cap: number) {
    this.cap = cap;
    this.f = Object.fromEntries(FLOAT_FIELDS.map((k) => [k, new Float32Array(cap)])) as Record<
      FloatField,
      Float32Array
    >;
    this.u = Object.fromEntries(BYTE_FIELDS.map((k) => [k, new Uint8Array(cap)])) as Record<
      ByteField,
      Uint8Array
    >;
  }

  /**
   * Add Therefore a new particle and the rest of the field commit the default value (insolvency, white, opacity, towards the camera). The caller then 38.
   * The one who walks most of his life.
   */
  spawn(x: number, y: number, z: number, life: number, size: number): number {
    const i = this.count < this.cap ? this.count++ : this.mostSpent(),
      f = this.f;
    for (const k of FLOAT_FIELDS) f[k][i] = 0;
    for (const k of BYTE_FIELDS) this.u[k][i] = 0;
    f.px[i] = x;
    f.py[i] = y;
    f.pz[i] = z;
    f.life[i] = Math.max(life, 1e-3);
    f.size0[i] = f.size1[i] = size;
    f.r[i] = f.g[i] = f.b[i] = f.a[i] = 1;
    f.floorY[i] = -1e4;
    f.ny[i] = 1;
    f.fadeIn[i] = FADE_IN_S;
    return i;
  }

  /** The one with the highest lifetime (age / life). */
  private mostSpent() {
    let best = 0,
      most = -1;
    for (let i = 0; i < this.count; i += 1) {
      const spent = this.f.age[i]! / this.f.life[i]!;
      if (spent > most) {
        most = spent;
        best = i;
      }
    }
    return best;
  }

  /** Move the last particle to i(i) dead. */
  private kill(i: number) {
    const last = --this.count;
    if (i === last) return;
    for (const k of FLOAT_FIELDS) this.f[k][i] = this.f[k][last]!;
    for (const k of BYTE_FIELDS) this.u[k][i] = this.u[k][last]!;
  }

  clear() {
    this.count = 0;
  }

  /** Push dt seconds. Wind is the wind of the moment,time is the total time. */
  step(dt: number, wind: { x: number; y: number; z: number }, time: number) {
    const f = this.f;
    const ca = Math.sin(time * 0.31);
    const cb = Math.cos(time * 0.23);
    const cc = Math.sin(time * 0.17 + 1);
    for (let i = this.count - 1; i >= 0; i -= 1) {
      const was = f.age[i]!,
        life = f.life[i]!,
        age = was + dt;
      // Each particle is painted at least once: only one or two frames of flash are produced between frames, and the first step is to keep this frame throughout life.
      if (age >= life && was > 0) {
        this.kill(i);
        continue;
      }
      f.age[i] = was > 0 ? age : Math.min(age, 0.5 * life);
      this.move(i, dt, wind, ca, cb, cc);
      if (!this.land(i)) this.kill(i);
    }
  }

  /** 受力、移动、转。 */
  private move(
    i: number,
    dt: number,
    wind: { x: number; y: number; z: number },
    ca: number,
    cb: number,
    cc: number,
  ) {
    const f = this.f,
      drag = f.drag[i]!,
      decay = Math.exp(-drag * dt);
    let vx: number, vy: number, vz: number;
    if (drag > 1e-4) {
      // End speed = wind speed - gravity / resistance; speed by e^ (-drag dt)
      const ty = wind.y - f.fall[i]! / drag;
      vx = wind.x + (f.vx[i]! - wind.x) * decay;
      vy = ty + (f.vy[i]! - ty) * decay;
      vz = wind.z + (f.vz[i]! - wind.z) * decay;
    } else {
      vx = f.vx[i]!;
      vy = f.vy[i]! - f.fall[i]! * dt;
      vz = f.vz[i]!;
    }
    const sw = f.swirl[i]!;
    if (sw > 0) {
      // 旋涡：ABC 流（Arnold–Beltrami–Childress，无散度），零分配内联计算
      const k = 1.1;
      const sx = Math.sin(k * f.px[i]!);
      const cx = Math.cos(k * f.px[i]!);
      const sy = Math.sin(k * f.py[i]!);
      const cy = Math.cos(k * f.py[i]!);
      const sz = Math.sin(k * f.pz[i]!);
      const cz = Math.cos(k * f.pz[i]!);
      const swDt = sw * dt;
      vx += (ca * sz + cc * cy) * swDt;
      vy += (cb * sx + ca * cz) * swDt;
      vz += (cc * sy + cb * cx) * swDt;
    }
    f.px[i] = f.px[i]! + vx * dt;
    f.py[i] = f.py[i]! + vy * dt;
    f.pz[i] = f.pz[i]! + vz * dt;
    f.vx[i] = vx;
    f.vy[i] = vy;
    f.vz[i] = vz;
    f.rot[i] = f.rot[i]! + f.spin[i]! * dt;
  }

  /** Touch the ground. Returning false is the time to disappear. */
  private land(i: number) {
    const f = this.f,
      floor = this.u.floor[i]!;
    if (floor === Floor.None || f.py[i]! >= f.floorY[i]!) return true;
    if (floor === Floor.Die) return false;
    f.py[i] = f.floorY[i]!;
    if (floor === Floor.Rest) {
      f.vx[i] = f.vy[i] = f.vz[i] = 0;
      return true;
    }
    const vn = f.vy[i]!;
    if (vn >= 0) return true;
    // Eject: Moderate velocity reverses by recovery factor; cut velocity by friction μ (1 + e)|vn| (Kulon friction) down to 0
    const e = f.bounce[i]!,
      vt = Math.hypot(f.vx[i]!, f.vz[i]!),
      keep = vt > 1e-5 ? Math.max(0, vt - FRICTION * (1 + e) * -vn) / vt : 0;
    f.vy[i] = -vn * e;
    f.vx[i] = f.vx[i]! * keep;
    f.vz[i] = f.vz[i]! * keep;
    return true;
  }

  /** Temperature (K): Newton cools, time constant cools. */
  temperature(i: number) {
    const f = this.f;
    return (
      AMBIENT_K + (f.temp0[i]! - AMBIENT_K) * Math.exp(-f.age[i]! / Math.max(f.cool[i]!, 1e-3))
    );
  }
}

/** 普朗克定律：波长 nm、温度 K 处的光谱辐亮度（相对值，没乘常数）。 */
const planck = (nm: number, kelvin: number) => {
  const l = nm * 1e-9;
  return 1 / (l ** 5 * (Math.exp(1.4388e-2 / (l * kelvin)) - 1));
};
const L_R = 610e-9;
const L_G = 550e-9;
const L_B = 465e-9;
const INV_L5_R = 1 / L_R ** 5;
const INV_L5_G = 1 / L_G ** 5;
const INV_L5_B = 1 / L_B ** 5;
const C2_R = 1.4388e-2 / L_R;
const C2_G = 1.4388e-2 / L_G;
const C2_B = 1.4388e-2 / L_B;
const PLANCK_REF_2000 = planck(610, 2_000);

/** 零分配版本：把黑体色直接乘到 out[offset..offset+2] 上。 */
export const mulEmberColorInto = (
  kelvin: number,
  refK: number,
  out: Float32Array,
  offset: number,
): void => {
  const invRef = 1 / (refK === 2_000 ? PLANCK_REF_2000 : planck(610, refK));
  const invK = 1 / kelvin;
  out[offset]! *= (INV_L5_R / (Math.exp(C2_R * invK) - 1)) * invRef;
  out[offset + 1]! *= (INV_L5_G / (Math.exp(C2_G * invK) - 1)) * invRef;
  out[offset + 2]! *= (INV_L5_B / (Math.exp(C2_B * invK) - 1)) * invRef;
};

/**
 * Color in bold: spectral irradiation in red 610 nm, green 550 nm, blue 465 nm wavelengths divided by reference temperature refK values in red.
 * Colours and brightness are determined by temperature: 2,000 K is bright orange, and red light is only one in a million of 2,000 K (not seen).
 */
export const emberColor = (kelvin: number, refK: number): [number, number, number] => {
  const invRef = 1 / (refK === 2_000 ? PLANCK_REF_2000 : planck(610, refK));
  const invK = 1 / kelvin;
  return [
    (INV_L5_R / (Math.exp(C2_R * invK) - 1)) * invRef,
    (INV_L5_G / (Math.exp(C2_G * invK) - 1)) * invRef,
    (INV_L5_B / (Math.exp(C2_B * invK) - 1)) * invRef,
  ];
};
/** Bold (one by brightest channel) to 0xRRRGGBB (point light source colour). */
export const kelvinHex = (kelvin: number) => {
  const [r, g, b] = emberColor(kelvin, kelvin),
    k = 255 / Math.max(r, g, b);
  return (Math.round(r * k) << 16) | (Math.round(g * k) << 8) | Math.round(b * k);
};

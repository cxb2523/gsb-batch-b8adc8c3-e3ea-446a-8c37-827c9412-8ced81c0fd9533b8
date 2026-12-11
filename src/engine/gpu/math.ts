/**
 * Minimal math for the WebGPU-only renderer (no Three.js).
 */

export type Vec3 = { x: number; y: number; z: number };

export const vec3 = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const vec3Len = (v: Vec3): number => Math.hypot(v.x, v.y, v.z);

export const vec3Normalize = (out: Vec3, v: Vec3): Vec3 => {
  const len = vec3Len(v) || 1;
  out.x = v.x / len;
  out.y = v.y / len;
  out.z = v.z / len;
  return out;
};

/** Column-major 4×4, matching WebGPU / WGSL. */
export type Mat4 = Float32Array;

export const mat4Identity = (out: Mat4 = new Float32Array(16)): Mat4 => {
  out.fill(0);
  out[0] = out[5] = out[10] = out[15] = 1;
  return out;
};

export const mat4Perspective = (
  out: Mat4,
  fovyRad: number,
  aspect: number,
  near: number,
  far: number,
): Mat4 => {
  const f = 1 / Math.tan(fovyRad / 2);
  out.fill(0);
  out[0] = f / aspect;
  out[5] = f;
  out[10] = far / (near - far);
  out[11] = -1;
  out[14] = (far * near) / (near - far);
  return out;
};

export const mat4LookAt = (out: Mat4, eye: Vec3, target: Vec3, up: Vec3): Mat4 => {
  const zx = eye.x - target.x;
  const zy = eye.y - target.y;
  const zz = eye.z - target.z;
  const zLen = Math.hypot(zx, zy, zz) || 1;
  const z0 = zx / zLen;
  const z1 = zy / zLen;
  const z2 = zz / zLen;
  let x0 = up.y * z2 - up.z * z1;
  let x1 = up.z * z0 - up.x * z2;
  let x2 = up.x * z1 - up.y * z0;
  const xLen = Math.hypot(x0, x1, x2) || 1;
  x0 /= xLen;
  x1 /= xLen;
  x2 /= xLen;
  const y0 = z1 * x2 - z2 * x1;
  const y1 = z2 * x0 - z0 * x2;
  const y2 = z0 * x1 - z1 * x0;
  out[0] = x0;
  out[1] = y0;
  out[2] = z0;
  out[3] = 0;
  out[4] = x1;
  out[5] = y1;
  out[6] = z1;
  out[7] = 0;
  out[8] = x2;
  out[9] = y2;
  out[10] = z2;
  out[11] = 0;
  out[12] = -(x0 * eye.x + x1 * eye.y + x2 * eye.z);
  out[13] = -(y0 * eye.x + y1 * eye.y + y2 * eye.z);
  out[14] = -(z0 * eye.x + z1 * eye.y + z2 * eye.z);
  out[15] = 1;
  return out;
};

export const mat4Multiply = (out: Mat4, a: Mat4, b: Mat4): Mat4 => {
  const r = new Float32Array(16);
  for (let c = 0; c < 4; c += 1) {
    for (let row = 0; row < 4; row += 1) {
      r[c * 4 + row] =
        a[row]! * b[c * 4]! +
        a[4 + row]! * b[c * 4 + 1]! +
        a[8 + row]! * b[c * 4 + 2]! +
        a[12 + row]! * b[c * 4 + 3]!;
    }
  }
  out.set(r);
  return out;
};

/** Orthographic projection (column-major) for directional shadow maps. */
export const mat4Ortho = (
  out: Mat4,
  left: number,
  right: number,
  bottom: number,
  top: number,
  near: number,
  far: number,
): Mat4 => {
  out.fill(0);
  const lr = 1 / (right - left);
  const bt = 1 / (top - bottom);
  const nf = 1 / (far - near);
  out[0] = 2 * lr;
  out[5] = 2 * bt;
  out[10] = -1 * nf;
  out[12] = -(right + left) * lr;
  out[13] = -(top + bottom) * bt;
  out[14] = -near * nf;
  out[15] = 1;
  return out;
};

/** 4×4 inverse (column-major, expanded gl-matrix mat4.invert); singular matrix returns all zeros. */
export const mat4Invert = (out: Mat4, m: ArrayLike<number>): Mat4 => {
  const a = Array.from(m, Number) as number[];
  const [a00, a01, a02, a03, a10, a11, a12, a13, a20, a21, a22, a23, a30, a31, a32, a33] = a as [
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
    number,
  ];
  const b00 = a00 * a11 - a01 * a10;
  const b01 = a00 * a12 - a02 * a10;
  const b02 = a00 * a13 - a03 * a10;
  const b03 = a01 * a12 - a02 * a11;
  const b04 = a01 * a13 - a03 * a11;
  const b05 = a02 * a13 - a03 * a12;
  const b06 = a20 * a31 - a21 * a30;
  const b07 = a20 * a32 - a22 * a30;
  const b08 = a20 * a33 - a23 * a30;
  const b09 = a21 * a32 - a22 * a31;
  const b10 = a21 * a33 - a23 * a31;
  const b11 = a22 * a33 - a23 * a32;
  const det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
  const k = det !== 0 ? 1 / det : 0;
  out.set(
    [
      a11 * b11 - a12 * b10 + a13 * b09,
      a02 * b10 - a01 * b11 - a03 * b09,
      a31 * b05 - a32 * b04 + a33 * b03,
      a22 * b04 - a21 * b05 - a23 * b03,
      a12 * b08 - a10 * b11 - a13 * b07,
      a00 * b11 - a02 * b08 + a03 * b07,
      a32 * b02 - a30 * b05 - a33 * b01,
      a20 * b05 - a22 * b02 + a23 * b01,
      a10 * b10 - a11 * b08 + a13 * b06,
      a01 * b08 - a00 * b10 - a03 * b06,
      a30 * b04 - a31 * b02 + a33 * b00,
      a21 * b02 - a20 * b04 - a23 * b00,
      a11 * b07 - a10 * b09 - a12 * b06,
      a00 * b09 - a01 * b07 + a02 * b06,
      a31 * b01 - a30 * b03 - a32 * b00,
      a20 * b03 - a21 * b01 + a22 * b00,
    ].map((v) => v * k),
  );
  return out;
};

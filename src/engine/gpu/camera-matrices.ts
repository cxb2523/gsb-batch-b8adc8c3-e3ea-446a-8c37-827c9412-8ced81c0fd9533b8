/** Game camera (shim PerspectiveCamera, WebGL convention) → WebGPU view / projection matrices. */

export type CameraLike = {
  matrixWorld: { elements: ArrayLike<number> };
  matrixWorldInverse: { elements: ArrayLike<number> };
  projectionMatrix: { elements: ArrayLike<number> };
  near: number;
  far: number;
  updateMatrixWorld(force?: boolean): void;
};

/** WebGL clip space z ∈ [-1, 1] → WebGPU z ∈ [0, 1]: z' = 0.5·z + 0.5·w (column-major: patch row 3 per column). */
export const toWebGpuProjection = (
  gl: ArrayLike<number>,
  out: Float32Array = new Float32Array(16),
): Float32Array => {
  for (let i = 0; i < 16; i += 1) out[i] = gl[i] as number;
  for (let c = 0; c < 4; c += 1) {
    out[c * 4 + 2] = 0.5 * (gl[c * 4 + 2] as number) + 0.5 * (gl[c * 4 + 3] as number);
  }
  return out;
};

export const cameraPosition = (camera: CameraLike): [number, number, number] => {
  const e = camera.matrixWorld.elements;
  return [e[12] as number, e[13] as number, e[14] as number];
};

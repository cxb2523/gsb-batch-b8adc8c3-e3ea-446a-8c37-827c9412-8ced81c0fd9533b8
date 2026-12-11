/**
 * WebGPU device acquisition — no WebGL fallback.
 */

export type GpuDeviceBundle = {
  adapter: GPUAdapter;
  device: GPUDevice;
  adapterInfo: string;
};

export class WebGpuUnavailableError extends Error {
  readonly code = 'WEBGPU_UNAVAILABLE' as const;
  constructor(message: string) {
    super(message);
    this.name = 'WebGpuUnavailableError';
  }
}

export const isWebGpuAvailable = (): boolean =>
  typeof navigator !== 'undefined' &&
  typeof (navigator as Navigator & { gpu?: GPU }).gpu !== 'undefined' &&
  (navigator as Navigator & { gpu?: GPU }).gpu !== null;

/**
 * Request a high-performance adapter + device.
 * Throws {@link WebGpuUnavailableError} when WebGPU cannot run — callers must not fall back to WebGL.
 */
export const requestWebGpuDevice = async (): Promise<GpuDeviceBundle> => {
  if (!isWebGpuAvailable()) {
    throw new WebGpuUnavailableError(
      'WebGPU is required (navigator.gpu missing). Cordon does not ship a WebGL2 path — use a WebGPU-capable browser.',
    );
  }
  const gpu = (navigator as Navigator & { gpu: GPU }).gpu;
  let adapter: GPUAdapter | null = null;
  try {
    adapter = await gpu.requestAdapter({ powerPreference: 'high-performance' });
  } catch (err: unknown) {
    throw new WebGpuUnavailableError(
      `requestAdapter failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  if (!adapter) {
    throw new WebGpuUnavailableError('requestAdapter() returned null — no WebGPU adapter.');
  }
  let device: GPUDevice;
  try {
    // Enable when available: per-pass GPU timing (gpu-timer.ts) needs timestamp-query; half-precision post (post.ts) needs shader-f16
    const requiredFeatures: GPUFeatureName[] = [];
    if (adapter.features.has('timestamp-query')) requiredFeatures.push('timestamp-query');
    if (adapter.features.has('shader-f16')) requiredFeatures.push('shader-f16');
    device = await adapter.requestDevice({ requiredFeatures });
  } catch (err: unknown) {
    throw new WebGpuUnavailableError(
      `requestDevice failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
  const info = (adapter as GPUAdapter & { info?: { vendor?: string; architecture?: string } }).info;
  const adapterInfo = info
    ? `${info.vendor ?? 'vendor?'} ${info.architecture ?? ''}`.trim()
    : 'adapter';
  return { adapter, device, adapterInfo };
};

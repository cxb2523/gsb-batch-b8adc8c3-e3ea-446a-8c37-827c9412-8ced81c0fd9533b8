import { describe, expect, it } from 'vitest';

import { isWebGpuAvailable, WebGpuUnavailableError, requestWebGpuDevice } from './device';

describe('WebGPU device gate', () => {
  it('reports availability without throwing', () => {
    expect(typeof isWebGpuAvailable()).toBe('boolean');
  });

  it('fails closed when navigator.gpu is missing (no WebGL fallback)', async () => {
    if (isWebGpuAvailable()) {
      // Environment has WebGPU — ensure request path returns a device bundle shape.
      const bundle = await requestWebGpuDevice();
      expect(bundle.device).toBeTruthy();
      expect(bundle.adapterInfo.length).toBeGreaterThan(0);
      bundle.device.destroy();
      return;
    }
    await expect(requestWebGpuDevice()).rejects.toBeInstanceOf(WebGpuUnavailableError);
    await expect(requestWebGpuDevice()).rejects.toThrow(/WebGPU|navigator\.gpu|adapter/i);
  });
});

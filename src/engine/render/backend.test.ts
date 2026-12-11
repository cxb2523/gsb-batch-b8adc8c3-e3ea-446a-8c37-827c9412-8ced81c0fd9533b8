import { describe, expect, it } from 'vitest';

import {
  WEBGPU_BLOCKER_INVENTORY,
  WEBGPU_MIGRATION_BLOCKERS,
  canFlipToWebGpuRenderer,
  isWebGpuOptIn,
  openWebGpuBlockers,
  portedWebGpuReferences,
  probeGraphicsBackend,
} from './backend';

describe('graphics backend probe (WebGPU-only)', () => {
  it('lists structured blockers; legacy WebGL marked done', () => {
    expect(WEBGPU_BLOCKER_INVENTORY.length).toBeGreaterThanOrEqual(6);
    expect(WEBGPU_MIGRATION_BLOCKERS.join('\n')).toMatch(/legacy-webgl|atlas|CSM|skin/i);
    expect(WEBGPU_BLOCKER_INVENTORY.find((b) => b.id === 'legacy-webgl')?.status).toBe('done');
    expect(WEBGPU_BLOCKER_INVENTORY.some((b) => b.status === 'quarantined')).toBe(true);
    expect(openWebGpuBlockers().length).toBe(0);
  });

  it('tracks phase-6 polish inventory as done', async () => {
    expect(WEBGPU_BLOCKER_INVENTORY.find((b) => b.id === 'post-stack')?.status).toBe('done');
    expect(WEBGPU_BLOCKER_INVENTORY.find((b) => b.id === 'materials-proc')?.status).toBe('done');
    expect(WEBGPU_BLOCKER_INVENTORY.find((b) => b.id === 'shadow-map')?.status).toBe('done');
    expect(WEBGPU_BLOCKER_INVENTORY.find((b) => b.id === 'enemies-telegraph')?.status).toBe('done');
    expect(portedWebGpuReferences()).toContain('materials-proc');
    const report = await probeGraphicsBackend();
    expect(report.preferred).toBe('webgpu');
    expect(report.migration).toBe('phase-6-webgpu-polish');
    expect(report.blockers.length).toBe(WEBGPU_MIGRATION_BLOCKERS.length);
    expect(['webgpu', 'none']).toContain(report.active);
  });

  it('treats WebGPU as default opt-in (no WebGL forever)', () => {
    expect(isWebGpuOptIn({})).toBe(true);
    expect(isWebGpuOptIn({ webgpu: '0' })).toBe(false);
    expect(canFlipToWebGpuRenderer()).toBe(true);
  });
});

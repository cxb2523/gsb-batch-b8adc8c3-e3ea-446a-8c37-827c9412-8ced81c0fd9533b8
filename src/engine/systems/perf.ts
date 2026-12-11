/**
 * Lightweight performance helpers — frustum policy + audit counters for __stats.
 *
 * Sky / rain / viewmodel / post quads must stay un-culled; static props and most
 * backdrop meshes should frustum-cull. Call `applyFrustumPolicy` after world boot.
 */

import type { Object3D } from 'three';

/** Name / parent-name patterns that must keep frustumCulled = false. */
export const FRUSTUM_KEEP_OFF = /^(sky|rain|splash|spray|backdrop-lamps|viewmodel|post)/i;

export type FrustumAudit = {
  enabled: number;
  keptOff: number;
  alreadyOn: number;
  roots: number;
};

export type PerfSnapshot = {
  frustum: FrustumAudit;
  /** Last frame dt in ms (smoothed by boot when available). */
  frameMs: number | null;
  /** CPU ms per frame, smoothed: game update (input → hud) and render.frame. */
  cpuMs: { sim: number; render: number };
};

const emptyAudit = (): FrustumAudit => ({
  enabled: 0,
  keptOff: 0,
  alreadyOn: 0,
  roots: 0,
});

/** Last policy run — exposed via __stats.perf. */
export let lastFrustumAudit: FrustumAudit = emptyAudit();

export let lastFrameMs: number | null = null;

export const setLastFrameMs = (ms: number | null): void => {
  lastFrameMs = ms;
};

const loopCpu = { sim: 0, render: 0 };
const smooth = (prev: number, v: number): number => (prev ? prev * 0.9 + v * 0.1 : v);

/** Main loop CPU split (performance roadmap, phase 0). */
export const setLoopCpu = (simMs: number, renderMs: number): void => {
  loopCpu.sim = smooth(loopCpu.sim, simMs);
  loopCpu.render = smooth(loopCpu.render, renderMs);
};

export const getPerfSnapshot = (): PerfSnapshot => ({
  frustum: { ...lastFrustumAudit },
  frameMs: lastFrameMs,
  cpuMs: { sim: +loopCpu.sim.toFixed(2), render: +loopCpu.render.toFixed(2) },
});

type MeshLike = Object3D & {
  isMesh?: boolean;
  frustumCulled?: boolean;
  name?: string;
  userData?: Record<string, unknown>;
  parent?: Object3D | null;
};

const keepOff = (mesh: MeshLike): boolean => {
  if (mesh.userData && mesh.userData['noCull'] === true) {
    return true;
  }
  const name = mesh.name || '';
  if (FRUSTUM_KEEP_OFF.test(name)) {
    return true;
  }
  let parent: Object3D | null | undefined = mesh.parent;
  let depth = 0;
  while (parent && depth < 4) {
    if (FRUSTUM_KEEP_OFF.test(parent.name || '')) {
      return true;
    }
    if (parent.userData && parent.userData['noCull'] === true) {
      return true;
    }
    parent = parent.parent;
    depth += 1;
  }
  return false;
};

/**
 * Enable frustum culling on meshes under `root`, except keep-off patterns.
 * Idempotent; returns per-root counters and updates `lastFrustumAudit` when
 * `accumulate` is false (default replaces). Pass accumulate to merge multi-roots.
 */
export const applyFrustumPolicy = (
  root: Object3D | null | undefined,
  opts: { accumulate?: boolean } = {},
): FrustumAudit => {
  const audit = opts.accumulate ? { ...lastFrustumAudit } : emptyAudit();
  if (!root) {
    if (!opts.accumulate) {
      lastFrustumAudit = audit;
    }
    return audit;
  }
  audit.roots += 1;
  root.traverse((obj: Object3D): void => {
    const mesh = obj as MeshLike;
    if (!mesh.isMesh) {
      return;
    }
    if (keepOff(mesh)) {
      if (mesh.frustumCulled !== false) {
        mesh.frustumCulled = false;
      }
      audit.keptOff += 1;
      return;
    }
    if (mesh.frustumCulled) {
      audit.alreadyOn += 1;
      return;
    }
    mesh.frustumCulled = true;
    audit.enabled += 1;
  });
  lastFrustumAudit = audit;
  return audit;
};

/** Apply policy across several world roots (level / backdrop / ground). */
export const applyFrustumPolicyToWorld = (
  roots: ReadonlyArray<Object3D | null | undefined>,
): FrustumAudit => {
  lastFrustumAudit = emptyAudit();
  for (const root of roots) {
    applyFrustumPolicy(root, { accumulate: true });
  }
  return lastFrustumAudit;
};

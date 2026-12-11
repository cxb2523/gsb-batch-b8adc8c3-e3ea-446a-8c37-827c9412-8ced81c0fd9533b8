/**
 * Enemy telegraph cone — a `ShaderMaterial` tagged `userData.gpuSpec = 'telegraph'`, which the WebGPU
 * renderer draws with its own WGSL (render/extract.ts, `fs_telegraph`); actors clone it (the tag is copied)
 * and write `uniforms.uColor` / `uGain`.
 */

import { AdditiveBlending, Color, DoubleSide, ShaderMaterial } from '../three/binds';

export type TelegraphConeOpts = {
  color?: Color | readonly [number, number, number];
  gain?: number;
};

const toColor = (c: TelegraphConeOpts['color']): Color => {
  if (c instanceof Color) {
    return c.clone();
  }
  if (Array.isArray(c)) {
    return new Color(c[0], c[1], c[2]);
  }
  return new Color(1, 0.55, 0.2);
};

/** Telegraph cone material (additive, no depth write). */
export const createTelegraphConeMaterial = (opts: TelegraphConeOpts = {}): ShaderMaterial => {
  const material = new ShaderMaterial({
    name: 'telegraph-cone',
    uniforms: {
      uColor: { value: toColor(opts.color) },
      uGain: { value: opts.gain ?? 0.55 },
    },
    transparent: true,
    blending: AdditiveBlending,
    depthWrite: false,
    side: DoubleSide,
    fog: false,
  });
  material.userData['gpuSpec'] = 'telegraph';
  return material;
};

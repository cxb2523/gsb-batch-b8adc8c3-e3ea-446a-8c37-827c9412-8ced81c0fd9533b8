/**
 * Compute Froxel Volumetric Fog (160x90x64 3D volume):
 * Pass 1 (cs_inject): height mist, wind wisps, interior dust, CSM sun shadows,
 * up to 16 dynamic point lights, and temporal reprojection.
 * Pass 2 (cs_scatter): energy-conserving front-to-back Beer-Lambert integration.
 */

import type { GpuTimer } from './gpu-timer';
import type { PointLightItem } from './render-list';
import froxelInjectWgsl from './wgsl/post/froxel-inject.wesl?static';
import froxelScatterWgsl from './wgsl/post/froxel-scatter.wesl?static';

export const FROXEL_W = 160;
export const FROXEL_H = 90;
export const FROXEL_D = 64;
export const FROXEL_NEAR = 0.5;
export const FROXEL_FAR = 170;
export const FROXEL_MAX_LIGHTS = 16;
export const FROXEL_U_FLOATS = 240;

export const FROXEL_INJECT_SHADER = froxelInjectWgsl;
export const FROXEL_SCATTER_SHADER = froxelScatterWgsl;

export type FroxelBox = {
  min: readonly [number, number, number];
  max: readonly [number, number, number];
};

export type FroxelFrameParams = {
  camWorld: ArrayLike<number>;
  prevViewProj: ArrayLike<number>;
  shadowMatrix: ArrayLike<number>;
  tanHalfX: number;
  tanHalfY: number;
  sunDir: readonly [number, number, number];
  sunRad: readonly [number, number, number];
  amb: readonly [number, number, number];
  horizon: readonly [number, number, number];
  horizonAway: readonly [number, number, number];
  sigma: number;
  farHaze: number;
  interiorDust: number;
  time: number;
  frameIndex: number;
  hasHistory: boolean;
  boxes: readonly FroxelBox[];
  lights: readonly PointLightItem[];
};

const set4 = (d: Float32Array, o: number, x: number, y: number, z: number, w: number): void => {
  d[o] = x;
  d[o + 1] = y;
  d[o + 2] = z;
  d[o + 3] = w;
};

/** Pack FroxelU uniform buffer (240 floats / 960 bytes) and select up to 16 nearest effective point lights. */
export const packFroxelUniforms = (out: Float32Array, p: FroxelFrameParams): number => {
  const cx = p.camWorld[12] as number;
  const cy = p.camWorld[13] as number;
  const cz = p.camWorld[14] as number;
  for (let i = 0; i < 16; i += 1) {
    out[i] = p.camWorld[i] as number;
    out[16 + i] = p.prevViewProj[i] as number;
    out[32 + i] = p.shadowMatrix[i] as number;
  }
  set4(out, 48, cx, cy, cz, 1);
  set4(out, 52, p.tanHalfX, p.tanHalfY, FROXEL_NEAR, FROXEL_FAR);
  set4(out, 56, p.sunDir[0], p.sunDir[1], p.sunDir[2], p.farHaze);
  set4(out, 60, p.sunRad[0], p.sunRad[1], p.sunRad[2], p.time);
  set4(out, 64, p.amb[0], p.amb[1], p.amb[2], p.sigma);
  set4(out, 68, p.horizon[0], p.horizon[1], p.horizon[2], p.boxes.length > 0 ? p.interiorDust : 0);
  const jitter = (p.frameIndex * 0.61803398875) % 1;
  set4(out, 72, p.horizonAway[0], p.horizonAway[1], p.horizonAway[2], jitter);

  const boxCount = Math.min(p.boxes.length, 4);
  for (let i = 0; i < 4; i += 1) {
    const b = p.boxes[i];
    const off = 80 + i * 8;
    if (b) {
      set4(out, off, b.min[0], b.min[1], b.min[2], 0);
      set4(out, off + 4, b.max[0], b.max[1], b.max[2], 0);
    } else {
      set4(out, off, 1e6, 1e6, 1e6, 0);
      set4(out, off + 4, -1e6, -1e6, -1e6, 0);
    }
  }

  // Pick up to FROXEL_MAX_LIGHTS point lights within volumetric range (nearest first when over cap)
  const candidates: Array<{ light: PointLightItem; d2: number }> = [];
  const maxDist = FROXEL_FAR + 24;
  for (let i = 0; i < p.lights.length; i += 1) {
    const l = p.lights[i]!;
    if (l.range <= 0.1 || (l.r <= 0 && l.g <= 0 && l.b <= 0)) continue;
    const dx = l.x - cx;
    const dy = l.y - cy;
    const dz = l.z - cz;
    const d2 = dx * dx + dy * dy + dz * dz;
    const lim = maxDist + l.range;
    if (d2 > lim * lim) continue;
    candidates.push({ light: l, d2 });
  }
  if (candidates.length > FROXEL_MAX_LIGHTS) {
    candidates.sort((a, b) => a.d2 - b.d2);
  }
  const lightCount = Math.min(candidates.length, FROXEL_MAX_LIGHTS);
  for (let i = 0; i < lightCount; i += 1) {
    const l = candidates[i]!.light;
    set4(out, 112 + i * 4, l.x, l.y, l.z, l.range);
    set4(out, 176 + i * 4, l.r, l.g, l.b, l.decay);
  }
  for (let i = lightCount; i < FROXEL_MAX_LIGHTS; i += 1) {
    set4(out, 112 + i * 4, 0, 0, 0, 0);
    set4(out, 176 + i * 4, 0, 0, 0, 1);
  }

  const invLogRatio = 1 / Math.log(FROXEL_FAR / FROXEL_NEAR);
  set4(out, 76, boxCount, lightCount, p.hasHistory ? 0.85 : 0, invLogRatio);
  return lightCount;
};

export type FroxelVolumetrics = {
  readonly scatterView: GPUTextureView;
  prewarm(): Promise<void>;
  resetHistory(): void;
  encode(enc: GPUCommandEncoder, shadowView: GPUTextureView, params: FroxelFrameParams): void;
  dispose(): void;
};

export const createFroxelVolumetrics = (device: GPUDevice, timer: GpuTimer): FroxelVolumetrics => {
  const uBuf = device.createBuffer({
    label: 'froxel-uniforms',
    size: FROXEL_U_FLOATS * 4,
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });
  const uData = new Float32Array(FROXEL_U_FLOATS);
  const linS = device.createSampler({ magFilter: 'linear', minFilter: 'linear' });

  const makeVol = (label: string): { tex: GPUTexture; view: GPUTextureView } => {
    const tex = device.createTexture({
      label,
      size: [FROXEL_W, FROXEL_H, FROXEL_D],
      dimension: '3d',
      format: 'rgba16float',
      usage: GPUTextureUsage.STORAGE_BINDING | GPUTextureUsage.TEXTURE_BINDING,
    });
    return { tex, view: tex.createView({ dimension: '3d' }) };
  };
  const lightA = makeVol('froxel-light-a');
  const lightB = makeVol('froxel-light-b');
  const scatter = makeVol('froxel-scatter');

  const injectLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        texture: { sampleType: 'depth', viewDimension: '2d-array' },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.COMPUTE,
        texture: { sampleType: 'float', viewDimension: '3d' },
      },
      { binding: 3, visibility: GPUShaderStage.COMPUTE, sampler: { type: 'filtering' } },
      {
        binding: 4,
        visibility: GPUShaderStage.COMPUTE,
        storageTexture: { access: 'write-only', format: 'rgba16float', viewDimension: '3d' },
      },
    ],
  });
  const scatterLayout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.COMPUTE, buffer: { type: 'uniform' } },
      {
        binding: 1,
        visibility: GPUShaderStage.COMPUTE,
        texture: { sampleType: 'float', viewDimension: '3d' },
      },
      {
        binding: 2,
        visibility: GPUShaderStage.COMPUTE,
        storageTexture: { access: 'write-only', format: 'rgba16float', viewDimension: '3d' },
      },
    ],
  });

  const injectModule = device.createShaderModule({
    label: 'froxel-inject',
    code: FROXEL_INJECT_SHADER,
  });
  const scatterModule = device.createShaderModule({
    label: 'froxel-scatter',
    code: FROXEL_SCATTER_SHADER,
  });

  const injectDesc: GPUComputePipelineDescriptor = {
    label: 'froxel-inject',
    layout: device.createPipelineLayout({ bindGroupLayouts: [injectLayout] }),
    compute: { module: injectModule, entryPoint: 'cs_inject' },
  };
  const scatterDesc: GPUComputePipelineDescriptor = {
    label: 'froxel-scatter',
    layout: device.createPipelineLayout({ bindGroupLayouts: [scatterLayout] }),
    compute: { module: scatterModule, entryPoint: 'cs_scatter' },
  };

  let injectPipe: GPUComputePipeline | null = null;
  let scatterPipe: GPUComputePipeline | null = null;

  const ensurePipes = (): void => {
    injectPipe ??= device.createComputePipeline(injectDesc);
    scatterPipe ??= device.createComputePipeline(scatterDesc);
  };

  const prewarm = async (): Promise<void> => {
    const hasAsync = typeof device.createComputePipelineAsync === 'function';
    const [ip, sp] = await Promise.all([
      injectPipe
        ? Promise.resolve(injectPipe)
        : hasAsync
          ? device.createComputePipelineAsync(injectDesc)
          : Promise.resolve(device.createComputePipeline(injectDesc)),
      scatterPipe
        ? Promise.resolve(scatterPipe)
        : hasAsync
          ? device.createComputePipelineAsync(scatterDesc)
          : Promise.resolve(device.createComputePipeline(scatterDesc)),
    ]);
    injectPipe ??= ip;
    scatterPipe ??= sp;
  };

  const scatterGroups = [
    device.createBindGroup({
      layout: scatterLayout,
      entries: [
        { binding: 0, resource: { buffer: uBuf } },
        { binding: 1, resource: lightA.view },
        { binding: 2, resource: scatter.view },
      ],
    }),
    device.createBindGroup({
      layout: scatterLayout,
      entries: [
        { binding: 0, resource: { buffer: uBuf } },
        { binding: 1, resource: lightB.view },
        { binding: 2, resource: scatter.view },
      ],
    }),
  ] as const;

  let cachedShadow: GPUTextureView | null = null;
  let injectGroups: readonly [GPUBindGroup, GPUBindGroup] | null = null;
  let ping = 0;
  let hasHistory = false;

  return {
    scatterView: scatter.view,
    prewarm,
    resetHistory() {
      hasHistory = false;
    },
    encode(enc, shadowView, params) {
      ensurePipes();
      if (cachedShadow !== shadowView || !injectGroups) {
        cachedShadow = shadowView;
        injectGroups = [
          device.createBindGroup({
            layout: injectLayout,
            entries: [
              { binding: 0, resource: { buffer: uBuf } },
              { binding: 1, resource: shadowView },
              { binding: 2, resource: lightB.view },
              { binding: 3, resource: linS },
              { binding: 4, resource: lightA.view },
            ],
          }),
          device.createBindGroup({
            layout: injectLayout,
            entries: [
              { binding: 0, resource: { buffer: uBuf } },
              { binding: 1, resource: shadowView },
              { binding: 2, resource: lightA.view },
              { binding: 3, resource: linS },
              { binding: 4, resource: lightB.view },
            ],
          }),
        ];
      }
      packFroxelUniforms(uData, { ...params, hasHistory: hasHistory && params.hasHistory });
      device.queue.writeBuffer(uBuf, 0, uData as unknown as GPUAllowSharedBufferSource);

      const injectPass = enc.beginComputePass(
        timer.pass('froxelInject') as GPUComputePassDescriptor,
      );
      injectPass.setPipeline(injectPipe!);
      injectPass.setBindGroup(0, injectGroups[ping]!);
      injectPass.dispatchWorkgroups(Math.ceil(FROXEL_W / 8), Math.ceil(FROXEL_H / 8), FROXEL_D);
      injectPass.end();

      const scatterPass = enc.beginComputePass(
        timer.pass('froxelScatter') as GPUComputePassDescriptor,
      );
      scatterPass.setPipeline(scatterPipe!);
      scatterPass.setBindGroup(0, scatterGroups[ping]!);
      scatterPass.dispatchWorkgroups(Math.ceil(FROXEL_W / 8), Math.ceil(FROXEL_H / 8), 1);
      scatterPass.end();

      ping = 1 - ping;
      hasHistory = true;
    },
    dispose() {
      lightA.tex.destroy();
      lightB.tex.destroy();
      scatter.tex.destroy();
      uBuf.destroy();
    },
  };
};

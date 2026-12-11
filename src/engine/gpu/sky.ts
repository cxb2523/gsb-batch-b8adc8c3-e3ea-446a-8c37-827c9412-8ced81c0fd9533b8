/**
 * Sky: main-pass dome, environment capture (legacy makeSkyEnvMap: uEnv=1 render sky once then PMREM), GGX-prefiltered cubemap.
 * Prefilter also used for interior probe (prefilter).
 */

import { PREFILTER_SHADER, SKY_ENV_SHADER, SKY_SHADER } from './sky-shaders';

export type SkyParams = {
  sunDir: readonly [number, number, number];
  sunColor: readonly [number, number, number];
  zenith: readonly [number, number, number];
  horizon: readonly [number, number, number];
  horizonAway: readonly [number, number, number];
  flashDir: readonly [number, number, number];
  /** Weather: [cloud offset, overcast 0..1, sunset warmth multiplier]. Default [0, 0, 1] matches pre-weather sky (wgsl/sky/uniforms.wgsl). */
  weather?: readonly [number, number, number];
  /** Clear-sky tint multiplier, default [1, 1, 1]. */
  tint?: readonly [number, number, number];
};

/** Prefiltered cubemap levels (128 → 4); level i roughness = i / (ENV_LEVELS - 1). */
export const ENV_LEVELS = 6;
export const ENV_SIZE = 128;
const ENV_FORMAT: GPUTextureFormat = 'rgba16float';
const PREFILTER_SAMPLES = 256;
const SKY_BYTES = 192;

/**
 * Cubemap face f (+X −X +Y −Y +Z −Z) (right, up, forward): direction = forward + ndc.x·right + ndc.y·up.
 * Same as WebGPU cubemap sampling and PREFILTER_SHADER cubeFaceDir; scene cubemap capture uses it (left-handed, front winding flipped).
 */
export const CUBE_FACES: ReadonlyArray<readonly [number[], number[], number[]]> = [
  [
    [0, 0, -1],
    [0, 1, 0],
    [1, 0, 0],
  ],
  [
    [0, 0, 1],
    [0, 1, 0],
    [-1, 0, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, -1],
    [0, 1, 0],
  ],
  [
    [1, 0, 0],
    [0, 0, 1],
    [0, -1, 0],
  ],
  [
    [1, 0, 0],
    [0, 1, 0],
    [0, 0, 1],
  ],
  [
    [-1, 0, 0],
    [0, 1, 0],
    [0, 0, -1],
  ],
];

export type Sky = {
  setNoise(rgba: Uint8Array, size: number): void;
  setParams(p: SkyParams): void;
  setTime(t: number): void;
  setFlash(intensity: number, dir?: readonly [number, number, number]): void;
  /** 每帧：按相机（世界矩阵 + WebGL 投影）写方向矩阵；slot 0 为主视角，1..2 为平面反射槽位。 */
  update(cameraWorld: ArrayLike<number>, projection: ArrayLike<number>, slot?: 0 | 1 | 2): void;
  /** 在不透明世界之后、半透明之前画（不写深度，depthCompare: less-equal 走 Early-Z）。 */
  encode(pass: GPURenderPassEncoder, slot?: 0 | 1 | 2, samples?: number): void;
  /** uEnv=1 捕获天空并预过滤；返回带 ENV_LEVELS 级 mip 的立方体图。 */
  captureEnvironment(): GPUTexture;
  /** Prefilter any rgba16float cubemap (level 0 only) to ENV_LEVELS mips. */
  prefilter(source: GPUTexture): GPUTexture;
  /** Draw sky into cubemap faces when capturing interior probe (env=1). */
  encodeEnvFace(pass: GPURenderPassEncoder, face: number): void;
  /** Pre-compile 1x and 4x MSAA sky dome pipelines concurrently via createRenderPipelineAsync. */
  prewarm(): Promise<void>;
  dispose(): void;
};

export const createSky = (
  device: GPUDevice,
  hdrFormat: GPUTextureFormat,
  depthFormat: GPUTextureFormat,
): Sky => {
  const skyModule = device.createShaderModule({ code: SKY_SHADER });
  const envModule = device.createShaderModule({ code: SKY_ENV_SHADER });
  const prefilterModule = device.createShaderModule({ code: PREFILTER_SHADER });
  const layout = device.createBindGroupLayout({
    entries: [
      { binding: 0, visibility: GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
      { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
      { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
    ],
  });
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] });
  const skyPipelines = new Map<number, GPURenderPipeline>();
  const skyPipelineDesc = (samples: number): GPURenderPipelineDescriptor => ({
    label: `sky-msaa-${samples}`,
    layout: pipelineLayout,
    vertex: { module: skyModule, entryPoint: 'vs_main' },
    fragment: { module: skyModule, entryPoint: 'fs_main', targets: [{ format: hdrFormat }] },
    primitive: { topology: 'triangle-list' },
    depthStencil: { format: depthFormat, depthWriteEnabled: false, depthCompare: 'less-equal' },
    multisample: { count: samples },
  });
  const skyPipeline = (samples: number): GPURenderPipeline => {
    let p = skyPipelines.get(samples);
    if (!p) {
      p = device.createRenderPipeline(skyPipelineDesc(samples));
      skyPipelines.set(samples, p);
    }
    return p;
  };
  const prewarm = async (): Promise<void> => {
    const hasAsync = typeof device.createRenderPipelineAsync === 'function';
    await Promise.all(
      [1, 4].map(async (samples) => {
        if (skyPipelines.has(samples)) return;
        const desc = skyPipelineDesc(samples);
        const p = hasAsync
          ? await device.createRenderPipelineAsync(desc)
          : device.createRenderPipeline(desc);
        if (!skyPipelines.has(samples)) skyPipelines.set(samples, p);
      }),
    );
  };
  const envPipeline = (withDepth: boolean): GPURenderPipeline =>
    device.createRenderPipeline({
      layout: pipelineLayout,
      vertex: { module: envModule, entryPoint: 'vs_main' },
      fragment: { module: envModule, entryPoint: 'fs_main', targets: [{ format: ENV_FORMAT }] },
      primitive: { topology: 'triangle-list' },
      ...(withDepth
        ? {
            depthStencil: {
              format: depthFormat,
              depthWriteEnabled: false,
              depthCompare: 'always' as const,
            },
          }
        : {}),
    });
  const envCapture = envPipeline(false);
  const envInScene = envPipeline(true);
  const prefilterPipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: { module: prefilterModule, entryPoint: 'vs_main' },
    fragment: { module: prefilterModule, entryPoint: 'fs_main', targets: [{ format: ENV_FORMAT }] },
    primitive: { topology: 'triangle-list' },
  });
  const linear = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    mipmapFilter: 'linear',
  });
  const noiseSamp = device.createSampler({
    magFilter: 'linear',
    minFilter: 'linear',
    addressModeU: 'repeat',
    addressModeV: 'repeat',
  });

  let noise = device.createTexture({
    size: [1, 1],
    format: 'rgba8unorm',
    usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
  });
  const data = new Float32Array(SKY_BYTES / 4);
  // 0 = 主视角，1..2 = 最多 2 个平面反射，允许整帧合并进同一个 GPUCommandEncoder
  const mainBufs = [0, 1, 2].map(() =>
    device.createBuffer({
      size: SKY_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
  );
  const faceBufs = CUBE_FACES.map(() =>
    device.createBuffer({
      size: SKY_BYTES,
      usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
    }),
  );
  const groupFor = (buf: GPUBuffer): GPUBindGroup =>
    device.createBindGroup({
      layout,
      entries: [
        { binding: 0, resource: { buffer: buf } },
        { binding: 1, resource: noise.createView() },
        { binding: 2, resource: noiseSamp },
      ],
    });
  let mainGroups = mainBufs.map(groupFor);
  let faceGroups = faceBufs.map(groupFor);

  const write = (buf: GPUBuffer, columns: ArrayLike<number> | null, env: number): void => {
    if (columns) data.set(columns, 0);
    data[23] = env;
    device.queue.writeBuffer(buf, 0, data as unknown as GPUAllowSharedBufferSource);
  };
  const faceMatrix = (face: number): Float32Array => {
    const [c0, c1, c2] = CUBE_FACES[face]!;
    return new Float32Array([...c0, 0, ...c1, 0, ...c2, 0, 0, 0, 0, 0]);
  };
  const writeFaces = (): void => {
    const saved = data.slice(0, 16);
    faceBufs.forEach((b, f) => write(b, faceMatrix(f), 1));
    data.set(saved, 0);
  };

  const cube = (size: number, levels: number, label: string): GPUTexture =>
    device.createTexture({
      label,
      size: [size, size, 6],
      format: ENV_FORMAT,
      mipLevelCount: levels,
      dimension: '2d',
      // COPY_SRC: interior probes are packed into one cube array (renderer.ts captureInterior)
      usage:
        GPUTextureUsage.RENDER_ATTACHMENT |
        GPUTextureUsage.TEXTURE_BINDING |
        GPUTextureUsage.COPY_SRC,
    });
  const faceView = (t: GPUTexture, face: number, level: number): GPUTextureView =>
    t.createView({
      dimension: '2d',
      baseArrayLayer: face,
      arrayLayerCount: 1,
      baseMipLevel: level,
      mipLevelCount: 1,
    });

  const prefilterPass = (
    enc: GPUCommandEncoder,
    srcView: GPUTextureView,
    srcSize: number,
    dst: GPUTexture,
    level: number,
    roughness: number,
    buffers: GPUBuffer[],
  ): void => {
    for (let face = 0; face < 6; face += 1) {
      const u = new ArrayBuffer(16);
      new Uint32Array(u, 0, 1)[0] = face;
      new Float32Array(u, 4, 2).set([roughness, srcSize]);
      new Uint32Array(u, 12, 1)[0] = PREFILTER_SAMPLES;
      const ub = device.createBuffer({
        size: 16,
        usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
      });
      device.queue.writeBuffer(ub, 0, u);
      buffers.push(ub);
      const pass = enc.beginRenderPass({
        colorAttachments: [{ view: faceView(dst, face, level), loadOp: 'clear', storeOp: 'store' }],
      });
      pass.setPipeline(prefilterPipeline);
      pass.setBindGroup(
        0,
        device.createBindGroup({
          layout: prefilterPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: { buffer: ub } },
            { binding: 1, resource: srcView },
            { binding: 2, resource: linear },
          ],
        }),
      );
      pass.draw(3);
      pass.end();
    }
  };

  const prefilter = (source: GPUTexture): GPUTexture => {
    const size = source.width;
    const levels = Math.floor(Math.log2(size)) + 1;
    const buffers: GPUBuffer[] = [];
    // Build source mips (each level 2×2 average from previous); prefilter samples level by pdf
    const src = cube(size, levels, 'env-src');
    const enc = device.createCommandEncoder();
    prefilterPass(
      enc,
      source.createView({ dimension: 'cube', baseMipLevel: 0, mipLevelCount: 1 }),
      size,
      src,
      0,
      0,
      buffers,
    );
    for (let level = 1; level < levels; level += 1) {
      prefilterPass(
        enc,
        src.createView({ dimension: 'cube', baseMipLevel: level - 1, mipLevelCount: 1 }),
        size,
        src,
        level,
        0,
        buffers,
      );
    }
    const dst = cube(size, ENV_LEVELS, 'env');
    const srcAll = src.createView({ dimension: 'cube' });
    for (let level = 0; level < ENV_LEVELS; level += 1) {
      prefilterPass(enc, srcAll, size, dst, level, level / (ENV_LEVELS - 1), buffers);
    }
    device.queue.submit([enc.finish()]);
    void device.queue.onSubmittedWorkDone().then(() => {
      src.destroy();
      buffers.forEach((b) => b.destroy());
    });
    return dst;
  };

  return {
    setNoise(rgba, size) {
      noise.destroy();
      noise = device.createTexture({
        size: [size, size],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      device.queue.writeTexture(
        { texture: noise },
        rgba as unknown as GPUAllowSharedBufferSource,
        { bytesPerRow: size * 4 },
        [size, size],
      );
      mainGroups = mainBufs.map(groupFor);
      faceGroups = faceBufs.map(groupFor);
    },
    setParams(p) {
      data.set([...p.sunDir], 16);
      data.set([...p.zenith], 20);
      data.set([...p.horizon], 24);
      data.set([...p.horizonAway, 0], 28);
      data.set([...p.sunColor, 0], 32);
      data.set([...p.flashDir, 0], 36);
      data.set([...(p.weather ?? [0, 0, 1]), 0], 40);
      data.set([...(p.tint ?? [1, 1, 1]), 0], 44);
    },
    setTime(t) {
      data[19] = t;
    },
    setFlash(intensity, dir) {
      data[27] = intensity;
      if (dir) data.set([...dir], 36);
    },
    update(world, proj, slot = 0) {
      // WebGL 投影在 z = −1 处：ndc.x = P0·x − P8 → 视线方向 = R · ((ndc.x + P8)/P0, (ndc.y + P9)/P5, −1)
      const invP0 = 1 / (proj[0] as number);
      const invP5 = 1 / (proj[5] as number);
      const p8 = (proj[8] as number) * invP0;
      const p9 = (proj[9] as number) * invP5;
      for (let r = 0; r < 3; r += 1) {
        const w0 = world[r] as number;
        const w1 = world[4 + r] as number;
        const w2 = world[8 + r] as number;
        data[r] = w0 * invP0;
        data[4 + r] = w1 * invP5;
        data[8 + r] = w0 * p8 + w1 * p9 - w2;
      }
      data[3] = 0;
      data[7] = 0;
      data[11] = 0;
      data[12] = 0;
      data[13] = 0;
      data[14] = 0;
      data[15] = 0;
      write(mainBufs[slot]!, null, 0);
    },
    encode(pass, slot = 0, samples = 1) {
      pass.setPipeline(skyPipeline(samples));
      pass.setBindGroup(0, mainGroups[slot]!);
      pass.draw(3);
    },
    captureEnvironment() {
      writeFaces();
      const raw = cube(ENV_SIZE, 1, 'sky-raw');
      const enc = device.createCommandEncoder();
      for (let face = 0; face < 6; face += 1) {
        const pass = enc.beginRenderPass({
          colorAttachments: [{ view: faceView(raw, face, 0), loadOp: 'clear', storeOp: 'store' }],
        });
        pass.setPipeline(envCapture);
        pass.setBindGroup(0, faceGroups[face]!);
        pass.draw(3);
        pass.end();
      }
      device.queue.submit([enc.finish()]);
      const env = prefilter(raw);
      void device.queue.onSubmittedWorkDone().then(() => raw.destroy());
      return env;
    },
    prefilter,
    encodeEnvFace(pass, face) {
      if (face === 0) writeFaces();
      pass.setPipeline(envInScene);
      pass.setBindGroup(0, faceGroups[face]!);
      pass.draw(3);
    },
    prewarm,
    dispose() {
      noise.destroy();
      mainBufs.forEach((b) => b.destroy());
      faceBufs.forEach((b) => b.destroy());
    },
  };
};
